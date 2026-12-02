# om-sdm-publish Worker

The hosted door of the Ocean Metrics catalog of species distribution models: R, Python and Wallace users push a STAC
Item (with the [`stac-sdm`](https://github.com/oceanmetrics/stac-sdm) extension) and its cloud-optimized files, the
Worker validates them, stores them under the public bucket and answers with their public URLs. Free up to 10 MiB,
paid plans beyond.

**Status (2026-12-02): built and tested locally; nothing is deployed.** No Cloudflare, Stripe, Resend, Turnstile or
GitHub account has been called. The steps that need one are in the [runbook](#runbook).

**`om-sdm-publish` is not [`scripts/om-publish.sh`](../../scripts/om-publish/)**: that script is the maintainers' own
uploader of the public bucket (a shell script, run by hand with the maintainers' keys, any prefix), while this Worker
is the public API through which anyone with a token publishes species distribution models under `atlas/community/`.

## Routes

Base: `https://publish.oceanmetrics.io` (staging: the Worker's `workers.dev` URL). Every answer is JSON and carries
CORS headers for any origin (the API takes a bearer token, never a cookie). An error is
`{ "error": "<code>", "message": "...", ... }`.

| Route | Auth | Body | Answer |
|---|---|---|---|
| `GET /v1/me` | token | | **200** `{user, name, tier, quota_bytes, used_bytes, items, max_item_bytes, unlimited, curator, plan_status, current_period_end, upgrade_url}`. An unlimited plan reports `quota_bytes: 9007199254740991` and `unlimited: true` |
| `PUT /v1/collections/<user>/<collection>/items/<item>` | token (owner) | `multipart/form-data`: part `item` first (the Item), an optional part `collection` (descriptive fields of the collection), then one part `asset:<asset key>` per file (one part for assets that share an `href`) | **200** `{item_id, review_status: "draft", bytes, used_bytes, quota_bytes, links: {item, collection, atlas, assets: {<key>: url}}}`. 401 `missing_token`/`invalid_token`; 403 `not_owner`/`token_disabled`; 402 `quota_exceeded` (+ `quota_bytes`, `used_bytes`, `bytes`, `tier`, `upgrade_url`); 413 `too_large` (+ `max_item_bytes`); 422 `invalid_item` (+ `errors[]`, `details[]`); 400 `bad_request`/`bad_path`; 409 `publish_in_progress` (+ `Retry-After`) while another publish or delete of the account runs; 429 `rate_limited` |
| `DELETE /v1/collections/<user>/<collection>/items/<item>` | token (owner) | | **200** `{deleted, released_bytes, used_bytes, quota_bytes}`; 404 `not_found`; 409 `publish_in_progress`. Always allowed, also over quota |
| `POST /v1/review/<user>/<collection>/<item>` | token (owner) | `{note?}` | **202** `{status: "submitted", item_id, submitted, review_url}`; 404 `not_found` |
| `GET /v1/review[?status=submitted\|approved\|rejected\|all]` | token (curator) | | **200** `{status, count, entries[]}`; 403 `not_curator` |
| `POST /v1/review/<user>/<collection>/<item>/approve` | token (curator) | `{note?}` | **200** `{status: "approved", item_id, reviewed_id, links}`: the Item and its files are copied to the reviewed collection; 404 `not_in_queue`; 409 `not_submitted` |
| `POST /v1/review/<user>/<collection>/<item>/reject` | token (curator) | `{reason?}` | **200** `{status: "rejected", item_id}`; rejecting an approved item removes its reviewed copy (the takedown) |
| `POST /v1/harvest/<node>` | none | none | **202** `{node, status: "queued", at, dispatched}`; 404 `unknown_node`; 429; 503 `registry_unavailable` |
| `GET /v1/harvest/pending` | `HARVEST_KEY` | | **200** `{count, pings: [{node, at, count}]}` and clears them |
| `POST /v1/signup` | none | `{email, name, turnstile_token, accept_terms: true, user?, invite?}` | **202** `{ok, status: "pending", expires_in}`, the same for a new and a known address; the confirmation mail is sent. 400 `bad_email`/`bad_name`/`terms_required`/`bad_user`; 403 `turnstile_failed`/`invite_required`/`signup_closed`; 409 `user_taken`; 429; 502 `send_failed`; 503 `not_configured` |
| `GET /v1/confirm?c=<code>` | the code | | **200** `{ok, user, name, token, tier, quota_bytes, api, recovered}`: the token, **once**. With `Accept: text/html` a page with one button, which POSTs the code and shows the token once (a mail scanner that opens the link spends nothing). 404 `invalid_or_expired`; 400 `bad_code` |
| `POST /v1/token/rotate` | token | | **200** `{ok, user, token}`: a new token once; the old one stops working |
| `GET /v1/plans` | none | | **200** `{billing, upgrade_url, plans: [{plan, quota_bytes, unlimited, for_sale}]}` |
| `POST /v1/billing/checkout` | token | `{plan}` | **200** `{url}` (a Stripe Checkout Session, yearly subscription). 409 `billing_off` (+ `upgrade_url`) while `BILLING=off`; 400 `bad_plan`; 502 `stripe_error` |
| `POST /v1/billing/portal` | token | | **200** `{url}` (the Stripe Customer Portal); 409 `no_subscription` |
| `POST /v1/billing/webhook` | `Stripe-Signature` | Stripe's event | **200** `{ok, action, ...}`; 400 `bad_signature` |
| `GET /v1/admin/over-quota` | token (curator) | | **200** the daily report: accounts over their quota for more than 90 days |
| `GET /v1/health` | none | | **200** `{ok, service, version, signup, billing, provider, turnstile, keyed, bound, plans_ok, deploy_env, config_ok, config_problems, spec, schemas, identifiers}` |
| `OPTIONS *` | | | 204 with CORS |

Other methods are 405 `method_not_allowed`, other paths 404 `not_found`. A Worker deployed without its bindings
answers 503 `not_configured`; one whose config does not keep staging and production apart answers 503
`misconfigured` to everything but the health route ([Environments](#environments)).

### Names

- `<user>` and `<collection>`: `a-z 0-9 _ . -`, at most 64, starting and ending with a letter or digit, no `..`, no `--`.
- `<item>`: the client's own id, `A-Z a-z 0-9 _ . -`, at most 160, no `..`. The Item's `id` must equal it (422 otherwise);
  `collection`, when present, must equal the path's.
- None of the three may be `v<digits>` alone (`v2`, `v20261101`): the storage Worker keeps data files under such a
  folder in the edge cache for a year, so they could not be replaced or taken down. `v2-gam` or `cod-v2` is fine.
- Asset keys: `A-Z a-z 0-9 _ . : -`, at most 64. At most 50 assets an item.

### What a PUT does

1. Authenticates, takes the account's lease (one publish or delete at a time per account, see
   [Plans and quota](#plans-and-quota)), reads the plan and counts what the account stores (a listing of the bucket;
   the truth).
2. Refuses from `Content-Length`, before reading the body, a request that cannot fit the per-item ceiling (413) or the
   quota (402), counting the bytes this item already holds as released.
3. Reads the `item` part and validates it (below). Nothing has been written yet.
4. Streams each `asset:<key>` part to the private uploads bucket, hashing it (SHA-256) as it goes and checking: the asset's
   `type` is on the allow-list, the file starts (and for Parquet ends) with that type's magic bytes, and any
   `file:size` / `file:checksum` the Item declares match. The running total is checked against the ceiling and the
   quota after every chunk.
5. Only when every part has passed: copies the files to their public keys, deletes the files the item no longer names,
   writes the Item, merges it into `collection.json`.

**Assets that share an `href` are one file.** A table that holds a mean and its uncertainty is two (or more) assets
with the same `href`, told apart by `sdm:value_column`. The client sends **one** part for it, named `asset:<key>` for
the first of those keys in document order (the Worker takes it under any one of them). The file is stored once and
its bytes are counted once; every asset that shared the `href` gets the stored URL, `file:size` and `file:checksum`,
and `links.assets` lists every key, the sharing ones with the same URL. A second part for another of those keys is
read, not kept, and accepted only when it is byte for byte the same file (422 `invalid_item` at `/assets/<key>`
otherwise). Sharing assets must be of one media type. A delete, a re-publish and an approval treat the file as the
one object it is.

A publish is all or nothing for validation errors: a refused request leaves the bucket as it was. In the stored Item
each uploaded asset has its `href` rewritten to the public URL and `file:size` and `file:checksum` (a `sha2-256`
multihash, `1220` + hex) set; `self`, `collection` and `parent` links are set; a link that pointed at an asset's file
follows it. An asset whose `href` is the public URL the Worker gave it earlier is kept without sending the file again
(a metadata-only re-publish). An asset with another `https://` href stays where it is and costs nothing.

### Media types

| Kind | `type` (parameters allowed) | Extensions | Checked |
|---|---|---|---|
| COG | `image/tiff` | `.tif` `.tiff` | TIFF or BigTIFF magic, either byte order (the COG layout itself is not checked) |
| Parquet, GeoParquet | `application/vnd.apache.parquet` | `.parquet` | `PAR1` at both ends |
| PMTiles | `application/vnd.pmtiles` | `.pmtiles` | `PMTiles` |
| PNG | `image/png` | `.png` | the PNG signature |
| PDF | `application/pdf` | `.pdf` | `%PDF-` |
| SVG | `image/svg+xml` | `.svg` | UTF-8, an `<svg`, no script, event handler, `javascript:`, `foreignObject`, `iframe`/`embed`/`object` |
| JSON | `application/json`, `application/geo+json` | `.json` `.geojson` | parses; a `sdm:diagnostic: bundle` asset is validated against the diagnostics schema |
| CSV | `text/csv` | `.csv` | UTF-8, no NUL |

Text kinds (SVG, JSON, CSV) are read whole and limited to 8 MiB each. Anything else (`.rds`, `text/html`,
`application/octet-stream`, ...) is not hosted: 422. Keep such a file elsewhere and name it with an `https://` href.

### Validation

The Worker validates with the spec's own JSON Schemas, vendored in [`spec/`](spec/) from a `stac-sdm` checkout by
`npm run sync-spec` (`spec/SOURCE.json` records the commit and a hash of every file). Both published versions and all
identifiers are accepted:

- `https://oceanmetrics.io/stac-sdm/v1.1.0/schema.json`
- `https://marinesensitivity.github.io/stac-sdm/v1.0.0/schema.json`

An Item is validated against the schema of each identifier it names. The schemas are compiled at build time
(`scripts/build-validators.mjs`: [ajv](https://ajv.js.org/) standalone code, the same options as the spec's own
checker, bundled into `src/generated/`), because a Worker may not generate code at run time. **A test asserts every
verdict of the vendored conformance manifest** (`test/conformance.test.ts`: each valid fixture passes, each invalid
one fails at the JSON Pointer the manifest names), in the Workers runtime. `npm test` warns when the sibling `stac-sdm`
checkout has moved on; `npm run spec-check` fails on it.

Beyond the extension the Worker checks the STAC structure its own catalog relies on (type, version, id, geometry and
bbox, datetime, links, assets). It does **not** run the full STAC core schema: that is the client's to do.

A 422 lists every problem: `errors[]` holds one line each, `"<JSON Pointer>: <message>"`, and `details[]` the same as
`{pointer, message, keyword}`. Its `message` is a headline only (`the Item is not valid: 2 problems, listed in
errors`): the R and Python clients print it above the list, so it repeats none of it. A value outside a closed
vocabulary is answered with the values the schema allows (`must be one of: se, sd, cv, ...`), as the clients' own
validation does.

### Review state

The review state is not part of `stac-sdm` and not of any client. The Worker writes it under its own `om:` prefix:

| Field | On | Values |
|---|---|---|
| `om:review_status` | Item `properties` | `draft` (every publish), `submitted`, `approved`, `rejected` |
| `om:publisher` | Item `properties`, Collection | the account's `<user>` |
| `om:item_count` | Collection | the number of `item` links |

A client's own value for these is overwritten. A re-publish puts a submitted item back to `draft` and out of the queue.

## Key layout

```text
atlas/community/<user>/<collection>/collection.json              unlisted: opened with the Atlas link ?collection=<url>
atlas/community/<user>/<collection>/items/<item>.json
atlas/community/<user>/<collection>/items/<item>/<asset file>
atlas/community_reviewed/collection.json                         public: a child of atlas/catalog.json once it holds an item
atlas/community_reviewed/items/<user>--<collection>--<item>.json
atlas/community_reviewed/items/<user>--<collection>--<item>/<asset file>
```

The private uploads bucket (binding `UPLOADS`, never given a public URL) holds what is not published:

```text
_staging/publish/<upload id>/<n>      an upload in flight; removed at the end of the request, swept daily
_leases/publish/<user>                the account's lease while one of its publishes or deletes runs
```

No byte reaches the public bucket before its request has passed every check.

"Unlisted" means: public to whoever has the URL, linked from no catalog. Approval copies the Item and its files into
the reviewed collection (the copy has a `canonical` link to the original and is charged to nobody); the owner deleting
the original does not remove the reviewed copy, a curator's reject does.

KV (binding `PUBLISH`): `token:<sha256(token)>`, `user:<user>`, `email:<hmac(address)>`, `pending:<sha256(code)>`,
`invite:<sha256(code)>`, `plan:<user>`, `cust:<stripe customer>`, `evt:<stripe event>`, `usage:<user>`,
`review:<user>/<collection>/<item>`, `ping:<node>`, `nodes`, `over:<user>`, `report:over_quota`, `rl:...`. No token, no
confirmation code and no invite code is stored, only its SHA-256. An address is stored once, AES-GCM encrypted with a
key derived from the `PUBLISH_KEY` secret, and indexed by an HMAC. **Losing `PUBLISH_KEY` loses the addresses**: the
tokens keep working, recovery by mail does not.

## Plans and quota

| Plan | Room | How |
|---|---|---|
| `free` | 10 MiB | every account |
| `small` | 1 GiB | a yearly subscription, or granted |
| `large` | 10 GiB | a yearly subscription, or granted |
| `internal` | unlimited | granted by hand only (`scripts/mint.sh ... --plan internal`) |

The `PLANS` var (JSON) overrides or adds plans: `{"<plan>": {"quota_bytes": <n>|null, "max_item_bytes"?: <n>,
"price"?: "<Stripe price id>"}}`. Precedence for an account: its own `quota_bytes` (set by hand), then a plan granted
by hand, then an active subscription (`active`, `trialing`, `past_due`), then `free`.

What counts: the Items and their files under `atlas/community/<user>/*/items/` (the `collection.json` the Worker keeps
is free). `bytes` in a PUT answer is the item's stored size, **Item JSON included**. A re-publish of the same item
releases the bytes it replaces first, so it is idempotent. `max_item_bytes` in `GET /v1/me` is the smaller of the
per-item ceiling and the quota: an item larger than the room left is refused with 402 `quota_exceeded`, and 413
`too_large` is kept for an item over the per-item ceiling itself.

The stored Item is **larger than the Item a client sends**: every stored asset gets its absolute URL, `file:size` and
`file:checksum`, and the Item gets its links and review fields. In the local end-to-end run that was 0.7 to 1.3 kB an
item. A client that adds up its files and the Item it sends therefore estimates low by that much; the number that
counts is `bytes` in the answer.

**When a plan ends** (subscription deleted, or `unpaid`) the account is back on `free`: an upload is refused with 402
while it stores more than the free quota. Deletes still work. **Nothing is deleted automatically.** The daily run
(cron) only counts, and writes a report of the accounts that have been over their quota for more than 90 days
(`GET /v1/admin/over-quota`), for a person to act on.

### How exact the quota is

Publishes and deletes of one account run **one at a time**. The request takes a lease, an object in the uploads
bucket made with a conditional put (`If-None-Match: *`; R2 is strongly consistent, so exactly one request gets it;
KV could not hold a lock). A second request meanwhile is refused with 409 `publish_in_progress` and `Retry-After: 2`:
a client sends an account's items one after another. So the count taken at the start of a request is still true when
it writes, requests that race cannot pass the quota, and they cannot lose each other's link in `collection.json`.

What is left, exactly:

- **A lease is taken over after 10 minutes**, for a request that died holding it (until then the account's publishes
  answer 409). If the first request is in fact still running after 10 minutes (a very slow upload), a second can run
  beside it, and the two can pass the quota by at most the bytes of one item: the smaller of the room that was left
  and `max_item_bytes`, so **never more than 90 MiB, once per such event**.
- A review status change rewrites the stored Item without a quota check: **at most 4 bytes** an item.
- The reviewed copy of an approved item is charged to nobody.

Without the lease the bound would be `(k - 1) × min(room, max_item_bytes)` for `k` requests at once. The conditional
put is tested in the local runtime (`test/isolation.test.ts`), not against a real bucket.

## Environments

Staging and production share nothing: each has a public bucket, a private uploads bucket, a KV namespace and an
Analytics Engine dataset of its own (`wrangler.toml`). None of staging's exists yet; each is a placeholder marked
`TO BE CREATED BY THE OWNER`.

A Worker cannot ask a binding which bucket it is, so the config says it twice: the bindings, and the vars
`DEPLOY_ENV`, `BUCKET_NAME`, `UPLOADS_NAME` and `PRODUCTION_BUCKET`. Before it reads or writes anything the Worker
checks the vars (`src/config.ts`) and answers 503 `misconfigured`, naming the reason, when: `DEPLOY_ENV` is not
`staging` or `production`; a name is missing; `BUCKET` and `UPLOADS` are one bucket; `UPLOADS` is the production
bucket; **staging is bound to the production bucket**; or production is bound to another. The daily run does nothing
in that state. `test/isolation.test.ts` reads `wrangler.toml` (the commented production block included) and fails
when a var differs from its binding or when the two environments share a bucket, a KV id or a dataset.

## Upload size

**The practical ceiling is 90 MiB an item** (`MAX_ITEM_BYTES`, the whole request: Item JSON and every file).

How it was determined:

- Cloudflare refuses a request body over 100 MB on Free and Pro zones (200 MB Business, 500 MB Enterprise) before the
  Worker runs. 90 MiB leaves room for the form's own framing. This is from Cloudflare's documentation; **it has not
  been measured against a deployed Worker**.
- Memory does not set the limit: a part is streamed to R2 in 8 MiB pieces (R2 multipart upload for a file over 8 MiB)
  and hashed as it passes, so an upload holds two pieces at most, whatever its size. The 128 MB isolate is shared, so
  several large uploads at once are the thing to watch.
- CPU: every byte is hashed once and read once more when the staged file is moved to its public key. That needs the
  **Workers Paid** plan (30 s CPU by default); the Free plan's 10 ms would not pass a real file.
- Locally the multi-piece path is exercised by a 10 MiB upload in the Workers runtime (`test/e2e.test.ts`). The local
  runtime enforces neither the body limit nor the CPU limit.

A larger file belongs with its owner: host it anywhere and publish the Item with its `https://` href (it costs no
quota). Direct-to-R2 uploads with presigned URLs would lift the ceiling and are not built.

## Accounts

`POST /v1/signup` then the link in the mail (`GET /v1/confirm?c=...`) gives a token, `omp_` and 43 characters, once.
One active account per address: signing up again with the same address answers the same 202 and its link issues a
**new** token for the **same** account (the recovery path; the old token stops working). `POST /v1/token/rotate` does
the same for whoever holds the token.

`SIGNUP`: `open`, `invite` (default: a new address needs an `invite` code minted with `scripts/mint.sh invite`) or
`off`. Rate limits (KV counters, approximate): 5 signups per IP in ten minutes, 3 mails per address an hour, 5
rotations an hour, 30 bad tokens per IP in ten minutes, 120 publishes or deletes per account a minute.

With `PROVIDER=log` (staging) no mail leaves the Worker: the mail is printed to the Worker's log with the address
redacted. **That log line holds the confirmation link**, so `log` is for staging only.

## Billing

`BILLING=off` (default): no Stripe call is made, the three billing routes answer 409 `billing_off`, and the
`upgrade_url` of a 402 is `CONTACT_URL`. `BILLING=stripe`:

- `POST /v1/billing/checkout {plan}` creates a Checkout Session: `mode=subscription`, the plan's yearly price id from
  `PLANS`, `client_reference_id` the user, success and cancel URLs from vars; `STRIPE_MANAGED_PAYMENTS=true` adds
  `managed_payments[enabled]=true` (it needs `STRIPE_API_VERSION` `2025-03-31.basil` or later).
- `POST /v1/billing/webhook` verifies `Stripe-Signature` (HMAC-SHA256 over `<t>.<raw body>`, five-minute tolerance,
  constant-time compare), is idempotent on the event id, ignores an event older than the one last applied, and handles
  `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` and
  `invoice.payment_failed`, keeping `plan:<user>` as `{plan, quota_bytes, status, current_period_end, customer, ...}`.

The secrets are read from the environment only. Stripe is a mocked `fetch` in the tests; **no call to Stripe has been
made**, so the request and event shapes follow the documentation and are unverified against a live account.

## Harvest ping

`POST /v1/harvest/<node>` asks the community harvester to read a registered node now. The node must be in the registry
(`NODES_URL`, a JSON list of `{id, ...}`, cached ten minutes). The ping is kept in KV (`ping:<node>`) until the
harvester collects it with `GET /v1/harvest/pending` (bearer `HARVEST_KEY`). With `GITHUB_DISPATCH_TOKEN` and
`HARVEST_REPO` set, the Worker also sends a `repository_dispatch` (`event_type: harvest`, `client_payload.node`), at
most one per node in five minutes.

## Logs and metrics

One Analytics Engine point per action (dataset `om_sdm_publish`): index and blob 1 the action, then outcome, user,
collection, item, plan; doubles the HTTP status and the bytes. **No address, token, code or IP is logged or metered**
(the tests assert it): an unexpected error logs its name only, and rate-limit keys hold an HMAC of the IP.

## Develop

```bash
npm install                 # at the repo root (workspaces)
npm test -w workers/publish        # the secrets check, the spec check, then vitest in the Workers runtime
npm run typecheck -w workers/publish
npm run build -w workers/publish   # wrangler's dry-run bundle to dist/ (no account is called)
npm run sync-spec -w workers/publish   # re-vendor spec/ from ../../../stac-sdm (or --from <dir>, or $STAC_SDM_DIR)
```

The tests run every handler in workerd over a local R2 bucket and KV namespace; mail, Turnstile, Stripe, GitHub and the
node registry are one fake `fetch`. `test/fixtures/` holds a real 1 kB COG and a real Parquet file, made by
`scripts/make-fixtures.sh` (GDAL, DuckDB). `scripts/no-secrets.mjs` fails the run on any address other than
`info@oceanmetrics.io` and the RFC 2606 examples, and on anything shaped like a real key.

### The whole thing on this machine, with the real clients

[`docs/local-e2e.md`](docs/local-e2e.md) starts the Worker under `wrangler dev --local` (no login, no account), mints
an account into the local KV (`scripts/mint.sh token <user> --local --persist-to <dir>`) and publishes from
`stacsdm4r` and `stacsdm4py` (`scripts/local-e2e/`). For that run only, `--var LOCAL_STORAGE:1` makes the Worker
answer `GET /_storage/<key>` from its public bucket, so the links it returns can be fetched back. The route exists
only with that variable **and** on a request to `127.0.0.1` or `localhost`; `LOCAL_STORAGE` is never set in
`wrangler.toml`, and a deployed Worker is never addressed as `127.0.0.1`.

## Runbook

Nothing below has been done. **[`docs/deploy-checklist.md`](docs/deploy-checklist.md) is the owner's list**: every
account-side step in order, each with its command. What follows is the same in short.

### Staging (owner-only; run from the machine that holds the wrangler login)

These touch the Ocean Metrics Cloudflare account and nothing outside it. The assistant runs none of them without the
owner's word.

1. Create the KV namespace and put its id in `wrangler.toml` (`REPLACE_WITH_STAGING_KV_NAMESPACE_ID`; the id is not a
   secret):

   ```bash
   npx wrangler kv namespace create om-sdm-publish-staging
   ```

2. Create the two staging buckets; give the public one (only) an `r2.dev` URL and set `OM_STORAGE` in
   `wrangler.toml` to that URL:

   ```bash
   npx wrangler r2 bucket create om-sdm-publish-staging
   npx wrangler r2 bucket create om-sdm-publish-staging-uploads
   npx wrangler r2 bucket dev-url enable om-sdm-publish-staging
   ```

3. Set the address key, without printing it, and keep a copy where the other secrets are kept:

   ```bash
   openssl rand -base64 32 | npx wrangler secret put PUBLISH_KEY --env staging
   ```

4. Deploy, then set `API_BASE` to the `workers.dev` URL the deploy prints and deploy again:

   ```bash
   npm run deploy:staging -w workers/publish
   curl https://<the workers.dev url>/v1/health
   ```

5. Mint an invite code (or a token for an internal account) and try a publish from R or Python against staging:

   ```bash
   scripts/mint.sh invite --env staging --note "first pilot"
   scripts/mint.sh token om-staff --env staging --plan internal --curator
   ```

### OWNER DOES

- **Read the terms and the privacy note** ([`docs/terms.md`](docs/terms.md), [`docs/privacy.md`](docs/privacy.md)):
  they are drafts written by the assistant, not legal advice. Publish them at `TERMS_URL` and `PRIVACY_URL` before
  `SIGNUP=open`.
- **Workers Paid** on the account (see "Upload size").
- **Stripe**: the account, the Managed Payments application, two products with a yearly price each; put the price ids
  in `PLANS`; configure the Customer Portal; add the webhook endpoint `https://publish.oceanmetrics.io/v1/billing/webhook`
  with the five events above.
- **Secrets**, each with `npx wrangler secret put <NAME> --env production`: `PUBLISH_KEY`, `RESEND_KEY`,
  `TURNSTILE_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and for the harvester `HARVEST_KEY` and
  `GITHUB_DISPATCH_TOKEN` (a fine-grained token that can only dispatch to `HARVEST_REPO`).
- **Resend**: a verified sending domain for the `FROM` address.
- **Turnstile**: a widget for the signup page; its site key goes in that page, its secret above.
- **Production buckets and KV**: the private uploads bucket `om-sdm-publish-uploads` and the KV namespace, then
  uncomment and fill the `[env.production]` block of `wrangler.toml`.
- **DNS**: the custom domain `publish.oceanmetrics.io` (that block's `routes`).
- **Production storage** (a decision, see below).
- **Pages that do not exist yet**: the signup form (with Turnstile and the terms), `/publish/upgrade/`, and a
  curator's view of the review queue. The API is ready for them.
- Decide who curates (`scripts/mint.sh token <user> --curator`) and when `SIGNUP` becomes `open` and `BILLING` `stripe`.

### Production storage

The repo's rule is that the public bucket has one publisher, `scripts/om-publish.sh`, which writes both stores (R2 and
S3) and never deletes. In production this Worker would be a **second writer**, of R2 only, and it **deletes** (an item
its owner deletes, the files a re-publish no longer names, a takedown), always and only under `atlas/community/`
and `atlas/community_reviewed/` (uploads in flight are in the private uploads bucket). The owner decides between:

- an exception to the rule for those two prefixes in the public R2 bucket (then: nothing reaches S3, so the storage
  host must serve these prefixes from R2; and no mirror job may treat R2 as a copy to be synced from elsewhere), or
- a bucket of its own for community content behind its own public host (`OM_STORAGE` takes any `https://` URL; the
  reviewed collection would then be linked from the root catalog by an absolute URL, which the Worker does not do yet:
  it links `./community_reviewed/collection.json` only when `atlas/catalog.json` is in the same bucket).

Either way the atlas pipeline that publishes `atlas/catalog.json` has to carry the `community_reviewed` child link
itself: the Worker adds the link at each approval, and the pipeline's next upload of the catalog would drop it.

The staging deployment has a bucket of its own.

## Not done, not verified

- Nothing is deployed; the limits of a real Worker (body size, CPU, memory, subrequests) are from documentation.
- Stripe, Resend, Turnstile and GitHub are mocked; Managed Payments in particular is untested.
- The full STAC core schema is not run; a COG's internal layout is not checked beyond its magic bytes.
- The one-file item index of a collection (`items.parquet`) is not written; the collection links its items.
- Rate limits are KV counters, so approximate. The per-account lease rests on R2's conditional put, which is tested
  in the local runtime only.
- An account cannot delete itself through the API yet; write to `info@oceanmetrics.io`.
