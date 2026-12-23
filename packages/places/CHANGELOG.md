# Changelog

## 0.8.5 (2026-12-23)

- Changed: the optional peer `@oceanmetrics/map` accepts ^0.10.0 too. `/style` reads only map's `ramps.js`, unchanged.

## 0.8.4 (2026-12-23)

- New in `/alias`: `earlierPlaceIds(id)`, the ids a place had before the gazetteer renamed it (`ONMS:FKNMS` was
  `NMS:FKNMS`; any other id had none), the inverse of `canonicalPlaceId`; moved from the places site, for what was published
  under an old id (the place statistics `@oceanmetrics/map/scale/read` asks for).
- Changed: the optional peer `@oceanmetrics/map` accepts ^0.9.0 too. `/style` reads only map's `ramps.js`, unchanged.

## 0.8.3 (2026-12-23)

- Changed: the optional peer `@oceanmetrics/map` accepts ^0.8.0 too (`^0.5.2 || ^0.6.0 || ^0.7.0 || ^0.8.0`). `/style`
  reads only map's `ramps.js`, unchanged in map 0.8.0 (a grid's colour scale range, `@oceanmetrics/map/scale`), so any of
  them serves.

## 0.8.2 (2026-12-22)

- Changed: the optional peer `@oceanmetrics/map` accepts ^0.7.0 too (`^0.5.2 || ^0.6.0 || ^0.7.0`). `/style` reads only
  map's `ramps.js`, unchanged in map 0.7.0 (the data layer's rules, `@oceanmetrics/map/layers`), so any of them serves.

## 0.8.1 (2026-12-22)

- Changed: the optional peer `@oceanmetrics/map` accepts ^0.6.0 too (`^0.5.2 || ^0.6.0`). `/style` reads only map's
  `ramps.js`, unchanged in map 0.6.0 (a layer from a URL), so either serves.

## 0.8.0 (2026-12-22)

Each place of a layer in a colour of its own, the same way in every app. The Atlas coloured its boundary collections
(one colour, from a ramp, single places, the outline and the fill) by rules of its own; they move here, with their tests,
so the places page and CalCOFI explore colour places as the Atlas does, and `addLayer` draws them. Nothing is removed.

- New **`AddLayerOptions.placeColours`** (place id -> colour, an object or a `Map`): those places in their own colour in
  every part (fill, line, circle), the others in `colour` or the published colours, through one
  `['match', ['get', 'place_id'], ...]`. A **derived** layer's ids are its own (`FAOHS:21`): each is drawn in the `via`
  feature that shows it (`FAO:21`), a feature drawing two places in the first's colour by id. A raster layer ignores it.
- New **`AddLayerOptions.fillOpacity`**: the fill's opacity alone, over `opacity` for the fill.
- **Fix: a restyle unsets what the new options leave out.** A second `addLayer` for a slug set the new paint but kept
  any property the new options no longer named, so a line's `opacity`, once set, stayed when the option was dropped. It
  now unsets each property an option may set (`OPTION_PAINT`) that the new spec leaves out (MapLibre's default again).
- New exports from the index: `placeColourPaint(colours, fallback)`, `derivedColours(colours, pieces)`, `colourEntries`,
  `PLACE_ID_PROPERTY`, `OPTION_PAINT`, type `PlaceColours` (`src/paint.ts`, no imports).
- New subpath **`@oceanmetrics/places/style`** (not in the index): the Atlas 0.11.0's style rules (its
  `overlayStyleUrl.ts`, `overlayStyle.ts`, `overlayLook.ts`, `overlayStyleEdit.ts`, the pure part of
  `overlayStyleRuntime.ts` and `raster/categorical.ts`): the style and its link grammar (`parseStyles`, `formatStyles`;
  the Atlas's `ovs=` value, `v1`), the palette (`PLACE_PALETTE`, Okabe-Ito without black), the default colour by draw
  position, `resolveStyle`, the ramps (`rampPlaceColors`, A to Z by name; refused over `RAMP_MAX_PLACES` = 1,000 places),
  the paint (`stylePaint` for a composed style, `layerOptions` for `addLayer`), the control's words (`STYLE_WORDS`,
  `RAMP_LABEL`, `styleWords`, `rampRefusal`, `placeCapWords`, `swatchBackground`) and its gestures (`withColor`,
  `withRamp`, `withMode`, `withWidth`, `withFill`, `withPlaceColor` at most `MAX_PLACE_COLORS` = 20, `placeMatches`).
  New `lookOf(layer)` (a layers.json row's colours and width) and `canStyle(layer)` (not a raster layer).
- **What differs from the Atlas's rules:** the ramps are `@oceanmetrics/map`'s (viridisLite's 11 stops, ColorBrewer
  Spectral), so a ramp's colours move a little from the Atlas's resampled anchors (viridis's middle is `#21908c`, was
  `#269089`); the A to Z order folds names with the place search's `norm`; and "Colour a place" ranks by the one place
  search (`matchScore`: exact, prefix, word starts, substring, one typo; equal matches A to Z), where the Atlas filtered
  by the picker's table rule in list order (`reef` lists "Reef Shoal" before "Keys Reef"; `reff` finds both).
- **New optional peer `@oceanmetrics/map` (`^0.5.2`)**, needed by `/style` alone (its ramps: the bundle takes map's
  `ramps.js` and nothing else). The root build builds map before places.
- Size: the `places` line is 16,972 B (15,867 at 0.7.0; `paint.js` and the new options), budget unchanged. `/style` is its
  own line, `places/style`: 6,851 B bundled and minified with map's ramps (budget 9,600 B).
- Tests: `test/styleLink.test.ts`, `test/style.test.ts`, `test/styleEdit.test.ts` (the Atlas's tests, one per rule; the
  ramp colours now map's, the paint checked through `layerSpec` and validated against the MapLibre style spec),
  `test/style.size.test.ts`, and in `test/map.test.ts` the new options, the derived layer's colours and the restyle
  regression.

## 0.7.0 (2026-12-21)

One place search for every app. The places page ranked its search by its own rules (match quality first, one typo
allowed, audit PLC-08); this client, which the place picker `@oceanmetrics/places-ui` uses, ranked by older ones. The
page's rules move here, with their tests, and `search()` uses them. Nothing is removed and the return types are kept.

- **`search()` ranks by the places page's rules** (`src/search.ts`): 0 exact name or id; 1 name prefix, or a keyword that
  is the whole query; 2 every word starts a word of the name; 3 substring; 4 keyword only; 5 **one typo** per word (a
  word of 4 letters or more one edit from a word of the name or id, or from its start). Equal matches: the larger place
  first, then the name. A word is split at `. ' ’ :` too. Every filter and option stays (`type`, `authority`,
  `collection` with its legacy alias, `geomType`, `bbox`, `group`/`prefer`, `limit`).
- **What a picker user notices:** a misspelt word now finds its place (`montery` finds Monterey Bay; 0.6.0 found
  nothing); a word of 4 letters or more also brings near-misses at the end of the list, after every true match
  (`reef` then lists a "Reed Point"); tier 2 now needs **every** word to start a word of the name, not the first word
  alone, so `bay ter` ranks "Monterey Bay" as a substring match (3), after "Bay Point Terrace" (2), where 0.6.0 put the
  larger "Monterey Bay" first; a word after an apostrophe or a dot starts a word (`neill` in "O'Neill Reef" is tier 2).
- **Faster:** each row's text is normalised once per loaded index (a cache kept against the row objects, so `configure`
  and a reloaded index normalise again), not again on every search; the query once per search; the typo test reads the
  words in place. Over 50,000 rows a search takes 15 to 30 ms where it took 33 to 38 (README "search"); the first
  search after the index loads pays for the cache (about 150 ms).
- New **`searchWithTotal(q, opts)`** (default client and `createClient`): `{ hits, total }` (new type `SearchResult`),
  `total` every hit `search` would return with no limit, one per place with `group: true`. For "8 of 1,340 places".
- New **`SearchOptions.keep(hit)`**: a last filter, after grouping (it sees the copy shown, with the others in `also`)
  and before `limit` and the total. The place picker counts only the places it offers with it.
- New exports, the rules as plain functions with no network: `norm`, `oneEdit`, `nearWord`, `matchScore`, `searchQuery`,
  `rankRows`, `byScore`, `WORD_SPLIT`, from the index and from the new subpath **`@oceanmetrics/places/search`** (no
  imports). `groupHits` moves there too and is still exported from the index.
- Tests: `test/search.test.ts`, the places page's `searchIndex.test.ts` rule and ranking tests as they were, run through
  `client.search()` and `searchWithTotal()`, the regression "montery finds Monterey Bay", and the deliberate tier 2
  change named. `test/searchBench.test.ts` times a search over 50,000 synthetic rows (skipped unless `OM_BENCH=1`).
  No test of 0.6.0 changed.

## 0.6.0

The gazetteer gets one sanctuary collection: `noaa_sanctuaries`, 18 places with ids `ONMS:<CODE>` (`ONMS:FKNMS`). It
replaces the legacy collection `places`, ids `NMS:<CODE>`, the same 18 codes. Old links, embeds, report specs and alert
subscriptions keep working: nothing is removed, the minor bump is for the new exports.

- **The alias, one implementation** (`src/alias.ts`, exported from the index and as the new subpath
  `@oceanmetrics/places/alias`, a module with no imports): `canonicalPlaceId(id)` (`NMS:FKNMS` -> `ONMS:FKNMS`; the
  prefix alone is rewritten, every other id is unchanged, the long `ONMS:florida-keys-national-marine-sanctuary`
  included), `canonicalColl(slug)` (`places` -> `noaa_sanctuaries`, every other slug unchanged), `samePlaceId(a, b)`,
  `sameColl(a, b)`, and the constants `SANCTUARIES_COLL`, `SANCTUARIES_PREFIX`, `LEGACY_SANCTUARIES_COLL`,
  `LEGACY_SANCTUARIES_PREFIX`. `@oceanmetrics/catalog` 0.7.0 depends on this package for it.
- **`getPlace` by an old id or slug** reads the row as given while it is still published, else its canonical form.
  Unpinned (`getPlace('NMS:FKNMS')`): the index decides, so a retired id is one cached index read and one collection
  read, never a walk over every collection. Pinned (`{ slug: 'places' }`): the old row while the manifest lists the
  slug and its parquet holds the id; once the manifest lists only `noaa_sanctuaries`, the canonical id there, and the
  old folder is never read (the store keeps old files). The returned feature carries the `id` and `collection` of the
  row read. An id that is not an alias reads nothing extra.
- `samePlace(placeId, { slug })` and `creditsFor(id | { collection, place_id })` fall back to the canonical row when the
  index no longer holds the one named.
- `search(q, { collection })`: a collection slug the index holds no row of stands for its canonical slug;
  `search(..., { prefer })` and `samePlace(..., { prefer })`: a preferred slug the manifest no longer lists stands for its
  canonical one. While `places` is still published, both mean `places`, as before.
- Not aliased, on purpose: the functions that take a layer slug (`getLayer`, `addLayer`, `removeLayer`, `identify`,
  `displaySource`, `creditsFor('<slug>')`). `getLayer('places')` throws once the manifest drops the layer.
- Tests: `test/alias.test.ts` (the rules) and `test/aliasClient.test.ts` over `test/fixtures/fx_alias/`, one gazetteer in
  three states (only `places`; both; only `noaa_sanctuaries` with the old folder still in place), built by
  `test/fixtures/make_alias_fixtures.sh`.

## 0.5.2

Absorbs the three edits `oceanmetrics/erddap-places` made to its vendored copy of the 0.2.0 client, so erddap-places can
delete the copy and depend on this package.

- `search(q, { geomType })`: keep places whose index `geom_type` is one of these (a string or an array: `'Polygon'`,
  `['MultiPolygon', 'Polygon']`), case and accent insensitive. It is applied before `limit`, so a picker that wants
  polygons only gets `limit` polygons, not `limit` hits cut to polygons afterwards. An empty array is no filter; a row
  with no `geom_type` matches none. New `SearchOptions.geomType`.
- `loadIndex()` is exported (default client and `createClient(...)`): every row of `places_index.parquet`, read once and
  cached, the loader `search`, `samePlace` and `creditsFor` already used.
- `INDEX_COLUMNS` is exported: every index column the client reads. New `ClientConfig.indexColumns` decodes only the
  columns it names (`place_id` and `collection` are always read); the others are null on every row, so an app that
  never shows credits skips license, attribution, version and updated. Default: every column, as before. The
  erddap-places copy hard-wired an 11-column list; that list now belongs to erddap-places (`indexColumns`).
- the index is downloaded with one GET instead of hyparquet range reads (about 140 sequential requests of 2.5 kB for the
  live index, 10 s on a cold connection). Same rows; a failed load is retried on the next call.
- an index from before `group_id`, `source_id`, `url` or `keywords` loads with those null, whether or not `indexColumns`
  names them (a test now holds this; the unrestricted read already tolerated it, the column filter must too).
- fix: `dist/index.js` imported its sibling modules without `.js` (`export * from './client'`), which Node's ESM loader
  rejects ("Cannot find module .../dist/client"): a consumer's vitest or Node script failed unless it inlined the package;
  bundlers hid it. Every relative import in `src` now carries `.js`. `scripts/esm-load.test.ts` builds all packages and
  loads each `dist/index.js` in plain Node on every `npm test`. `status`, `catalog` and `map` were not affected.

## 0.5.1

- `Layer.access` (`'public' | 'unlisted'`, required): the new layers.json field from oceanmetrics/places (the source YAML's
  `access:`, default public). `listLayers()` now drops unlisted rows; pass `{ includeUnlisted: true }` to keep them. An
  unlisted layer is hidden from lists, not from a link: `getLayer(slug)`, `addLayer`, `getPlace`, `identify` and
  `creditsFor` still find it. A manifest from before this version has no `access`; its rows count as public. The test
  fixtures `test/fixtures/layers.json` and `test/fixtures/index/layers.json` gain `access: "public"` on every row.
- moved from `oceanmetrics/places` `client/` at commit 9bcb15f (2026-10-22) into `oceanmetrics/platform` `packages/places/`; the places web app links to it from here. No behaviour change: the tests pass unchanged.
- layers.json may hold a `kind: "derived"` row (new `Layer.display` = `{via, id_from}`): pieces computed from a reference
  collection, with no PMTiles or parquet of their own (the first is `fao_high_seas`, the high seas cut by FAO major
  fishing area). The map draws the PMTiles of layer `via` and shows each place in its feature whose place_id is the
  place's index `source_id`. `getPlace` no longer looks for a parquet of a derived layer (pinned to one, it returns null).
- `addLayer` / `layerSpec` draw a derived layer: the `via` layer's PMTiles as the derived layer's own source
  (`places:<slug>`), filtered to the `via` features whose place_id is a piece's `source_id`
  (`["in", ["get", "place_id"], ["literal", ids]]`), with the derived layer's own paint. `addLayer` rejects, touching nothing,
  when `via` is missing from the manifest or has no tiles of its own. New helpers: `displaySource(slug)` (the `via` layer
  and the pieces by `source_id`, null when not drawable), the pure `derivedDisplay(layer, layers, indexRows)`,
  `viaLayer(layer, layers)`, `isDerived(layer)` and `displayFilter(ids)`; `layerSpec(layer, opts, display)` takes the
  display source. New types `DisplaySource` and `DerivedPiece`.

## 0.5.0

- `identify(slug, bbox)` names the places of a raster (reference) layer under a point. It asks the publisher's WMS
  GetFeatureInfo (`raster.info_url`, JSON, no geometry) for `bbox` around the point, then maps the response's
  `raster.info_id` to index rows (source_id, else name, else the layer's only row). Marine Regions places, drawn from
  VLIZ's PNG tiles, were not clickable before. New `RasterSource.info_url` and `info_id`.
- `search` also matches `IndexPlace.keywords` (new index column, null when none): extra words such as a Marine Regions
  EEZ's territory ("Belgium", while its name says "Belgian ...") or a Navigator site's country and state. A keyword
  equal to the whole query ranks with name prefixes (then by area); other keyword-only matches rank after every name
  match.
- `getPlace` reads fewer row groups. It now picks them from the place_id statistics itself, smallest first. When more
  than 4 could hold the id (a spatially sorted layer), it also prunes by the place's bbox from the index. New helper
  `candidateGroups(metadata, id, bbox?)`. The 30,111-site Navigator layer made the place page fetch about 1 GB.
- A raster layer's source gets `bounds` from the layer bbox (new helper `tileBounds`), so MapLibre requests no tiles
  outside it. VLIZ's tile cache answers HTTP 400 `TileOutOfRange` there.
- Data: `protectedseas_navigator` is split into six layers by Navigator category: `protectedseas_mpa`,
  `protectedseas_fisheries`, `protectedseas_jurisdiction`, `protectedseas_vessel`, `protectedseas_human_use` and
  `protectedseas_other`.

## 0.4.0

- Link back to the source of every place and layer, for credit:
  - `IndexPlace.url` is the place's own page at its source. Examples: its Marine Regions gazetteer page, or the
    managing authority's page for a ProtectedSeas Navigator site.
  - `IndexPlace.source_id` is the place's id at its source (MRGID, Navigator `ps_id`).
  - `Layer.source_link` (`{ href, title }`, new type `SourceLink`) is the source gazetteer or publisher to credit,
    e.g. Marine Regions (VLIZ) or ProtectedSeas Navigator.
  - All three are null when unknown.
- `getPlace` on a raster (reference) layer fetches that one boundary from the publisher's `raster.feature_url`, filled
  with the index row's `source_id`. There is no parquet of ours for such a layer.
  - The feature's properties are the publisher's attributes plus the index row.
  - `served_by` is the URL it came from.
  - A publisher response split into several polygons becomes one MultiPolygon (new helper `mergeGeometries`).
  - A relative `feature_url` resolves against `base`.
- A `getPlace` pinned to a `slug` now also reads the manifest (cached) to tell whether the slug is a reference layer.
- Data: the Marine Regions layers become reference layers (VLIZ asked us not to republish their products). The new
  `protectedseas_navigator` layer is ordinary vector data (CC BY 4.0).

## 0.3.0

- Raster (reference) layers: a layers.json row with `kind: "raster"` is drawn from its publisher's own tile service
  (`raster` = `{ tiles, tile_size, minzoom, maxzoom, link }`, XYZ templates), with no PMTiles or parquet here. This is
  how Marine Regions layers will appear once VLIZ confirms the traffic is fine: they asked us not to republish their
  products. `addLayer` / `layerSpec` make one MapLibre `raster` layer (`places:<slug>:raster`, `opacity` sets
  `raster-opacity`; `colour` and `width` do not apply); `removeLayer` removes it.
- Breaking for TypeScript: `Layer.pmtiles` and `Layer.source_layer` are `string | null` (null for raster layers).
  New `Layer.kind` (absent in older manifests = `'vector'`), `Layer.raster`, `LayerPaint.raster`, type `RasterSource`.
- New `isRaster(layer)`, `DRAW_KINDS` and type `DrawKind` (`'fill' | 'line' | 'circle' | 'raster'`), for apps that
  reorder or query the map layers `addLayer` made.
- `getPlace` without `slug` skips raster layers (they have no parquet to read).

## 0.2.0

- Same place, several layers: index rows carry `group_id` (the same place in different collections, e.g. Florida
  Keys NMS in `noaa_sanctuaries`, `mpa_inventory`, `noaa_hapc` and erddap-places' `places`, or listed twice in one).
  `IndexPlace.group_id` is null for a place with no other copy.
- `search(q, { group: true })` returns one hit per place: the copy with the lowest layers.json `search_rank` (0 the
  agency's own layer, 1 layers re-using other agencies' boundaries, 2 legacy copies), the others in `also`.
  `prefer: [slug, ...]` overrides the order (erddap-places can prefer its own `places` copy).
- New `samePlace(placeId, { slug, prefer })`: the other copies of a place, in preference order.
- New `groupHits(hits, rank)` (pure) for apps that group their own lists.
- `Layer.search_rank` (absent in older manifests = 0).
- Data: `area_km2` is now filled for every polygon (geodesic, WGS84) where the source has none; it was null for all
  but erddap-places' `places`, so the larger-area tiebreak always ranked that copy first.

## 0.1.4

- `search()` takes `collection` (a slug or a list): keep only places of those collections, e.g. to search within one
  layer. An empty list means no filter.

## Unreleased (data only, no client change)

- A layer whose places are cut at the antimeridian (e.g. `noaa_sanctuaries` with Papahanaumokuakea) gets a layers.json
  `bbox` that is unwrapped like the index bbox (`[177.8, -15.4, 295.5, 48.5]`: east beyond 180), instead of
  `[-180, ..., 180, ...]` round the globe. `fitBounds` takes it as is. The collection's STAC extent and its parquet
  `geo` bbox cross the antimeridian the RFC 7946 way (west > east, `[177.8, -15.4, -64.5, 48.5]`).

## 0.1.3

- `Layer` (a layers.json row) gains optional `status`, `status_history`, `status_label` (layer-level status, e.g. the
  BOEM wind planning areas: `rescinded`, 2025-07-30, with the BOEM notice), `created` (first published version's date),
  `source_date` (latest upstream data edit), `parquet` and `parquet_sha256` (pin `version` + `parquet_sha256`). All are
  null when unknown and absent in older manifests. New type `LayerStatus`.
- New `layerLabel(layer)`: `title (status_label)` when the layer has a status, else the title. Layer titles in the
  manifest are now plain (`BOEM offshore wind planning areas`, no "(rescinded 2025-07-30)" suffix).
- Collections' `places.parquet` gain `status_upstream` (the source's own status code, verbatim) and `status_history`
  (JSON event list); `getPlace` returns them as properties when present. No client change needed.
- docs: `base_direct` is the path-style bucket URL.

## 0.1.2

- `getPlace` features gain `collection` (a GeoJSON foreign member): the slug of the collection the place was read
  from. `place_id` is not unique across collections, and an id whose authority prefix matches no layer's `authority`
  (e.g. `NMS:PMNM` in the legacy `places` collection, whose manifest entry has no authority) otherwise has no way
  back to its layers.json entry for licence, attribution and citation.

## 0.1.1

- **fix: index centroids.** `search` read `centroid` but the published index has `centroid_lon` / `centroid_lat`, so every
  hit's `centroid` was `null`. It now reads the live columns (the old `centroid` list is still accepted). The test fixture
  index is regenerated with the live schema (and must mirror `scripts/build_index.py`).
- `search` hits gain `collection` (the slug holding the place: pick the PMTiles layer with it) and `geom_type`.
- `getPlace(id, { slug })` pins the collection (no authority walk, no manifest fetch); a pinned lookup is not remembered
  for unpinned ones. `place_id` is unique per collection, not globally: `search` keeps one hit per (collection, place_id),
  `creditsFor` accepts search hits and `{ collection, place_id }` and credits every collection for a bare duplicate id.
- `listLayers` falls back to `${base}layers.json` when `${base}index/layers.json` answers 404 or 403 (an explicit
  `layersUrl` is used as given).
- index centroids of places cut at the antimeridian are computed on the unwrapped parts (`centroid[0]` may exceed 180, e.g. NMS:PMNM ~188 instead of a mid-Pacific average), same convention as the bbox.
- `bboxIntersects` / `search({ bbox })` understand unwrapped index bboxes whose east edge exceeds 180 (places cut at the
  antimeridian are indexed as e.g. 177..199).
- docs: `layers.json` `base_direct` (apps MAY rewrite canonical `pmtiles` URLs onto the redirect-free bucket host).
- Collections are now written with small parquet row groups, so a `getPlace` by id is a real range read (a few hundred kB
  instead of up to 30 MB for `mpa_inventory`). Republished as collection version 1.0.1; no client change needed.

## 0.1.0

- Initial release: `listLayers`, `getLayer`, `addLayer` / `removeLayer`, `search`, `getPlace`, `creditsFor`, `unwrapAntimeridian`.
