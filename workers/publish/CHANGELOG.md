# Changelog

All notable changes to the `om-sdm-publish` Worker. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- One publish or delete at a time per account (a lease by R2 conditional put): requests that race can no longer pass
  the quota or lose a link in `collection.json`. The second request gets 409 `publish_in_progress` with `Retry-After`.
- A private uploads bucket (binding `UPLOADS`) for uploads in flight and the leases: nothing unchecked is ever in the
  public bucket.
- The vars `DEPLOY_ENV`, `BUCKET_NAME`, `UPLOADS_NAME`, `PRODUCTION_BUCKET`: the Worker answers 503 `misconfigured`
  when its config binds staging to the production bucket. `GET /v1/health` reports `deploy_env`, `config_ok` and
  `config_problems`.
- `docs/deploy-checklist.md`: every account-side step, in order, for the owner.
- Assets that share an `href` (a table's mean and its uncertainty, told apart by `sdm:value_column`) are one file:
  sent as one part, stored and counted once, and every sharing asset gets the stored URL, size and checksum. A second
  part for another sharing key is accepted only when byte-identical.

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
