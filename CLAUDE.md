# CLAUDE.md

Guidance for Claude Code in `oceanmetrics/platform`: the shared TypeScript packages of the Ocean Metrics platform
(`@oceanmetrics/places`, `status`, `map`, `catalog`, `engine`, `nav`, `timebar`, `places-ui`, `metric-card`) as npm workspaces under `packages/`. Apps import these packages
and never each other. Until the first publish on Day 5 (2026-10-26) the apps link to this checkout as
`file:../platform/packages/<name>`; the packages export from `dist/`, so run `npm run build` before an app uses them.
Publishing is the `publish` workflow (npm trusted publishing, `docs/publishing.md`); the token route,
`scripts/publish.sh <otp>` (README, "Publishing"), is retired once Ben revokes the token; `scripts/publish-check.mjs` lists what would publish.

**This repo is public from its first commit.** Never commit secrets, private emails or internal data: nothing from
`~/data/oceanmetrics/places-internal`, no Marine Regions copies, no PPOW geometry, in code or fixtures. Fixtures are
synthetic or from public sources.

## Commands

```sh
npm install
npm test                  # vitest, one root config over packages/*/src and packages/*/test (must be green to commit)
npm run typecheck         # tsc --noEmit per package
npm run build             # tsc to packages/*/dist
npm run size              # gzip budget per package (after build)
npx vitest run packages/status/src/ecoidx.test.ts   # one file
Rscript packages/status/fixtures/ecoidx/build_iea_sd_fixtures.R ~/Github/noaa-iea/ecoidx   # regenerate the iea-sd cross-check
```

## Architecture

- **`status` is the one implementation of every status method**: the only place a status, trend, sentence or alt text
  is computed. The indicators coverage builder and viewer import it. Python never computes a status.
- **`iea-sd` is ported from ecoidx `PlotTimeSeries()`, not `plot_ts()`.** The recent window is the last `recent` rows
  (NA rows count), the SD is the sample SD, a change of exactly 1 SD is not a change.
- **`places` is the gazetteer client** (moved from `oceanmetrics/places` `client/`); its tests serve `test/fixtures/`
  over a local HTTP server. **The place search is one rule for every app** (places 0.7.0, `@oceanmetrics/places/search`,
  no imports): `matchScore` tiers 0 exact id or name, 1 name prefix or a keyword equal to the query, 2 every word starts a
  word, 3 substring, 4 keyword only, 5 one typo per word (`oneEdit`, `nearWord`), the larger place first within a tier;
  the rows normalised once per loaded index. `client.search()` ranks by it, `searchWithTotal()` adds the count (after
  grouping and `keep`, before `limit`); Places reads its rows by range and calls `rankRows` itself. A ranking change is
  made here, never in an app. **How a layer's places are coloured is one rule for every app** (places 0.8.0,
  `@oceanmetrics/places/style`, moved from the Atlas 0.11.0 with its tests): the style and its link grammar (the Atlas's
  `ovs=` value), the palette (Okabe-Ito without black), the default colour by draw position, the ramps (A to Z by name,
  refused over 1,000 places), the paint (`stylePaint`, `layerOptions` for `addLayer`'s `placeColours`/`fillOpacity`), the
  control's words and gestures (`placeMatches` ranks by `matchScore`). Its ramps are `@oceanmetrics/map`'s (an optional
  peer of places, needed by `/style` alone; the bundle takes map's `ramps.js` only, `test/style.size.test.ts`), so the root
  build builds map before places. `addLayer` maps a derived layer's place colours to its `via` features (`derivedColours`)
  and a restyle unsets what the new options leave out (`OPTION_PAINT`). A colouring change is made here, never in an app.
- **The one sanctuary collection has one alias, `@oceanmetrics/places/alias`** (places 0.6.0; a module with no imports):
  the sanctuaries are the collection `noaa_sanctuaries` with ids `ONMS:<CODE>`, and the legacy `places` / `NMS:<CODE>`
  are read as them (`canonicalPlaceId`, `canonicalColl`, `samePlaceId`, `sameColl`). `catalog` depends on `places` for
  that subpath alone (`^0.8.0` since catalog 0.8.3, as `places-ui` and `metric-card`, so an app holds one places; a
  places minor bump moves all three ranges in the same change) and
  builds its rule form on it (`@oceanmetrics/catalog/report`: `canonicalRule`, `canonicalRules`,
  `sameRules`, `SANCTUARIES_RULE`, `DEFAULT_RULES` = `coll:noaa_sanctuaries` since 0.7.0); `matchPlaces` compares
  canonical forms on both sides and rewrites nothing, so an old link or stored subscription and a new one select the
  same places from a catalog with either ids. Never write the prefix or the slug rule a second time: import it. The
  places client reads a name as given while the gazetteer still publishes it, else its canonical form (README "Old ids
  and slugs"); the layer-slug functions, `/cards` and `/changes` alias nothing. So the build order is status and
  places, then catalog (`npm run build` does it).
- **`catalog` holds the STAC layer profiles** and the values contract (`values-row`, `values-provenance`): one self-contained JSON Schema per profile in `packages/catalog/schemas/`,
  read at run time by `@oceanmetrics/catalog/validate` (ajv, Node only, never imported by the index) and by the Python
  `om_extract.schemas`. Fixtures in `fixtures/<name>/{valid,invalid}/`, the expected errors in `invalid.json`; the test
  discovers every schema. Since 0.3.0 it also holds the **indicator cards**, one implementation for the indicators viewer
  and the places record page: `@oceanmetrics/catalog/indicators` (the readers of `indicators.json` and `coverage.parquet`,
  hyparquet, plus every card rule) and `@oceanmetrics/catalog/cards` (the pure rules alone: cards, the three absences, the
  OBIS fold, Reproduce, rollups). The root index stays types and constants. The status words come from `status`.
- **`catalog/storage` is the one storage url rule** (0.5.1): the hosts as constants, `DEFAULT_STORAGE_HOST` (path-style
  S3 until the DNS cutover flips it), `storageUrl()`, `rewriteStorageUrls()`; no app keeps a base url of its own. The
  python twin `om_extract.storage` runs the same `fixtures/storage/cases.json`. Uploads go through
  `scripts/om-publish.sh` (R2 alone since 2026-12-28, never a delete; tested with the fakes in `scripts/om-publish/fake/`); its `get` and `ls`
  read the store itself (R2), and `docs/storage-r2-only.md` is the runbook for the end of the S3 bucket.
- **`map` is the map stack** (0.3.0): the `LayerSlot` contract (`slot.ts`, moved from indicators), `setupMapLibre`, the
  basemap (`composeStyle`, ported from CalCOFI explore), the ramps, and the `grid`, `cog` and `h3` providers; the `h3`
  kind also reads a release itself (`h3ReleaseSlot`: the obis-h3 Parquet in the worker over `h3r://`, row groups pruned
  by `cell_id` statistics, tested on the synthetic release in `packages/map/fixtures/h3release/`; its worker chunk has
  its own size line). It never
  imports `maplibre-gl` at run time (the app passes its module to `setupMapLibre`; types only elsewhere), so tests run
  without MapLibre; the COG protocol loads lazily and the h3 tile builder runs in MapLibre's worker
  (`@oceanmetrics/map/h3-worker`). Since 0.4.0 the `cmems` kind (Copernicus Marine's own WMTS tiles, moved in from the
  Dashboards viewer) is its own entry, `@oceanmetrics/map/cmems`, with its own size line; the unit words (`unitText`) are a
  module of their own (`cmemsUnits.ts`, 0.4.1), so a host whose first chunk holds the menu does not take the layer's rules
  (`cmemsLayer.ts`; `measureCmemsHost` in `scripts/cmems-size.mjs` and `src/cmems.size.test.ts` hold that split); its
  catalog (`src/cmemsCatalog.ts`, the layers offered and `GRID_TO_CMEMS`, the tile equivalent of each removed USF IMaRS ERDDAP grid) is generated from the
  capabilities and product STAC (`npm run cmems:catalog -w packages/map`), never typed. Since 0.6.0 any product is read at run time
  (`readCmemsProduct` in `cmemsProduct.ts`: capabilities and product STAC, monthly and daily layers; `addCmemsProduct` is the
  registry the slot reads after the catalog, since a key cannot carry the product: the codec allows no `/`), daily layers draw
  (`daysOf`, `pickDay`), and `parseLayerUrl` (`layerUrl.ts`, root entry) reads a pasted ERDDAP or Copernicus Marine address;
  its fixtures (`fixtures/cmems-runtime/`) are hand-written. **The data layer's control is one set of rules for every app**
  (0.7.0, `@oceanmetrics/map/layers`, moved from the places site with its tests and words, which Ben approved live: change
  a word only with the places page): the gazetteer's ERDDAP grids under the root the app names, the link keys (`layer=`,
  `t=`, `src=`, `pal=`, `lvl=`), the menu and what fits a place (`PlaceFit` is a parameter; the page's metrics rows and its
  one-click default stay in the page), the period control and legend line, the source links, a layer from a URL and the
  cell words. Five modules so a host can split them as the places page does (`layersData`/`layersLink` first, `layersMenu`
  with the control, `layersPaste` alone, `layersCell` with the map); `layersPaste` imports none of the others at run time
  (`LayerRules` are handed in) and map never depends on the engine (`erddapReader` takes its three functions);
  `measureLayersHost` in `scripts/layers-size.mjs` and `src/layers.size.test.ts` hold the split. The control's Copernicus
  Marine rules are `/cmems`'s `cmemsControl.ts`. **Two views compared are `@oceanmetrics/map/compare`** (0.7.0): the
  Dashboards Map's swipe moved here and made general (two sets of layer ids, `swipeScissor`; the two-slot form
  `placeSwipePairs` kept): one map, never a second canvas for the swipe, never a `setFilter` per frame, the WebGL scissor
  set and cleared by custom layers around each run of a side's layers; and `syncMaps` for two maps side by side (one flag,
  no echo). **A grid's colour scale range is `@oceanmetrics/map/scale`** (0.8.0; one entry, no dependency, its own size
  line): the four modes (this day, the default; this place over the whole record; the whole dataset; a custom pair), the
  link key `scale=` (`day` or none, `place`, `dataset`, `<min>:<max>`), `domainFor` (what `gridSlot`'s `domain` returns;
  null is the slice's own range), the place's range from a statistics file's footer (`footerExtremes`, else `rowExtremes`;
  the daily lowest and highest cell, then `mean_wt`, then `mean`, said exactly), the dataset's from ERDDAP's info
  (`erddapDatasetRange`: `colorBarMinimum`/`colorBarMaximum`, else `actual_range`, kelvin moved by 273.15 as the engine
  does) and every word of the picker and the legend (`scaleOptions`, `scaleLine`, `outsideLine` over
  `GridSlot.outside()`). Since 0.9.0 the reads are the package's too, `@oceanmetrics/map/scale/read` (`readPlaceRange`: the
  statistics Item under each id, `earlierPlaceIds` from `@oceanmetrics/places/alias`, then the parquet's footer by one
  range request; `readDatasetRange`; `scaleReads()`, failures not kept), with `unionPlaceRanges`/`placesWords` for several
  places drawn, `TILE_SCALE_MODES`/`providerRange`/`scaleWithin` and `CmemsSlot.setRange` (the WMTS style's `range:`) for a
  tile layer; the link key alone is `scaleLink.ts` (no imports, re-exported by `./layers` for a first load). Since 0.10.0
  the choice is made in **`<om-ramp>`'s own chooser** (one control in every app, Ben 2026-12-23): the palettes, Reversed and
  the colour scale (`scale-modes`, `scale`, `scale-context`, `scale-note` in, `scalechange` out; the section is
  `rampScaleMenu.ts`, a chunk the element `import()`s, its own size line `map/ramp scale`); a tap opens it on `pointerup`.
  An app never builds a separate scale picker. Apps call these; they never copy a rule, a read or a word. The spike conditions are tests: geojson-vt `tolerance: 0`, the antimeridian unwrap on
  `fixtures/h3/crossing55.json`, the 3857 guard, legends from STAC only. The basemap tiers come from
  `scripts/basemap/build_gebco.sh`.
- **`engine` is the browser engine** (0.1.1): erddap-places' `gridMask`, `wkb`, `placeLobes`, `erddap`, `extent`, `fetchRetry`,
  `cells`, `toDataset`, the chunk rules and the five `sql/` templates moved in byte for byte (`test/moved.test.ts` proves it
  against the erddap-places checkout; `test/parity.test.ts` reproduces the 15 Python mask fixtures exactly), plus `Engine`
  over DuckDB-WASM (a peer; the app passes its module to `connectBrowser`), `runPreview` (the chunked live preview: 90 days
  or 100,000 values a request, `onChunk` in time order, abortable) and `sliceSource` for `@oceanmetrics/map`'s `gridSlot`.
  Since 0.2.0 also the time axis (`fetchTimeAxis`, `pickStep`: the steps the server holds, the step a `t` stands on) and
  `sliceCache` (the indicators viewer's `sharedSlices`, with `prefetch(t)`); `patientFetch` never retries a 404.
  Since 0.3.0 the subpath `@oceanmetrics/engine/cmems-arco` (`cmemsPlaceSeries`: Copernicus Marine's ARCO Zarr stores read
  anonymously in the browser, found through their STAC; the rule is `om_extract.readers.copernicus`, held to it to the last
  bit by `fixtures/arco/make_fixture.py` and live against the published Florida Keys series; its own Zarr v2 and blosc-lz4
  reader, `zarrV2.ts`; a centre on a boundary counts, `centres.ts`, unlike `gridMask`). The root never imports it and its
  files have their own size line (`scripts/cmems-arco-size.mjs`); requests carry `x-cop-client=oceanmetrics-engine`, never a user.
  Since 0.4.0 `readErddapDataset` (`erddapInfo.ts`) reads any ERDDAP grid's info table into the gazetteer's collection shape,
  with CORS or as JSONP (`jsonp.ts`), and `sliceSource` reads a server without Parquet as `.json` rows through the same
  `last_step` SQL (`rowsSlab`). New code goes in new modules: the moved ones stay byte for byte (`test/moved.test.ts`).
  The SQL strings are generated into `src/sqlTemplates.ts` by `scripts/sql-templates.mjs` at build; a test fails when stale.
- **`nav` is the one bar of the apps and the site** (0.2.0, decision D7): `<om-nav>`, a framework-free custom element
  in Shadow DOM. Since 0.2.0 it is also the one analytics loader (`src/ga.ts`, `data-ga`, `@oceanmetrics/nav/ga`): no
  GA id in any repo, every hit a rebuilt `page_location` (README "Analytics"). The rules are pure in `items.ts` (items, search url, collapse, scheme); colour values live only in
  `tokens.ts` (each role: `--om-nav-<role>`, then the host's semantic token, then the brand light-dark() pair); the mark
  and glyphs are generated into `src/glyphs.ts` by `packages/nav/scripts/glyphs.mjs` from the site checkout's brand kit
  (a test fails when stale). The element tests run in happy-dom (`// @vitest-environment happy-dom`); `dist/index.js`
  loads in plain Node (the class extends an empty base without a DOM). Since 0.5.0 the bar's field suggests places from the host's own search
  (`@oceanmetrics/nav/suggest` `attachSuggest`, rules in `suggestRules.ts`): a separate entry on its own size line, never
  imported by `define.ts`, so the bar stays under 6 kB; the bar knows no places and never gets a data source of its own.
  Since 0.6.0 `@oceanmetrics/nav/fresh` `reloadOnStaleChunks()` is the one rule for a page left open over a deploy (reload once
  on a chunk of the old build, never twice within a minute); every app calls it first thing in its entry, never its own copy.
- **`timebar` is the time bar of a map** (0.2.0): `<om-timebar>`, framework-free in Shadow DOM like `nav`, lifted from the
  places page's `TimeBar.svelte` (the record as a chart, ◀ Play ▶, Step, Latest, Record high and low, the controls over
  the map through `onmap`). It holds no reader: the host sets `record` (or `steps`) and answers `om-timebar-change`
  (cancelable; else the element sets its own `t`). The rules are pure in `rules.ts`, colours only in `tokens.ts`; the element
  tests run in happy-dom. Since 0.2.0 the strip marks the record high, record low and latest value (shapes, never colour
  alone; each a button that moves the date with the same `om-timebar-change`), plus the host's bookmarks (`marks`, JSON,
  at most 20; `no-marks` turns off the three defaults only). A new package's first publish is by hand (docs/publishing.md
  "A new package").
- **`places-ui` is the place picker** (0.3.2): `<om-place-picker>`, framework-free in Shadow DOM like `nav`, lifted from the
  Atlas's place picker (collections by theme, one search folded by place, a collection's table, the 50-place cap, the phone
  sheet). It reads the gazetteer only through `@oceanmetrics/places` (`import()`ed, so the entry stays small; the places index
  on first need) and reads old ids and slugs through `@oceanmetrics/places/alias`. Selection in as `value`, out as
  `om-place-picker-change` (cancelable). The map is optional: a `map` slot, and `/map` `bindPickerMap` on a MapLibre map the
  host passes in (MapLibre never imported). The rules are pure in `rules.ts`, colours only in `tokens.ts`; the element tests
  run in happy-dom, with the real places client over `packages/places/test/fixtures/fx_alias`. Since 0.2.0, for hosts
  (the Atlas met each as a gap): `focus-slug`/`focus()`, `drawn` and `fallback`, `choose-all="collection"` (one
  `coll:<slug>` entry and one chip; `selectionByCollection`, `byCollection` on the change event), `bindPickerMap` options
  `addLayers: false` (the host adds the layers from `onstyle`) and `fit: false`, and the chips before the `actions` slot
  (parts `chips`, `chip`). Its plain rules (`hitWords`, `collectionOf`, `authorityGroups`, `filterChooser`) are also used
  by Places without the element. Since 0.3.0 its search says "N of total" through `searchWithTotal`, and `bindPickerMap`
  lights every place of a whole collection (`coll:<slug>`, `litIds`). The layout: the picker is
  `--om-place-picker-height` tall and a collection's places view fills it, the split (map beside table) its `1fr` row, the
  table scrolling in its own box; on a phone the pane scrolls with the map a band (`--om-place-picker-map-height`,
  `-map-band`) and the pager sticks to the pane's bottom while the table is in view (0.3.2); Previous and Next show the other
  page from its first row. Never size a part by a percentage of a parent with no height (0.3.0's map grew to the table's
  height); happy-dom cannot lay out, so a layout rule is tested on `STYLE` and checked in a browser at 1280 and 390 px.
- **`metric-card` is a metric card for other sites** (0.1.1): `<om-metric-card place metric>`, framework-free in Shadow DOM.
  It reads the published Dashboards catalog through `@oceanmetrics/catalog/indicators` (`import()`ed, once per base for every
  card of a page) and shows the catalog's own card (`cardsFor`, `pickRow`, `absenceText` of `/cards`) with
  `@oceanmetrics/status`'s words: it never computes a status. The status glyphs come from the brand kit's sprite
  (`packages/metric-card/scripts/glyphs.mjs`, as nav's), never typed by hand. A package, not a catalog subpath: catalog stays
  DOM-free and at its budget.
- **`workers/alerts/` is the `om-alerts` Worker** (a workspace, not a package: private, never published): the email
  alerts over the indicators change files, filtered by `@oceanmetrics/catalog/report` (the rules the Report view
  expands). Its tests run in workerd (`@cloudflare/vitest-plugin`) from its own `npm test`, which the root `npm test`
  runs after the packages' vitest. No address in any file but `alerts@mail.oceanmetrics.io` and RFC 2606 examples
  (`scripts/no-addresses.mjs`); the KV `ALERTS` holds the list, addresses AES-GCM encrypted; secrets only via
  `wrangler secret put`. Its README has the routes and the runbook.
- **`workers/usage/` is the weekly usage script** (a workspace, not a Worker): `usage.mjs` posts the Analytics Engine SQL
  (`om_gazetteer` per prefix, `om_alerts` routes and digests) for 7 and 30 days, prints a Markdown table and writes
  `<out>/usage/<date>.json` outside the repo. The token `CF_AE_TOKEN` comes from the environment or `~/.config/oceanmetrics/cf-ae.env`,
  never the repo. Plain Node, no dependency; its README has the token scope and the launchd plist.
- Source imports use `.js` specifiers (`./grid.js`) so the emitted declarations and `dist/*.js` resolve for every consumer
  and for plain Node ESM (places 0.5.1 shipped without them); `scripts/esm-load.test.ts` builds and loads each `dist/index.js` in Node.

## Conventions

2-space indent, camelCase in TypeScript, lowercase comments, `----` section headings in long files. One test per rule
with a small synthetic fixture asserting exact output; a bug fix adds a named regression test. vitest must be green
before every commit. Size budgets are raised only with the reason written in the README. A version bump in a package
gets a CHANGELOG entry in the same change. The `log` skill records milestones in `~/Github/bbest/notes/om/`.
