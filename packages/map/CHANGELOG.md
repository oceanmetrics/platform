# Changelog

## 0.10.3 (2026-12-24)

- `<om-ramp>` shows more numbered ticks by itself: three on a phone (the ends and the middle, `(max-width: 599px)`) and five
  on a larger screen (the quarters too), so the middle value is always read off the bar (asked for by Frank Muller-Karger).
  A narrow bar whose five labels would touch shows three, and two if three would; the count is measured again when the bar's
  width or the screen changes. `ticks` is `auto` by default; `2`, `3` or `5` holds a count, as `2` and `3` did before.
- `log` (attribute and property): the bar's values run on a log scale, so its middle ticks are the geometric steps
  (1, 10, 100, 1000, 10000), where their colours are. A value at or under 0 keeps the linear steps.
- `rampTicks(min, max, units, n, format, log)` takes any count; `rampTickCount(narrow)`, `rampTicksFit(boxes)` and
  `RAMP_NARROW` are the rules the element uses.

## 0.10.2 (2026-12-23)

- Fixed: `<om-ramp>`'s boolean properties (`choose`, `quiet`, `noReverse`) read `''` as on, as the attribute's presence is.
  Svelte sets a defined element's property in place of its attribute, so `choose=""` became `!!''`, false: the bar did not open
  its chooser when the element was defined before the host rendered it (seen in the Atlas, whose layer legend loads the element
  first; on the places pages and the Dashboards Map it hung on which loaded first). `'false'`, `false`, `null` and `undefined`
  are off. Nothing else changes.

## 0.10.1 (2026-12-23)

- Fixed: with the layer's own palette drawn (no palette chosen), **Reversed** turned only the list round and left the map as it
  was; it now turns the palette drawn round (`palettechange` with `<default>_r`), and pressed again goes back to the layer's own
  (`''`). Seen on the Dashboards Map, where the bar shows the layer's own palette until one is chosen.
- The chooser's text is in the host's sans-serif (`--om-ramp-menu-font`, else `--font-sans`), not the monospace a host may give
  the bar's ticks.

## 0.10.0 (2026-12-23)

One control in every app (Ben: "We need consistency across apps"). A click or a tap on the colour bar opens one chooser:
the palettes, Reversed, and the colour scale, the same in the places pages, the Dashboards Map and the Atlas. Nothing is
removed; a host of 0.9.0 that sets only `choose` gets the palettes as before.

- `<om-ramp>`'s menu is a chooser (`role="dialog"`, the palettes its `listbox`). Given `scale-modes` (`day place dataset
  custom`, or a tile layer's `dataset custom`), it adds the colour scale under the palettes: each mode with its range and
  where it comes from, in `@oceanmetrics/map/scale`'s words; a mode that cannot be had disabled with the reason; Custom
  opens two fields filled with the range drawn, checked (`checkCustom`) before they apply. A choice sends **`scalechange`**
  (`detail.scale`: the link value, `place`, `dataset`, `20:30`, or null for this day) and closes the chooser. The host
  keeps the link and the slot and hands back `scale` (the value drawn), `scale-context` (the ranges it read: a
  `ScaleContext`, as a property or JSON) and `scale-note` (why no mode can be chosen now: the difference of two periods).
  `chooseropen` says it opened (a moment to read the ranges). A bar with `scale-modes` and without `choose` opens the
  colour scale alone.
- The colour scale's section is `rampScaleMenu.ts`, its own chunk, `import()`ed the first time an element is given scale
  modes, so `@oceanmetrics/map/ramp/define` stays in its budget (a new line, `map/ramp scale`).
- On a phone: a tap opens the chooser on `pointerup` (touch and pen), not on a click a browser may hold back; the click
  that follows is not a second press. The bar's hit area is 12 px taller than the bar. The chooser is never taller than the
  room above or below the bar and scrolls inside; with a colour scale it is up to 20 rem wide (`100vw - 16px` on a phone).
- Hardening: the focus moves into the chooser without scrolling the page (`preventScroll`), and a scroll inside it (the long
  list of All palettes) no longer closes it; a page scroll or resize still does, unless a custom field is being typed in.
- `ScaleChangeDetail` is exported by `./ramp`.
- Copernicus Marine: `CmemsSlot.ownRange()`, the layer's own range beside a custom one (its GetLegend for the style without
  `range:`, else the capabilities'), so a chooser can show the Whole dataset range while a custom pair is drawn.

## 0.9.0 (2026-12-23)

The colour scale in every app: what the Dashboards Map and the Atlas need beyond map 0.8.0, and one reader of a place's
statistics for all of them (moved from the places site, which read them first). Nothing is removed; a host of 0.8.0 is
unchanged.

- New subpath **`@oceanmetrics/map/scale/read`** (`scaleRead.ts` and `statsItem.ts`; hyparquet and fzstd, dependencies
  already; its own size line): `readPlaceRange({ root, dataset, variable, ids, fetch })` (the place's statistics Item, the
  first of `ids` that has one, then only its parquet's footer by one 16 kB suffix range request through `openRangeFile`;
  its columns only for a file written without column statistics; a name from the Item's title), `readDatasetRange({ baseUrl,
  dataset, variable, unit, fetch })` (the ERDDAP's `info/<dataset>/index.json` on the route given), `scaleReads()` (each
  answer kept for the page, a failure said as `statsFailed` or `datasetFailed` and forgotten), and the Item rules
  `statsItemId`, `statsItemUrls`, `StatsItem`, `statsRecordUrl`, `findStatsItem`, `itemPlaceName`, `FOOTER_BYTES`.
- `parquetCodecs.ts`: `COMPRESSORS` (ZSTD through fzstd) moved out of `parquetFile.ts`, which still exports it, so
  `openRangeFile` no longer brings fzstd; the reader above loads it by `import()` only for a file read by its columns.
- `scaleLink.ts`: the modes and the link key (`ScaleMode`, `SCALE_MODES`, `ScaleChoice`, `DAY_SCALE`, `SCALE_PARAM`,
  `parseScale`, `formatScale`, `linkNumber`, `readNumber`, `validRange`) moved into a module with no imports, unchanged and
  still exported by `./scale`; `@oceanmetrics/map/layers` now exports `parseScale`, `formatScale`, `SCALE_PARAM`,
  `ScaleChoice` and `ScaleMode` too, so a first load reads `scale=` for 425 B (its own size line) without the words.
- `./scale`, several places drawn: `unionPlaceRanges(reads)` (the lowest and highest over the places that have a record,
  their first and last day, `count` and `missing`; null while any is read; with none, the first reason), `PlacesRange`,
  `placesWords` ("the 3 places drawn (2 more have no published statistics)"); `RecordBasis` gains `mixed` and
  `placeRangeWords` says it.
- `./scale`, a layer drawn by a tile server: `DatasetSource` gains `provider` and `DatasetRange` an optional `by`;
  `providerRange(min, max, by)` (Copernicus Marine's GetLegend range as a dataset range), `TILE_SCALE_MODES`
  (`dataset`, `custom`), `scaleWithin(choice, modes)` (a mode the layer does not offer reads as its first),
  `scaleOptions(context, modes?)` lists only the modes given; `datasetRangeWords` says the provider's range.
- `SCALE_WHY` gains `noPlace` (no place selected) and `anomaly` (a compare's difference keeps its symmetric scale).
- Copernicus Marine, a custom range: `withStyleRange(style, [min, max])` (the style's `range:` replaced or added; the WMTS
  draws its tiles and its GetLegend over it and clamps beyond, checked live on 2026-12-23), `styleFor(layer, palette,
  range?)`, `cmemsSlot`'s `range` option and `CmemsSlot.range()` / `setRange(pair | null)`; `scaleText` says "a custom range,
  drawn by Copernicus Marine".

## 0.8.0 (2026-12-23)

The colour scale's range. A reader asked whether the scale under a grid is rescaled every day: it is (the colours stretch
over each slice's own range, so the Florida Keys' SST read 22.2 to 27.1 °C on one day and another range the next), and
that stays the default. A grid can now be held to the place's whole record, the whole dataset or a custom pair, the same
rules and words in every app. Nothing is removed and nothing changes for a host that passes no `domain`.

- New subpath **`@oceanmetrics/map/scale`** (`scale.ts`; not in the index; no dependency, no side effect; its own size
  line, `scripts/scale-size.mjs`):
  - the modes and the link: `ScaleMode` (`day`, `place`, `dataset`, `custom`), `SCALE_MODES`, `ScaleChoice`, `DAY_SCALE`,
    `SCALE_PARAM` (`scale`), `parseScale` (no key, `day` or anything unread is this day; `<min>:<max>` a custom pair,
    checked), `formatScale` (null for this day, so the link drops the key), `linkNumber`, `readNumber` (a typographic
    minus read), `validRange`;
  - the domain: `domainFor(mode, { slice, place, dataset, custom })`, the pair a fixed mode holds the slot to, else the
    slice's own range, else null (what `gridSlot`'s `domain` returns); `scaleHolds`;
  - the place's whole record: `footerExtremes` (a statistics parquet's footer statistics, every row group, the `date`
    column's first and last day), `rowExtremes` (the same from rows, for a file written without them), `RECORD_COLUMNS`,
    `placeRange` (the daily lowest and highest cell value `min`/`max`, else the area-weighted daily mean `mean_wt`, else
    `mean`; `basis` says which), `recordYears`, `placeRangeWords`;
  - the whole dataset: `erddapDatasetRange(info, variable, unit)` (an ERDDAP `info/<dataset>/index.json`: `colorBarMinimum`
    and `colorBarMaximum` when both make a range, else `actual_range`; a variable in kelvin moved by `KELVIN_OFFSET`,
    273.15, as the engine draws it in °C; `source` and `converted` say which), `datasetRangeWords`;
  - what cannot be had: `ScaleUnavailable`, `SCALE_WHY` (a layer added from a URL, no statistics, shares by class, a read
    that failed, no range stated), `ScaleRead`, `isUnavailable`;
  - the words: `SCALE_TITLE` ("Colour scale"), `scaleLabel` ("This day" or "This month", "This place, whole record",
    "Whole dataset", "Custom"), `scaleOptions` (each mode with what it is, its numbers, and why it is disabled when it is),
    `scaleLine` (the legend's line: the range held and where it comes from, or that the colours change from day to day,
    or why a fixed mode fell back), `outsideLine` (cells beyond the range take its end colours), `rangeText`,
    `checkCustom` (both finite, min below max, the field at fault named), `customPrefill`.
- `GridSlot.outside()` and `outsideCounts(values, range)` (index): the cells of the last slice below and above the range
  drawn (a value on an end is inside); null for classes. MapLibre's `interpolate` clamps, so those cells take the end
  colours; the legend says how many.
- `rampNumber` moved to its own module (`rampNumber.ts`, still re-exported by `@oceanmetrics/map/ramp`), so the scale's
  words format numbers as the bar does without taking the element.
- Regression: "the scale was rescaled every day" (`scale.test.ts`, `grid.test.ts`): a fixed mode gives one domain for two
  slices with different ranges, and the slot draws both days on it.

## 0.7.0 (2026-12-22)

The data layer under a map, the same rules in every app. The places page's rules for its "Layer under the map" control
(the menu, what fits a place, the period control, the legend line, where the data is, a layer added from a URL and the
words of a clicked cell) move here with their tests and their words, so the Atlas offers the same layers the same way;
the Dashboards Map's swipe moves here too, made general, with a sync for two maps side by side. Nothing is removed.

- New subpath **`@oceanmetrics/map/layers`** (not in the index; no dependency, no side effect), five modules a host's
  bundler can place apart:
  - `layersData.ts`, the gazetteer's ERDDAP grids: `erddapEntries`, `erddapCollectionUrl(id, root)`, `toErddapLayer`,
    `layerTitle`, `producersOf`, `hostOf`, and `loadErddapLayer(root, id, fetch)` / `loadErddapLayers(root, fetch)`
    (read once a page, under the STAC root the app names); the key (`gridKeyParts`, `isAuxVariable`); the cell budget
    (`MAX_LOBE_CELLS`, `MAX_SLICE_CELLS`, `boxCells`, `overBudget`, `axisSteps`); the period (`stepDate`, `stepKind`,
    `periodOf`, `periodLabel`, `stepLabel`); the loading words (`stageLine`); the title and credit (`gridTitle`,
    `gridCredit`, `gridVia`, `unitLabel`); a server that drops requests (`withRetries`, `problemText`, `datasetMissing`,
    `saysDatasetMissing`, `MISSING_DATASET`); `boxesMeet` and type `Box`.
  - `layersLink.ts`, the link keys: `parseLayerParam` (`layer=`), `parsePeriod` (`t=`), `parseSrc` and `SRC_PARAM`
    (`src=`), `parsePal` and `PAL_PARAM` (`pal=`), `parseDepth` and `LEVEL_PARAM` (`lvl=`).
  - `layersMenu.ts`, the control: `layerChoices`, `variableLabel`, `fits`, `hiddenCount` (a place's fit is a parameter,
    `PlaceFit`: its box, the variables with no value there, the measured bands), `gridBands`, `gridExtentsUrl(root)`,
    `readGridBands(url, fetch)`, `controlValue`, `atLabel`, `legendLine`, `sourceLinks`, and `LAYER_RULES` (the rules
    `layersPaste` is handed).
  - `layersPaste.ts`, a layer added from a URL: `readPaste(text, rules, cmems, reader)`, `readingLine`, `layerSrc`,
    `loadUrlLayer`, `toUrlLayer`, `urlChoices`, `urlNote`, `urlQuery`, `NO_PRODUCT`; its depth (`levelAt`, `atLevel`,
    `levelDepth`, `levelLabel`, `levelChoices`, `levelValue`, `depthChoices`); `erddapReader({ readErddapDataset,
    jsonpFetch, patientFetch })` makes the live reader from `@oceanmetrics/engine`'s three functions (map does not depend
    on the engine). It imports none of the other four at run time: the rules come in as `LayerRules`.
  - `layersCell.ts`, a clicked cell: `cellWords`, `cellNumber`, `latLonText`, `shareText`, `tileCellLines`.
  - The barrel also re-exports `parseLayerUrl` and `LAYER_URL_HINT`.
- New in **`@oceanmetrics/map/cmems`** (`cmemsControl.ts`), what a control needs of a Copernicus Marine layer: `capsFetch`
  (one capabilities read a product for the page) and `pageCapsFetch` (the page's one, made on first use), `cmemsSpec`,
  `ensureCmemsProduct` (a product read once a page and registered), `cmemsProductMenu` (its layers as choices carrying
  `src`), `cmemsInfo` and `cmemsSpan` (the months or days and depths a layer holds), `depthKey`, `depthValue`,
  `depthLabel`, `cmemsMenu`, `cmemsHidden`, `withoutReplaced`, `cmemsSources`, type `CmemsInfo`.
- New subpath **`@oceanmetrics/map/compare`** (not in the index; no dependency, no side effect), two views of a map
  compared, now that two apps compare:
  - the swipe, moved from the Dashboards Map (its `compare.ts` geometry and keys and `swipeLayers.ts`, cases and words
    unchanged): `clampSwipe`, `swipeX`, `swipeAt`, `scissorBox`, `keySwipe`, `SWIPE_MIN`, `SWIPE_MAX`, the handle's words
    (`swipeLabel`, `swipePercent`, `swipeValueText`), and `placeSwipePairs` (its two-slot form);
  - made general, two sets of layer ids instead of two grid slots: `swipeScissor(prefix, fraction)` makes the scissor
    layers and places a pair around each run of a side's layers (`place(map, { left, right })`, `set(fraction, map)`,
    `remove(map)`, `ids`); `swipeRuns` finds the runs; a layer of neither side (boundaries, labels) is drawn whole;
    `isSwipeLayer` names its layers. One map, never a second canvas, never a `setFilter` per frame;
  - side by side: `syncMaps(a, b, ...)` keeps maps in step (centre, zoom, bearing, pitch on `move`; one flag, so no
    echo), returning the function that stops it; `cameraOf`, `sameCamera`, `SIDE_BY_SIDE_MIN_WIDTH` (900) and
    `sideBySideFits`.
- Renamed on the way, words unchanged: the places page's `spanOf`, `ensureProduct`, `productMenu`, `productOf` are
  `cmemsSpan`, `ensureCmemsProduct`, `cmemsProductMenu` and the existing `cmemsProductOf`; `readGridBands` takes the url
  first; the gazetteer root is a parameter where the page defaulted to its own.
- Size: `map/compare` 1 436 B bundled (budget 2 200 B, its own line); `map/layers` 7 360 B bundled (budget 10 500 B, its own line; in the places page's split 1 853 B first, the rest
  in the control's, the paste form's and the map's chunks); `map/cmems` 10 520 B (9 602 B at 0.6.0, budget 11 000 B
  unchanged); the `map` line 50 018 B, unchanged.

## 0.6.0 (2026-12-22)

- **A layer from a URL.** `parseLayerUrl(text)` (root entry) reads what a person pastes: an ERDDAP griddap, info, WMS,
  files or metadata address gives `{ kind: 'erddap', base, datasetId }` (the base is whatever comes before `/griddap/`,
  so a server under another path works); a Copernicus Marine product page, WMTS or STAC address, a bare product id or a
  bare `cmems_...` dataset id gives `{ kind: 'cmems', product, dataset, variable }`. Refused, each in a sentence for the
  page (`why`): a tabledap dataset (a table of points), a server page with no dataset, any scheme but https (http only for
  localhost), an address with a user name or password, and any other host (`LAYER_URL_HINT` says what is read).
- **Any Copernicus Marine product, read at run time** (`/cmems`). `readCmemsProduct(id, { fetch })` reads the product's
  capabilities and its product STAC (title, DOI, licence link, producer; the layers draw without it) into the catalog's
  shape (`CmemsProductRead`: the monthly and daily layers, the newest version of each, an interim layer folded into its
  multi-year twin, each with its levels); `cmemsProductChoices` lists them for a menu; `addCmemsProduct` registers a
  product, which `cmemsLayerOf` and `cmemsProductOf` then read after the catalog. Keys stay `cmems:<dataset>:<variable>`:
  `cmemsSlot(spec, { product })` reads a product the registry does not hold. An unknown product is "Copernicus Marine has no
  product X" (`productProblem`). Also `buildCmemsProduct`, `mapLayers`, `productInfo`, `productVariables`, `productRole`,
  `productPageUrl`, `PRODUCT_ID`, `CMEMS_STAC`; `productStacUrl` moved here from `cmemsBuild` (still exported there).
- **Daily Copernicus Marine layers.** The slot draws a daily dataset (one `P1D` range in the capabilities) at the day held:
  `daysOf` (its first and last day and the server's time of day), `grainOf`, `pickDay` (the day, else the record's last or
  first day or the day before a gap, said as months are), `dayOf`; `TIME=<day>T00:00:00Z`; the day in the legend, the move
  line, the click line and `monthText()` (`periodWords`: "5 Jun 2026"). `WmtsLayer` gains `days` and `period`;
  `CmemsVariable` gains `grain` and `depths`.
- A dataset id with its step in kilometres or metres (`_4.2km_`, `-4km_`, `_300m_`) gives its `maxzoom` (`stepOf`); an id
  with none draws to `UNKNOWN_STEP` (0.05°). `cmemsCredit` credits a product without a DOI by its id.
- Size: the `map` line 50 018 B, budget raised to 53 000 B (`layerUrl.ts`, README "Size"); `map/cmems` 9 602 B (budget
  11 000 B unchanged).

## 0.5.2 (2026-12-22)

- `<om-ramp>` keeps its colours in forced-colors mode (Windows high contrast). The browser removes background gradients
  there, so the bar and the menu's swatches went blank. They are data, so they take `forced-color-adjust: none`, with
  their edges and the marker in `CanvasText`; the Atlas legend did this before it took the element. The bar's edge also
  reads the Atlas's `--border-control`.
- It keeps them in print too (`print-color-adjust: exact` on the bar, the swatches and the marker): a browser leaves out
  backgrounds when it prints a page, so a printed report showed an empty scale.

## 0.5.1 (2026-12-22)

- The Copernicus Marine legend line names the palette in words (`paletteWords`: "balance, reversed", not the server's style
  `cmap:balance,inverse`) and says the range is Copernicus Marine's, no longer that its colours are fixed: since 0.5.0 the
  palette can be changed and the range cannot (`scaleText`).

## 0.5.0 (2026-12-22)

- **`<om-ramp>`, one colour scale for every app** (`@oceanmetrics/map/ramp`, registered by `@oceanmetrics/map/ramp/define`).
  The places pages drew a 7rem bar with no values at its ends, the Dashboards Map a full bar with its ends but no ticks,
  the Atlas a 280px bar with labels but no ticks, each with its own number format. The element's bar runs the width it is
  given, with ticks under its ends (or ends and middle) carrying the low value and the high value with the units, in one
  format (`rampNumber`: 0 decimals from 100, 1 from 10, else 2, two significant digits under 0.01, never "-0").
- **A click on the scale changes the palette.** With `choose`, the bar opens a small menu, each palette with its swatch.
  It first lists the palettes that suit the layer (`rampSuits`): its own (the variable's, `defaultRampFor`), then the
  general ones of its kind (`GENERAL_RAMPS`: viridis, cividis, plasma, magma, inferno and gray for a magnitude; balance,
  curl, delta, diff and tarn for an anomaly). **All palettes** lists the rest by kind. A **Reversed** switch turns the
  palette drawn round. A choice sends `palettechange`; the new colours fade in over 250 ms. Keyboard:
  Down arrow opens, arrows move, Enter chooses, Escape closes back to the bar. The menu is in the top layer (Popover API).
- **Copernicus Marine's tiles take a palette too.** `cmemsSlot(spec, { palette })` and `CmemsSlot.setRamp(id)` draw the
  tiles and read the legend in `STYLE=cmap:<id>`, for the 19 palettes its server draws (`CMEMS_PALETTES`, `slot.palettes`,
  each checked against a live tile and its legend), reversed by the style's `inverse` option (`balance_r` is
  `cmap:balance,inverse`; `styleFor` keeps the style's other options). Another palette, or null, is the layer's own, and
  `slot.ramp()` names the one drawn. `<om-ramp>` takes `palettes`, so the menu offers only those, and `no-reverse` for a
  server that cannot reverse. `SERVER_DRAWN_LINE` now names Compare and Difference only.
- **Four more palettes**: plasma, magma, inferno and cividis (viridisLite 0.4, eleven stops). They are perceptually
  uniform, and Copernicus Marine draws them too.
- `marker` and the `above` slot carry the Atlas's clicked value and histogram. Rules: `rampNumber`, `rampTicks`,
  `rampWords`, `rampGradient`, `rampMenu`, `rampLabel`, `rampKindOf`, `flipRamp`, `isReversed`. Tests for each rule and
  the element in a DOM (happy-dom). The entry is 7,507 B gzip bundled (budget 9,500); `map/cmems` 7,844 B (budget 11,000); the package 48,077 B, its budget
  raised to 50,000 B (the four palettes as data), on its own size line.

## 0.4.3 (2026-12-22)

- **Copernicus Marine's sea-ice layers only where sea ice can occur.** `withCmemsChoices(choices, { box, current })`
  leaves the nine sea-ice fields (by CF standard name: `isSeaIce`) out of the menu for a box of places that reaches
  neither 35 N nor 50 S (`seaIceCanReach`, `SEA_ICE_NORTH`, `SEA_ICE_SOUTH`); the layer the link names is always kept, and
  `cmemsLeftOut({ box, current })` lists what was left out for an app's "not offered" line. Without a box the menu is as
  before. Moved in from the places site (web 0.9.2), so the Dashboards Map and the places pages read one rule: the
  Dashboards Map offered sea ice at the Florida Keys. Tests: the Florida Keys, the Bohai Sea, the Sea of Okhotsk, both poles,
  the 35 N and 50 S edges, the link's layer kept.
- The `map/cmems` entry is 7,456 B gzip (budget 11,000).

## 0.4.2 (2026-12-21)

- **A grid slot's cells are never simplified away** (`gridSlot`: the GeoJSON source has `tolerance: 0`). MapLibre's
  default tolerance (0.375 px) dropped every 0.05 degree cell of a place far from the frame at a national zoom, so
  Papahanaumokuakea's slice was missing from the Dashboards' national map at zoom 2.6 and appeared one step in. Named
  regression test in `grid.test.ts`.

## 0.4.1 (2026-12-21)

- **`unitText` has a module of its own** (`src/cmemsUnits.ts`, no imports), still exported from `@oceanmetrics/map/cmems`;
  the choices (`cmemsChoices.ts`, the menu's labels) and the slot read it from there. At 0.4.0 the choices took it from
  `cmemsLayer.ts`, so a host that imports the menu statically and the slot by `import()` (the Dashboards viewer) got the
  whole of the layer's rules (the month drawn, the legend and click lines, the credit) in its first chunk. Now they load with
  the slot. Every export of the entry is kept; nothing else changes.
- Measured on a host built that way (`measureCmemsHost` in `scripts/cmems-size.mjs`, a regression test in
  `src/cmems.size.test.ts`): 2,791 B gzip loaded first and 4,484 B with the slot (4,027 and 3,473 at 0.4.0). In the
  Dashboards' build (viewer 0.8.0 against this package) its map line goes from 328.4 kB to 327.5 kB and its cmems line from
  3.5 kB to 4.5 kB. The `map/cmems` line (the entry bundled alone) is 7,268 B (7,280); the `map` line is unchanged.

## 0.4.0 (2026-12-21)

Copernicus Marine's own WMTS tiles become a kind of the package, and replace the ten grids USF IMaRS's ERDDAP re-served
from Copernicus Marine until it removed every `cmems_*` dataset (each now answers ERDDAP's 404 "Currently unknown
datasetID"). README "Copernicus Marine tiles".

- New entry `@oceanmetrics/map/cmems`: the `cmems` kind moved in from the Dashboards viewer (`cmemsKind.ts`,
  `cmemsLayer.ts`, `cmemsWmts.ts`, `cmemsChoices.ts`, 2026-12-20), framework-free and without a run-time maplibre-gl
  import: `cmemsKind` (the `SlotFactory`) and `cmemsSlot(spec, opts)`, the rules (`pickDataset`, `monthOf`, `moveLine`,
  `tileMaxZoom`, `scaleText`, `cmemsLegendLine`, `clickLine`, `cmemsCredit` ...), the requests (`capabilitiesUrl`,
  `layersOf`, `tileTemplate`, `legendUrl`, `legendRamp`, `featureInfoUrl`, `featureValue`, `cmemsProblem`) and the choices
  (`cmemsChoices`, `withCmemsChoices`, `cmemsLayerOf`, `cmemsKey`, `isCmemsLayer`, `SERVER_DRAWN_LINE`). No rule dropped.
- New: 30 layers (11 before) of four global products: the multi-year Physics Reanalysis and Biogeochemistry Hindcast, and
  the Physics and Biogeochemistry Analysis and Forecast (`CMEMS_PRODUCTS`, `CMEMS_VARIABLES`). Added: sea ice
  concentration, thickness, velocity, albedo, age, speed, surface temperature and snow thickness, silicate, iron,
  phytoplankton carbon, surface CO2, dissolved inorganic carbon, alkalinity, zooplankton, Kd, sea floor pressure and
  salinity.
- New: `GRID_TO_CMEMS` (`grid:<removed dataset>:<variable>` -> `cmems:<dataset>:<variable>`, all 30 variables of the ten
  grids, none without an equivalent) and `gridToCmems(key)` (an `erddap:` key reads as `grid:`; a key without a variable
  opens the grid's only one), so an old link or menu entry opens the tile equivalent.
- New: depths. `cmemsSlot(spec, { depth })` and `update({ t, depth })` draw a 3-D variable at the listed level nearest a
  depth (`ELEVATION=`), `depths()` lists them, `level()` says "at 1062 m depth"; `nearestElevation`, `levelOf`.
- New: titles, units, standard names and levels come from the capabilities (`VariableInformation`), the product titles
  and DOIs from Copernicus Marine's product STAC: `src/cmemsCatalog.ts` is generated (`npm run cmems:catalog`,
  `scripts/cmems-catalog.mjs`, `cmemsBuild.ts`), the units said by `unitText`.
- Changed: `SlotKind` and `SLOT_KINDS` include `cmems`, so `parseLayerKey('cmems:<dataset>:<variable>')` parses (the
  Dashboards viewer parsed it itself). `datasetRole` names an analysis-forecast dataset `anfc` (it was null). The
  picker's labels are the capabilities' names with their units in words ("Temperature (°C)", was "Sea water temperature
  (°C)"), grouped by product title; the slot's ids, its legend and its credit are as before.
- Tests: every viewer test of the four modules, adapted; the capabilities reader on the real slice
  (`fixtures/cmems/`, trimmed from the capabilities read 2026-12-21), the level and depth rules, the units, the
  equivalence rule, `GRID_TO_CMEMS` in full, and the generated catalog against the slice.
- Size: package 47 741 B (47 735 B at 0.3.5; the `./cmems` files left out of this line), the new `map/cmems` line
  7 280 B bundled and minified (budget 11 000 B), the worker chunk unchanged.

## 0.3.5 (2026-10-23)

The basemap archives are read from versioned keys the storage Worker can cache at the edge: a `v<digits>/` folder below a
basemap set is immutable there (`Cache-Control: public, max-age=31536000, immutable`, a copy per data center), and the
unversioned `basemap/gebco/core.pmtiles` was not.

- Changed: `DEFAULT_TILES` points at `https://storage.oceanmetrics.io/basemap/<set>/v20261023/<file>.pmtiles`
  (`gebco/v20261023/{far,core,core-sanctuaries,contours,names}.pmtiles`, `osm/v20261023/land.pmtiles`), the build of
  2026-10-23. The bytes are the files that were at the unversioned keys; those stay in the bucket for map <= 0.3.4.
- New: `BASEMAP_VERSION` (`'20261023'`, the build date) and `tilesAt(version = BASEMAP_VERSION, base = BASEMAP_URL)`, which
  builds the six urls of a build (`DEFAULT_TILES` is `tilesAt()`); a version that is not eight digits throws. A rebuild is
  a new folder (`scripts/basemap/build_gebco.sh` uploads to `basemap/<set>/v<date>/` and, for now, to the unversioned
  keys) and a new package version with the new `BASEMAP_VERSION`; an app that passes its own `tiles` is unchanged.
- Fixed: `PACKAGE.version` said 0.3.2.
- Tests: `tilesAt` (the six urls, a base and another version, a bad version refused), `DEFAULT_TILES` equals
  `tilesAt(BASEMAP_VERSION)` with every url an immutable key by the Worker's rule (`basemap/<set>/v<digits>/`), the
  composed style reads them; `scripts/basemap.test.ts` runs the upload step against the fake publisher (versioned keys
  first, then the unversioned, the version from the archives' date or `BASEMAP_VERSION`, exit 3 on a version folder that
  holds other bytes).
- Size: package 47 735 B (47 403 B at 0.3.4; budget 48 000 B), the worker chunk unchanged.

## 0.3.4 (2026-10-23)

The basemap's relief tiers no longer overlap: a first view at z2 fetched both `far` and `core` for the same pixels.

- Fixed: `composeStyle` gates the sea-floor layers so one tier draws one zoom. The `gebco-far` layers get `maxzoom: 6`
  (they draw z0-5 alone), the `gebco` (core) layers `minzoom: 6` and, while a regional tier is configured, `maxzoom: 9`,
  the regional layers keep `minzoom: 9`. With `tiles.regional: []` the core layers have no `maxzoom` and core is overzoomed
  past z8, as before. The relief and hillshade layers of a tier share its range. The isobaths, the land mask and the
  undersea names are unchanged, and the composed style has the same layer ids in the same order and the same sources
  (only the far and core layers gained `minzoom` or `maxzoom`).
- Saving, measured on a real MapLibre 6.13 in headless Chrome over the live archives (`spikes/map-consumer`,
  `scripts/tiers.mjs`, Monterey Bay, relief = far + core + regional): the first view at z2 went from 5,197,251 B to
  2,623,604 B of relief (2,573,647 B, 49.5%, at 1280 px; 1,778,868 B at 390 px) and from 8,375,779 B to 5,802,141 B for
  everything the first view fetches; at z8 the far tier's z5 tile is no longer fetched under core (404,644 B at 1280 px).
  The idle tier costs one 16,384 B header read. Table in the README ("Known" note).
- New (export): `CORE_MINZOOM` (6), beside `REGIONAL_MINZOOM` (9).
- Tests: the zoom range of each tier from the composed style, exactly one tier at every quarter zoom from 0 to 10 (also
  with two regional tiers, and with none), and a snapshot of the layer ids and their order.
- Size: package 47 403 B (47 148 B at 0.3.3; budget 48 000 B), the worker chunk unchanged.

## 0.3.3 (2026-10-23)

What the tiles cost, for the atlas OBIS layer's footer (obis-hex parity row 80): the release reader keeps request and
byte counts inside MapLibre's worker and had no way to tell the page.

- New: the worker posts, per built `h3r://` tile, `{ tile: { z, x, y }, file, tap, requests, bytes, rowGroupsRead,
  rowGroupsSkipped, ms, cached }` (`H3TileStats`) on `BroadcastChannel('om-h3')`. There was no worker-to-page channel
  (the tile url carries the layer one way, and `setupMapLibre` only `importScriptInWorkers` the module), so this is the
  channel; every use is guarded by `typeof BroadcastChannel !== 'undefined'`, and without one the layer draws as before
  and the counts stay zero. Each tile is billed for what it alone read (a tile that opens a file pays for its footer,
  the tile that decodes a row group pays for it, one served from the worker's cache pays nothing, `cached: true`),
  also when tiles are in flight together.
- New: `h3ReleaseSlot` `stats()` (the totals since mount, and per file with its period, resolution and whether the
  slot's view reads it now) and `onStats(cb)` (called with the totals and the tile after each tile is counted; returns
  the unsubscribe). `update({ indicator })` fetches nothing and resets nothing; a period or resolution change keeps the
  totals and the old file's counts and marks the new file (`current`). Option `stats: false` turns it off.
- Changed: a release slot's layer (so its tile url) now carries a random `tap`, which the worker copies into each
  message; the slot counts only its own tap, so another slot, map or tab of the same origin on the channel is not
  counted. `H3ReleaseLayer.tap` is optional; `releaseLayer()` itself is unchanged.
- New (exports): `releaseProvider(layer, reader, { onTile })`, `newTileTally`, `H3_CHANNEL`, `postTileStats`,
  `listenTileStats`, `newTap`, `TileTotals` and the types `H3TileStats`, `H3ReleaseStats`, `H3FileStats`, `H3Counts`.
  `RangeFile.counting(tally)` and `ReleaseReader.open/groupsFor/group/rows` take an optional tally; what is fetched
  does not change.
- Size: package 47 148 B (45 109 B at 0.3.2; budget 48 000 B), the worker chunk 101 057 B (+385 B; budget 110 000 B).

## 0.3.2 (2026-10-23)

The two reads the atlas's OBIS layer measured over their bars (atlas `docs/obis-layer.md`).

- Fixed: `tileParents` returns only the parents whose cells can touch the tile. When the tile holds at most
  `EXACT_CELLS` (20,000) cells of `res` (every tile of the auto rule) it lists them with h3-js, keeps those
  `cellTouchesTile` keeps, and returns their parents; past that (a pinned fine resolution at a low zoom) the parents
  whose hexagon meets the tile's box grown by how far their descendants reach past it (`OVERHANG`, 0.25 of the parent's
  edge, measured at most 0.203) plus one edge of `res`. 0.3.1 took every parent overlapping the box grown by two cells
  of `res`: at Monterey z9 (res 7) the view's nine tiles asked 9 res-3 parent files, now 8 (161,302 B to 154,706 B over
  the live release); the MVT of every tile measured is unchanged. Regression tests named for the miss.
- Fixed: at a pinned resolution three or more levels finer than the parents (`res` 6 under res-2 parents at z5),
  0.3.1's two-cell margin fell short of how far a parent's descendants reach (46 km at res 2 against 7 km): 2 parents
  were missed at Fiji, so cells of theirs near the tile's edge could be left out.
- New: `speciesForCell(href, cell, { res, columns?, reader?, fetch?, tail? })`: the rows of one hexagon from a species
  table sorted by `cell_id` (the release's `species_flat/res=3.parquet`), reading only the row groups whose `cell_id`
  statistics meet the cell (its own id, its children's contiguous range for a coarser cell, its parent's id for a finer
  one: `scope`), with the requests and bytes of the call; `cellRange(cell, fileRes)` and `rowCell(row)`. A reader passed
  in keeps each file's footer. Over the live file a page's first res-3 cell reads 329 kB (the 245 kB footer) and a res-1
  cell 830 kB; with the footer kept, 67 kB and 568 kB: the README says what the release must change.
- Fixtures: `fixtures/h3release/species_flat/res=3.parquet` (synthetic, `build.mjs species_flat`), `measure.mjs` the
  Monterey view case and a live `collection.json` source, `measure_species.mjs`.

## 0.3.1 (2026-10-23)

For the indicators Map's build week 2 gate (the erddap-places parity rows: the cell readout, the counts, a retry, a palette).

- New: `cellLocator(squares)`: the cell of a slice whose square holds a point (`CellProps`, a null value where the step has
  no data), from the squares' own lattice (at most nine lookups whatever the slice's size), the point brought into the
  squares' longitude frame (a world copy, a cell drawn at 180.05 in the 0..360 frame). `GridSlot.cellAt(lng, lat)` reads the
  last slice drawn: a hover or tap readout without `queryRenderedFeatures`, which cannot tell the two halves of a scissor
  swipe apart and finds nothing in a hidden slot.
- New: `sliceCounts(cells)` and `GridSlot.counts()`: the cells of the last slice, those with a value, those on a place's
  boundary (weight below 1), for a legend line.
- New: `GridSlot.ramp()` and `setRamp(id | null)`: paint the squares (and a categorical grid's classes) and the legend with
  another ramp, without a new slice; null goes back to `opts.ramp`.
- New: `GridSlot.retry()`: the slice of the period drawn asked again (after the legend's `problem`), the problem cleared
  while it loads.

## 0.3.0 (2026-10-23)

The h3 provider over a release (build week 4, step 4; decisions D4 and D5 of the week 4 plan): the OBIS layer drawn
from the obis-h3 release's own Parquet in MapLibre's worker, every indicator in each tile, no prebuilt archive.

- New: `h3ReleaseSlot({ collection, indicator, period, res, item?, keys?, base?, statsHref?, domain?, instance?, ... })`,
  the `h3` slot over a collection of the `h3` profile 1.1. `update({ indicator })` is a paint and filter change and
  fetches nothing; `update({ period })` and `update({ res })` change the tile url only when the file changes
  (`setTiles`; a new source when the maxzoom changes); a string or null is still the period (the LayerSlot contract's
  `t`). One vector source `h3r://<layer>/{z}/{x}/{y}` with `promoteId: 'h3'`, a fill filtered by `['has', indicator]`;
  with `res: 'auto'` the fill steps with the zoom, each resolution on its own domain. `instance` ids as gridSlot's.
- New: the `h3r://` protocol in the worker module (`@oceanmetrics/map/h3-worker`, beside `h3j://`): `releaseProvider`
  and `ReleaseReader` (`h3Parquet.ts`) read only the row groups whose `cell_id` statistics meet the tile's parents
  (hyparquet, column projection, ZSTD through fzstd), cache decoded row groups per worker (LRU, 64 MB), read the
  parent split at `h3:layout.parent_res` with a whole-file fallback, and treat a 403/404 as no cells, asked once.
- New: the file resolution (`h3ReleaseLayer.ts`): `releaseLayer`, `resolvePeriod` (one set or a list: a bare value,
  `'<grain>:<value>'` or `{ grain, value }`; an ambiguous value is refused), `fillTemplate`, `releaseFile`, `pickRes`
  (the release's ladder, never a roll-up), `releaseMaxzoom`, `releaseTileUrl`/`parseReleaseTileUrl`, `idColumn`,
  `indicatorColumns`.
- New: H3 by bit arithmetic (`h3Bits.ts`, no h3-js): `cellIdOf`, `h3OfCellId`, `cellIdRes`, `parentId`, `childRange`,
  `mergeRanges`, `inRanges`, `overlapsRanges`.
- New: the legend reader `readReleaseStats(url, match)` and `statsMatch(item, period)` over `stats.parquet` (lazy on
  the main thread); `releaseDomains` gives `[p02, p98]` per resolution.
- New: `openRangeFile` (a suffix range first: length and footer in one request, no HEAD; bytes counted),
  `COMPRESSORS` (ZSTD).
- New: `tileParents(z, x, y, res, parentRes)` and `marginDegFor(res)` in `h3Index.ts` (CellIndex uses them); the
  types `H3Rows` and `H3TileData`; `tileToGeoJSON`, `tileFeatures`, `tileToMvt` and `TileProvider` take multi-column
  tiles (`{ h3, columns }`, a NaN left out of the properties).
- Changed: `rollUp(cells, res, agg, { variable })` refuses a diversity metric (`NON_ADDITIVE`: sp, es, shannon,
  simpson, hill_1, hill_2) with any aggregate.
- Changed: `ZOOM_BREAKS`, `zoomToRes`, `RES_FOR_ZOOM` and `resForZoom` live in `h3Zoom.ts` (still exported from
  `h3Index.ts` and the index), so the main thread's release slot does not pull h3-js in.
- Changed: `PACKAGE.version` says 0.3.0 (it had stayed at 0.2.0 through 0.2.3).
- Dependencies: `hyparquet` ^1.31.5 and `fzstd` ^0.1.1; dev `rolldown` (the worker chunk measure).
- Size: the package budget 39,000 to 48,000 B (41,877 measured) and the worker chunk measured on its own line,
  100,215 B against a budget of 110,000 B; the reasons in the README "Size".
- Fixture: `fixtures/h3release/` (a synthetic 0.11-shaped release from `build.mjs`) and `measure.mjs` (bytes and time
  per tile; the README's table).

## 0.2.3 (2026-10-23)

For the indicators Map's compare mode (Then vs Now as two slices of one layer, build week 2 step 4).

- New: `gridSlot` option `instance?: string`: the slot's ids become `slot:grid@<instance>` and `slot:grid@<instance>:fill`
  (still `slot:`, so `isSlotLayer` and an app's `clear()` treat them as the slot's), so two slots of one layer, at two
  periods, mount on one map side by side; without it the second `addSource('slot:grid')` threw. `gridIds(instance)`
  names both ids.
- New: `gridSlot`'s `domain` may be a function, read at each slice and at `repaint()` (null = the slice's own range),
  so two slots share one colour scale (the union of their ranges); the slot returned is a `GridSlot` with `ids`,
  `cellRange()` (the last slice's own value range) and `repaint()` (the colours again under the current domain, no new
  slice). A fixed `[min, max]` behaves as before.

## 0.2.2 (2026-10-23)

Fixes found by the first two consumers (the indicators Map and the atlas).

- Fix: `cogUrl(asset)` ignored the band, so two Items that are bands of one file (`atlas:bidx` 1..9) collided in the
  protocol's colour-function cache and in MapLibre's tile cache. The `#color:` grammar of `@geomatico/maplibre-cog-protocol`
  0.10 has no band key (`<scheme>,<min>,<max>,<modifiers>`, the first band), and the protocol keys its colour function,
  reader and tile caches by the href before the `#`, so the band goes into that href as `b=<bidx>` (`?b=2`, or `&b=2`
  after an existing query), which the file's server ignores. New `cogHref(asset)`; `cogSlot` registers its colour
  function (which selects the band) under that same key. The atlas's `,b<bidx>` workaround can go. An asset without
  `atlas:bidx` keeps its href unchanged.
- New: `gridSlot` option `outline?: string | null`. Default by the axis step: the 12% black outline on grids coarser than
  0.05 degrees, none on finer ones (at 0.01 degrees it drew a visible mesh); a colour forces it, `null` removes it.
  Exported `gridOutline(spacing, outline)`, `GRID_OUTLINE`, `OUTLINE_BELOW`.
- Fix: `setupMapLibre` must receive the same maplibre-gl on every call of a page. It is now idempotent for an identical
  module (the same object, or an object rebuilt from the same `addProtocol`, `setWorkerUrl` and `importScriptInWorkers`)
  and throws only for a different one; an object literal rebuilt per call used to throw.

## 0.2.1 (2026-10-23)

The basemap tiers (build week 2 step 2b): the sea floor now serves every app globally.

- New: `BasemapTiles.regional`, a list of deeper terrain-RGB archives drawn over core from z9 (`REGIONAL_MINZOOM`), each
  its own `raster-dem` source (`gebco-regional`, `gebco-regional-2`, ..., `regionalSourceId(i)`) with relief and shade
  layers; `DEFAULT_TILES.regional` is `gebco/core-sanctuaries.pmtiles` (the 18 sanctuaries, padded 1 degree, z9-10).
  Pass `tiles: { regional: [] }` to leave core overzoomed past z8. `seaSurfaceId` and `basemapLayerIds` know the new ids.
- Changed: `core` is the globe at z0-8 (it was the regional boxes), and the contours and the land mask are global; see
  the README's Basemap section for the archives, sizes and the build.

The consumer check (build week 2 step 2a, `spikes/map-consumer`): the six README points run on a Vite page against
MapLibre 6.13 and CARTO's real styles.

- Fix: `composeStyle`'s land mask repainted the whole ocean over the data on CARTO's current tiles (protomaps schema:
  water polygons carry `kind`, not `class`); `water-inland` now leaves out `kind` or `class` ocean and sea
  (`OPEN_WATER`).
- Fix: a theme flip with `setStyle(style, { diff: true })` dropped the mounted slot. New `carrySlots` and
  `carryLayers(keep)`, the `transformStyle` that carries the slot's (or any kept) layers and sources into the next style
  under the layer they sat under.
- Fix: an h3 archive given by a relative url 404ed in the worker (resolved against the worker script);
  `h3TileUrl(url, base?)` and `h3Slot` now make it absolute against the page (`absoluteArchiveUrl`).
- New: `basemapLayerIds(style)`, the layer ids of a composed style: the rule an app's `clear()` keys on (indicators'
  `base-*` rule matches no CARTO id).
- README: the setup passes `{ addProtocol, importScriptInWorkers, setWorkerUrl }`, not the `maplibre-gl` namespace
  (+11.5 kB gzip); boot on `dem: false` (a failing tier stalls `load`); the bundle as a Vite app measures it.

## 0.2.0 (2026-10-23)

The map stack, build week 2 step 1: the layer slot contract, MapLibre 6 setup, the bathymetric basemap, the ramps and
three providers.

- **Slots** (`slot.ts`, moved in from indicators `layerSlot.ts`): `LayerSlot`, `LayerSpec`, `LegendSpec` (now with
  `ramp`, `classes`, `histogram`, `stats`, `units`); `parseLayerKey`/`formatLayerKey` for `layer=<kind>:<id>[:<variable>]`
  with kinds `grid`, `cog`, `h3`; `erddap:` parses as a deprecated alias of `grid:`; `registerSlotKind`, `slotFor`,
  `SLOT_PREFIX`; `slotBeforeId` now takes the drawn layer ids (`under` and `fallback` options).
- **MapLibre 6 setup** (`maplibre.ts`): `setupMapLibre({ maplibre, workerUrl, h3WorkerUrl, protocols })` sets the
  worker url, registers `pmtiles://` and a lazily loaded `cog://`, and imports the h3j module into MapLibre's worker;
  `workerUrl`, `h3ModuleUrl` (must end in `.mjs`), `WorkerUrlError`, `pmtilesProtocol`, `registerProtocol`.
- **Basemap** (`basemap.ts`, a port of CalCOFI explore's `composeStyle`): `composeStyle(base, opts)` with the two GEBCO
  terrain tiers, hillshade, zoom-gated isobaths, the undersea names, the OSM land mask and toned CARTO labels in both
  themes; `BasemapTiles`/`DEFAULT_TILES` (storage.oceanmetrics.io/basemap/, built by `scripts/basemap/build_gebco.sh`,
  not uploaded yet); `seaSurfaceId`, `baseStyle`, `CONTOUR_LEVELS`, `BATHY_RAMP`.
- **Ramps** (`ramps.ts`): cmocean, viridis, GEBCO and Spectral as data; `rampStops`, `classColors`, `colorAt`,
  `interpolateColors`, `rampHex`, `defaultRampFor`.
- **grid** (`grid.ts`): `gridSlot(spec, source)` over a `SliceSource`; `cellSquares` (from erddap-places),
  `gridFillColor`, `classLegend`, `gridLegend`.
- **cog** (`cog.ts`): `cogSlot(spec, asset)` over `@geomatico/maplibre-cog-protocol`, refusing non-3857 assets
  (`CogProjectionError`); `legendFromStac`, `overviewHistogram`, `pointValue`, `cogUrl`, `cogColorFunction`,
  `pickCogAssets`.
- **h3** (`h3.ts`, `h3Tiles.ts`, `h3Index.ts`, `h3Archive.ts`, the `@oceanmetrics/map/h3-worker` entry): `h3Slot(spec,
  archive)` over a PMTiles archive of h3j tiles read in the worker, or an in-memory table; the h3j tile builder
  (`tileToMvt`, `h3jSource`, `cellRing` with the PR 211 unwrap, geojson-vt `tolerance: 0`), `CellIndex`,
  `RES_FOR_ZOOM`, `rollUp`; `buildH3jArchive`, the producers' archive writer.
- Dependencies: `maplibre-gl` ^6.13 and `pmtiles` ^4 as peers; `h3-js`, `@maplibre/geojson-vt`, `@maplibre/vt-pbf`,
  `geotiff`, `@geomatico/maplibre-cog-protocol`.
- Size budget set from a measurement: 26 014 B gzip, budget 39 000 B.

## 0.1.0 (2026-10-22)

- Scaffold: the `PACKAGE` constant only. The renderer (grid slice, COG, H3 source) and the basemap arrive in build week 2
  (2026-11-06 to 11-12).
