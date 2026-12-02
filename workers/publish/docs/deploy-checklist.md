# Deploy checklist: om-sdm-publish

For the owner. Every step below changes something on an account (Cloudflare, Resend, Stripe, GitHub), so **every
step is owner-only**: the owner does it, or says the word for it to be run from the machine that holds the wrangler
login. Nothing here has been done. No id, key or secret belongs in this file or anywhere in the repo, except the two
KV namespace ids (not secrets) that go into `wrangler.toml`.

Run the commands from `workers/publish/`. Check the login first:

```bash
npx wrangler whoami
```

## Staging

| # | Owner-only step | Command or place |
|---|---|---|
| 1 | The account is on **Workers Paid** (a real file needs more than the Free plan's CPU time) | Cloudflare dashboard, Workers plans |
| 2 | Create the staging **public bucket** and its `r2.dev` URL; put the URL in `OM_STORAGE` of `[env.staging.vars]` | `npx wrangler r2 bucket create om-sdm-publish-staging` then `npx wrangler r2 bucket dev-url enable om-sdm-publish-staging` |
| 3 | Create the staging **uploads bucket**; it stays private, no public URL ever | `npx wrangler r2 bucket create om-sdm-publish-staging-uploads` |
| 4 | Create the staging **KV namespace**; put the id it prints in place of `REPLACE_WITH_STAGING_KV_NAMESPACE_ID` | `npx wrangler kv namespace create om-sdm-publish-staging` |
| 5 | Set the address key (never printed); keep a copy with the other secrets. Losing it loses the stored addresses | `openssl rand -base64 32 \| npx wrangler secret put PUBLISH_KEY --env staging` |
| 6 | Deploy; put the `workers.dev` URL it prints in `API_BASE`; deploy again | `npm run deploy:staging` |
| 7 | Check: `config_ok` is `true`, `deploy_env` is `staging`, `bound` and `keyed` are `true` | `curl https://<workers.dev url>/v1/health` |
| 8 | Mint an invite code (shown once) and publish one model from R or Python against the staging URL | `scripts/mint.sh invite --env staging --note "first pilot"` |

The Analytics Engine dataset `om_sdm_publish_staging` needs no step: Cloudflare makes it at the first write.

## Production

| # | Owner-only step | Command or place |
|---|---|---|
| 9 | Read `docs/terms.md` and `docs/privacy.md`, settle every `[OWNER]` line, publish them at the terms and privacy URLs | the site |
| 10 | Decide where community files live (README "Production storage") and confirm the public bucket's name in `PRODUCTION_BUCKET`, in **both** environments of `wrangler.toml` | `wrangler.toml` |
| 11 | Create the production **uploads bucket** (private) | `npx wrangler r2 bucket create om-sdm-publish-uploads` |
| 12 | Create the production **KV namespace**; put its id in place of `REPLACE_WITH_PRODUCTION_KV_NAMESPACE_ID` | `npx wrangler kv namespace create om-sdm-publish` |
| 13 | **Resend**: add and verify the sending domain of the `FROM` address (the DNS records Resend shows), make an API key that can only send | Resend dashboard, then `npx wrangler secret put RESEND_KEY --env production` |
| 14 | **Turnstile**: make a widget for the site's hostname; the site key goes into the signup page, the secret here | Cloudflare dashboard, Turnstile, then `npx wrangler secret put TURNSTILE_SECRET --env production` |
| 15 | **Stripe products**: the account, the Managed Payments application, one product with a yearly price for each paid plan; put the two price ids in `PLANS`; configure the Customer Portal | Stripe dashboard |
| 16 | **Stripe key**: a restricted key that can create Checkout Sessions and Customer Portal sessions | `npx wrangler secret put STRIPE_SECRET_KEY --env production` |
| 17 | **Stripe webhook endpoint** `https://publish.oceanmetrics.io/v1/billing/webhook` with the events `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`; its signing secret goes here | Stripe dashboard, then `npx wrangler secret put STRIPE_WEBHOOK_SECRET --env production` |
| 18 | The production address key, another than staging's; keep a copy | `openssl rand -base64 32 \| npx wrangler secret put PUBLISH_KEY --env production` |
| 19 | Harvester (optional): a key for the polling job, and a fine-grained GitHub token that can only dispatch to `HARVEST_REPO` | `npx wrangler secret put HARVEST_KEY --env production` and `npx wrangler secret put GITHUB_DISPATCH_TOKEN --env production` |
| 20 | Uncomment `[env.production]` in `wrangler.toml`, fill the placeholders, keep `SIGNUP = "invite"` and `BILLING = "off"` for the first deploy | `wrangler.toml`, then `npm test` (it fails if staging and production share anything) |
| 21 | **DNS**: `publish.oceanmetrics.io`. The zone must be on this Cloudflare account; the deploy then makes the record and the certificate (`custom_domain = true`) | `npm run generate && npx wrangler deploy --env production` |
| 22 | Check as in step 7, with `deploy_env` `production` | `curl https://publish.oceanmetrics.io/v1/health` |
| 23 | Mint the curator's account (token shown once) | `scripts/mint.sh token <user> --env production --curator --plan internal` |
| 24 | When the pages exist (signup with Turnstile and the terms, `/publish/upgrade/`): set `SIGNUP = "open"`, then `BILLING = "stripe"`, and deploy again | `wrangler.toml`, then step 21's command |

## If something is wrong

- `503 misconfigured`: the answer names the reason. Staging must never be bound to the production bucket, and the
  names in `[vars]` must equal the bindings.
- `503 not_configured`: the deploy had no `--env`, or `PUBLISH_KEY` is not set (signup only).
- To undo a deploy: `npx wrangler rollback --env <env>`. Nothing the Worker stored is removed by a rollback.
