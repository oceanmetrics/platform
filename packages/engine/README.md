# @oceanmetrics/engine

The browser engine of Ocean Metrics: a live series for any polygon × ERDDAP grid. The place mask (which grid cells a
polygon covers, with partial-area weights), the lobe split at ±180, the ERDDAP request URLs, the SQL templates shared
with the Python engine (`om_extract`), DuckDB-WASM as the statistics engine, the chunked live preview and the map's grid
slice; since 0.4.0 any ERDDAP grid named at run time (`readErddapDataset`, with CORS or as JSONP); and, on its own
subpath since 0.3.0, a place's series read from Copernicus Marine's ARCO stores (`@oceanmetrics/engine/cmems-arco`, below).
TypeScript, ESM.

```ts
import { Engine, connectBrowser, placeLobes, lobeAxes, runPreview, sliceSource, toDataset } from '@oceanmetrics/engine'
```

**One rule, two engines.** The browser (this package, DuckDB-WASM) and the precompute and extractions (`om_extract`,
native DuckDB in Python) run the same mask arithmetic and the same SQL text, and the tests hold them to it: the mask
reproduces the fixtures in `extract/tests/fixtures/mask/` row for row with `===`, and `sql/*.sql` are byte-identical to
`om_extract/sql/` (see "Tests").

**Consumers.** `indicators` is the first (build week 2 step 2c): its Map's `grid` slot reads `sliceSource()` and its
live preview runs `runPreview()`. erddap-places' code is the frozen original: the app keeps its own copies of these
modules until its redirect to indicators at the end of build week 2, and nothing here edits it.

## What moved

From `oceanmetrics/erddap-places` on 2026-10-23 (app 0.3.12, commit 3b1868a):

| here | from | what changed |
|---|---|---|
| `src/mask.ts` | `app/src/lib/gridMask.ts` | the partial-cell weights only (0.1.3): a hole is passed over by its own box, so a part with thousands of short holes no longer hands every one of them to the clip for every cell. Every other function is word for word, and the weights are the same to the last bit (the parity fixtures, written by the 0.1.2 text, still hold) |
| `src/wkb.ts` | `app/src/lib/wkb.ts` | nothing: byte for byte |
| `src/lobes.ts` | `app/src/lib/gazetteer.ts` `placeLobes`, `Lobe` | `placeLobes()` word for word; it reads `LobePlace` (`place_id`, `geometry`), the slice of the gazetteer's `Place` it uses |
| `src/erddap.ts` | `app/src/lib/erddap.ts` | `.js` import specifiers only |
| `src/extent.ts` | `app/src/lib/extent.ts` | `.js` import specifiers only |
| `src/fetchRetry.ts` | `app/src/lib/fetchRetry.ts` | `.js` import specifiers only |
| `src/patient.ts` | new (0.1.2): the retry the places page and the indicators viewer each wrote | `patientFetch(url, init?, { tries = 6, delayMs, onRetry?, retryOn? })`: asks each request again on a network error, a 429 or a 5xx, never on a 404 (since 0.2.0, "Currently unknown datasetID" included: `isUnknownDataset` names it); abortable through `init.signal`; throws a `PatientFetchError` (an `ErddapUnreachable` with the last `status`) after `tries` |
| `src/timeAxis.ts` | new (0.2.0) | `fetchTimeAxis` reads a dataset's own steps (`<id>.json?time`); `pickStep(axis, t)` is the step a `t` stands on (null: the last), with its instant to ask for; `neighbours` (below) |
| `src/sliceCache.ts` | the indicators viewer's `sharedSlices` (0.2.0) | `sliceCache(source, { keep, axis })` shares and holds slices as before, reads a `t` on the time axis, and `prefetch(t)` warms the steps next to it (below) |
| `src/cells.ts` | `app/src/lib/cells.ts` | nothing (`@oceanmetrics/map` `grid.ts` has its own port of `cellSquares`; `cellPoints` and `placeMapBounds` live here) |
| `src/dataset.ts` | `app/src/lib/catalog.ts` | the pure functions word for word (`toDataset`, `valueExpr`, `statsTemplate`, `lobeLonSpan`, `resolveDataset` ...); `loadDatasets` (reads the gazetteer's catalog.json) and `linkMismatch` (the app's wording) stay in the app |
| `src/chunks.ts` | `precompute/src/stats.ts` `window`, `chunks`, `chunkDaysFor`; `precompute/src/targets.ts` `MAX_CHUNK_DAYS`, `MAX_REQUEST_VALUES` | `chunks()` word for word; `chunkDaysFor()` takes the two limits as options (defaulting to 90 and 100,000); `window()` defaults to `'all'` (the precompute's `DAYS`) |
| `src/sql.ts`, `sql/*.sql` | `app/src/lib/sql.ts`, the repo-root `sql/` | the templates come from `src/sqlTemplates.ts`, generated from `sql/*.sql` by `scripts/sql-templates.mjs` (run by `npm run build`), instead of Vite's `import.meta.glob`; `lit` and `render` unchanged |
| `src/engine.ts` | `app/src/lib/engine.ts` | the app boots DuckDB, not the package: `new Engine(connect)` with `connect() -> { db, conn }`, and `connectBrowser(duckdb, bundles)` for a browser; no `engine` singleton; `toRows` scales DECIMAL columns (below) |
| `src/preview.ts` | new: the precompute's `maskLobe` and `computeOne` chunk loop, for the browser | |
| `src/cmemsArco.ts`, `src/zarrV2.ts`, `src/centres.ts` | new (0.3.0): `om_extract.readers.copernicus`'s rule, for the browser | the subpath `@oceanmetrics/engine/cmems-arco` (below) |
| `src/erddapInfo.ts`, `src/jsonp.ts` | new (0.4.0): a dataset named at run time | the info table into the gazetteer's collection shape, read with CORS or as JSONP (below) |

The moved tests came with them (`gridMask`, `wkb`, the lobe cases of `gazetteer`, `erddap`, `tabledap`, `extent`,
`sql`, `cells`, `catalog`, `maskPerf`, `fetchRetry`, and the precompute's `window`/`chunks`/`chunkDaysFor` cases), with
the fixtures `fixtures/{CINMS,FKNMS,HIHWNMS,PMNM}.geojson` (NOAA sanctuary boundaries), the Seascapes info table and ten
published STAC Collections (`fixtures/stac/`).

Not moved, and why:

- the live-network halves of `erddap.test.ts`, `extent.test.ts`, `catalog.test.ts`, `gazetteer.test.ts` and
  `maskPerf.test.ts` (PacIOOS, the gazetteer bucket): this package's tests run offline;
- `maskPerf.test.ts`'s Svelte-proxy case (`plainPlace` unwrapping `$state`): a Svelte concern, it stays in the app;
- the lobe cases on the gazetteer's `places.parquet` run here on the GeoJSON fixtures instead (the same PMNM and FKNMS);
- the gazetteer readers (`loadPlaces`, `placeGeometry`, `unionBbox`, `placeBbox`): they read the places gazetteer
  (`@oceanmetrics/places`), not a grid;
- the precompute's disk cache (`planChunks`, `computeOne`, `maskKey`, the provenance): Node only, they belong to the
  precompute (now `om_extract`);
- the tabledap run (`pointMask` and `tabledapUrl` moved; the preview is griddap only, as the vision's row is).

## The time axis and the slice cache

A time control offers the steps the server holds, not a calendar: a monthly record held at mid-month, an 8-day record,
a daily record with a day missing, a step at 09:00Z. `fetchTimeAxis` reads them from the dataset's own ERDDAP, and the
slice cache asks the server for exactly the step a `t` stands on and warms the steps next to it.

```ts
import { fetchTimeAxis, patientFetch, pickStep, sliceCache, sliceSource } from '@oceanmetrics/engine'

const fetch = ((u, init) => patientFetch(String(u), init)) as typeof globalThis.fetch
const axis = await fetchTimeAxis(ds.baseUrl, ds.datasetId, { fetch })   // every step; { from: '2024-01-01' } for the tail
axis.ts.at(-1)                     // '2026-12-19': the Latest step's t
pickStep(axis, '2024-03')          // { index, t: '2024-03-16', at: '2024-03-16T12:00:00Z', day, inPeriod: true }

const slices = sliceCache(sliceSource({ ... }), { axis })
const cells = await slices.slice(t)            // the step on the map (null: the latest)
void slices.prefetch(t, { before: 1, after: 2 })  // then the steps next to it, while nothing else is asked for
```

- `pickStep(axis, t)`: null (or `latest`) is the last step; a year, month or day is the first step inside it, else the
  step nearest its start, the earlier of two equally near; an instant is the nearest step; before the first step it is
  the first, after the last the last (`inPeriod` false). ERDDAP answers a date with the nearest step, so on a monthly
  record at mid-month the first of March would draw February: ask for `at`, the step's own instant.
- `t` of a step (`axis.ts`): its day where no day holds two steps (links say `t=2026-12-19`), else its instant.
- The prefetch never stands in the way of the slice on the map: one request at a time, only while no slice is in
  flight; a slice of another step aborts the step it is fetching (asked again afterwards), a slice of the same step takes
  its request over. A newer `prefetch`, `cancelPrefetch()` or its `signal` ends it; it never rejects; it fetches at most
  `keep - 1` steps, so the slice on the map stays held. Call it after the slice on the map has drawn.

## Copernicus Marine's stores read in the browser (`/cmems-arco`)

Since 0.3.0, a place's series of a Copernicus Marine variable with no login and no server: the dataset is found in
Copernicus Marine's STAC (`https://stac.marine.copernicus.eu/metadata/<product>/product.stac.json`, then the dataset's
versioned item), and its geoChunked Zarr store (the ARCO store the Copernicus Marine Toolbox reads) is read anonymously
over HTTPS, only the chunks that hold the place's cells. Its own subpath, so an app that never offers it pays nothing:

```ts
import { cmemsPlaceSeries, seriesCsv, ArcoError } from '@oceanmetrics/engine/cmems-arco'

const s = await cmemsPlaceSeries({
  product: 'GLOBAL_MULTIYEAR_PHY_001_030', dataset: 'cmems_mod_glo_phy_my_0.083deg_P1M-m', variable: 'thetao',
  geometry: place.geometry,          // GeoJSON or WKB, split at ±180 as the gazetteer publishes it
  placeId: 'MRGID:8371',
  depth: 'surface',                  // or metres down: the level nearest
  start: '2020', end: '2024-06',     // optional: the whole record when absent
  onProgress: (p) => bar(p.stage, p.done, p.total, p.bytes),
  signal,
})
s.rows      // [{ period: '1993-01', time: '1993-01-01T00:00:00.000Z', mean: 23.11, sd: 1.44, n: 1849 }, ...]
s.cells     // 1867: the cells whose centres fall inside
s.unit      // 'degrees_C'
s.provenance // product, title, DOI and citation, dataset id, version and part, the item and store urls, the store's
             // Last-Modified, the read time, the level, the windows, chunks, requests and bytes, the method, the engine
seriesCsv(s) // place_id,product,dataset_id,dataset_version,variable,unit,depth_m,period,mean,sd,n_cells
```

**The rule is om-extract's**, the reader of the series published under
`storage.oceanmetrics.io/indicators/producers/cmems/` (`om_extract.readers.copernicus`), so the two agree to the last bit
on the same cells: the cells whose **centres** fall inside the polygon or on its boundary (shapely's `intersects_xy`;
`centreCells` in `src/centres.ts`, a scanline that counts a centre on an edge or a vertex, where the mask's `gridMask`
leaves the top edge out), a cell counted once; one depth level (the surface: the level nearest 0 m); xarray's CF
decoding (fill and `missing_value` to NaN, `raw * scale_factor + add_offset` in float64); per step the mean of the cells
with a value and their sample SD, summed in numpy's pairwise order (`pairwiseSum`). A place across ±180 has its eastern
lobe's cells first, as om-extract's windows.

**The store reader is ours** (`src/zarrV2.ts`, 1.8 kB gzip bundled): Zarr v2 with consolidated metadata, C order, no
filters, uncompressed or blosc with LZ4 and the byte shuffle (every geoChunked store of the global physics and
biogeochemistry products, checked 2026-12-21: `int16` with scale and offset, `float32`, time in hours since 1950).
Another codec, the bit shuffle or a filter is refused by name, never misread. Zarrita with a blosc WASM was 208 kB gzip
for the same reads.

- **What is read:** the product's STAC, the item, `.zmetadata` and the axes once a page (memoised; a failure is
  forgotten), then the chunks of the variable that hold the cells inside: for the Senegal EEZ's surface temperature,
  the whole record (1993 on, 406 months), 18 chunks and 12.4 MB in 3.7 s from Node. A key the store does not hold
  answers 403 (S3's AccessDenied: an all-fill chunk is never written), read as fill and counted in
  `missingChunks`; a store that refuses every chunk is `ArcoError('refused')`, never an empty series. Six chunks at
  once (the store speaks HTTP/1.1); over `maxChunks` (400) is `too-big` before any chunk is read.
- **The client tag:** every request carries `x-cop-client=oceanmetrics-engine&x-cop-client-version=<version>`, the
  query parameters the Copernicus Marine Toolbox adds to its own reads for Copernicus Marine's monitoring (the Toolbox
  adds `x-cop-user` too, which this never sends). `client: false` sends none.
- **Errors** are `ArcoError` with a `code`: `no-cells` (om-extract's words: the place is too small for this grid),
  `no-values` (land), `refused`, `too-big`, `not-found` (no such product, dataset, version or variable). A network error, a
  429 or a 5xx is asked again (`patientFetch`, four tries).
- **Terms:** the data are Copernicus Marine Service Information under its licence (the STAC says `proprietary`);
  the provenance's `citation` is the one om-extract writes. The Toolbox's documentation says a Copernicus Marine account
  is needed to download data; these reads, like the Toolbox's own, are anonymous at the HTTP level.

## A grid dataset named at run time (0.4.0)

A person pastes an ERDDAP dataset's address (`@oceanmetrics/map` `parseLayerUrl` gives the server's base and the dataset
id); `readErddapDataset(base, datasetId, { fetch?, jsonp?, signal? })` reads its `info/<id>/index.json` into the STAC
Collection the gazetteer publishes for its own ERDDAP datasets (`erddap/<id>/collection.json`), so `toDataset`, `lobeAxes`,
`fetchTimeExtent`, `sliceSource` and an app's grid slot read it as they read a published one. It resolves
`{ collection, cors, fetch }`: `fetch` is the route that worked, to pass to every later request to that server.

- **CORS, else JSONP.** The info is asked for with the given fetch; when that throws (no `Access-Control-Allow-Origin`, as
  NOAA CoastWatch's ERDDAP sends none) the same request goes as JSONP (`jsonpFetch`: a `<script>` with ERDDAP's `.jsonp=`
  callback, resolved as a `Response`; ERDDAP serves `.json` with a callback on every endpoint), and `cors: false`.
- **The slices.** With CORS, a one-value `.parquet` request tells whether the server serves Parquet to the page
  (`erddap:formats`); without CORS or without Parquet, `toDataset` gives `format: 'jsonp'` and `sliceSource` reads each
  lobe's slab as ERDDAP's `.json` table (the rows inserted with `Engine.insertRows`; `rowsSlab` casts the time to a
  TIMESTAMP, the axes and value to DOUBLE and a missing value to NULL) through the same `last_step` SQL: the same cells
  as the Parquet route, to the last bit on the test slab.
- **The collection** (`parseErddapInfo`, pure): title, summary, the producer (`creator_name`, else `institution`) and the
  host as providers, the dataset's licence text as `erddap:license` (`license: 'other'`), the producer's page (`infoUrl`,
  https only) and the griddap page as links; the time extent and step (`durationOf`: the average spacing as `P1D`, `P8D`,
  `P1M`, `P1Y`, `PT6H`), the latitude and longitude extents and steps, `erddap:lat_descending` from the sign of the
  latitude's spacing, `erddap:lon_range` as the server has it (0..360 kept; the bbox in -180..180); a fourth axis between
  time and latitude as a vertical dimension with its values (read with `fetchAxis` up to `MAX_LEVELS`, 200) and the level
  nearest the surface as `erddap-places:depth`; the data variables on the grid's axes with their units and long names.
- **Refused in a sentence** (`ErddapSourceError`, `code`): a table (no dimensions: tabledap, `not-grid`); a grid with no time
  axis, axes not named latitude and longitude, or another order or more axes (`unsupported`); no such dataset (404,
  `not-found`); no answer a browser can read (`no-access`); another status (`http`); not ERDDAP's answer (`unreadable`).

Metadata read this way is someone else's text: render it as text, never as HTML. `test/moved.test.ts` is untouched: the
moved modules (`erddap.ts`, `extent.ts`, `fetchRetry.ts`) are unchanged; the new code is `erddapInfo.ts`, `jsonp.ts` and
the rows route in `preview.ts`. Tests: `src/erddapInfo.test.ts` (hand-written info tables in coastwatch's forms),
`src/jsonp.test.ts` (a stub document), `test/preview.test.ts` "sliceSource over JSON rows".

## The SQL contract shared with Python

Five templates in `sql/`, rendered by `render(name, params)` (`{{expr}}`, `{{slab}}` and `{{mask}}` spliced as they
are, any other param quoted as a literal by `lit`):

| template | over | one row per | columns |
|---|---|---|---|
| `stats_daily` | a griddap slab | UTC day | `date, n, mean, mean_wt, sd, min, max, p10, p90, weight_sum` |
| `stats_categorical` | a categorical griddap slab | day × class | `date, class, n, weight, fraction, percent_cells` |
| `last_step` | a griddap slab | masked cell of the last step | `date, latitude, longitude, weight, value` (value NULL where the step has no data) |
| `stats_tabledap` | a tabledap slab | month | `date, n, n_casts, mean, sd, min, max, p10, p90` |
| `points_tabledap` | a tabledap slab | station | `latitude, longitude, weight, value, n, date` |

- `{{expr}}` is the value expression over the slab alias `s` (`valueExpr()`: `s."CRW_SST"`, or `(s."analysed_sst" -
  273.15)` for Kelvin); `{{slab}}` a registered Parquet file or a subquery; `{{mask}}` a table of `latitude, longitude,
  weight` (0, 1].
- The join is an exact equality on `ROUND(x, 3)` (grids) or `ROUND(x, 5)` (stations): ERDDAP's axis is float32 in the
  Parquet, the mask float64.
- Days come from `epoch_ms(time)`, because DuckDB-WASM ships without ICU (`TIMESTAMPTZ::DATE` is unimplemented there).
- `om_extract/sql/` carries byte-identical copies of `stats_daily`, `stats_categorical` and `last_step` (the tabledap
  two have no Python reader yet); `test/sql.test.ts` compares the bytes when the extract and erddap-places checkouts sit
  beside platform. A change to a template is a change in all three repos.

## The preview rule

```ts
const ds    = toDataset(collection)                         // a STAC erddap/* Collection
const v     = ds.variables[0]
const lobes = placeLobes(place)                             // one griddap request per lobe
const axes  = await lobeAxes(ds, lobes, { signal })         // each lobe's axis vectors from the server
const { cells } = lobeMasks(ds, lobes, axes)                // mask once, share it with the slice
const run = await runPreview({
  dataset: ds, variable: v, axes, mask: cells, t0: '2016-01-01', t1: '2026-10-20', engine, extent, signal,
  onChunk: (rows, chunk) => chart.append(rows),             // oldest first, as each lands
})
```

- **The chunk rule is the precompute's.** `previewWindow(cells, stepDays, { maxValues = 100_000, maxDays = 90 })` is
  `chunkDaysFor`: at most 90 time steps a request (a coarser grid counts its own steps: 90 months of a monthly product),
  shrunk so one request (one lobe) stays under 100,000 values (extractr's `n_max_vals_per_req`), never under one step.
  `cells` is the largest lobe's lon × lat axis cells. A long window is `chunks(t0, t1, days)`, consecutive and
  non-overlapping.
- **Each chunk is the precompute's chunk.** One griddap Parquet request per lobe (`griddapUrl`, the lobe's axes as the
  bounds, the extent's own instants at the window's two ends via `timeInstant`), registered in DuckDB-WASM, read as
  `(SELECT DISTINCT * FROM read_parquet([...]))`, aggregated with `stats_daily` or `stats_categorical`
  (`statsTemplate(v)`), then dropped.
- **Drawn as they land, in time order.** Up to `concurrency` (default 2, the precompute's) requests are in flight, the
  next chunk fetched while this one aggregates, and `onChunk` is called strictly in time order. A step that two chunks
  snap onto (a coarse axis) is given once, as the precompute's DISTINCT merge does. `date` comes back as `yyyy-mm-dd`.
- **Abortable.** `signal` cancels the in-flight requests, nothing after the abort reaches `onChunk`, and the promise
  rejects with the signal's reason. The run's mask table (`preview_mask_<n>`) and slabs are dropped either way.
- Griddap and Parquet only: a tabledap dataset or a server without Parquet (`pickFormat` gave `csvp` or `jsonp`) is
  refused with a message. A mask with no cells asks the server nothing.

**The map's slice.** `sliceSource({ dataset, variable, lobes | mask, axes, engine, extent })` is a `SliceSource` for
`@oceanmetrics/map`'s `gridSlot(spec, source)`: `slice(t)` fetches the one step `t` (a day or an ISO instant;
`null` is the extent's end, or ERDDAP's `last` without an extent) of every lobe and returns `last_step`'s rows as
`{ lat, lon, value, weight }`, the mask's own centres, a cell without data kept with `value: null`. The mask goes into
the engine once, at the first slice. The slabs of the lobes are read as `SELECT DISTINCT *` (as `runPreview` does), so a
cell inside two overlapping boxes (Channel Islands and Chumash) comes back once, not twice (0.1.1); the mask you pass is
the places' union and must hold each cell once.

## DuckDB-WASM: the peer and the worker setup

`@duckdb/duckdb-wasm` (>= 1.29, < 2; the apps pin 1.29 or 1.32) and `apache-arrow` (>= 17, which DuckDB-WASM itself
depends on) are peer dependencies: the package imports only `apache-arrow` at run time (the mask's Arrow IPC insert)
and never loads DuckDB itself. The app owns the bundles and the Web Worker, and hands the engine a `connect()`:

```ts
// a Vite app: the wasm and worker files served from the app's own origin
import * as duckdb from '@duckdb/duckdb-wasm'
import ehWasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url'
import ehWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url'
import mvpWasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url'
import mvpWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url'
import { Engine, connectBrowser } from '@oceanmetrics/engine'

export const engine = new Engine(() => connectBrowser(duckdb, {
  mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
  eh : { mainModule: ehWasm,  mainWorker: ehWorker  },
}))
```

`connectBrowser` is erddap-places' boot: `selectBundle` (eh where the browser has exceptions, else mvp), a `Worker` on
the bundle's worker script, `AsyncDuckDB.instantiate`, one connection. `new Engine()` connects at once, so construct
it (or `import()` the module that does) when the app first needs it, keeping the 7 MB of WASM off the first paint. One
connection, and every call queued on one promise chain: a query never runs before an earlier insert has finished. Any
`{ db, conn }` with the methods `DuckDbLike` and `DuckConnLike` name works; the tests use the node-blocking bundle
(`test/helpers/nodeDb.ts`).

`toRows` scales DECIMAL columns: DuckDB-WASM hands a DECIMAL back as its unscaled integer, so erddap-places' engine
would have read `points_tabledap`'s `1.0 AS weight` as 10 (the app reads `n` there, so nothing on screen was wrong).

## Size

`npm run size` measures the gzipped sum of `dist/**/*.js` (comments included, before an app minifies): 26 794 B on
2026-10-23 at 0.1.0, budget 40 000 B (about 1.5×); 33 941 B at 0.2.0 (the time axis and the slice cache), budget unchanged. 39 621 B at 0.4.0
(`erddapInfo.js` 4 563 B and `jsonp.js` 1 487 B with their comments, the rows route in `preview.js`), budget unchanged and
379 B left: the next addition needs a trim or a reason here. Bundled and minified, the run-time reader with JSONP is 4.2 kB gzip. Only this package's own modules count: DuckDB-WASM and Apache
Arrow are peers, and turf is a dependency the app's bundler adds (as `@oceanmetrics/map`'s geotiff is). The five SQL
templates do count (`sqlTemplates.js`, 2 285 B on their own).

What an app pays, bundled and minified with its dependencies (rolldown, gzip -9, `apache-arrow` and
`@duckdb/duckdb-wasm` external, 2026-10-23):

| entry | gzip |
|---|--:|
| the URLs and the dataset (`griddapUrl`, `tabledapUrl`, `pickFormat`, `fetchTimeExtent`, `toDataset`, `chunks`) | 2.6 kB |
| the mask (`gridMask`, `placeLobes`, `wkbToGeoJSON`, with turf) | 5.7 kB |
| the preview and the slice (`Engine`, `connectBrowser`, `placeLobes`, `lobeAxes`, `runPreview`, `sliceSource`, `toDataset`) | 12.7 kB |
| everything | 16.2 kB |

`@oceanmetrics/engine/cmems-arco` (0.3.0) has its own line, `engine/cmems-arco` (`scripts/cmems-arco-size.mjs`): the
entry bundled alone and minified, 8 819 B gzip on 2026-12-21 (20 728 B minified; the Zarr and blosc reader 1.8 kB, the
centre rule 0.5 kB, the lobes, the WKB reader and the patient fetch it shares with the root 2.2 kB), budget 13 500 B
(about 1.5×). Its own dist files (`cmemsArco.js`, `zarrV2.js`, `centres.js`, 12 554 B with comments) are left out of the
`engine` line, which stays 33 941 B: the root never imports them (`test/cmemsArco.size.test.ts`).

## Tests

`npm test` from the repo root. One test per rule with synthetic fixtures and no network (the one live test says so):

- **Parity with Python** (`test/parity.test.ts`): the 15 cases of `extract/tests/fixtures/mask/*.json.gz` (written by
  erddap-places' TypeScript through `make_expected.mjs`, and reproduced by `om_extract.mask`): the same WKB through
  `wkbToGeoJSON`, `placeLobes` and `gridMask` gives the same lobes and every row (76,774 in 18 lobes) in order, weights
  by `===`. The fixtures' recorded sha256 of `gridMask.ts`, `wkb.ts` and `placeLobes()` must be those of this package's
  sources, and turf's version theirs. Skipped, with the reason, when the extract checkout is not beside platform
  (`OM_EXTRACT_DIR` overrides) or when this CPU's `Math.sin` differs from the fixtures' arm64 generator
  (`v8_sin.json.gz`).
- **The originals** (`test/moved.test.ts`): the modules against erddap-places, byte for byte or function for function,
  when that checkout is beside platform (`OM_ERDDAP_PLACES_DIR` overrides).
- **The SQL** (`test/sql.test.ts`): `sqlTemplates.ts` is current, `sql/` is byte-identical to erddap-places' `sql/` and
  `om_extract/sql/`, and erddap-places' `sql.test.ts` cases (they ran the native duckdb CLI) run in DuckDB-WASM.
- **The engine** (`test/engine.test.ts`): on `fixtures/slabs/stats_3x3x2.parquet` (extract's `test_stats.py` slab,
  written by pyarrow with float32 axes: `python fixtures/slabs/make_slabs.py`) and its diagonal mask, `stats_daily`,
  `stats_categorical` and `last_step` give that test's hand-computed rows exactly; the queue survives a failed query;
  DECIMAL is scaled; `connectBrowser` boots in order.
- **The preview** (`test/preview.test.ts`): an injected fetch serves the slabs cut by a second DuckDB-WASM: the chunk
  boundaries (90 days, the value cap), `onChunk` in time order when a later chunk lands first, two lobes unioned
  DISTINCT, a snapped step given once, the Python numbers through the whole chain, abort mid-chain and during a hung
  request, the slice rows, `slice(null)`.
- **The time axis** (`src/timeAxis.test.ts`): on `fixtures/timeaxis/` (the last ten steps of `dhw_5km` as PacIOOS
  answered them on 2026-12-20, and three synthetic axes: monthly at mid-month with a month missing, 8-day, 6-hourly in
  epoch seconds): the url, the parse, every `pickStep` rule, `neighbours`, and the fetch (shared, a failure forgotten, a
  404 asked once, a caller's abort).
- **The slice cache** (`src/sliceCache.test.ts`): the four cases that came with it from the indicators viewer, a `t`
  read on the axis, and the prefetch on a source that answers when told to: the order, waiting for the slice on the map,
  giving way to a slice of another step, a slice taking its request over, the three ways it ends, a failed step, the bound.
- **The retry** (`src/patient.test.ts`): a 404, "Currently unknown datasetID" included, is one request with no pause
  (the regression of 0.2.0).
- **Copernicus Marine's stores** (`test/cmemsArco.test.ts`, 0.3.0): on `fixtures/arco/` (a synthetic Zarr v2 store as
  Copernicus Marine lays theirs out, blosc LZ4 with the byte shuffle, an `int16` variable with scale, offset and fill on
  an elevation axis and a `float32` one, land, a month with no value, an all-fill chunk never written; a MultiPolygon
  with a hole, edges on a row and a column and a vertex on a centre; a two-version STAC), written by
  `fixtures/arco/make_fixture.py` with om-extract's own `windows` and `cell_means` over the store as xarray opens it:
  every step's mean, SD and cell count and the windows are equal with `toEqual` for four cases (the surface, a level, a
  time range, the `float32` variable). Then the chunks read (only those of the place, a missing one counted), the client
  tag on every request, the memo, the progress, the CSV, each `ArcoError`, a 503 asked again, an abort, numpy's pairwise
  sum, `pickItem`, `cfTimes`, the grain and the level. The blosc frames numcodecs wrote (several blocks, splits, no
  shuffle, a plain copy) decode to their arrays and zstd and the bit shuffle are refused (`src/zarrV2.test.ts`); the
  centre rule on each boundary case and the fixture place against shapely's cells (`src/centres.test.ts`).
- **The cross-check, live** (`test/cmemsArcoLive.test.ts`, skipped with `OM_OFFLINE=1`): twelve months (2025) of the
  Florida Keys (`ONMS:FKNMS`, the polygon the published file names) read from Copernicus Marine's stores against the
  published series under `storage.oceanmetrics.io/indicators/producers/cmems/`: sea water potential temperature (157
  cells, `int16`) and chlorophyll (18 cells, `float32`), every month's mean and SD within 1e-9 (equal to the last bit
  on 2026-12-21: largest difference 0), the cell count and the dataset version the published provenance's.
- the moved unit tests beside each module in `src/`.

## Licence

MIT, Copyright (c) 2026 Ocean Metrics LLC. The sanctuary boundary fixtures are NOAA Office of National Marine
Sanctuaries data (public domain).
