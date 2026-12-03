# om-sdm-publish Worker

The hosted door of the Ocean Metrics catalog of species distribution models: R, Python and Wallace users push a STAC
Item (with the [`stac-sdm`](https://github.com/oceanmetrics/stac-sdm) extension) and its cloud-optimized files, the
Worker validates them, stores them in the community bucket and answers with their public URLs. Free up to 10 MiB,
prepaid yearly plans beyond ([Plans and quota](#plans-and-quota)).

**Status (2026-12-03): built and tested locally; nothing is deployed.** No Cloudflare, Stripe, Resend, Turnstile or
GitHub account has been called. The steps that need one are in the [runbook](#runbook); staging comes first.

**`om-sdm-publish` is not [`scripts/om-publish.sh`](../../scripts/om-publish/)**: that script is the maintainers' own
uploader of the Atlas public bucket (a shell script, run by hand with the maintainers' keys, any prefix), while this
Worker is the public API through which anyone with a token publishes species distribution models into a bucket of
its own, the community bucket ([Production storage](#production-storage)). The Worker never writes to the Atlas
public bucket.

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
| `POST /v1/signup` | none | `{email, name, turnstile_token, accept_terms: true, user?, invite?}` | **202** `{ok, status: "pending", expires_in}`, the same for a new and a known address; the confirmation mail is sent. 400 `bad_email`/`bad_name`/`terms_required`/`bad_user`; 403 `turnstile_failed`/`invite_required`/`signup_closed`; 409 `user_taken`; 429; 502 `send_failed`; 503 `not_configured` (+ `problems[]`) when the deployment may not send the mail ([Accounts](#accounts)) |
| `GET /v1/confirm?c=<code>` | the code | | **200** `{ok, user, name, token, tier, quota_bytes, api, recovered}`: the token, **once**. With `Accept: text/html` a page with one button, which POSTs the code and shows the token once (a mail scanner that opens the link spends nothing). 404 `invalid_or_expired`; 400 `bad_code` |
| `POST /v1/token/rotate` | token | | **200** `{ok, user, token}`: a new token once; the old one stops working |
| `GET /v1/plans` | none | | **200** `{billing, upgrade_url, contact_url, currency: "usd", period: "year", max_item_bytes, plans: [{plan, label, quota_bytes, unlimited, max_item_bytes, usd_per_year, price_display, for_sale}]}`: every plan but `internal`. `institution` has `quota_bytes: null`, `contact: true` and `contact_url`, and no price ([Plans and quota](#plans-and-quota)) |
| `POST /v1/billing/checkout` | token | `{plan}` | **200** `{url}` (a Stripe Checkout Session for the plan's prepaid year). 409 `billing_off` (+ `upgrade_url`) while `BILLING=off`; 400 `not_for_sale` for `institution` (+ `contact: true`, `contact_url`), `internal` and `free`; 400 `bad_plan` (+ `plans[]`, what this deployment sells) for any other name without a price id; 502 `stripe_error` |
| `POST /v1/billing/portal` | token | | **200** `{url}` (the Stripe Customer Portal); 409 `no_subscription` |
| `POST /v1/billing/webhook` | `Stripe-Signature` | Stripe's event | **200** `{ok, action, ...}`; 400 `bad_signature` |
| `GET /v1/admin/over-quota` | token (curator) | | **200** the daily report: accounts over their quota for more than 90 days |
| `GET /v1/health` | none | | **200** `{ok, service, version, signup, billing, provider, turnstile, keyed, bound, plans_ok, deploy_env, config_ok, config_problems, signup_ok, signup_problems, api_base, storage, spec, schemas, identifiers}` |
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
`npm run sync-spec` (`spec/SOURCE.json` records the commit and a hash of every file). Both released versions and both
identifiers are accepted; 1.1.0 was released on 2026-12-03 and is vendored as released, with its fields `sdm:areas`
and `sdm:reviews`:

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

The schema's own privacy rule is enforced like any other: a review (`sdm:reviews`) names its reviewer by a public
identifier, never by a contact detail, so an Item with an email address in `reviewer.name` is refused with 422
`invalid_item` at `/properties/sdm:reviews/<n>/reviewer/name` and nothing is stored (`test/e2e.test.ts`).

### Review state

The review state is not part of `stac-sdm` and not of any client. The Worker writes it under its own `om:` prefix:

| Field | On | Values |
|---|---|---|
| `om:review_status` | Item `properties` | `draft` (every publish), `submitted`, `approved`, `rejected` |
| `om:publisher` | Item `properties`, Collection | the account's `<user>` |
| `om:item_count` | Collection | the number of `item` links |

A client's own value for these is overwritten. A re-publish puts a submitted item back to `draft` and out of the queue.

## Key layout

The public bucket (binding `BUCKET`) is the community bucket: it holds community content and nothing else, so its
keys start at the root. `OM_STORAGE` is the address it is read at.

```text
catalog.json                                               the bucket's root catalog: made by the first approval
community/<user>/<collection>/collection.json              unlisted: opened with the Atlas link ?collection=<url>
community/<user>/<collection>/items/<item>.json
community/<user>/<collection>/items/<item>/<asset file>
community_reviewed/collection.json                         public: a child of catalog.json once it holds an item
community_reviewed/items/<user>--<collection>--<item>.json
community_reviewed/items/<user>--<collection>--<item>/<asset file>
```

`catalog.json`, `community` and `community_reviewed` are therefore not names an account can have.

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

Prepaid by the year, in whole US dollars (decision D11, 2026-12-03):

| Plan | Room | A year | How |
|---|---|---|---|
| `free` | 10 MiB | $0 | every account |
| `starter` | 100 MiB | $5 | checkout |
| `small` | 1 GiB | $30 | checkout |
| `large` | 10 GiB | $100 | checkout |
| `xlarge` | 100 GiB | $500 | checkout |
| `institution` | set for each account by hand | by invoice | write to the contact address; no checkout |
| `internal` | unlimited | not for sale | granted by hand only (`scripts/mint.sh ... --plan internal`); not listed by `GET /v1/plans` |

**One item cannot exceed 90 MiB on any plan** (`MAX_ITEM_BYTES`, the whole request: the Item and every file; see
[Upload size](#upload-size)). A larger plan holds more items, not a larger item: `xlarge` is 100 GiB of items of at
most 90 MiB each. A larger file stays with its owner and is named by its `https://` href, which costs no quota.

The table is `DEFAULT_PLANS` in `src/plans.ts`: the room, the label and the list price. `GET /v1/plans` gives each
plan but `internal` with its `label`, `usd_per_year` and `price_display` (`free`, `$30 a year`); `institution` comes
with `contact: true` and `contact_url` and without a price. The list price is for display: what Stripe charges is the
price behind the plan's price id, and the two are kept equal by hand.

The `PLANS` var (JSON) is merged over the defaults: `{"<plan>": {"price"?: "<Stripe price id>", "quota_bytes"?:
<n>|null, "max_item_bytes"?: <n>, "label"?: "...", "usd_per_year"?: <n>}}`. An entry for one of the plans above may
hold a price id alone (`{"small": {"price": "price_..."}}`); a new plan needs `quota_bytes`. A plan is **for sale**
when billing is on and it has a price id that is not a `price_REPLACE_...` placeholder; `free`, `institution` and
`internal` are never sold through checkout, whatever `PLANS` says, and no Stripe event puts an account on one of
them.

An **institution** is set up by hand once its invoice is agreed: `scripts/mint.sh token <user> --plan institution
--quota <bytes>` (the script refuses the plan without `--quota`). An account on `institution` without a quota of its
own has the free plan's room.

Precedence for an account: its own `quota_bytes` (set by hand), then a plan granted by hand, then an active
subscription (`active`, `trialing`, `past_due`), then `free`.

What counts: the Items and their files under `community/<user>/*/items/` (the `collection.json` the Worker keeps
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
Analytics Engine dataset of its own (`wrangler.toml`). None of them exists yet; each is a placeholder marked
`TO BE CREATED BY THE OWNER`.

| | Staging | Production |
|---|---|---|
| Worker | `om-sdm-publish-staging`, on its `workers.dev` address | `om-sdm-publish`, at `publish.oceanmetrics.io` |
| Public bucket | `om-sdm-publish-staging`, read at its `r2.dev` URL | the community bucket, read at its own address |
| Uploads bucket (private) | `om-sdm-publish-staging-uploads` | `om-sdm-publish-uploads` |
| `SIGNUP` / `PROVIDER` | `invite` / `log` (no mail leaves) | `open` / `resend`, with Turnstile |
| `BILLING` | `off` | `off` until the price ids, the secrets and the upgrade page exist; then `stripe` |

A Worker cannot ask a binding which bucket it is, so the config says it twice: the bindings, and the vars
`DEPLOY_ENV`, `BUCKET_NAME` and `UPLOADS_NAME`. The names of the two production buckets that staging must never
touch are constants of the code (`src/config.ts`): `COMMUNITY_BUCKET`, the community bucket, and `ATLAS_BUCKET`, the
Atlas public bucket. Before it reads or writes anything the Worker checks (`configProblems`) and answers 503
`misconfigured`, naming every reason, when:

- `DEPLOY_ENV` is not `staging` or `production`, a name is missing, or `BUCKET` and `UPLOADS` are one bucket;
- **staging is bound to the community bucket or to the Atlas public bucket**, as `BUCKET` or as `UPLOADS`, or to any
  bucket without `staging` in its name;
- production's `BUCKET` is not the community bucket (the Atlas public bucket least of all), its `UPLOADS` is a public
  bucket, or either has `staging` in its name;
- `OM_STORAGE` is not an `https://` URL, or is an address of the Atlas public bucket (`storage.oceanmetrics.io` and
  that bucket's S3 and preview hosts): community content is read at an address of its own.

The daily run does nothing in that state. `test/isolation.test.ts` reads `wrangler.toml` (the commented production
block included) and fails when a var differs from its binding, when production's bucket is not `COMMUNITY_BUCKET`, or
when the two environments share a bucket, a KV id or a dataset.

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

Tokens are self-service by confirmed email (decision D12, 2026-12-03); nobody hands them out. Three rules, each
with its own test (`test/accounts.test.ts`): **an unconfirmed address gets no token** (the 202 holds none, no route
issues one without the code, and a link never opened expires after 48 hours), **a confirmation link works once**, and
**a rotation ends the old token** on every route at once.

`SIGNUP`: `open` (production), `invite` (staging, and the default: a new address needs an `invite` code minted with
`scripts/mint.sh invite`) or `off`. Production sends real mail to whoever asks, so there `POST /v1/signup` answers
503 `not_configured` with `problems[]` until the deployment can do it properly (`signupProblems` in `src/config.ts`):
`PROVIDER` must be `resend` with `RESEND_KEY` set, and with `SIGNUP=open` the Turnstile secret must be set. The rest
of the API serves on, and `GET /v1/health` shows `signup_ok` and `signup_problems`.

Rate limits (KV counters, approximate): 5 signups per IP in ten minutes, 3 mails per address an hour, 5 rotations
an hour, 30 bad tokens per IP in ten minutes, 120 publishes or deletes per account a minute.

With `PROVIDER=log` (staging) no mail leaves the Worker: the mail is printed to the Worker's log with the address
redacted. **That log line holds the confirmation link**, so `log` is for staging only.

## Billing

Payment is by **Stripe Checkout, for prepaid yearly plans** (decision D10, 2026-12-03), with Stripe as merchant of
record through **Managed Payments** if Stripe grants it to the account. There is no other payment provider and no
bank-account link. A plan is paid a year ahead; in Stripe's terms it is a subscription with a yearly price, so it
renews each year until it is cancelled in the Customer Portal.

`BILLING=off` (staging, and production until the price ids exist): no Stripe call is made, the three billing routes
answer 409 `billing_off`, and the `upgrade_url` of a 402 is `CONTACT_URL`. `BILLING=stripe`:

- `POST /v1/billing/checkout {plan}` creates a Checkout Session: `mode=subscription`, the plan's yearly price id from
  `PLANS`, `client_reference_id` the user, success and cancel URLs from vars. It sells `starter`, `small`, `large`
  and `xlarge`, each once its price id is set; `institution` (by invoice), `internal` and `free` are refused with 400
  `not_for_sale` and a reason.
- `STRIPE_MANAGED_PAYMENTS=true` (the production block's value) adds `managed_payments[enabled]=true`; it needs
  `STRIPE_API_VERSION` `2025-03-31.basil` or later. If Stripe does not grant Managed Payments, set it to `false`: the
  rest is unchanged, and tax is then the owner's to collect.
- `POST /v1/billing/webhook` verifies `Stripe-Signature` (HMAC-SHA256 over `<t>.<raw body>`, five-minute tolerance,
  constant-time compare), is idempotent on the event id, ignores an event older than the one last applied, and handles
  `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` and
  `invoice.payment_failed`, keeping `plan:<user>` as `{plan, quota_bytes, status, current_period_end, customer, ...}`.

The secrets are read from the environment only, and no price id is in the repository: `wrangler.toml` holds
`price_REPLACE_..._YEARLY` placeholders, which are not sold. Stripe is a mocked `fetch` in the tests; **no call to
Stripe has been made and no Stripe object has been created**, so the request and event shapes follow the
documentation and are unverified against a live account.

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

### Staging first (owner-only; from the machine that holds the wrangler login)

Staging goes up before anything of production exists (decision D16, 2026-12-03): from the owner's Mac mini, on a
`workers.dev` address, with two test buckets and a KV namespace of its own, `SIGNUP=invite`, `BILLING=off` and
`PROVIDER=log`. It touches the Ocean Metrics Cloudflare account and nothing outside it, and the assistant runs none
of it. From `workers/publish/`:

```bash
scripts/staging-up.sh                      # prints every command of every phase; runs nothing
scripts/staging-up.sh create --really      # the two buckets, the public one's r2.dev url, the KV namespace
scripts/staging-up.sh fill --kv <id> --storage <https://pub-....r2.dev>
scripts/staging-up.sh deploy --really      # deploy --env staging, then the one secret
scripts/staging-up.sh fill --api <https://om-sdm-publish-staging.<subdomain>.workers.dev>
scripts/staging-up.sh deploy --really      # again, so the links the Worker writes carry its address
scripts/staging-up.sh check                # GET /v1/health, held to what staging must be
```

Then mint a test account, run the end-to-end scripts against it, and take everything down again with
`scripts/staging-down.sh --really`: the checklist has each of those as commands.

**Staging needs one secret, `PUBLISH_KEY`**: the key the addresses of sign-ups are encrypted and indexed with. The
script makes it (`openssl rand -hex 32`, piped straight into `wrangler secret put`, never printed). A second,
`HARVEST_KEY`, is needed only to try `GET /v1/harvest/pending`. No Resend, Turnstile, Stripe or GitHub secret is set
on staging. **Three values of `wrangler.toml` are filled in by hand**, each marked `FILL IN`: the KV namespace id and
`OM_STORAGE` before the first deploy, `API_BASE` after it. None is a secret.

Both scripts print each command before they run it, run nothing without `--really`, and refuse to go on when a
Worker, bucket or KV namespace they would touch has no `staging` in its name.

### OWNER DOES

- **Confirm two names**, each marked `CONFIRM: owner picks the name`: the community bucket (`om-sdm-community`, in
  `src/config.ts` and the production block of `wrangler.toml`) and its public address (`https://sdm.oceanmetrics.io`,
  `OM_STORAGE` of that block).
- **Read the terms and the privacy note** ([`docs/terms.md`](docs/terms.md), [`docs/privacy.md`](docs/privacy.md)):
  they are drafts written by the assistant, not legal advice. Publish them at `TERMS_URL` and `PRIVACY_URL` before
  production takes its first signup.
- **Workers Paid** on the account (see "Upload size").
- **Stripe**: the account and the application for Managed Payments; four products with one yearly price each (starter
  $5, small $30, large $100, xlarge $500); put the four price ids in `PLANS`; configure the Customer Portal; add the
  webhook endpoint `https://publish.oceanmetrics.io/v1/billing/webhook` with the five events above. An institution is
  invoiced by hand and has no Stripe price.
- **Secrets**, each with `npx wrangler secret put <NAME> --env production`: `PUBLISH_KEY`, `RESEND_KEY`,
  `TURNSTILE_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and for the harvester `HARVEST_KEY` and
  `GITHUB_DISPATCH_TOKEN` (a fine-grained token that can only dispatch to `HARVEST_REPO`).
- **Resend**: a verified sending domain for the `FROM` address.
- **Turnstile**: a widget for the signup page; its site key goes in that page, its secret above.
- **Production buckets and KV**: the community bucket with its custom domain and CORS rule (below), the private
  uploads bucket `om-sdm-publish-uploads` and the KV namespace; then uncomment and fill the `[env.production]` block
  of `wrangler.toml`.
- **DNS**: the custom domain `publish.oceanmetrics.io` (that block's `routes`) and the community bucket's.
- **The Atlas's link to the community catalog** (below): one `child` link, added by the Atlas pipeline.
- **Pages that do not exist yet**: the signup form (with Turnstile and the terms), `/publish/upgrade/`, and a
  curator's view of the review queue. The API is ready for them.
- Decide who curates (`scripts/mint.sh token <user> --curator`) and when `BILLING` becomes `stripe`.

### Production storage

Community content has **a bucket of its own behind a public address of its own** (decision D18, 2026-12-03). It is
not in the Atlas public bucket, and this Worker has no binding to that bucket in any environment.

| | Placeholder | Written in |
|---|---|---|
| The community bucket | `om-sdm-community` (**CONFIRM: owner picks the name**) | `COMMUNITY_BUCKET` in `src/config.ts`; the production block of `wrangler.toml` repeats it for the binding, and a test holds them equal |
| Its public address | `https://sdm.oceanmetrics.io` (**CONFIRM: owner picks the name**) | `OM_STORAGE` in the production block of `wrangler.toml`, once |

Why a bucket of its own: the Atlas public bucket has one publisher, `scripts/om-publish.sh`, which writes both of
its stores and never deletes. This Worker writes on behalf of anyone with a token, and it deletes (an item its owner
deletes, the files a re-publish no longer names, a takedown). Apart, neither can harm the other, and the guard of
[Environments](#environments) can be a plain rule: the Atlas public bucket is never this Worker's.

The bucket is R2 only: there is no second store and no mirror. It needs, once (checklist, "Production"):

- a **custom domain** (the public address), so files are served and cached by Cloudflare, and
- a **CORS rule** that lets any origin `GET` and `HEAD` with a `Range` header, because the Atlas reads COG, PMTiles
  and Parquet files from the browser by range.

**How the Atlas finds the community catalog.** The first approval makes the bucket's root catalog,
`<public address>/catalog.json` (a STAC Catalog, id `oceanmetrics-community`), with a `child` link to
`./community_reviewed/collection.json`; later approvals keep it. The Atlas root catalog gets **one `child` link to
`<public address>/catalog.json`**, with the placeholder address `https://sdm.oceanmetrics.io/catalog.json`. The Atlas
pipeline adds that link when it builds its catalog: this Worker never writes to the Atlas bucket, so it cannot. The
Atlas app follows a `child` that is a Catalog down to its collections, so the reviewed collection shows up with no
other change; until the first approval the address answers 404, so the link is added after it. An unreviewed
collection stays unlisted and is opened by its own address, `?collection=<public address>/community/<user>/...`.

The staging deployment has a bucket of its own, read at its `r2.dev` URL.

## Not done, not verified

- Nothing is deployed; the limits of a real Worker (body size, CPU, memory, subrequests) are from documentation.
- Stripe, Resend, Turnstile and GitHub are mocked; Managed Payments in particular is untested, and whether Stripe
  grants it is not known.
- `scripts/staging-up.sh` and `scripts/staging-down.sh` have never been run with `--really`: their wrangler commands
  were checked against `wrangler --help` (4.152) only. The community bucket's CORS rule and custom domain are from
  Cloudflare's documentation.
- Nobody adds the Atlas's `child` link to the community catalog yet: the Atlas pipeline has to
  ([Production storage](#production-storage)).
- The full STAC core schema is not run; a COG's internal layout is not checked beyond its magic bytes.
- The one-file item index of a collection (`items.parquet`) is not written; the collection links its items.
- Rate limits are KV counters, so approximate. The per-account lease rests on R2's conditional put, which is tested
  in the local runtime only.
- An account cannot delete itself through the API yet; write to `info@oceanmetrics.io`.
