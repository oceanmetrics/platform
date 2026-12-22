# Changelog

## 0.4.0 (2026-12-22)

- **An ERDDAP grid named at run time.** `readErddapDataset(base, datasetId, { fetch?, jsonp?, signal? })` reads the dataset's
  `info/<id>/index.json` into the STAC Collection shape the gazetteer publishes for its own ERDDAP datasets, so `toDataset`,
  `lobeAxes`, `fetchTimeExtent`, `sliceSource` and an app's grid slot read a pasted dataset as a published one. With CORS,
  else as JSONP (`jsonpFetch`, `jsonpUrl`: NOAA CoastWatch's ERDDAP sends no CORS header); the route that worked comes
  back as `fetch` for every later request. A one-value `.parquet` probe says whether the server serves Parquet to the
  page; the levels of a depth axis are read (up to `MAX_LEVELS`, 200) and the one nearest the surface is the level drawn.
  The pure half is `parseErddapInfo`, `infoAxes`, `infoVariables`, `durationOf` (an average spacing as `P1D`, `P1M`, `P1Y`,
  `PT6H`), `erddapInfoUrl`, `griddapPageUrl`. Refused in a sentence (`ErddapSourceError` with a `code`): a table
  (tabledap), a grid with no time axis or no latitude and longitude axes or in another order, no such dataset, no answer
  a browser can read, another status, an answer that is not ERDDAP's.
- **`sliceSource` reads a server without Parquet** (`format: 'jsonp'`, as `toDataset` gives for `erddap:cors: false` or a
  server with no `.parquet`): each lobe's slab as ERDDAP's `.json` table, inserted with `Engine.insertRows` and read through
  the same `last_step` SQL (`rowsSlab`), the same cells as the Parquet route; the fetch defaults to `jsonpFetch` for a
  dataset that says `cors: false`. Before, it refused any format but Parquet.
- `ENGINE_VERSION` is 0.4.0: the `/cmems-arco` provenance and client tag name it.
- Size: the `engine` line 39 621 B (33 941 B at 0.3.0), budget unchanged.

## 0.3.0 (2026-12-21)

- New: `@oceanmetrics/engine/cmems-arco`, Copernicus Marine's ARCO stores read in the browser, on its own subpath (the
  root does not import it). `cmemsPlaceSeries({ product, dataset, variable, geometry, placeId?, depth?, start?, end?,
  onProgress?, signal?, ... })` finds the dataset in Copernicus Marine's STAC (the newest version, or the one named), reads
  its geoChunked Zarr store anonymously over HTTPS, only the chunks that hold the place, and gives the series: per time
  step `{ period, time, mean, sd, n }`, the unit, the cells inside and a provenance (product, title, DOI and citation,
  dataset id, version and part, item and store urls, the store's Last-Modified, the read time, level, windows, chunks,
  requests, bytes, method, engine). The rule is `om_extract.readers.copernicus` (the cells whose centres fall inside or on
  the boundary, one level, xarray's CF decoding, the mean and sample SD summed in numpy's pairwise order): equal to the
  last bit to om-extract on a synthetic store and to the published Florida Keys series on twelve live months. Also
  `seriesCsv`, `resolveArco`, `pickItem`, `cfTimes`, `grainOf`, `periodOf`, `levelIndex`, `pairwiseSum`, `centreCells`,
  `clearArcoCache`, `ArcoError` (`no-cells`, `no-values`, `refused`, `too-big`, `not-found`), `ARCO_METHOD`. Every
  request carries `x-cop-client=oceanmetrics-engine` and the version, as the Toolbox tags its own (`client: false` for
  none); never a user.
- New: the store reader it uses, `src/zarrV2.ts`: Zarr v2 consolidated metadata, C order, blosc with LZ4 and the byte
  shuffle or no compressor; another codec, the bit shuffle or a filter is refused by name. 8.8 kB gzip bundled for the
  whole subpath (its own size line, budget 13.5 kB); the `engine` line is unchanged.
- Dev: `hyparquet` and `hyparquet-compressors` for the live cross-check (`test/cmemsArcoLive.test.ts`, skipped with
  `OM_OFFLINE=1`).

## 0.2.0 (2026-12-20)

- Changed: `patientFetch` never asks a 404 again, ERDDAP's "Currently unknown datasetID" included; it retries a network
  error, a 429 and a 5xx only, and returns every other answer at once. A server that does not hold a dataset answers that
  404 every time, and it was asked six times, so a page waited about 8 s (4.5 s of pauses alone) before it could say the
  dataset is not there; now it is one request. `isRetryable` no longer reads the body. The mirror that once answered
  the same url 404 and 200 by turns (2026-10-23) is the case given up: a caller who wants it back passes
  `retryOn: async (r) => (await isRetryable(r)) || isUnknownDataset(r)`.
- New: `isUnknownDataset(res)`, whether an answer is ERDDAP's 404 "Currently unknown datasetID" (the body read from a
  clone), so an app can say "<host> does not have this dataset" instead of a bare 404.
- New: the time-axis reader (`timeAxis.ts`). `fetchTimeAxis(base, datasetId, { from?, to?, fetch?, signal? })` reads a
  gridded dataset's own steps from its ERDDAP (`<id>.json?time`, or a range of it; memoised per url, a failure
  forgotten, a 4xx thrown at once with the server's words) as a `TimeAxis`: every step's instant, its `t` (the day,
  `yyyy-mm-dd`, where no day holds two steps, else the instant), the median spacing and its word. `pickStep(axis, t)`
  is the step a `t` stands on: null or `latest` the last step, a year, month or day the first step inside it, else the
  nearest to its start (the earlier of two equally near), an instant the nearest, outside the record the first or last
  (`inPeriod` false); it gives the step's own instant to ask the server for, so the step drawn is the step said. Also
  `neighbours`, `parseTimeAxis`, `toTimeAxis`, `timeAxisUrl`, `periodOf`. Tested on the last ten steps of Coral Reef
  Watch's `dhw_5km` as PacIOOS answered them and on three synthetic axes (monthly at mid-month with a month missing,
  8-day, 6-hourly in epoch seconds) in `fixtures/timeaxis/`.
- New: `sliceCache(source, { keep = 8, axis? })`, the slice cache moved from the indicators viewer (`sharedSlices`: a step
  asked twice is fetched once, a fetch runs while any caller waits for it, the last `keep` held), now reading a `t` on
  the time axis (a day, its instant and its period share one slice, and the source is asked for the step's instant) and
  with `prefetch(t, { before = 1, after = 1, signal? })`: it warms the steps next to `t`, the next one first, one request
  at a time and only while no slice is being asked for. A slice of another step aborts the step it is fetching (asked
  again once the slice has landed); a slice of that step takes the request over. A newer `prefetch`, `cancelPrefetch()`
  or the signal ends it; it never rejects, and never fetches more than `keep - 1` steps.

## 0.1.4 (2026-12-20)

- Fixed: `gridMask()` with weights left out a cell that is partly inside an outline when no neighbouring cell has its
  centre inside, which happens where the outline is narrower than a cell (a coastal strip). The partial cells were looked
  for among the 8 neighbours of the inside cells only. On the Coral Reef Watch 5 km grid the Hawaiian Islands Humpback
  Whale sanctuary lost 3 of its 233 cells, with 15, 14 and 12 % of each inside it (0.33 % of the summed weight); Florida
  Keys and Channel Islands lost none. A cell is now weighed wherever a part's boundary passes through it. The weights of
  every cell found before are unchanged; a place's `n`, `mean`, `mean_wt` and `weight_sum` change only where cells were
  missing. om-extract's `mask.py` is a port of the same rule and needs the same change before its published statistics
  agree with a browser slice on such an outline.
- New cross-check against R: `fixtures/crosscheck/` holds the share of every grid cell inside three sanctuary outlines
  as `exactextractr` computes it, and one day of Florida Keys sea surface temperature statistics computed in R from
  ERDDAP's NetCDF. `test/crosscheck.test.ts` holds `gridMask()` and the `stats_daily` template to them. This check is
  what found the fault above.

## 0.1.3 (2026-12-20)

- Faster: `gridMask()` with weights on a part that has thousands of short holes. The 2025 Florida Keys outline (ONMS:FKNMS,
  105,418 vertices) is one part with 15,720 holes, 15,092 of them under 8 vertices, which `reduceRing` keeps whole, so
  every cell handed every one of them to the clip: 9.75 s on the 0.01 degree MUR lattice (315 x 145), with the tab frozen.
  A hole is now passed over by the box of its own vertices: 0.15 s. Chumash Heritage on the same lattice: 1.18 s to 0.05 s.
- The weights are the same to the last bit: a hole whose box misses a cell never added to its clipped area (it was dropped
  by `reduceRing`, or clipped to nothing). Checked cell by cell against 0.1.2 on the 18 sanctuary outlines at 0.05 and 0.01
  degrees (37 lobes, 280,209 cells), by the 15 parity fixtures om_extract tests against, and by a rule test that clips
  every cell against every ring of its row.
- New exports: `reduceBoxed`, `boxRings`, `ringBox` and the type `BoxedRings`. `reduceRings` is unchanged.

## 0.1.2 (2026-10-23)

- New: `patientFetch(url, init?, { tries = 6, delayMs = 300, maxDelayMs = 4000, onRetry?, retryOn? })`, the one rule for
  asking an ERDDAP request again when the server drops it (the places page and the indicators viewer each carried a copy).
  Retried: a network error, a 404 whose body says "Currently unknown datasetID" (the mirror answers the same url 404 and
  200 by turns), a 429 and a 5xx, after a pause of `delayMs` x the try, capped at `maxDelayMs`. Any other answer, a 4xx
  included, is returned at once. `init.signal` aborts it at once, between tries too; `onRetry` reports each retry (try,
  pause, reason, status). After `tries` failed tries it throws a `PatientFetchError` (an `ErddapUnreachable`, so the message
  names the host and the last status: "erddap.oceanmetrics.io did not answer (HTTP 503 Service Unavailable, 6 tries)"),
  with `status` and `cause`. Also exported: `isRetryable` (the default rule, for a `retryOn` that adds to it), `UNKNOWN_DATASET`.
  `fetchRetry` is unchanged. To get a `typeof fetch` for `lobeAxes`, `fetchTimeExtent` and `sliceSource`:
  `(u, init) => patientFetch(u as string, init)`.
- Differs from the two app copies on purpose: they returned the last response after the last try; this throws, and only a
  404 that names the unknown dataset is retried (they retried every 404).

## 0.1.1 (2026-10-23)

- Fix: `sliceSource().slice()` read the lobes' slabs without the `SELECT DISTINCT` that `runPreview` applies, so where two
  places' boxes overlap (Channel Islands and Chumash) every cell of the overlap came back twice. Regression test with two
  overlapping synthetic slabs.

## 0.1.0 (2026-10-23)

The browser engine, build week 2 step 2b: erddap-places' engine as a platform package, so the indicators Map's `grid`
slot and the live preview run the same SQL as the Python engine (`om_extract`).

- **Moved from erddap-places** (app 0.3.12): `gridMask` as `mask.ts` and `wkb.ts` byte for byte; `placeLobes` (now
  `lobes.ts`, reading a `LobePlace`); `erddap.ts` (`griddapUrl`, `griddapSliceUrl`, `tabledapUrl`, `pickFormat`,
  `fetchAxis`, `fetchSlab`, the constraint rules), `extent.ts`, `fetchRetry.ts` and `cells.ts` unchanged but for `.js`
  specifiers; `catalog.ts`'s pure functions as `dataset.ts` (`toDataset`, `valueExpr`, `statsTemplate`, `lobeLonSpan`,
  `resolveDataset` ...); the precompute's `window`, `chunks` and `chunkDaysFor` as `chunks.ts`, the two limits now options.
- **The SQL templates** in `sql/` (`stats_daily`, `stats_categorical`, `last_step`, `stats_tabledap`,
  `points_tabledap`), shipped as strings (`TEMPLATES`, generated by `scripts/sql-templates.mjs`), rendered by `render`.
- **`Engine`** over DuckDB-WASM (a peer, >= 1.29): `registerBuffer`, `insertMask` (Arrow IPC), `insertRows`, `exec`,
  `runTemplate`, `toParquet`, `dropFile`; the app passes `connect()`, and `connectBrowser(duckdb, bundles)` is the
  browser boot. `toRows` scales DECIMAL columns (DuckDB-WASM returns them unscaled).
- **The live preview**: `previewWindow`, `lobeAxes`, `lobeMasks`, `runPreview` (a chain of chunked griddap Parquet
  requests, `onChunk` in time order, abortable) and `sliceSource` (a `SliceSource` for `@oceanmetrics/map`'s `gridSlot`).
- Dependencies: turf 7.4.0 pinned (the parity fixtures record it); `@duckdb/duckdb-wasm` and `apache-arrow` as peers.
- Size budget set from a measurement: 26 794 B gzip, budget 40 000 B.
