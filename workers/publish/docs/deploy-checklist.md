# Deploy checklist: om-sdm-publish

For the owner. Every step below changes something on an account (Cloudflare, Resend, Stripe, GitHub), so **every
step is owner-only**: the owner does it, from the machine that holds the wrangler login. Nothing here has been done,
and the assistant runs none of it. No id, key or secret belongs in this file or anywhere in the repo, except the two
KV namespace ids (not secrets) that go into `wrangler.toml`.

**Staging goes up first** (decision D16, 2026-12-03): from the owner's Mac mini, on a `workers.dev` address, with test
buckets of its own. Production follows when staging has passed.

## Staging

Signup by invitation, billing off, no mail sent: `SIGNUP=invite`, `BILLING=off`, `PROVIDER=log`, as the staging
block of `wrangler.toml` already says. It needs the account to be on **Workers Paid** (a real file needs more than the
Free plan's CPU time) and nothing else: no Resend, Turnstile, Stripe or GitHub.

### The secrets staging needs

| Secret | Needed | What it is for |
|---|---|---|
| `PUBLISH_KEY` | yes, the only one | The key the address of a sign-up is encrypted and indexed with, and the IP of a rate limit is hashed with. Without it `POST /v1/signup` answers 503; a minted token works either way. Random, made by the script, never printed. Staging's addresses are test addresses, so no copy of it need be kept |
| `HARVEST_KEY` | only to try `GET /v1/harvest/pending` | The bearer key of that one route. Skip it otherwise |

Not set on staging: `RESEND_KEY` (the mail is a log line), `TURNSTILE_SECRET` (the check is skipped),
`STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (billing is off), `GITHUB_DISPATCH_TOKEN`.

### The values filled into `wrangler.toml`

Three, each marked `FILL IN` in the staging block. None is a secret; `scripts/staging-up.sh fill` writes them.

| Value | When | From |
|---|---|---|
| `id` of `[[env.staging.kv_namespaces]]` | before the first deploy | printed by `kv namespace create` |
| `OM_STORAGE` | before the first deploy | the public bucket's `https://pub-....r2.dev` URL, printed by `dev-url enable` |
| `API_BASE` | **after** the first deploy | the `https://om-sdm-publish-staging.<subdomain>.workers.dev` URL the deploy prints |

### 1. Bring it up

From `workers/publish/`. The script prints each command before it runs it, runs nothing without `--really`, and
refuses to go on when a name it would touch has no `staging` in it.

```bash
npm install --prefix ../..                 # once, at the repo root
npx wrangler login                         # once; then: npx wrangler whoami
scripts/staging-up.sh                      # the whole plan, printed; nothing is run

scripts/staging-up.sh create --really      # two buckets, the public one's r2.dev url, the KV namespace
scripts/staging-up.sh fill --kv <id printed above> --storage <https://pub-....r2.dev printed above>
scripts/staging-up.sh deploy --really      # wrangler deploy --env staging, then PUBLISH_KEY
scripts/staging-up.sh fill --api <https://om-sdm-publish-staging.<subdomain>.workers.dev printed above>
scripts/staging-up.sh deploy --really      # once more: the links the Worker writes now carry its address
scripts/staging-up.sh check                # /v1/health: staging, config_ok, bound, keyed, signup invite, billing off
```

What those run, for doing it by hand:

```bash
npx wrangler r2 bucket create om-sdm-publish-staging
npx wrangler r2 bucket create om-sdm-publish-staging-uploads     # private: never given a public url
npx wrangler r2 bucket dev-url enable om-sdm-publish-staging     # prints the r2.dev url -> OM_STORAGE
npx wrangler kv namespace create om-sdm-publish-staging          # prints the id -> wrangler.toml
npm run generate && npx wrangler deploy --env staging            # prints the workers.dev url -> API_BASE
openssl rand -hex 32 | npx wrangler secret put PUBLISH_KEY --env staging
npm run generate && npx wrangler deploy --env staging            # after API_BASE is filled in
```

Optional: `openssl rand -hex 32 | npx wrangler secret put HARVEST_KEY --env staging`, and, to open a staged
collection in the Atlas from a browser, `npx wrangler r2 bucket cors set om-sdm-publish-staging --file
scripts/r2-cors.json`.

### 2. A test account, and the end-to-end scripts against staging

The scripts of [`local-e2e.md`](local-e2e.md) run against any address: `E2E_API` and `E2E_STORAGE` point them at
staging. They need R with `stacsdm4r`, and a checkout of `stacsdm4py` (see that file).

```bash
export E2E=/path/to/a/scratch/folder/e2e-staging        # outside the repository
umask 077 && mkdir -p "$E2E"
# an account on the free plan, straight into staging's KV. the token is printed once: to a file, not to the screen
scripts/mint.sh token e2e-lab --name "Example Marine Institute" --env staging > "$E2E/mint.out" 2>&1
grep -o 'omp_[A-Za-z0-9_-]\{43\}' "$E2E/mint.out" | head -1 > "$E2E/token"
export STACSDM_TOKEN="$(cat "$E2E/token")"
eval "$(scripts/staging-up.sh env)"                     # E2E_API and E2E_STORAGE, read from wrangler.toml
sleep 60                                                # KV takes up to a minute to show a new key everywhere

HERE=$PWD/scripts/local-e2e
Rscript "$HERE/r-e2e.R"
(cd /path/to/stacsdm4py && uv run --no-sync python "$HERE/py-e2e.py")
Rscript "$HERE/r-negative.R"
(cd /path/to/stacsdm4py && uv run --no-sync python "$HERE/py-negative.py")
(cd /path/to/stacsdm4py && uv run --no-sync python "$HERE/py-extra.py")     # replaces the token in $E2E/token
```

Sign-up by invitation, with the mail in the log (this is the path that uses `PUBLISH_KEY`):

```bash
scripts/mint.sh invite --env staging --note "staging check"     # the code, shown once
npx wrangler tail --env staging                                 # a second terminal: the mail is a line of this log
curl -s "$E2E_API/signup" -H 'content-type: application/json' \
  -d '{"email":"someone@example.org","name":"Example Marine Institute","accept_terms":true,"invite":"<the code>"}'
# open the /v1/confirm?c=... link of the log line once: it shows the token, once
```

### 3. Take it down

```bash
scripts/staging-down.sh                    # the plan, printed; nothing is run
scripts/staging-down.sh --really           # asks for the Worker's name, then deletes
scripts/staging-up.sh fill --reset         # wrangler.toml back to its three placeholders
rm -rf "$E2E"
```

By hand: `npx wrangler delete --env staging`, `npx wrangler kv namespace delete --namespace-id <id>`,
`npx wrangler r2 bucket dev-url disable om-sdm-publish-staging`, then `npx wrangler r2 bucket delete <bucket>` for
each of the two.

**R2 deletes only an empty bucket**, and wrangler has no command to empty one. For a bucket that still holds objects
the script adds a rule that expires them after one day (`r2 bucket lifecycle add <bucket> staging-teardown
--expire-days 1 --force`); run `scripts/staging-down.sh --really` once more a day or two later, before
`fill --reset`. Or empty the bucket in the Cloudflare dashboard and run it again at once.

The Analytics Engine dataset `om_sdm_publish_staging` needs no step either way: Cloudflare makes it at the first
write, and its points expire by themselves.

## Production

Two names are placeholders until the owner confirms them, each marked `CONFIRM: owner picks the name`: the community
bucket `om-sdm-community` and its public address `https://sdm.oceanmetrics.io`. The steps use the placeholders.

| # | Owner-only step | Command or place |
|---|---|---|
| 1 | Read `docs/terms.md` and `docs/privacy.md`, settle every `[OWNER]` line, publish them at the terms and privacy URLs | the site |
| 2 | **Confirm the two names.** The bucket: `COMMUNITY_BUCKET` in `src/config.ts` and, twice, the production block of `wrangler.toml`. The address: `OM_STORAGE` in that block | `src/config.ts`, `wrangler.toml`, then `npm test` (it fails when they differ) |
| 3 | Create the **community bucket**: community content only, never the Atlas public bucket (README "Production storage") | `npx wrangler r2 bucket create om-sdm-community` |
| 4 | Give it its **public address** (a custom domain on the `oceanmetrics.io` zone) | `npx wrangler r2 bucket domain add om-sdm-community --domain sdm.oceanmetrics.io --zone-id <zone id>` |
| 5 | Give it its **CORS rule**: any origin may `GET` and `HEAD` with a `Range` header (the Atlas reads files by range from the browser) | `npx wrangler r2 bucket cors set om-sdm-community --file scripts/r2-cors.json` |
| 6 | Create the production **uploads bucket** (private, no public URL ever) | `npx wrangler r2 bucket create om-sdm-publish-uploads` |
| 7 | Create the production **KV namespace**; put its id in place of `REPLACE_WITH_PRODUCTION_KV_NAMESPACE_ID` | `npx wrangler kv namespace create om-sdm-publish` |
| 8 | **Resend**: add and verify the sending domain of the `FROM` address (the DNS records Resend shows), make an API key that can only send | Resend dashboard, then `npx wrangler secret put RESEND_KEY --env production` |
| 9 | **Turnstile**: make a widget for the site's hostname; the site key goes into the signup page, the secret here | Cloudflare dashboard, Turnstile, then `npx wrangler secret put TURNSTILE_SECRET --env production` |
| 10 | The production address key, another than staging's. **Keep a copy with the other secrets**: losing it loses the stored addresses | `openssl rand -hex 32 \| npx wrangler secret put PUBLISH_KEY --env production` (to keep a copy, make the key in the password manager instead and paste it at wrangler's prompt) |
| 11 | Uncomment `[env.production]` in `wrangler.toml` and fill the placeholders. It says `SIGNUP = "open"` (tokens are self-service by confirmed email) and `BILLING = "off"` | `wrangler.toml`, then `npm test` (it fails if staging and production share anything) |
| 12 | **DNS**: `publish.oceanmetrics.io`. The zone must be on this Cloudflare account; the deploy then makes the record and the certificate (`custom_domain = true`) | `npm run generate && npx wrangler deploy --env production` |
| 13 | Check: `deploy_env` `production`, `config_ok` and `signup_ok` `true`, `provider` `resend`, `turnstile` `on` | `curl https://publish.oceanmetrics.io/v1/health` |
| 14 | Mint the curator's account (token shown once) | `scripts/mint.sh token <user> --env production --curator --plan internal` |
| 15 | After the **first approval** has made `https://sdm.oceanmetrics.io/catalog.json`: add one `child` link to it in the Atlas root catalog, in the Atlas pipeline (README "Production storage") | the Atlas pipeline |
| 16 | Harvester (optional): a key for the polling job, and a fine-grained GitHub token that can only dispatch to `HARVEST_REPO` | `npx wrangler secret put HARVEST_KEY --env production` and `npx wrangler secret put GITHUB_DISPATCH_TOKEN --env production` |

Until steps 8 and 9 are done production answers 503 `not_configured` to `POST /v1/signup` and serves everything
else: it never prints a confirmation link to a log and never takes an open signup without the anti-robot check.

### Billing: Stripe Checkout, prepaid yearly plans

Decided (D10, D11): Stripe Checkout, plans paid a year ahead, Managed Payments if Stripe grants it.

| # | Owner-only step | Command or place |
|---|---|---|
| 17 | **Stripe account**, and the application for **Managed Payments** (Stripe as merchant of record). If Stripe grants it keep `STRIPE_MANAGED_PAYMENTS = "true"`; if not, set `"false"` | Stripe dashboard, `wrangler.toml` |
| 18 | **Four products, one yearly price each**: starter $5, small $30, large $100, xlarge $500. Put the four price ids in `PLANS` in place of the `price_REPLACE_..._YEARLY` placeholders (a placeholder is not sold). No product for `institution`: it is by invoice | Stripe dashboard, `wrangler.toml` |
| 19 | Configure the **Customer Portal** (cancel, change plan, update the card) | Stripe dashboard |
| 20 | **Stripe key**: a restricted key that can create Checkout Sessions and Customer Portal sessions | `npx wrangler secret put STRIPE_SECRET_KEY --env production` |
| 21 | **Stripe webhook endpoint** `https://publish.oceanmetrics.io/v1/billing/webhook` with the events `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`; its signing secret goes here | Stripe dashboard, then `npx wrangler secret put STRIPE_WEBHOOK_SECRET --env production` |
| 22 | When `/publish/upgrade/` exists: set `BILLING = "stripe"` and deploy; `GET /v1/plans` then shows the four plans `for_sale` | `wrangler.toml`, then step 12's command |
| 23 | An **institution**: agree its room and its invoice by mail, then give its account that room by hand | `scripts/mint.sh token <user> --env production --plan institution --quota <bytes>` |

## If something is wrong

- `503 misconfigured`: the answer names every reason. Staging is never bound to the community bucket or to the Atlas
  public bucket, a staging bucket has `staging` in its name, `OM_STORAGE` is never an address of the Atlas public
  bucket, and the names in `[vars]` equal the bindings.
- `503 not_configured` from every route: the deploy had no `--env`. From `POST /v1/signup` only: the answer's
  `problems` say what is missing (`PUBLISH_KEY`; in production also Resend and Turnstile).
- To undo a deploy: `npx wrangler rollback --env <env>`. Nothing the Worker stored is removed by a rollback.
