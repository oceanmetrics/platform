# Changelog

All notable changes to the `om-publish` Worker. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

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
