# platform: the shared packages of Ocean Metrics

The shared TypeScript packages of the [Ocean Metrics](https://oceanmetrics.io) platform, as npm workspaces under
`packages/`. Each Ocean Metrics app (places, indicators and the ones after them) imports what it needs from here, so a
rule or a reader is written once.

| package | what it holds | status (2026-10-22) |
|---|---|---|
| [`@oceanmetrics/places`](packages/places/) | client for the places gazetteer: layers manifest, MapLibre layers from PMTiles, parquet search and lookups, credits; how a layer's places are coloured (`/style`) | 0.8.3 (2026-12-23): the optional peer `@oceanmetrics/map` accepts ^0.8.0 too; 0.8.2 (2026-12-22): ^0.7.0; 0.8.1 (2026-12-22): ^0.6.0; 0.8.0 (2026-12-22): `@oceanmetrics/places/style`, the Atlas's place colours for every app (one colour, from a ramp, single places, outline and fill; the link grammar), `addLayer`'s `placeColours` and `fillOpacity`; 0.7.0 (2026-12-21): the one place search (`/search`); 0.6.0 (2026-12-19): `@oceanmetrics/places/alias`, the one sanctuary collection (`noaa_sanctuaries`, `ONMS:<CODE>`; the legacy `places`, `NMS:<CODE>` read as it); moved in at 0.5.0 from `oceanmetrics/places` `client/` |
| [`@oceanmetrics/status`](packages/status/) | the status methods (`iea-sd`, `names-pct`, `values`), the period grid, sentences and alt text, the quadrant plot rules | moved in at 0.1.0 from `oceanmetrics/indicators` `src/status/`, with the ecoidx cross-check fixture |
| [`@oceanmetrics/map`](packages/map/) | the map stack: MapLibre 6 setup, the bathymetric basemap, the ramps, the layer slot contract and its providers (grid slice, COG, H3, Copernicus Marine tiles), `parseLayerUrl`; the rules of a data layer's control (`/layers`); two views compared (`/compare`); a grid's colour scale range (`/scale`) | 0.8.0 (2026-12-23): `@oceanmetrics/map/scale`, a grid's colour scale held to this day, the place's whole record, the whole dataset or a custom pair (the link key `scale=`, the domain, the record's and the dataset's range, the picker's and the legend's words), and `GridSlot.outside()`; 0.7.0 (2026-12-22): `@oceanmetrics/map/layers`, the data layer's menu, legend, link keys, a layer from a URL and the cell words, moved from the places site for the Atlas; `@oceanmetrics/map/compare`, the Dashboards Map's swipe made general and two maps side by side; 0.6.0 (2026-12-22): a layer from a URL (`parseLayerUrl`), any Copernicus Marine product read at run time and its daily layers; 0.2.0 (2026-10-23, build week 2 step 1; 0.1.0 was the scaffold); the basemap tiers are built by `scripts/basemap/build_gebco.sh`, not uploaded yet |
| [`@oceanmetrics/engine`](packages/engine/) | the browser engine: the place mask, the lobes, ERDDAP requests, the SQL templates shared with `om_extract`, DuckDB-WASM statistics, the chunked live preview and the map's grid slice; Copernicus Marine's ARCO stores read in the browser (`/cmems-arco`) | 0.4.0 (2026-12-22, unreleased): any ERDDAP grid named at run time (`readErddapDataset`, with CORS or as JSONP; `sliceSource` reads `.json` rows); 0.3.0 (2026-12-21): `@oceanmetrics/engine/cmems-arco`, a place's series from Copernicus Marine's Zarr stores, om-extract's rule; 0.2.0 (2026-12-20): the time axis and the slice cache; 0.1.0 (2026-10-23, build week 2 step 2b): moved from erddap-places (the frozen original); `indicators` is its first consumer (step 2c); not in the Day 5 publish |
| [`@oceanmetrics/catalog`](packages/catalog/) | the catalog contracts: the STAC layer profiles (JSON Schemas, types, a validator, the `om-catalog` CLI), the values contract, and the indicators readers and cards (`/indicators`, `/cards`), the change feed (`/changes`) and the report rules (`/report`) | 0.7.0 (2026-12-19, unreleased): the default selection is `coll:noaa_sanctuaries`, old rules and ids select the same places (`/report` `canonicalRule`), depends on `@oceanmetrics/places` for the alias; 0.6.0 (2026-10-23, build week 6 step 0): `DEFAULT_STORAGE_HOST` is `storage.oceanmetrics.io` (the cutover); 0.5.1: `/storage` (the hosts, `storageUrl`, `rewriteStorageUrls`, `om-catalog rewrite-storage`); 0.5.0 (build week 5 step 0): `/changes` (`diffCoverage`, `changeSentence`, `atomFeed`, `feedsFor`), `/report` (the selection rules moved from indicators) and the `changes-row`, `changes-latest`, `feeds-index` and `alerts-subscription` schemas; 0.4.0: the `h3` profile 1.1 (period sets for decades and years, the species table's first and last year, `h3:heads`, `row_group_rows`); 0.3.0: the indicator cards shared by the indicators viewer and the places record page |
| [`@oceanmetrics/nav`](packages/nav/) | the one navigation bar of the apps and the site: `<om-nav>`, a framework-free custom element (the mark, the three doors, the place search, What changed, Docs, a slot for the app's own controls), styled by the brand tokens of the host | 0.1.0 (2026-10-23, build week 5 step 3, decision D7, unreleased): new |
| [`@oceanmetrics/timebar`](packages/timebar/) | the time bar of a map: `<om-timebar>`, a framework-free custom element (the place's record as a chart with a cursor at the map's date, ◀ Play ▶, the Step choice, Latest, Record high and low, the window over the whole record, the marks on the chart at the record high and low, the latest value and the app's bookmarks, and the same controls over the map), tied to the map's `t` | 0.2.0 (2026-12-21, unreleased): the marks on the chart (`marks`, `no-marks`); 0.1.0 (2026-12-20, published 2026-12-21): new, lifted from the places page |
| [`@oceanmetrics/metric-card`](packages/metric-card/) | a metric card for other sites: `<om-metric-card place="ONMS:FKNMS" metric="<id>">`, a framework-free custom element with one metric's last value, its status relative to the place's own record, a sparkline, the data-through date, the citation and a link back to Dashboards, read from the published catalog with `@oceanmetrics/catalog`'s card rules and `@oceanmetrics/status`'s words | 0.1.0 (2026-12-21, unreleased): new; its first publish is by hand (docs/publishing.md "A new package") |
| [`@oceanmetrics/places-ui`](packages/places-ui/) | the place picker of the apps: `<om-place-picker>`, a framework-free custom element (the gazetteer's collections by theme, one search folded by place with "Also in N other collections", a collection's places as a table with Choose all, the 50-place cap, a full-height sheet on phones), reading the gazetteer through `@oceanmetrics/places`; the map is optional (`/map`: `bindPickerMap` on the host's MapLibre map) | 0.1.0 (2026-12-21, unreleased): new, lifted from the Atlas's place picker; its first publish is by hand (docs/publishing.md "A new package") |

One Worker lives here too, beside the packages it imports (decision D6 of the week 5 plan): **[`workers/alerts/`](workers/alerts/)**,
`om-alerts`, the email alerts of the indicators (confirmed opt-in, hourly digests of the change files). It is an npm
workspace but not a package (`private`, never published); its README has the routes, the KV layout and the runbook.
Beside it, **[`workers/usage/`](workers/usage/)** is not a Worker but a Node script: the weekly usage numbers per catalog from the
Workers' Analytics Engine datasets (`--dry-run` prints the SQL; needs a read token only to run for real).

The bucket has one publisher: **[`scripts/om-publish.sh`](scripts/om-publish/)** uploads a folder to a prefix of
the R2 bucket (S3 is retired since 2026-12-28; never a delete, `--dry-run` by default), keeps dated copies on R2 with `--keep-history`, and
`om-publish.sh rewrite` moves the storage hosts in published JSON for the cutover. Its README has the per-repo scripts it
replaces. The host every url uses is one setting, `@oceanmetrics/catalog/storage` (and `om_extract.storage`).

## Rules

- **Apps import these packages and never each other.** Shared code goes here; an app that needs something from another
  app asks for it to move into a package.
- **Publishing.** The packages publish to npm as `@oceanmetrics/*` on Day 5 (2026-10-26): places 0.5.1, status 0.1.0,
  map 0.1.0, catalog 0.2.0 (see Publishing below). Until then the apps link to this checkout as a sibling folder
  (`"@oceanmetrics/status": "file:../platform/packages/status"`); run `npm run build` here first, because the
  packages export from `dist/`.
- **Public from the first commit.** Nothing internal: no Marine Regions copies, no PPOW geometry, no private emails,
  no secrets. Fixtures are synthetic or from public sources.

## Commands

```sh
npm install              # once; links the workspaces
npm test                 # vitest, every package, then the alerts Worker's own npm test (must be green to commit)
npm run typecheck        # tsc --noEmit in each package and the Worker
npm run build            # tsc to packages/*/dist (types and JS); the Worker's bundle (wrangler dry-run) to workers/alerts/dist
npm run size             # gzip budget per package and the Worker bundle, after build
npx vitest run packages/status/src/quad.test.ts   # one file
```

## Publishing

Each package is public (`publishConfig.access`), ships `dist`, `src`, `README.md`, `CHANGELOG.md` and `LICENSE` (catalog
also `schemas/`, never `fixtures/`), and runs `npm run build` on `prepack`, so a publish from a clean checkout always
carries a fresh `dist/`. The npm account has 2FA on writes, so there is no root `publish` script that fires all four
at once; `scripts/publish.sh` does it one package at a time.

The route that replaces the token is `.github/workflows/publish.yml` (npm trusted publishing with provenance, from the `npm`
environment, which only `main` can deploy to; no reviewer since 2026-12-22): the setup and the first provenance publish (`status` 0.1.2, 2026-10-23) are in
[docs/publishing.md](docs/publishing.md). The token route, `scripts/publish.sh` below, is retired once Ben revokes the npm
token; until then it is a fallback that calls `scripts/publish-check.mjs` and skips what is already on npm.

Day 5 steps (2026-10-26), from a clean `main`:

1. `npm ci && npm test && npm run typecheck && npm run build && npm run size` (all green).
2. `npm pack --dry-run -w packages/<name>` for each package: `dist/` is in the file list, catalog has
   `schemas/*.schema.json` and no `fixtures/`.
3. `npm whoami` is the owner of the `oceanmetrics` org; then `scripts/publish.sh <otp>` (or with an automation token
   in `~/.npmrc` and no argument). It publishes status, places, map, catalog in that order, stops at the first
   failure, and prints `npm view @oceanmetrics/<name> version` after each. An OTP lasts about 30 seconds: if a later
   package fails with an OTP error, run `npm publish -w packages/<name> --access public --otp <new>` for the rest.
4. Tag the release: `git tag status-v0.1.0 places-v0.5.1 map-v0.1.0 catalog-v0.2.0`, and push the tags.
5. Switch the consumers from `file:` links to the registry (checklist below).

A later release: bump the package's `version`, add its CHANGELOG entry in the same change, run the gates, then
`npm publish -w packages/<name> --otp <otp>`.

### Consumer switch (after the publish)

Edit each repo in its own change; nothing here edits them.

- [ ] **indicators**: `package.json` `@oceanmetrics/status` `file:../platform/packages/status` to `^0.1.0`, and add
  `@oceanmetrics/catalog` `^0.2.0`. Drop the platform checkout step from `pages.yml`, `catalog.yml` and `requests.yml`;
  keep `OM_SCHEMAS_DIR` pointing at `node_modules/@oceanmetrics/catalog/schemas` (now there, because indicators depends
  on `@oceanmetrics/catalog`). Re-run `npm install` and its tests.
- [ ] **places**: `web/package.json` `@oceanmetrics/places` to `^0.5.1`; remove the Vite alias and the
  `server.fs.allow` entry for the platform checkout. Re-run `npm install`, the web build and tests.
- [ ] **erddap-places**: `precompute/package.json` `@oceanmetrics/catalog` to `^0.2.0`, so its profile tests run on the
  runner (no sibling checkout).
- [ ] **atlas**: `package.json` gains `@oceanmetrics/catalog` `^0.2.0` for the pipeline's schema lookup
  (`node_modules/@oceanmetrics/catalog/schemas`).
- [ ] Update the `CLAUDE.md` of this repo and of each consumer: the `file:` link text becomes "from npm".

## Cutover check

`scripts/storage-check.sh <host>` is the verification of the storage host on cutover day: the `om-gazetteer` Worker
(`oceanmetrics/places` `worker/`) answers for every published prefix the way the apps need, and the old Caddy's
redirect to path-style S3 is gone. It is read-only (GET and OPTIONS, redirects never followed), needs only bash 3.2 and
curl, prints a PASS/FAIL table and exits 1 on any FAIL (2 on a usage error).

```sh
scripts/storage-check.sh https://om-gazetteer.ben-f07.workers.dev                       # the preview
scripts/storage-check.sh https://storage.oceanmetrics.io --key <id>                     # live, with the keyed tier
scripts/storage-check.sh https://om-gazetteer.ben-f07.workers.dev --compare https://storage.oceanmetrics.io   # both columns
```

| row | what is asked | pass when |
|---|---|---|
| 1 | `gazetteer/index/layers.json`, keyless | 200, `application/json`, `Access-Control-Allow-Origin` |
| 2 | `gazetteer/index/places_index.parquet`, `Range: bytes=0-16383` | 206, `Content-Range`, `Accept-Ranges` |
| 3 | `basemap/gebco/far.pmtiles`, Range | 206, `application/vnd.pmtiles` |
| 4a-c | `indicators/indicators.json`; `indicators/coverage.parquet` (Range); `indicators/feeds/place=ONMS:CINMS.xml` (the feed of a sanctuary under its `noaa_sanctuaries` id; `place=NMS:CINMS.xml` until the catalog was rebuilt with the one sanctuary collection) | 200; 206; 200 `application/atom+xml` |
| 5a-b | `atlas/catalog.json`; `atlas/aquamaps_eov/score_risk_3857.tif` (Range) | 200; 206 |
| 6a-b | `obis-h3/collection.json`; `obis-h3/latest.json` | 200; 200 |
| 7a-c | `marine-atlas/` (html); `marine-atlas/stac/catalog.json`; `marine-atlas/tables/cog_3857.parquet` (Range) | 200 html; 200; 206 |
| 8a-d | `backups/`; `backups/msens_20260623.sql.gz`; `atlas-restricted/x` and `unlisted/gazetteer/mr_eez/places.parquet`, no key | 404; 404; 403; 403 |
| 9 | `OPTIONS` of the row 2 url with `Origin: https://oceanmetrics.io`, `Access-Control-Request-Headers: range` | 204 or 200, `Access-Control-Allow-Origin` (`*` or the origin), allow-headers include `range` |
| 10 | every request above | none is a 3xx (the cell says how many were, of how many) |
| 11 | median of 5 ranged GETs of row 2 | all 206, median at most 1,500 ms (`--max-ms`) |
| 12 | `--key <id>`: row 2 again with `?key=<id>` | 206, `Content-Range`; the cell adds `usage header: present/absent` as information; SKIP without `--key`; the id is never printed |

A cell is `PASS`, `PASS <detail>` or `FAIL <what differed>` (a wrong status is reported alone: `status 302 (want 206)`).
`--compare` runs the same rows against a second host and prints both columns; the exit code is 1 if either has a FAIL.
Each run is about 24 requests, under the Worker's anonymous limit of 120 a minute per IP, so run it once, not in a loop.
`scripts/storage-check.test.ts` runs it against a fake `curl` (`scripts/storage-check/fake/curl`): a scenario of rules,
one test per row and rule, the Caddy's all-302 case, the timing median and limit, `--key`, `--compare` and the usage errors.
Row 12 does not require `x-om-usage`: the Worker sends it only on a key at or over its soft threshold (80 % of the cap),
so `usage header: absent` is normal for a fresh key.

## Size budget

`npm run size` gzips (level 9) the summed `dist/**/*.js` of each package and compares it with the budget in
`scripts/size-budget.mjs`. Set on 2026-10-22 at about 1.5 times the measurement: places 18 000 B (measured 11 708 at 0.5.1, 12 492 at 0.5.2),
status 12 000 B (measured 7 997); map 39 000 B (measured 26 014 on 2026-10-23, when 0.2.0 replaced the scaffold and its
provisional 5 000 B: every module counts, the h3 worker module and the COG code included; packages/map/README.md has
what an app pays per provider); catalog 10 000 B (measured 6 726 on 2026-10-23 at 0.3.0, when the indicators readers and
cards landed; 404 B before, the profile constants alone; its Node-only validator and CLI left out: they never reach a
browser; hyparquet and `@oceanmetrics/status` are dependencies and not counted); engine 40 000 B (measured 26 794 on 2026-10-23
at 0.1.0, the five SQL templates included; DuckDB-WASM and Apache Arrow are peers and not counted; packages/engine/README.md
has what an app pays per entry). Catalog raised to 15 000 B on 2026-10-23 at 0.5.0 (measured 11 610): two subpaths
landed, `/changes` (3 753 B: the diff, the sentences, the Atom builder and the feed names) and `/report` (2 170 B: the
selection rules moved from the indicators repo), and the budget sums every file while no app loads them all (an app on
`/cards` pays nothing for `/changes`; the viewer's rules cost what its own copy did). Raise a budget only with the reason
written here. Nav 12 000 B (measured 7 776 on 2026-10-23 at 0.1.0, every dist file with its comments); what a page
fetches for the bar is its own line, `nav/define` (`scripts/nav-size.mjs`: `src/define.ts` bundled alone and minified,
4 947 B, budget 6 000 B, the 0.1.0 target; the reason it is not the week 5 plan's 3 kB is the inline mark, 1 100 B of
it: packages/nav/README.md "Size").

Timebar 30 000 B (measured 20 246 on 2026-12-20 at 0.1.0: the element, its two stylesheets, the theme file and the rules
lifted from the places page, comments counted; 23 836 at 0.2.0 with the marks); what a page fetches is its own line,
`timebar/define` (`scripts/timebar-size.mjs`, 11 556 B at 0.1.0, 13 484 B at 0.2.0, budget 15 000 B:
packages/timebar/README.md "Size").

Places-ui 36 000 B (measured 25 876 on 2026-12-21 at 0.1.0: the element, its stylesheet, the theme file, the rules lifted
from the Atlas and the map binding, comments counted). What a page fetches at once is its own line, `places-ui/define`
(`scripts/places-ui-size.mjs`: the entry and its static imports, 12 770 B, budget 17 000 B); the gazetteer client is a lazy
chunk (98 kB, `@oceanmetrics/places` with hyparquet, not budgeted here). The map binding is `places-ui/map` (2 486 B, budget
3 500 B): packages/places-ui/README.md "Size".

Metric-card 12 000 B (measured 8 623 on 2026-12-21 at 0.1.0: the element, its stylesheet, the theme file, the glyphs and the
rules). What a page fetches is `metric-card/define` (`scripts/metric-card-size.mjs`: the entry 7 809 B and the catalog reader
chunk 17 081 B, together 24 890 B, budget 32 000 B; a card always needs both): packages/metric-card/README.md "Size".

Engine's `/cmems-arco` subpath (0.3.0) is its own line, `engine/cmems-arco` (`scripts/cmems-arco-size.mjs`: `src/cmemsArco.ts`
bundled alone and minified, 8 819 B on 2026-12-21, budget 13 500 B); its three dist files are left out of the `engine` line,
which the root alone still makes (33 941 B): packages/engine/README.md "Size".

The alerts Worker is not a package: its line is the deployed bundle (`wrangler deploy --dry-run --minify`, one file),
budget 30 000 B from the week 5 plan, measured 12 330 B at 0.1.0 on 2026-10-23.

Places' `/style` subpath (0.8.0) is its own line, `places/style` (`scripts/places-style-size.mjs`: `src/style.ts` bundled
alone and minified with the ramps it reads from `@oceanmetrics/map`, whose `ramps.js` is all it takes of map, 6 851 B on
2026-12-22, 4 441 B without the ramps; budget 9 600 B); its five dist files are left out of the `places` line, which the
index and `paint.js` make (16 972 B at 0.8.0, 15 867 at 0.7.0, budget unchanged): packages/places/README.md.

Map raised to 53 000 B on 2026-12-22 at 0.6.0 (measured 50 018): `layerUrl.ts`, the rule for what a person pastes as a
layer (`parseLayerUrl`, 1.3 kB minified and gzipped, tree-shaken from an app that does not import it); `map/cmems` 9 602 B
with the run-time product reader, budget unchanged. Map 0.7.0's `/layers` subpath (the data layer's rules moved from the
places site) is its own line, `map/layers` (`scripts/layers-size.mjs`: `src/layers.ts` bundled alone and minified, 7 360 B,
budget 10 500 B; a host that splits it as the places page does pays 1 853 B first), its six dist files left out of the `map`
line (50 018 B, unchanged); `map/cmems` 10 520 B with the control's Copernicus Marine rules (`cmemsControl.ts`), budget
unchanged, 480 B left; `map/compare` (the swipe moved from the Dashboards and the side-by-side sync) 1 436 B, budget
2 200 B. Map 0.8.0's `/scale` subpath (a grid's colour scale range) is its own line, `map/scale`
(`scripts/scale-size.mjs`: `src/scale.ts` bundled alone and minified, 3 267 B, budget 4 600 B); the `map` line is 50 370 B
(`GridSlot.outside()`), budget unchanged; `rampNumber.js` moved out of `rampScale.js`, on the `map/ramp` line (7 600 B).
Engine 39 621 B at 0.4.0 (the run-time ERDDAP reader and JSONP), budget
unchanged, 379 B left: its next addition needs a trim or a reason here.

On 2026-12-19 the one sanctuary collection landed with no budget raised: places 14 000 B at 0.6.0 (the alias module
and the client's fallback), catalog 14 738 B at 0.7.0 (13 963 at 0.6.0; `/report` reads `@oceanmetrics/places/alias`,
a dependency and not counted), the Worker 12 556 B at 0.1.1. Catalog is 262 B under its budget: its next addition
needs a trim or a reason here.

## Licence

MIT, Copyright (c) 2026 Ocean Metrics LLC.
