# Changelog

All notable changes to the `om-sdm-publish` Worker. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.2.0] - 2026-12-03

Not deployed. The decisions of 2026-12-03 (D10 payment, D11 plans, D12 tokens, D16 staging first, D18 storage) and the
released spec 1.1.0.

### Changed

- **Community content has a bucket of its own** (D18), not the Atlas public bucket. The keys lose their `atlas/`
  prefix: `community/<user>/...`, `community_reviewed/...`, and the bucket's root `catalog.json`, which the first
  approval now creates (the Worker no longer adds a link to the Atlas root catalog, and never writes to that bucket).
  The Atlas finds it by one `child` link to `<public address>/catalog.json`, added by the Atlas pipeline. The
  placeholders `om-sdm-community` and `https://sdm.oceanmetrics.io` are the owner's to confirm.
- The config guard (503 `misconfigured`): staging is refused when bound to the community bucket **or** the Atlas
  public bucket, or to any bucket without `staging` in its name; production's bucket must be the community bucket;
  `OM_STORAGE` must be an `https://` URL and may not be an address of the Atlas public bucket.
- **Plans** (D11), prepaid by the year: `free` 10 MiB $0, `starter` 100 MiB $5, `small` 1 GiB $30, `large` 10 GiB
  $100, `xlarge` 100 GiB $500, `institution` set per account and by invoice, `internal` unlimited and not for sale.
  One item stays at 90 MiB at most on every plan.
- `GET /v1/plans` lists every plan but `internal` with `label`, `usd_per_year`, `price_display` and
  `max_item_bytes`, and `institution` with `quota_bytes: null`, `contact: true` and `contact_url`; the answer adds
  `contact_url`, `currency`, `period` and `max_item_bytes`.
- `POST /v1/billing/checkout` answers 400 `not_for_sale`, with the reason, for `institution` (and the contact
  address), `internal` and `free`, whatever `PLANS` says; a price id that is still a `price_REPLACE_...` placeholder
  is not sold; no Stripe event puts an account on one of the three.
- A `PLANS` entry for a default plan may hold a price id alone (`{"small": {"price": "price_..."}}`).
- The production block of `wrangler.toml` is ready for `SIGNUP = "open"` with Resend and Turnstile (D12), four price
  placeholders and `STRIPE_MANAGED_PAYMENTS = "true"` (D10: Stripe Checkout, prepaid yearly plans, Managed Payments
  if Stripe grants it). Staging stays on `invite` with its mail in the log.
- `spec/` re-vendored from the released `stac-sdm` 1.1.0 (`sdm:areas`, `sdm:reviews`): an Item with both publishes,
  and one with an email address in `reviewer.name` is refused with 422 at
  `/properties/sdm:reviews/<n>/reviewer/name`.
- `scripts/mint.sh`: `--plan institution` needs `--quota <bytes>`.
- `scripts/local-e2e/`: `E2E_API` and `E2E_STORAGE` point the scripts at another address (staging); unset, they
  address the local Worker as before.
- 422 `invalid_item`: `message` is a headline (`the Item is not valid: 2 problems, listed in errors`) and no longer
  repeats the first problem, which both clients printed twice; `errors[]` and `details[]` are unchanged in shape.
- A value outside a closed vocabulary is answered with the allowed values (`must be one of: ...`), and a wrong
  constant with the constant, in place of ajv's `must be equal to one of the allowed values`.

### Removed

- The var `PRODUCTION_BUCKET`: the two production bucket names staging must never touch are constants of
  `src/config.ts` (`COMMUNITY_BUCKET`, `ATLAS_BUCKET`).

### Added

- In production `POST /v1/signup` answers 503 `not_configured` with `problems[]` until `PROVIDER` is `resend` with its
  key and, for open signup, the Turnstile secret is set: a confirmation link is never printed to a production log.
  `GET /v1/health` reports `signup_ok`, `signup_problems`, `api_base` and `storage`.
- `scripts/staging-up.sh` and `scripts/staging-down.sh` (D16, staging first): the owner's commands to bring staging
  up and take it down. They print each command, run nothing without `--really`, refuse a name without `staging` in
  it, and pipe the one random secret straight into `wrangler secret put`. `scripts/r2-cors.json`: the community
  bucket's CORS rule. `docs/deploy-checklist.md` is rewritten around them.
- Tests named for the three rules of self-service tokens: an unconfirmed address gets no token, a confirmation link
  works once, a rotation ends the old token on every route.
- One publish or delete at a time per account (a lease by R2 conditional put): requests that race can no longer pass
  the quota or lose a link in `collection.json`. The second request gets 409 `publish_in_progress` with `Retry-After`.
- A private uploads bucket (binding `UPLOADS`) for uploads in flight and the leases: nothing unchecked is ever in the
  public bucket.
- The vars `DEPLOY_ENV`, `BUCKET_NAME`, `UPLOADS_NAME`: the Worker answers 503 `misconfigured` when its config binds
  staging to a production bucket. `GET /v1/health` reports `deploy_env`, `config_ok` and
  `config_problems`.
- `docs/deploy-checklist.md`: every account-side step, in order, for the owner.
- Assets that share an `href` (a table's mean and its uncertainty, told apart by `sdm:value_column`) are one file:
  sent as one part, stored and counted once, and every sharing asset gets the stored URL, size and checksum. A second
  part for another sharing key is accepted only when byte-identical.
- `docs/local-e2e.md` and `scripts/local-e2e/`: the Worker under `wrangler dev --local` with `stacsdm4r` and
  `stacsdm4py` publishing to it. `scripts/mint.sh --persist-to <dir>` mints into that run's KV, and with the dev-only
  var `LOCAL_STORAGE=1` the Worker serves its public bucket at `/_storage/` to requests on `127.0.0.1` or `localhost`.

### Fixed

- `scripts/mint.sh token <user>` refused every user with "the account exists": `wrangler kv key get` prints
  `Value not found` and exits 0 for a missing key. The check now looks for the account record itself.

## [0.1.0] - 2026-12-02

First version: built and tested locally, not deployed.

### Added

- `PUT` and `DELETE /v1/collections/<user>/<collection>/items/<item>`: a STAC Item with any number of files
  (`asset:<key>` parts: COG, Parquet and GeoParquet, PMTiles, PNG, SVG, PDF, JSON, CSV), streamed to R2. Media types
  are on an allow-list, the magic bytes are checked, `href`, `file:size` and `file:checksum` are set in the stored
  Item, and the per-item ceiling and the account's quota are enforced before anything is written to a public key.
- Validation in the Worker with the vendored `stac-sdm` schemas, versions 1.0.0 and 1.1.0, precompiled; a 422 carries
  a JSON Pointer for every problem. A test asserts every verdict of the spec's conformance manifest.
- `GET /v1/me` with `max_item_bytes`; plans `free` (10 MiB), `small` (1 GiB), `large` (10 GiB), `internal`
  (unlimited) from the `PLANS` var, and a per-account `quota_bytes`.
- Self-service tokens: `POST /v1/signup`, `GET /v1/confirm`, `POST /v1/token/rotate`; `SIGNUP=open|invite|off`.
- Billing behind `BILLING=off|stripe`: `POST /v1/billing/checkout`, `/portal`, `/webhook`. A plan that ends refuses
  uploads over the free quota with 402 and deletes nothing; a daily run reports accounts over quota for 90 days.
- The review queue (`POST /v1/review/...`, `GET /v1/review`, approve, reject) with its state under the `om:` prefix,
  and the reviewed collection `atlas/community_reviewed/`.
- The harvest ping: `POST /v1/harvest/<node>`, `GET /v1/harvest/pending`.
- `scripts/mint.sh` (invite codes and tokens by hand), `docs/terms.md` and `docs/privacy.md` (drafts).
