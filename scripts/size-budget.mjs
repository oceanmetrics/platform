// the packages' size budget (README "Size budget"): gzip (level 9) of the summed dist/**/*.js of each package, after
// `npm run build`. raise a budget only with the reason written in the README. one line per package; exit 1 if any is over.
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { H3_WORKER_BUDGET, measureH3Worker } from './h3-worker-size.mjs'
import { NAV_BUNDLE_BUDGET, SUGGEST_BUNDLE_BUDGET, SUGGEST_FILES, measureNav, measureSuggest } from './nav-size.mjs'
import { TIMEBAR_BUNDLE_BUDGET, measureTimebar } from './timebar-size.mjs'
import { PLACES_UI_BUNDLE_BUDGET, PLACES_UI_MAP_BUDGET, measurePlacesUi, measurePlacesUiMap } from './places-ui-size.mjs'
import { METRIC_CARD_BUNDLE_BUDGET, measureMetricCard } from './metric-card-size.mjs'
import { CMEMS_BUNDLE_BUDGET, CMEMS_FILES, CMEMS_NODE_ONLY, measureCmems } from './cmems-size.mjs'
import { CMEMS_ARCO_BUNDLE_BUDGET, CMEMS_ARCO_FILES, measureCmemsArco } from './cmems-arco-size.mjs'
import { RAMP_BUNDLE_BUDGET, RAMP_FILES, RAMP_SCALE_BUDGET, measureRamp } from './ramp-size.mjs'
import { LAYERS_BUNDLE_BUDGET, LAYERS_FILES, measureLayers } from './layers-size.mjs'
import { COMPARE_BUNDLE_BUDGET, COMPARE_FILES, measureCompare } from './compare-size.mjs'
import { SCALE_BUNDLE_BUDGET, SCALE_FILES, SCALE_LINK_BUDGET, SCALE_READ_BUNDLE_BUDGET, measureScale, measureScaleLink, measureScaleRead } from './scale-size.mjs'
import { PLACES_STYLE_BUNDLE_BUDGET, PLACES_STYLE_FILES, measurePlacesStyle } from './places-style-size.mjs'

const ROOT = new URL('../packages/', import.meta.url).pathname
// bytes, gzip. measured on 2026-10-22 (places 11_708, status 7_997), set at about 1.5 times the measurement, rounded up.
// map: 26_014 on 2026-10-23 (0.2.0: the slots, the setup, the basemap, the ramps and the grid, cog and h3 providers,
// the h3 worker module and the archive writer all counted), so 39_000; the 5_000 it held was the scaffold's provisional
// budget. catalog held only constants and types in the browser until 0.3.0 (404 B on 2026-10-22, its validator and CLI
// left out below).
// catalog: 6_726 on 2026-10-23 (0.3.0: the indicators readers and cards land, dist/indicators.js, cards.js and manifest.js
// counted; hyparquet and @oceanmetrics/status are dependencies and not counted; the root index alone is 511), so 10_000.
// map 0.3.0: 41_877 on 2026-10-23 (28_589 at 0.2.3): the h3 provider over a release adds seven modules (h3Bits,
// h3Zoom, h3ReleaseLayer, h3Release, h3Parquet, h3Stats, parquetFile; +13.3 kB of dist, comments counted), so 48_000.
// what an app pays eagerly for h3ReleaseSlot is +5.2 kB minified (the reader runs in the worker, measured on its own
// line below; the legend reader is a lazy 20.9 kB chunk with hyparquet and fzstd). the reason is in the map README "Size".
// engine: 26_794 on 2026-10-23 (0.1.0: the mask, the ERDDAP and dataset modules, the engine, the preview and the five
// SQL templates as strings; DuckDB-WASM and Apache Arrow are peers and not counted), so 40_000.
// catalog 0.5.0: 11_610 on 2026-10-23: /changes (diff, sentences, Atom, feed names; 3_753) and /report (the rules moved
// from indicators; 2_170) land, each loaded only by its own users, so 15_000 (README "Size budget").
// catalog 0.5.1: 13_896 on 2026-10-23: /storage lands (2_679 alone, mostly comments; under 1 kB minified), budget unchanged.
// catalog 0.6.0: 13_963 on 2026-10-23: DEFAULT_STORAGE_HOST flipped to the storage host, the indicators base follows it, budget unchanged.
// catalog 0.7.0: 14_738 on 2026-12-19: /report compares rules, ids and slugs in canonical form (the one sanctuary collection;
// the alias itself is @oceanmetrics/places/alias, a dependency and not counted), budget unchanged, 262 B left.
// places 0.6.0: 14_000 on 2026-12-19 (12_492 at 0.5.2): dist/alias.js and the client's fallback to a canonical id or slug, budget unchanged.
// places 0.7.0: 15_867 on 2026-12-21: dist/search.js (the places page's search rules, one typo, the total), budget unchanged.
// nav: 7_776 on 2026-10-23 (0.1.0: the element, its stylesheet, the theme file, the rules, the mark and three glyphs,
// comments counted), so 12_000; what a page fetches is the bundled line below (4_947, the 6 kB target).
// nav 0.2.0: 9_367 on 2026-10-23 (the analytics loader ga.js lands; define 5_793), budget unchanged.
// timebar: 20_246 on 2026-12-20 (0.1.0: the element, its two stylesheets, the theme file and the rules lifted from the places
// page, comments counted), so 30_000; what a page fetches is the bundled line below (11_556).
// timebar 0.2.0: 23_836 on 2026-12-21 (the marks on the chart: their rules, glyphs and styles; define 13_484), budget unchanged.
// places-ui: 25_876 on 2026-12-21 (0.1.0: the element, its stylesheet, the theme file, the rules lifted from the Atlas and the
// map binding, comments counted; @oceanmetrics/places is a dependency and not counted), so 36_000; what a page fetches is the bundled
// lines below (packages/places-ui/README.md "Size").
// places-ui 0.2.0: 29_928 on 2026-12-21 (the start entry, the drawn marks, the fallback, whole collections, the map binding's
// addLayers and fit; define 14_307, map 2_671), budgets unchanged.
// places-ui 0.3.0: 30_849 on 2026-12-21 (the search's total, a whole collection lit on the map; define 14_480, map 2_788), budgets unchanged.
// places-ui 0.3.2: 31_355 on 2026-12-21 (0.3.1's split 31_026; the pager sticky on a phone, a page turned from its first row;
// define 14_608, map 2_788), budgets unchanged.
// metric-card: 8_623 on 2026-12-21 (0.1.0: the element, its stylesheet, the theme file, the glyphs and the rules; the catalog and
// status packages are dependencies and not counted), so 12_000; what a page fetches is the bundled line below.
// map 0.5.0: 48_077 on 2026-12-22 (plasma, magma, inferno and cividis as data, about 330 B, and the Copernicus palette rules;
// `./ramp` and `./cmems` on lines of their own), so 50_000.
// places 0.8.0: 16_972 on 2026-12-22: addLayer's place colours and fill opacity (dist/paint.js, map.js); `./style` on a line
// of its own (below), budget unchanged, 1_028 left.
// map 0.6.0: 50_018 on 2026-12-22: layerUrl.ts (parseLayerUrl, what a person pastes for a layer: 2_232 of dist with its
// comments, 1_324 minified and gzipped, tree-shaken from an app that does not import it), so 53_000 (map README "Size").
// engine 0.4.0: 39_621 on 2026-12-22 (erddapInfo.js and jsonp.js, the run-time ERDDAP reader), budget unchanged, 379 B left.
// map 0.7.0: the data layer's rules moved from the places site land on lines of their own: `./layers` (below) and
// cmemsControl.js in `./cmems`; the swipe moved from the Dashboards Map and the side-by-side sync are `./compare` (below);
// the map line is unchanged by them, budget unchanged.
// places 0.8.2: its map peer range widened to ^0.7.0, no code, budget unchanged.
// map 0.8.0: the colour scale's range lands on a line of its own (`./scale`, below); the map line takes GridSlot.outside() and
// outsideCounts, and rampNumber.js moves to the ramp's line with the number format; budget unchanged.
const BUDGET = { places: 18_000, status: 12_000, map: 53_000, catalog: 15_000, engine: 40_000, nav: 12_000, timebar: 30_000, 'places-ui': 36_000, 'metric-card': 12_000 }

// files a browser never loads, left out of a package's measure: catalog's validator (ajv) and CLI are Node only,
// reached through the @oceanmetrics/catalog/validate subpath and the om-catalog bin, never from the package index;
// map's cmemsBuild.js is the generator of its catalog (scripts/cmems-catalog.mjs)
const NODE_ONLY = { catalog: /^(validate|cli)[^/]*\.js$/, map: CMEMS_NODE_ONLY }
// files of a subpath measured on its own line below, left out of the package's: map's `./cmems` (0.4.0), `./ramp` (0.5.0),
// `./layers` and `./compare` (0.7.0), `./scale` (0.8.0), engine's `./cmems-arco` (0.3.0), nav's `./suggest` (0.5.0) and places' `./style` (0.8.0), never
// imported by the package index
const OWN_LINE = { map: { test: (f) => CMEMS_FILES.test(f) || RAMP_FILES.test(f) || LAYERS_FILES.test(f) || COMPARE_FILES.test(f) || SCALE_FILES.test(f) }, engine: CMEMS_ARCO_FILES, nav: SUGGEST_FILES, places: PLACES_STYLE_FILES }

const jsFiles = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? jsFiles(join(dir, e.name)) : e.name.endsWith('.js') ? [join(dir, e.name)] : [])

let over = false
for (const [name, max] of Object.entries(BUDGET)) {
  const dist = join(ROOT, name, 'dist')
  if (!existsSync(dist)) throw new Error(`size budget: ${dist} not found; run npm run build first`)
  const skips = [NODE_ONLY[name], OWN_LINE[name]].filter(Boolean)
  const files = jsFiles(dist).filter(f => !skips.some(skip => skip.test(f.slice(dist.length + 1)))).sort()
  const got = gzipSync(Buffer.concat(files.map(f => readFileSync(f))), { level: 9 }).length
  const ok = got <= max
  over ||= !ok
  console.log(`${ok ? 'ok  ' : 'OVER'} ${name.padEnd(8)} ${String(got).padStart(6)} B gzip (budget ${max} B, ${files.length} files)`)
}

// the h3 worker chunk, bundled (rolldown, minified), measured apart: what a browser fetches on the first hexagon
const w = await measureH3Worker()
const wok = w.gzip <= H3_WORKER_BUDGET
over ||= !wok
console.log(`${wok ? 'ok  ' : 'OVER'} ${'map/h3-worker'.padEnd(8)} ${String(w.gzip).padStart(6)} B gzip (budget ${H3_WORKER_BUDGET} B, one chunk bundled and minified)`)

// the Copernicus Marine kind, bundled (src/cmems.ts alone, minified): what an app fetches for `@oceanmetrics/map/cmems`
const cm = await measureCmems()
const cmok = cm.gzip <= CMEMS_BUNDLE_BUDGET
over ||= !cmok
console.log(`${cmok ? 'ok  ' : 'OVER'} ${'map/cmems'.padEnd(8)} ${String(cm.gzip).padStart(6)} B gzip (budget ${CMEMS_BUNDLE_BUDGET} B, the entry bundled and minified; its ${cm.files} dist files ${cm.distGzip} B, left out of the map line)`)

// the colour scale, bundled (src/rampDefine.ts alone, minified): what an app fetches for `@oceanmetrics/map/ramp/define`
const rp = await measureRamp()
const rpok = rp.gzip <= RAMP_BUNDLE_BUDGET
over ||= !rpok
console.log(`${rpok ? 'ok  ' : 'OVER'} ${'map/ramp'.padEnd(8)} ${String(rp.gzip).padStart(6)} B gzip (budget ${RAMP_BUNDLE_BUDGET} B, the entry bundled and minified; its ${rp.files} dist files ${rp.distGzip} B, left out of the map line)`)
// map 0.10.0: the chooser's colour scale section, the chunk the element import()s
const rsok = rp.lazy.gzip <= RAMP_SCALE_BUDGET
over ||= !rsok
console.log(`${rsok ? 'ok  ' : 'OVER'} ${'map/ramp scale'.padEnd(8)} ${String(rp.lazy.gzip).padStart(6)} B gzip (budget ${RAMP_SCALE_BUDGET} B, the section <om-ramp> import()s, with scale.ts)`)

// the data layer's rules, bundled (src/layers.ts alone, minified): what an app fetches for `@oceanmetrics/map/layers` when it
// takes every part at once (a host that splits them pays each part where it is used: packages/map/README.md "Size")
const ly = await measureLayers()
const lyok = ly.gzip <= LAYERS_BUNDLE_BUDGET
over ||= !lyok
console.log(`${lyok ? 'ok  ' : 'OVER'} ${'map/layers'.padEnd(8)} ${String(ly.gzip).padStart(6)} B gzip (budget ${LAYERS_BUNDLE_BUDGET} B, the entry bundled and minified; its ${ly.files} dist files ${ly.distGzip} B, left out of the map line)`)

// two views compared, bundled (src/compare.ts alone, minified): what an app fetches for `@oceanmetrics/map/compare`
const co = await measureCompare()
const cook = co.gzip <= COMPARE_BUNDLE_BUDGET
over ||= !cook
console.log(`${cook ? 'ok  ' : 'OVER'} ${'map/compare'.padEnd(8)} ${String(co.gzip).padStart(6)} B gzip (budget ${COMPARE_BUNDLE_BUDGET} B, the entry bundled and minified; its dist file ${co.distGzip} B, left out of the map line)`)

// the colour scale's range, bundled (src/scale.ts alone, minified): what an app fetches for `@oceanmetrics/map/scale`
const sc = await measureScale()
const scok = sc.gzip <= SCALE_BUNDLE_BUDGET
over ||= !scok
console.log(`${scok ? 'ok  ' : 'OVER'} ${'map/scale'.padEnd(8)} ${String(sc.gzip).padStart(6)} B gzip (budget ${SCALE_BUNDLE_BUDGET} B, the entry bundled and minified; its dist file ${sc.distGzip} B, left out of the map line)`)
// map 0.9.0: the reader of `./scale/read` (hyparquet and fzstd external) and what a first load pays for the `scale=` key
const sr = await measureScaleRead()
const srok = sr.gzip <= SCALE_READ_BUNDLE_BUDGET
over ||= !srok
console.log(`${srok ? 'ok  ' : 'OVER'} ${'map/scale/read'.padEnd(8)} ${String(sr.gzip).padStart(6)} B gzip (budget ${SCALE_READ_BUNDLE_BUDGET} B, the entry bundled and minified, hyparquet and fzstd external)`)
const sl = await measureScaleLink()
const slok = sl.gzip <= SCALE_LINK_BUDGET
over ||= !slok
console.log(`${slok ? 'ok  ' : 'OVER'} ${'map/scale link'.padEnd(8)} ${String(sl.gzip).padStart(6)} B gzip (budget ${SCALE_LINK_BUDGET} B, parseScale and formatScale from ./layers in a first load)`)

// a places layer's style, bundled (src/style.ts alone, minified, with the ramps it reads from map): what an app fetches for
// `@oceanmetrics/places/style`
const ps = await measurePlacesStyle()
const psok = ps.gzip <= PLACES_STYLE_BUNDLE_BUDGET
over ||= !psok
console.log(`${psok ? 'ok  ' : 'OVER'} ${'places/style'.padEnd(8)} ${String(ps.gzip).padStart(6)} B gzip (budget ${PLACES_STYLE_BUNDLE_BUDGET} B, the entry bundled and minified with map's ${ps.mapModules.join(', ')}; its ${ps.files} dist files ${ps.distGzip} B, left out of the places line)`)

// Copernicus Marine's stores read in the browser, bundled (src/cmemsArco.ts alone, minified): what an app fetches for
// `@oceanmetrics/engine/cmems-arco`
const ca = await measureCmemsArco()
const caok = ca.gzip <= CMEMS_ARCO_BUNDLE_BUDGET
over ||= !caok
console.log(`${caok ? 'ok  ' : 'OVER'} ${'engine/cmems-arco'.padEnd(8)} ${String(ca.gzip).padStart(6)} B gzip (budget ${CMEMS_ARCO_BUNDLE_BUDGET} B, the entry bundled and minified; its ${ca.files} dist files ${ca.distGzip} B, left out of the engine line)`)

// the bar, bundled (define.ts alone, minified): what a page fetches for <om-nav>
const n = await measureNav()
const nok = n.gzip <= NAV_BUNDLE_BUDGET
over ||= !nok
console.log(`${nok ? 'ok  ' : 'OVER'} ${'nav/define'.padEnd(8)} ${String(n.gzip).padStart(6)} B gzip (budget ${NAV_BUNDLE_BUDGET} B, one chunk bundled and minified)`)

// the bar's place suggestions, bundled (suggest.ts alone, minified): what a host that attaches them fetches on top
const sg = await measureSuggest()
const sgok = sg.gzip <= SUGGEST_BUNDLE_BUDGET
over ||= !sgok
console.log(`${sgok ? 'ok  ' : 'OVER'} ${'nav/suggest'.padEnd(8)} ${String(sg.gzip).padStart(6)} B gzip (budget ${SUGGEST_BUNDLE_BUDGET} B, one chunk bundled and minified, left out of the nav line)`)

// the time bar, bundled (define.ts alone, minified): what a page fetches for <om-timebar>
const tb = await measureTimebar()
const tbok = tb.gzip <= TIMEBAR_BUNDLE_BUDGET
over ||= !tbok
console.log(`${tbok ? 'ok  ' : 'OVER'} ${'timebar/define'.padEnd(8)} ${String(tb.gzip).padStart(6)} B gzip (budget ${TIMEBAR_BUNDLE_BUDGET} B, one chunk bundled and minified)`)

// the place picker, bundled (define.ts, minified): what a page fetches for <om-place-picker> at once (the gazetteer client
// is a lazy chunk of @oceanmetrics/places, not counted), and the map binding (map.ts) on its own line
const pu = await measurePlacesUi()
const puok = pu.gzip <= PLACES_UI_BUNDLE_BUDGET
over ||= !puok
console.log(`${puok ? 'ok  ' : 'OVER'} ${'places-ui/define'.padEnd(8)} ${String(pu.gzip).padStart(6)} B gzip (budget ${PLACES_UI_BUNDLE_BUDGET} B, the entry bundled and minified; the client chunk ${pu.lazy} B is lazy)`)
const pm = await measurePlacesUiMap()
const pmok = pm.gzip <= PLACES_UI_MAP_BUDGET
over ||= !pmok
console.log(`${pmok ? 'ok  ' : 'OVER'} ${'places-ui/map'.padEnd(8)} ${String(pm.gzip).padStart(6)} B gzip (budget ${PLACES_UI_MAP_BUDGET} B, one chunk bundled and minified)`)

// a metric card, bundled (define.ts, minified): the entry and the catalog reader chunk together, since a card always needs both
const mc = await measureMetricCard()
const mcok = mc.gzip <= METRIC_CARD_BUNDLE_BUDGET
over ||= !mcok
console.log(`${mcok ? 'ok  ' : 'OVER'} ${'metric-card/define'.padEnd(8)} ${String(mc.gzip).padStart(6)} B gzip (budget ${METRIC_CARD_BUNDLE_BUDGET} B, the entry ${mc.entry} B and the catalog reader ${mc.lazy} B, bundled and minified)`)

// the alerts Worker (workers/alerts, not a package): its deployed bundle (wrangler's dry-run, minified), budget 30 kB gzip
// from the week 5 plan (12_330 on 2026-10-23, 0.1.0)
const ALERTS_BUDGET = 30_000
const alerts = new URL('../workers/alerts/dist/index.js', import.meta.url).pathname
if (!existsSync(alerts)) throw new Error(`size budget: ${alerts} not found; run npm run build first`)
const a = gzipSync(readFileSync(alerts), { level: 9 }).length
const aok = a <= ALERTS_BUDGET
over ||= !aok
console.log(`${aok ? 'ok  ' : 'OVER'} ${'om-alerts'.padEnd(8)} ${String(a).padStart(6)} B gzip (budget ${ALERTS_BUDGET} B, the Worker bundle, minified)`)
process.exit(over ? 1 : 0)
