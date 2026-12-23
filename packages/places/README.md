# @oceanmetrics/places

JavaScript client for the Ocean Metrics places gazetteer (https://storage.oceanmetrics.io/gazetteer/). It reads the
published `layers.json`, GeoParquet and PMTiles straight from object storage: no server, no API key.

- Dependencies: `hyparquet` and `hyparquet-compressors` (parquet range reads). `pmtiles` is an optional peer, needed
  only to draw layers on a map; `@oceanmetrics/map` is an optional peer, needed only by `@oceanmetrics/places/style` (its
  ramps). MapLibre GL is not a dependency: functions take your `map`.
- ESM and TypeScript. Version 0.8.0 (see CHANGELOG.md), MIT, published to npm as `@oceanmetrics/places` (its first npm release; the version continues from the places repo). It lives in `oceanmetrics/platform`; it moved from `oceanmetrics/places` `client/` on 2026-10-22.
- Every function is available on the default client (`import { search } from '@oceanmetrics/places'`) and on
  `createClient(config)` for more than one base URL.

```ts
import { configure, listLayers, addLayer, removeLayer, search, getPlace, creditsFor } from '@oceanmetrics/places'

configure({ base: 'https://storage.oceanmetrics.io/gazetteer/' })   // the default; override for staging or tests
```

`configure({ base, layersUrl, indexUrl, parquetUrl, fetch })`: `layersUrl` defaults to `${base}index/layers.json`
and, when that answers 404 or 403, falls back to `${base}layers.json` (both locations are published; an explicit
`layersUrl` is used as given, with no fallback), `indexUrl` to `${base}index/places_index.parquet`, `parquetUrl(slug)` to `${base}${slug}/places.parquet`.
Calling `configure` clears the caches.

## listLayers(opts?) and getLayer(slug)

The manifest written by `scripts/build_layers_json.py`: one row per map layer (`slug`, `title`, `collection`,
`pmtiles`, `source_layer`, `geom_type`, `n`, `updated`, `version`, `paint`, `authority`, `place_type`, `bbox`,
`attribution`, `attribution_html`, `license`, `license_url`, `citation`, and since 0.1.3 `status`, `status_history`,
`status_label`, `created`, `source_date`, `parquet`, `parquet_sha256`, and since 0.5.1 `h3` and `access`). Cached;
`{ refresh: true }` re-fetches.

Access: `access` is `'public'` or `'unlisted'` (required in the manifest since 0.5.1; a row from an older manifest has
none and counts as public). `listLayers()` drops unlisted rows; `listLayers({ includeUnlisted: true })` keeps them. An
unlisted layer is hidden from lists, not from a link: `getLayer(slug)`, `addLayer`, `getPlace(id, { slug })` and
`creditsFor` still find it, and its places are not in the search index. `h3` is the URL of a polygon layer's place x H3
membership (`<slug>/h3/membership.json`), null for other layers.
A layer's `bbox` follows the index convention below: for a layer with places cut at the antimeridian it is unwrapped
(east beyond 180, e.g. `[177.8, -15.4, 295.5, 48.5]`), so `fitBounds` takes it as is.

Layer status and pinning: `status` is the layer-level status (`{ value, date, source, note }`, e.g. the BOEM wind
planning areas rescinded on 2025-07-30) and `status_history` its ascending events; both null when the layer has none.
Titles are plain: show `layerLabel(layer)` (`title (status_label)`, e.g. "BOEM offshore wind planning areas (rescinded
2025-07-30)"). `created` is the date of the collection's first published version, `updated` the current version's
build time, `source_date` the latest upstream data edit. To pin data, keep `version` + `parquet_sha256` (sha256 of
`parquet` at that version) and verify the download. Rows from an older manifest lack these fields.

URLs: each `pmtiles` is canonical, on the storage host (`https://storage.oceanmetrics.io/gazetteer/...`), which answers
every request with one 302 to the bucket. The manifest's top-level `base_direct`
(`https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public/gazetteer/`, path-style: the dotted bucket name breaks
TLS on the virtual-hosted form) is the same key space on the bucket host, without the
redirect. Apps MAY rewrite a `pmtiles` URL onto `base_direct` (replace the manifest's `base` prefix) until a
redirect-free host replaces the redirect; nothing else needs to change. `listLayers()` returns the layer rows only; read
`base_direct` from the JSON if you need it.

```ts
const layers = await listLayers()
const wind = layers.find((l) => l.slug === 'boem_wind_leases')   // wind.n, wind.license, wind.citation ...
```

## addLayer(map, slug, opts?) / removeLayer(map, slug)

Adds a PMTiles vector source and one MapLibre layer per kind: polygons get `fill` + `line`, lines `line`, points
`circle`. Ids are `places:<slug>` (source) and `places:<slug>:fill|line|circle`. The source carries the layer's
`attribution_html`, so the map's attribution control credits it. Calling `addLayer` again for a slug that is on the map
restyles it. `removeLayer` removes the layers and the source (and ignores a layer that is not there).

| option | effect |
|---|---|
| `colour` | `fill-color`, `line-color`, `circle-color` |
| `opacity` | `fill-opacity`, `line-opacity`, `circle-opacity` |
| `width` | `line-width` (for points: `circle-stroke-width`) |
| `fillOpacity` | `fill-opacity` alone, over `opacity` (0.8.0) |
| `placeColours` | place id -> colour (an object or a `Map`): those places in their own colour in every part, the others in `colour` or the published colours: one `['match', ['get', 'place_id'], id, colour, ..., fallback]` (`placeColourPaint`). A derived layer's ids are its own (`FAOHS:21`): each is drawn in the `via` feature that shows it (`derivedColours`; a feature drawing two places takes the first's colour by id). A raster layer ignores it (0.8.0) |
| `beforeId` | insert below this map layer, if it exists |

A restyle (a second `addLayer` for the slug) sets the new paint and unsets each property an option may set that the new
options leave out (`OPTION_PAINT`), so dropping an option draws the layer as it was before it (0.8.0; until then a line's
`opacity`, once set, stayed).

Register the `pmtiles://` protocol once per page:

```ts
import maplibregl from 'maplibre-gl'
import * as pmtiles from 'pmtiles'
import { registerPmtiles, addLayer, removeLayer } from '@oceanmetrics/places'

registerPmtiles(maplibregl, pmtiles)
map.on('load', async () => {
  await addLayer(map, 'boem_wind_leases', { colour: '#1b7f9e', opacity: 0.5, beforeId: 'place-labels' })
  // ...later
  removeLayer(map, 'boem_wind_leases')
})
```

`layerSpec(layer, opts)` returns the source and layer specs without touching a map.

## Colouring a layer's places: `@oceanmetrics/places/style`

How a layer's places are coloured, one implementation for every app that colours them (0.8.0, moved from the Atlas
0.11.0's boundary style with its tests): the style, its link grammar, the palette, the defaults, the ramps, the paint, the
control's words and what each of its gestures does. Not in the package index, so an app that does not colour places pays
nothing for it; its ramps are `@oceanmetrics/map`'s (an optional peer, needed by this entry alone), so a layer's viridis
is the legend's.

Three ways to colour a layer, plus the outline (thin, the layer's own width; medium 2.5 px; thick 4 px) and the fill
(none 0; faint 0.12, the default; medium 0.35):

1. **One colour** for every place: by default the first layer drawn keeps its published colours and each one after it
   takes the next colour of `PLACE_PALETTE` (Okabe and Ito's colour-blind-safe set without black), so two layers differ
   without anyone doing anything (`defaultColorAt(index)`, the draw position, a link's order).
2. **From a ramp**: each place its own colour, by its position among all the layer's places in A to Z order of their names
   (`rampPlaceColors(ramp, rows)`), so a place keeps its colour whatever else is drawn. The ramps (`STYLE_RAMPS`) are
   `okabe` ("Distinct colours", dealt in turn), `viridis`, `cividis`, `magma` and `spectral_r`. A layer over
   `RAMP_MAX_PLACES` (1,000) places is refused with a reason (`rampRefusal(n)`): the paint holds one entry per place.
3. **Single places** in their own colour, on top of 1 or 2, at most `MAX_PLACE_COLORS` (20) a layer
   (`withPlaceColor`, `placeCapWords`); the control's place search is the one place search of every app (`placeMatches`
   over `matchScore`).

```ts
import { addLayer } from '@oceanmetrics/places'
import { parseStyles, formatStyles, lookOf, resolveStyle, rampPlaceColors, layerOptions, withPlaceColor } from '@oceanmetrics/places/style'

const styles = parseStyles(url.searchParams.get('ls'))            // the app names the key; the value is the grammar below
const r = resolveStyle(lookOf(layer), index, styles?.[layer.slug]) // index: its position among the layers drawn
const ramp = r.ramp ? rampPlaceColors(r.ramp, rows) : null         // rows: the layer's places, { id, name }, read by the app
await addLayer(map, layer.slug, { ...layerOptions(r, ramp), beforeId })
```

An app that composes its own MapLibre style (the Atlas) takes `stylePaint(r, ramp)` (`{ fill, line }`) instead of
`layerOptions`. A raster layer takes no style (`canStyle`, `RASTER_REFUSAL`).

The value a link carries, `formatStyles(styles)` / `parseStyles(v)`:

```
value = [ "v1;" ] entry *( ";" entry )     entries sorted by slug
entry = slug ":" token *( "," token )
token = "c" HEX6 | "r" RAMP | "w2" | "w3" | "f0" | "f2" | "p" HEX6 ID
```

e.g. `fx_other:c56b4e9,w3;fx_picker:rviridis,pd55e00FXP:GULF`: one colour, thick outline; a ramp with one place in its own
colour. Defaults are never written, so an unstyled layer says nothing; an id escapes `%`, `,` and `;`; another version
is ignored whole and a malformed token is dropped, never thrown on.

| export | what it is |
|---|---|
| `PlaceStyle`, `PlaceStyles`, `StyleRamp`, `WidthStep`, `FillStep` | the style of a layer (`color`, `ramp`, `width`, `fill`, `places`), by slug |
| `parseStyles`, `formatStyles`, `cleanStyle`, `withStyle`, `escapeId`, `unescapeId` | the link grammar |
| `PLACE_PALETTE`, `PLACE_PALETTE_NAMES`, `paletteSwatches`, `defaultColorAt` | the categorical palette and the default colours |
| `lookOf`, `resolveStyle`, `styleOf`, `ResolvedStyle`, `canStyle` | a layer's published look and its style with the defaults filled in |
| `rampStops`, `rampMiddle`, `byName`, `rampPlaceColors`, `rampTargets`, `rampColorsFor`, `RAMP_MAX_PLACES` | the ramps |
| `placeColors`, `stylePaint`, `layerOptions`, `placeColourPaint`, `derivedColours` | the paint |
| `RAMP_LABEL`, `WIDTH_WORDS`, `FILL_WORDS`, `STYLE_WORDS`, `swatchBackground`, `styleWords`, `rampRefusal`, `placeCapWords`, `RASTER_REFUSAL` | the control's words |
| `withColor`, `withRamp`, `withMode`, `withWidth`, `withFill`, `withPlaceColor`, `nextPlaceColor`, `normalizeHex`, `placeMatches`, `FIRST_RAMP`, `PLACE_MATCHES` | the control's gestures |

Size: the entry bundled and minified with the ramps it reads from map (`ramps.js` alone) is 6,851 B gzip (4,441 B
without them; budget 9,600 B, `scripts/places-style-size.mjs`, whose test fails if the bundle takes any other module of
map). Its five dist files are left out of the `places` line of the root README "Size budget".

## search(q, opts?)

Searches `places_index.parquet` (no geometry; one row per place across all layers). The index is downloaded once (one GET) and kept in memory; searching is then local. Every word of `q` must occur in the name
or place id (case and accent insensitive), else in the keywords, else be one typo away from a word of the name or id.
Options: `bbox: [west, south, east, north]` (west > east crosses the antimeridian), `type`,
`authority`, `collection` (each a string or array; `collection` = layer slug, to search within layers), `geomType`
(a string or array of index `geom_type` values, e.g. `['MultiPolygon', 'Polygon']`; case insensitive, applied before
`limit`), `limit` (default 20), `keep` (a last filter on each hit, after grouping, before `limit`). An empty `q` lists by filter.

The ranking (`matchScore`, since 0.7.0 the same rules as the places page, which had its own copy until then):

| tier | the match | e.g. for "Florida Keys" (`ONMS:FKNMS`) |
|---|---|---|
| 0 | the name or the id is the query | `florida keys`, `ONMS:FKNMS` |
| 1 | the name starts with the query, or a keyword is the whole query | `flor` |
| 2 | every word starts a word of the name | `keys flo` |
| 3 | every word is in the name or the id | `eys`, `fknm` |
| 4 | a word is only in the keywords | |
| 5 | one typo: a word of 4 letters or more is one edit (a letter added, dropped, changed, or two swapped) from a word of the name or id, or from its start | `florda keys`, `fknsm`, `montery` |

Within a tier the larger `area_km2` comes first, then the name. A word is split at spaces and `- _ / , . ( ) ' ’ :`. Each
row's text is normalised once per loaded index (kept against the row, so `configure` and a new index normalise again).

`searchWithTotal(q, opts)` is `search` that also counts: `{ hits, total }`, where `total` is every hit `search` would
return with no `limit` (with `group: true`, one per place; after `keep`), so a page can say "8 of 1,340 places".

The rules are plain functions an app can run on rows it holds, with no client and no network, from the index or from
`@oceanmetrics/places/search` (a module with no imports): `norm(s)`, `oneEdit(a, b)`, `nearWord(typed, word)`,
`matchScore(row, q)`, `searchQuery(q)` (the query normalised once, for many rows), `rankRows(rows, q, keep?)` (the
matches in order), `byScore` (the order) and `groupHits(hits, rank?)`.

The same place can be in several layers (index `group_id`). `group: true` returns one hit per place, the copy with
the lowest layers.json `search_rank` first and the other copies in `also`; `prefer: ['noaa_sanctuaries']` puts an app's
own copy first. `samePlace(placeId, { slug })` lists the other copies of one place.

```ts
const hits = await search('humboldt', { type: 'lease', authority: 'BOEM', bbox: [-125, 38, -123, 42], limit: 10 })
// [{ place_id, name, authority, place_type, geom_type, collection, bbox, centroid: [lon, lat], area_km2, license,
//    attribution, version, updated }]
const { hits: first8, total } = await searchWithTotal('reef', { group: true, limit: 8 })   // "8 of 312 places"
```

Search times over 50,000 synthetic rows (the live index held 49,489 on 2026-12-21), with the place picker's options
(`group`, `prefer`, `limit: 104`), the median of 25 searches on an Apple-silicon laptop under load
(`OM_BENCH=1 npx vitest run packages/places/test/searchBench.test.ts`):

| query | 0.6.0 | 0.7.0 |
|---|---|---|
| `bay` (many hits) | 38 ms | 15 ms |
| `monterey` | 34 ms | 20 ms |
| `montery` | 33 ms, no hit | 20 ms, finds Monterey Bay |
| `santa barbara` | 36 ms | 29 ms |
| `gulf of mexico` (no hit) | 32 ms | 20 ms |
| an id | 34 ms | 27 ms |
| `''` with `collection` | 2.5 ms | 1.1 ms |
| the first search after the index loads | 65 ms | 150 ms (it normalises every row, once) |

Index columns the client reads (the live schema, written by `scripts/build_index.py`): `place_id, name, authority,
place_type, geom_type, collection, bbox` (struct xmin/ymin/xmax/ymax), `centroid_lon, centroid_lat` (doubles; a
pre-0.1.1 `centroid` list is still understood), `area_km2, license, attribution, version, updated, group_id, source_id, url,
keywords` (the last four are null when the file lacks them). The list is exported as `INDEX_COLUMNS`; `loadIndex()` returns
the rows, and `createClient({ indexColumns: [...] })` / `configure({ indexColumns })` decodes only the columns named
(plus `place_id` and `collection`), leaving the rest null, for an app that needs a fast first paint and no credits. `collection` is the
slug whose PMTiles layer and GeoParquet hold the place (`${base}${collection}/`), `geom_type` its geometry kind.

- **bbox convention for places cut at the antimeridian:** the index bbox is *unwrapped*: parts west of the antimeridian are
  shifted +360, so `xmax` may exceed 180 (e.g. `[177, 10, 199, 14]`). `fitBounds` takes it as is. The `centroid` of such a place is computed on the unwrapped parts too, so `centroid[0]` may exceed 180 (ONMS:PMNM is about 188); wrap it with `((x + 540) % 360) - 180` where a map needs [-180, 180]. The `bbox` option of
  `search` also matches such places from either side of the antimeridian.
- **`place_id` is unique within a collection, not across collections** (`BOEM:OCS-P 0562/0563/0564` are in both
  `boem_pacific_og_leases` and `boem_wind_leases`). `search` returns one hit per (collection, place_id); tell them apart
  by `collection`, and pass it on to `getPlace(id, { slug })` and `creditsFor`.

## getPlace(id, opts?)

One place as a GeoJSON Feature (`id` = place_id, `properties` = the collection's columns except geometry and bbox,
`bbox` = `[w, s, e, n]`). The collection is found through `layers.json` (layers of the id's authority first) and read
with a filtered range read: the footer is read once, then only the row groups whose `place_id` min/max admit the id
(the collections are written with small row groups, so that is a few hundred kB, not the file). `null` if no collection has the id.

`{ slug }` pins the collection and skips the authority-guess walk and the manifest fetch: use it with a search hit's
`collection`. It matters because a place_id can be in more than one collection; an unpinned `getPlace` returns the
first collection that has it (the id's authority first, then manifest order), a pinned one exactly the one you named.
`slug` is also the fast path when you already know where the place lives.

```ts
const [hit] = await search('OCS-P 0562', { type: 'lease' })
const f = await getPlace(hit.place_id, { slug: hit.collection, unwrap: true })
```

`unwrap: true` unwraps antimeridian-split geometries. The gazetteer stores places cut at +/-180. When a MultiPolygon has
a part touching +180 and a part touching -180, every part west of the antimeridian is shifted by +360, so longitudes run
contiguously beyond 180 (a place cut at 170..180 and -180..-164 becomes 170..196). The parts remain separate polygons
that share the x = 180 edge; they are not dissolved. Geometries that do not cross are returned untouched. `bbox` is
recomputed from the unwrapped coordinates. `unwrapAntimeridian(geometry)` and `wrapLongitude(x)` are exported.

```ts
const pm = await getPlace('ONMS:PMNM', { unwrap: true })   // pm.geometry spans lon 160 .. 200
```

## creditsFor(ids | slugs, opts?)

The credit line for what is on screen. Strings with a `:` are place ids (attribution from the index), others are
layer slugs (from `layers.json`); mix freely. A bare id found in several collections credits all of them; pass a search
hit or `{ collection, place_id }` to credit one (the index is keyed on collection + place_id). Duplicates collapse and "Processed by Ocean Metrics." is said once.
`{ html: true }` returns the layers' linked `attribution_html` (index text is escaped). Unknown refs are skipped.

```ts
await creditsFor(['boem_wind_leases', 'AOA:N1'])
// 'Bureau of Ocean Energy Management (BOEM), ...; NOAA AOA program. Processed by Ocean Metrics.'
```

## Old ids and slugs: the one sanctuary collection

The 18 places of NOAA's Office of National Marine Sanctuaries are one collection, `noaa_sanctuaries`, with ids
`ONMS:<CODE>` (`ONMS:FKNMS`). It replaces the legacy collection `places`, whose ids were `NMS:<CODE>` with the same 18
codes, so an old id differs from its new one by the prefix alone. Links, embeds, report specs and alert subscriptions
written before the change still say `NMS:FKNMS` and `places`. `src/alias.ts` is the one implementation that reads them
(also `@oceanmetrics/places/alias`, a module with no imports, for a reader that wants no parquet client;
`@oceanmetrics/catalog/report` builds its rule alias on it):

```ts
import { canonicalPlaceId, canonicalColl, earlierPlaceIds, samePlaceId, sameColl, SANCTUARIES_COLL } from '@oceanmetrics/places'

canonicalPlaceId('NMS:FKNMS')    // 'ONMS:FKNMS': the prefix alone is rewritten
canonicalPlaceId('MRGID:8371')   // unchanged, as is every id that does not start with 'NMS:'
canonicalColl('places')          // 'noaa_sanctuaries'; every other slug unchanged
samePlaceId('NMS:CINMS', 'ONMS:CINMS')   // true
earlierPlaceIds('ONMS:FKNMS')    // ['NMS:FKNMS'] (0.8.4): the ids to ask for what was published before the rename
```

The client reads an old id or slug **as given while it is still published, else as its canonical form**, so it works
before, during and after the change and no caller has to know which it is:

| call | still published means | else |
|---|---|---|
| `getPlace('NMS:FKNMS')` | the index holds the id (one cached GET; a retired id costs no walk over every collection) | `ONMS:FKNMS` |
| `getPlace(id, { slug: 'places' })` | the manifest lists the slug and its parquet holds the id | the canonical id in `noaa_sanctuaries`; a folder the manifest no longer lists is never read (the store keeps old files) |
| `samePlace('NMS:FKNMS', { slug })`, `creditsFor('NMS:FKNMS')`, `creditsFor({ collection: 'places', place_id })` | the index holds the row | the canonical row |
| `search(q, { collection: 'places' })` | the index holds rows of the collection | rows of `noaa_sanctuaries` |
| `search(q, { group: true, prefer: ['places'] })`, `samePlace(id, { prefer })` | the manifest lists the slug | `noaa_sanctuaries` is preferred |

The feature `getPlace` returns carries the id and `collection` of the row it read (`ONMS:FKNMS`, `noaa_sanctuaries`),
so compare ids with `samePlaceId`, not `===`, when the id you asked for may be an old one. `search('NMS:FKNMS')` finds
`ONMS:FKNMS` (a substring match). An id that is not an alias reads nothing extra. Not aliased: the functions that take
a **layer** slug (`getLayer`, `addLayer`, `removeLayer`, `identify`, `displaySource`, `creditsFor('<slug>')`):
`getLayer('places')` throws `unknown layer "places"` once the manifest drops it; pass `canonicalColl(slug)` when the
manifest has no such layer. A canonical id is never read as a legacy one (`getPlace('ONMS:FKNMS')` is null while the
gazetteer holds only `places`).

## R and Python: one-page SQL recipe

The same files are plain GeoParquet 1.1 (WKB geometry, EPSG:4326, `bbox` struct column), so any DuckDB reads them
directly. Filtering on the `bbox` struct lets DuckDB skip row groups, so only the matching rows cross the network.

```sql
INSTALL httpfs; LOAD httpfs;
SELECT place_id, name, status, ST_AsText(ST_GeomFromWKB(geometry)) AS wkt   -- needs `INSTALL spatial; LOAD spatial;`
FROM read_parquet('https://storage.oceanmetrics.io/gazetteer/boem_wind_leases/places.parquet')
WHERE bbox.xmin <= -117 AND bbox.xmax >= -125     -- bbox pushdown: west, east
  AND bbox.ymin <=   42 AND bbox.ymax >=   32     --                south, north
  AND status = 'active';
```

Python:

```python
import duckdb, geopandas as gpd, shapely
con = duckdb.connect(); con.sql("INSTALL httpfs; LOAD httpfs")
df = con.sql("""
  SELECT place_id, name, status, geometry
  FROM read_parquet('https://storage.oceanmetrics.io/gazetteer/boem_wind_leases/places.parquet')
  WHERE bbox.xmin <= -117 AND bbox.xmax >= -125 AND bbox.ymin <= 42 AND bbox.ymax >= 32""").df()
gdf = gpd.GeoDataFrame(df.drop(columns="geometry"), geometry=shapely.from_wkb(df["geometry"].map(bytes)), crs=4326)
```

R:

```r
library(DBI); library(duckdb); library(sf)
con <- dbConnect(duckdb()); dbExecute(con, "INSTALL httpfs; LOAD httpfs")
d <- dbGetQuery(con, "
  SELECT place_id, name, status, geometry
  FROM read_parquet('https://storage.oceanmetrics.io/gazetteer/boem_wind_leases/places.parquet')
  WHERE bbox.xmin <= -117 AND bbox.xmax >= -125 AND bbox.ymin <= 42 AND bbox.ymax >= 32")
x <- st_sf(d[c("place_id", "name", "status")], geometry = st_as_sfc(structure(d$geometry, class = "WKB")), crs = 4326)
```

Search the whole gazetteer without geometry: `SELECT * FROM read_parquet('.../index/places_index.parquet') WHERE name ILIKE '%canyon%'`.
Geometry is split at +/-180: for a place that crosses the antimeridian, query both sides or use `getPlace(id, { unwrap: true })`.

## Develop

```sh
npm install
npm test          # vitest, offline: serves test/fixtures over a local HTTP server with Range support
npm run build     # tsc to dist/
bash test/fixtures/make_fixtures.sh   # regenerate fixtures (duckdb CLI with spatial, and uv)
bash test/fixtures/make_alias_fixtures.sh   # fx_alias/ alone: the sanctuary collection before, during and after the change
```

## Changelog

See [CHANGELOG.md](CHANGELOG.md).
