# A local end-to-end run with the real clients

The Worker under `wrangler dev --local`, and `stacsdm4r` and `stacsdm4py` publishing to it. Everything is on
`127.0.0.1`: no Cloudflare account, no `wrangler login`, no deploy, nothing written to a network. R2 and KV are
wrangler's local simulators, kept in a scratch folder.

The same scripts run against the staging deployment: set `E2E_API` (the Worker's address and `/v1`) and
`E2E_STORAGE` (the public bucket's address), as [`deploy-checklist.md`](deploy-checklist.md) shows. Unset, they
address `127.0.0.1` as below.

Run on 2026-12-02 with wrangler 4.152, `stacsdm4r` 0.1.0 (`1f7b531`) and `stacsdm4py` 0.1.0 (`93e2fec`). `wrangler dev`
asked for no login for any binding.

## What it needs

- `npm install` at the repo root.
- R with `stacsdm4r`, `terra`, `curl` and `jsonlite`; `uv` and a checkout of `stacsdm4py` with its `all` extra synced.
- A scratch folder outside the repository. The secret of the run and the token live there and nowhere else.

## 1. Start the Worker and mint an account

From `workers/publish/`:

```bash
export E2E=/path/to/a/scratch/folder/e2e        # outside the repository
export WRANGLER_SEND_METRICS=false
# export TMPDIR=/path/to/a/writable/tmp         # only where the default temp folder is not writable (a sandbox)
umask 077
mkdir -p "$E2E/state"

# a secret for this run only (the Worker keys its hashes with it); .dev.vars is git-ignored
printf 'PUBLISH_KEY="%s"\n' "$(openssl rand -hex 32)" > "$E2E/dev.vars"
git check-ignore .dev.vars && cp "$E2E/dev.vars" .dev.vars
npm run generate --silent

# an account on the free plan (10 MiB), straight into the local KV, before the Worker starts.
# the token is printed once: it goes to a file, not to the screen
scripts/mint.sh token e2e-lab --name "Example Marine Institute" --env staging --local --persist-to "$E2E/state" \
  > "$E2E/mint.out" 2>&1
grep -o 'omp_[A-Za-z0-9_-]\{43\}' "$E2E/mint.out" | head -1 > "$E2E/token"

# the Worker, in a second terminal (or in the background), with the same exports
npx wrangler dev --env staging --local --ip 127.0.0.1 --port 8799 --inspector-port 9239 \
  --persist-to "$E2E/state" --show-interactive-dev-session=false \
  --var SIGNUP:invite --var BILLING:off --var LOCAL_STORAGE:1 \
  --var OM_STORAGE:http://127.0.0.1:8799/_storage --var API_BASE:http://127.0.0.1:8799 \
  > "$E2E/wrangler.log" 2>&1

curl -s http://127.0.0.1:8799/v1/health
```

`LOCAL_STORAGE:1` makes the Worker answer `GET /_storage/<key>` from its public bucket, and `OM_STORAGE` points the
links it returns at that route, so a client can fetch back what it published. The route exists only with the
variable and on a request to `127.0.0.1` or `localhost` (`test/e2e.test.ts`); it is never set in `wrangler.toml`.

## 2. Publish from R and from Python

The scripts are in [`scripts/local-e2e/`](../scripts/local-e2e/); each reads `$E2E` and the token from the
environment and prints no token. In this order (the later ones use files the earlier ones made):

```bash
export STACSDM_TOKEN="$(cat "$E2E/token")"
HERE=$PWD/scripts/local-e2e

# R: a synthetic raster -> sdm_cog() -> sdm_item_from_raster() + a diagnostics bundle -> sdm_validate()
#    -> sdm_me() -> sdm_publish(target = "hosted") -> sdm_me() -> the Item and both files fetched back and compared
Rscript "$HERE/r-e2e.R"

# Python: one Parquet table keyed to H3 cells with a mean and its standard error, listed as two assets that share
#         an href (sdm:value_column) -> publish -> me() -> the one stored file fetched back
(cd /path/to/stacsdm4py && uv run --no-sync python "$HERE/py-e2e.py")

# the refusals: an invalid Item (client, then server with the client's validation off), over the quota (client,
# then server with the client's check off), a wrong token, no token, unpublish, unpublish again
Rscript "$HERE/r-negative.R"
(cd /path/to/stacsdm4py && uv run --no-sync python "$HERE/py-negative.py")

# plans, a re-publish, a review request, the server's 402 as Python reads it, and a new token.
# this one replaces the token: it writes the new one to $E2E/token
(cd /path/to/stacsdm4py && uv run --no-sync python "$HERE/py-extra.py")
export STACSDM_TOKEN="$(cat "$E2E/token")"
Rscript -e 'library(stacsdm4r); api <- Sys.getenv("E2E_API", "http://127.0.0.1:8799/v1"); print(sdm_plans(api = api)$plans)
  str(sdm_submit_review("e2e-lab", "e2e-tables", "e2e-cod-cells", note = "again", api = api)[c("status", "item_id")])
  o <- sdm_unpublish("e2e-lab", "e2e-tables", "e2e-cod-cells", api = api); cat("released", o$released_bytes, "\n")'
```

## 3. Stop

```bash
# stop the wrangler dev process started above (Ctrl-C in its terminal), then
rm -f .dev.vars
```

The scratch folder keeps the local bucket and KV (`state/`), the Worker's log and the token of an account that
exists nowhere else.

## What the run showed

| Step | Client | Result |
|---|---|---|
| publish a COG and a diagnostics bundle | R | 200; `used_bytes` 0 -> 23078 = `bytes`; both files fetched back byte for byte, `file:checksum` and `file:size` match, media types as declared; the stored Item validates |
| one Parquet file, two assets | Python | one part sent; both assets get the same URL, size and checksum; charged once (4291 bytes for a 1119-byte file and its Item) |
| an invalid Item | both | stopped by the client's own validation; with it off, 422 `invalid_item` with a pointer and a message for each problem |
| over the quota (a 15 MB COG) | both | stopped by the client's check; with it off, 402 `quota_exceeded` with `quota_bytes`, `used_bytes`, `upgrade_url`; nothing stored |
| a wrong token | both | 401 `invalid_token` |
| unpublish | both | 200; `released_bytes` is the difference of `used_bytes` before and after; the file is gone (404); again: 404 `not_found` |
| re-publish | Python | the same `bytes` and `used_bytes` twice |
| plans, review request, token rotation | both, both, Python | `GET /v1/plans` 200; 202 `submitted`; the old token answers 401 at once |

The run was made on 2026-12-02, before the key layout and the plans changed (0.2.0): the scripts now read the stored
file at `community/<user>/...` and `GET /v1/plans` lists six plans. They have not been run again since, locally or
against staging.

Not run: 409 `publish_in_progress` from a client (it needs two requests at once; both sides have unit tests for
it), signup and confirmation by mail, billing, and the harvest ping.

## What did not fit, and where it is fixed

Fixed in the Worker (this repository):

- `scripts/mint.sh token <user>` refused every user with "the account exists" (`wrangler kv key get` exits 0 for a
  missing key), and could not write to the KV of a `wrangler dev --persist-to` run. Fixed; `--persist-to <dir>` added.
- The links the Worker returns could not be fetched locally. Added the dev-only `/_storage/` route.
- A 422 `message` repeated the first problem, and both clients print `message` above the list of problems, so the
  first one showed twice. `message` is now a headline.
- A value outside a closed vocabulary was answered with ajv's `must be equal to one of the allowed values`, while
  both clients' own validation names the values. The Worker now names them too.

For the clients (not changed here):

- `stacsdm4py`, `src/stacsdm4py/publish.py`, `check_quota()`: the per-item test runs first and reads
  `max_item_bytes`, which is the smaller of the per-item ceiling and the quota. A 15 MB item on the free plan raises
  `HostedError` 413 `too_large` ("the limit for one item is 10.5 MB", no `upgrade_url`) where the server and
  `stacsdm4r` say 402 quota exceeded. Test the free room first (raise `QuotaExceeded`), and raise `too_large` only
  when `max_item_bytes` is below `quota_bytes`.
- `stacsdm4py`, `publish.py`, `_mb()`: it divides by 1e6, so the 10 MiB plan prints as "10.5 MB" (R prints
  "10.0 MB"). Divide by 1024 squared.
- `stacsdm4py`, `publish.py`, `ITEM_RE` and the asset-key pattern in `hosted_assets()`: both allow a first character
  `_`, `.` or `-`; the server (and `stacsdm4r`) want a letter or digit first. Read statically, not run.
- `stacsdm4py`, `publish.py`, `publish()` and `_publish_hosted()`: there is no way to switch the quota check off
  (R has `options(stacsdm4r.quota_check = FALSE)`), and it counts a re-publish in full although the server first
  releases the bytes it replaces. Add `quota_check: bool = True`. Also, the `collection` part is sent whatever its
  size; the server reads at most 256 KiB (R leaves a larger one out).
- Both clients: the size they announce is the files plus the Item they **send**; the server stores a larger Item
  (absolute URLs, checksums, links: 0.7 to 1.3 kB more here), so the estimate is low. `stacsdm4r`,
  `print.sdm_published()` and `publish_hosted()`: the item line shows the estimate ("21.9 kB") above the server's
  "22.5 kB used"; show `bytes` of the answer. `stacsdm4py`, `_publish_hosted()`: `out["bytes"]` is the estimate; sum
  the answers' `bytes`. A check that passes by less than about 2 kB an item can still meet a 402.
