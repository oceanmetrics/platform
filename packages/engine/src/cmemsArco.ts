// Copernicus Marine's ARCO data stores, read in the browser: a place's series of one variable of a Copernicus Marine
// dataset (`@oceanmetrics/engine/cmems-arco`, engine 0.3.0). no login and no server: the dataset is found in Copernicus
// Marine's STAC (the product's `product.stac.json`, then the dataset's item, versioned), and its geoChunked Zarr store is
// read anonymously over HTTPS, only the chunks that hold the place's cells.
//
// the rule is om_extract.readers.copernicus, the reader of the published Copernicus series
// (storage.oceanmetrics.io/indicators/producers/cmems/), so the two agree to the last bit on the same cells:
// - the cells: those whose CENTRES fall inside the place polygon or on its boundary (`centres.ts`; shapely
//   `intersects_xy`), a cell counted once; a place across the antimeridian (`placeLobes`) has its eastern part's cells
//   first, as om-extract's windows;
// - the level: one depth level (the surface by default: the level nearest 0 m; om-extract asks for 0 to 0.51 m);
// - the values: CF decoding as xarray does it (`fill_value` and `missing_value` -> NaN, then raw * scale_factor +
//   add_offset, in float64);
// - per time step: the mean of the cells with a value (NaN skipped) and their sample SD (n - 1), summed in numpy's
//   pairwise order over the cells (`pairwiseSum`), cells without a value as 0, as `cell_means` does;
// - no centre inside, or no value at any step: an `ArcoError` (`no-cells`, `no-values`).
// a store missing a chunk answers 403 (S3 says AccessDenied for a key that is not there, an all-fill chunk that was
// never written): read as fill and counted, and a store that refuses every chunk is an error, never an empty series.
import type { Feature, FeatureCollection, Geometry, MultiPolygon } from 'geojson'
import { centreCells } from './centres.js'
import { placeLobes } from './lobes.js'
import { patientFetch } from './patient.js'
import { polygonCoordinates, wkbToGeoJSON } from './wkb.js'
import { chunkKey, decodeChunk, zarrArrays, type NumArray, type ZArray } from './zarrV2.js'

/** this package's version, in the provenance and the client tag (a test holds it to package.json) */
export const ENGINE_VERSION = '0.3.0'
/** Copernicus Marine's STAC: `<root><product>/product.stac.json` */
export const STAC_ROOT = 'https://stac.marine.copernicus.eu/metadata/'
/**
 * the client tag added to every request as query parameters, as the Copernicus Marine Toolbox tags its own
 * (`x-cop-client`, `x-cop-client-version`; the Toolbox adds `x-cop-user` too, which this never sends): Copernicus
 * Marine's monitoring can count these reads. `client: false` sends none
 */
export const ARCO_CLIENT = 'oceanmetrics-engine'
/** the method in words, for a provenance or a caption */
export const ARCO_METHOD =
  'Mean of the cells of a Copernicus Marine Service dataset whose centres fall inside the place polygon (or on its ' +
  'boundary), at one depth level (the surface: the level nearest 0 m), per time step, NaN skipped, with the sample SD ' +
  'of those cells: the rule of om_extract.readers.copernicus (the method of noaa-onms/eco-indicators), computed in the ' +
  "browser by @oceanmetrics/engine/cmems-arco from the dataset's ARCO Zarr store, read anonymously over HTTPS."

/** why a series could not be made: `no-cells` (no centre inside), `no-values` (none has a value), `refused` (the store said no), `too-big`, `not-found` */
export class ArcoError extends Error {
  constructor(readonly code: 'no-cells' | 'no-values' | 'refused' | 'too-big' | 'not-found', message: string) {
    super(message)
    this.name = 'ArcoError'
  }
}

// ---- the place ----

/** a place's polygon: GeoJSON (a geometry, a Feature or a FeatureCollection) or WKB, split at ±180 as the gazetteer publishes it */
export type PlaceGeometry = Geometry | Feature | FeatureCollection | Uint8Array | ArrayBuffer

function toGeometry(g: PlaceGeometry): Geometry {
  if (g instanceof Uint8Array || g instanceof ArrayBuffer) return wkbToGeoJSON(g)
  if (g.type === 'Feature') return (g as Feature).geometry
  if (g.type === 'FeatureCollection') {
    const coordinates = (g as FeatureCollection).features.flatMap((f) => (f.geometry ? polygonCoordinates(f.geometry) : []))
    return { type: 'MultiPolygon', coordinates } as MultiPolygon
  }
  return g as Geometry
}

// ---- numbers ----

/**
 * the sum of `n` values from `start` in numpy's pairwise order (`pairwise_sum`, PW_BLOCKSIZE 128: under 8 in a row; to 128
 * in eight running sums; above that, halves cut at a multiple of 8), so a mean is the same double as `np.sum(axis=-1)`'s
 */
export function pairwiseSum(a: ArrayLike<number>, start = 0, n = a.length - start): number {
  if (n < 8) {
    let r = -0
    for (let i = 0; i < n; i++) r += a[start + i]
    return r
  }
  if (n <= 128) {
    let r0 = a[start], r1 = a[start + 1], r2 = a[start + 2], r3 = a[start + 3]
    let r4 = a[start + 4], r5 = a[start + 5], r6 = a[start + 6], r7 = a[start + 7]
    let i = 8
    for (const e = n - (n % 8); i < e; i += 8) {
      const p = start + i
      r0 += a[p]; r1 += a[p + 1]; r2 += a[p + 2]; r3 += a[p + 3]
      r4 += a[p + 4]; r5 += a[p + 5]; r6 += a[p + 6]; r7 += a[p + 7]
    }
    let res = ((r0 + r1) + (r2 + r3)) + ((r4 + r5) + (r6 + r7))
    for (; i < n; i++) res += a[start + i]
    return res
  }
  let n2 = Math.floor(n / 2)
  n2 -= n2 % 8
  return pairwiseSum(a, start, n2) + pairwiseSum(a, start + n2, n - n2)
}

// ---- time ----

const UNIT_MS: Record<string, number> = { milliseconds: 1, seconds: 1e3, minutes: 6e4, hours: 36e5, days: 864e5 }

/** CF time values (`<unit> since <date>`, a standard calendar) as epoch milliseconds */
export function cfTimes(values: ArrayLike<number>, units: string, calendar = 'standard'): number[] {
  const m = /^\s*(milliseconds|seconds|minutes|hours|days)\s+since\s+(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?)?\s*(?:Z|UTC)?\s*$/i.exec(units ?? '')
  if (!m) throw new Error(`time units "${units}" are not read here`)
  if (!/^(standard|gregorian|proleptic_gregorian)$/i.test(calendar ?? 'standard')) throw new Error(`calendar "${calendar}" is not read here`)
  const epoch = Date.UTC(+m[2], +m[3] - 1, +m[4], +(m[5] ?? 0), +(m[6] ?? 0)) + Number(m[7] ?? 0) * 1e3
  const per = UNIT_MS[m[1].toLowerCase()]
  return Array.from(values, (v) => Math.round(epoch + v * per))
}

export type ArcoGrain = 'month' | 'day' | 'step'
const DAY_MS = 864e5

/** the grain of a time axis: `month` when every step is the first of a month at 00:00 and they are about a month apart, `day` when daily at 00:00, else `step` */
export function grainOf(ms: readonly number[]): ArcoGrain {
  const midnight = ms.every((t) => t % DAY_MS === 0)
  const firsts = midnight && ms.every((t) => new Date(t).getUTCDate() === 1)
  const gaps = ms.slice(1).map((t, i) => (t - ms[i]) / DAY_MS).sort((a, b) => a - b)
  const median = gaps.length ? gaps[gaps.length >> 1] : null
  if (firsts && (median === null || (median >= 28 && median <= 31))) return 'month'
  if (midnight && median === 1) return 'day'
  return 'step'
}

/** a step as its period: "2024-07" for a month, "2024-07-01" for a day, else the instant */
export function periodOf(t: number, grain: ArcoGrain): string {
  const iso = new Date(t).toISOString()
  return grain === 'month' ? iso.slice(0, 7) : grain === 'day' ? iso.slice(0, 10) : `${iso.slice(0, 19)}Z`
}

/** a start or an end as epoch ms: a year, a month, a day or an instant; an end is the last instant of its period */
export function boundMs(s: string, end: boolean): number {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(s.trim())
  if (!m) { const t = Date.parse(s); if (Number.isNaN(t)) throw new Error(`"${s}" is not a date`); return t }
  const y = +m[1], mo = m[2] ? +m[2] - 1 : end ? 11 : 0, d = m[3] ? +m[3] : end ? new Date(Date.UTC(y, mo + 1, 0)).getUTCDate() : 1
  return Date.UTC(y, mo, d) + (end ? DAY_MS - 1 : 0)
}

// ---- the dataset: the STAC ----

/** a dataset found in Copernicus Marine's STAC */
export interface ArcoDataset {
  product: string
  productTitle: string | null
  /** the product's DOI ("10.48670/moi-00021"), from its STAC */
  doi: string | null
  /** the Toolbox's dataset id, without its version: "cmems_mod_glo_phy_my_0.083deg_P1M-m" */
  datasetId: string
  /** the STAC item id: the dataset with its version (and part, when not the default) */
  item: string
  /** "202311"; null for an item with no version in its id */
  version: string | null
  /** the dataset version's part: "default" unless the item id names one (`--ext--<part>`) */
  part: string
  itemUrl: string
  /** the Zarr store read (the asset's href) */
  store: string
  /** the asset: "geoChunked" (small chunks in space, the whole record in few chunks) or "timeChunked" */
  asset: string
}

const VERSION = /^(.*)_(\d{6})(?:--ext--([\w-]+))?$/

/**
 * the dataset's item among a product's links: the id asked when it names a version ("..._202311"), else the dataset's
 * own items without a part, the newest version first (or `version` when given); null when none
 */
export function pickItem(links: readonly { rel: string; href: string }[], dataset: string, version?: string | null): { item: string; href: string; datasetId: string; version: string | null; part: string } | null {
  const items = links.filter((l) => l.rel === 'item').map((l) => ({ href: l.href, id: l.href.replace(/\/dataset\.stac\.json$/, '').replace(/^.*\//, '') }))
  const named = (x: { href: string; id: string }) => {
    const m = VERSION.exec(x.id)
    return { item: x.id, href: x.href, datasetId: m ? m[1] : x.id, version: m ? m[2] : null, part: m?.[3] ?? 'default' }
  }
  const exact = items.find((x) => x.id === dataset)
  if (exact) return named(exact)
  const mine = items.map(named).filter((x) => x.datasetId === dataset && x.part === 'default' && (!version || x.version === version))
  mine.sort((a, b) => (b.version ?? '').localeCompare(a.version ?? ''))
  return mine[0] ?? null
}

// one read a page of each catalogue file, metadata and axis: a second variable of the same product asks nothing again
const memo = new Map<string, Promise<unknown>>()
function once<T>(key: string, make: () => Promise<T>): Promise<T> {
  let p = memo.get(key) as Promise<T> | undefined
  if (!p) {
    p = make()
    memo.set(key, p)
    p.catch(() => memo.delete(key))
  }
  return p
}
/** forget every catalogue file, store metadata and axis read so far (tests; a page that wants a fresh catalogue) */
export const clearArcoCache = () => memo.clear()

interface Net { requests: number; bytes: number }

/** a GET through patientFetch (a 429, a 5xx or a network error is asked again, 4 tries), tagged with the client */
function getter(o: { fetch?: typeof fetch; signal?: AbortSignal; client?: string | false }, net: Net) {
  const tag = o.client === false ? '' : `x-cop-client=${encodeURIComponent(o.client ?? ARCO_CLIENT)}&x-cop-client-version=${ENGINE_VERSION}`
  return async (url: string): Promise<Response> => {
    const r = await patientFetch(tag ? `${url}${url.includes('?') ? '&' : '?'}${tag}` : url, { signal: o.signal }, { tries: 4, ...(o.fetch ? { fetchFn: o.fetch } : {}) })
    net.requests++
    return r
  }
}
type Get = ReturnType<typeof getter>

async function getJson(get: Get, url: string, what: string): Promise<any> {
  const r = await get(url)
  if (r.status === 404 || r.status === 403) throw new ArcoError('not-found', `${what} is not in Copernicus Marine's catalogue (HTTP ${r.status}: ${url})`)
  if (!r.ok) throw new ArcoError('refused', `${what}: Copernicus Marine answered HTTP ${r.status} (${url})`)
  return r.json()
}

export interface ResolveOptions {
  version?: string | null
  asset?: string
  stacRoot?: string
  fetch?: typeof fetch
  signal?: AbortSignal
  client?: string | false
}

/** a product's dataset from Copernicus Marine's STAC: its versioned item, its store, the product's title and DOI. two small reads, once a page */
export async function resolveArco(product: string, dataset: string, o: ResolveOptions = {}, net: Net = { requests: 0, bytes: 0 }): Promise<ArcoDataset> {
  const root = o.stacRoot ?? STAC_ROOT
  const get = getter(o, net)
  const productUrl = `${root}${product}/product.stac.json`
  const prod = await once(`json:${productUrl}`, () => getJson(get, productUrl, `the product ${product}`))
  const picked = pickItem(prod.links ?? [], dataset, o.version)
  if (!picked) throw new ArcoError('not-found', `${dataset}${o.version ? ` version ${o.version}` : ''} is not a dataset of ${product} in Copernicus Marine's catalogue`)
  const itemUrl = new URL(picked.href, productUrl).href
  const item = await once(`json:${itemUrl}`, () => getJson(get, itemUrl, `the dataset ${picked.item}`))
  const asset = o.asset ?? 'geoChunked'
  const href = item.assets?.[asset]?.href as string | undefined
  if (!href) throw new ArcoError('not-found', `${picked.item} has no ${asset} store in its catalogue item`)
  return {
    product, productTitle: prod.title ?? null, doi: prod['sci:doi'] ?? null, datasetId: picked.datasetId, item: picked.item,
    version: picked.version, part: picked.part, itemUrl, store: href.replace(/\/+$/, ''), asset,
  }
}

// ---- the store ----

interface Store { arrays: Map<string, ZArray>; modified: string | null }

function openStore(get: Get, url: string): Promise<Store> {
  return once(`store:${url}`, async () => {
    const r = await get(`${url}/.zmetadata`)
    if (r.status === 403 || r.status === 404) throw new ArcoError('refused', `Copernicus Marine's store refused its metadata (HTTP ${r.status}): ${url}`)
    if (!r.ok) throw new ArcoError('refused', `Copernicus Marine's store answered HTTP ${r.status}: ${url}/.zmetadata`)
    return { arrays: zarrArrays(await r.json()), modified: r.headers.get('last-modified') }
  })
}

/** one chunk, decoded; null when the store has no such key (403 or 404: an all-fill chunk is never written) */
async function readChunk(get: Get, url: string, a: ZArray, idx: number[], net: Net): Promise<NumArray | null> {
  const r = await get(`${url}/${a.name}/${chunkKey(a, idx)}`)
  if (r.status === 403 || r.status === 404) { void r.body?.cancel().catch(() => {}); return null }
  if (!r.ok) throw new ArcoError('refused', `Copernicus Marine's store answered HTTP ${r.status} for ${a.name}/${chunkKey(a, idx)}`)
  const bytes = new Uint8Array(await r.arrayBuffer())
  net.bytes += bytes.byteLength
  return decodeChunk(a, bytes)
}

/** a 1-D array whole (an axis), its chunks in order */
function readAxis(get: Get, url: string, a: ZArray, net: Net): Promise<Float64Array> {
  return once(`axis:${url}/${a.name}`, async () => {
    const n = a.shape[0], c = a.chunks[0]
    const parts = await Promise.all(Array.from({ length: Math.ceil(n / c) }, (_, k) => readChunk(get, url, a, [k], net)))
    const out = new Float64Array(n).fill(NaN)
    parts.forEach((p, k) => { if (p) for (let i = 0; i < c && k * c + i < n; i++) out[k * c + i] = p[i] })
    return out
  })
}

// ---- the series ----

export interface ArcoProgress {
  /** `catalogue` (the STAC), `metadata` (the store's metadata and axes), `cells` (the cells inside), `chunks` (the data), `done` */
  stage: 'catalogue' | 'metadata' | 'cells' | 'chunks' | 'done'
  /** chunks read and to read (stage `chunks`) */
  done: number
  total: number
  /** bytes read from the store so far (catalogue and metadata included only when this call read them) */
  bytes: number
}

export interface ArcoOptions extends ResolveOptions {
  /** the product id: "GLOBAL_MULTIYEAR_PHY_001_030" */
  product: string
  /** the dataset: the Toolbox's id ("cmems_mod_glo_phy_my_0.083deg_P1M-m", the newest version is read) or a versioned STAC item id */
  dataset: string
  variable: string
  /** the place's polygon, split at ±180 as the gazetteer publishes it */
  geometry: PlaceGeometry
  /** the place's id, for the provenance */
  placeId?: string
  /** the depth level: 'surface' (default: the level nearest 0 m) or metres down (the level nearest); ignored for a variable with no depth axis */
  depth?: 'surface' | number
  /** the first and last period to read (a year, a month, a day or an instant); the whole record when absent */
  start?: string
  end?: string
  /** chunks read at once (6: a browser opens at most 6 connections to the store, which serves HTTP/1.1) */
  concurrency?: number
  /** refuse a place that needs more chunks than this before reading any (`too-big`); 400 by default (about 280 MB at 0.7 MB a chunk) */
  maxChunks?: number
  onProgress?: (p: ArcoProgress) => void
  /** the read time in the provenance (tests) */
  now?: () => Date
}

/** one time step of a place's series */
export interface ArcoRow {
  /** "2024-07" for a month, "2024-07-01" for a day, else the instant */
  period: string
  /** the step's instant as the store holds it, ISO */
  time: string
  /** the mean of the cells with a value; null when none has one */
  mean: number | null
  /** the sample SD of those cells; null with fewer than two */
  sd: number | null
  /** the cells with a value */
  n: number
}

export interface ArcoProvenance {
  product: string
  productTitle: string | null
  doi: string | null
  /** "E.U. Copernicus Marine Service Information; <product title>; https://doi.org/<doi>", as om-extract cites it */
  citation: string
  datasetId: string
  item: string
  version: string | null
  part: string
  variable: string
  /** the catalogue item and the store read */
  itemUrl: string
  store: string
  asset: string
  /** the store's metadata Last-Modified, when it said */
  storeModified: string | null
  /** when this browser read it, ISO */
  readAt: string
  placeId: string | null
  /** om-extract's windows: each lobe's bbox grown by one cell, clamped to the grid */
  windows: [number, number, number, number][]
  grid: { lonStep: number; latStep: number }
  /** the depth level read: its index on the store's axis and its depth in metres (null for a variable with no depth axis) */
  level: { index: number; metres: number } | null
  /** time steps read, first and last */
  timeRange: [string, string]
  chunks: number
  requests: number
  bytes: number
  /** data chunks the store does not hold (all fill) */
  missingChunks: number
  method: string
  engine: { name: '@oceanmetrics/engine/cmems-arco'; version: string }
}

export interface ArcoSeries {
  rows: ArcoRow[]
  grain: ArcoGrain
  /** the variable's own units ("degrees_C", "1e-3", "mg m-3") */
  unit: string
  /** the cell centres inside the place (cells without a value at any step, land, included) */
  cells: number
  provenance: ArcoProvenance
}

const isTime = (d: string) => d === 'time'
const isZ = (d: string) => d === 'elevation' || d === 'depth' || d === 'deptht' || d === 'lev'
const isY = (d: string) => d === 'latitude' || d === 'lat'
const isX = (d: string) => d === 'longitude' || d === 'lon'

/** the axes of a variable by role, from its `_ARRAY_DIMENSIONS`: (time, [depth,] latitude, longitude) in that order */
export function axesOf(a: Pick<ZArray, 'name' | 'dims' | 'shape'>): { t: string; z: string | null; y: string; x: string } {
  const d = a.dims.length ? a.dims : a.shape.length === 4 ? ['time', 'elevation', 'latitude', 'longitude'] : ['time', 'latitude', 'longitude']
  const ok = d.length === 4 ? isTime(d[0]) && isZ(d[1]) && isY(d[2]) && isX(d[3]) : d.length === 3 && isTime(d[0]) && isY(d[1]) && isX(d[2])
  if (!ok) throw new Error(`${a.name} has axes (${d.join(', ')}); (time, [depth,] latitude, longitude) are read here`)
  return d.length === 4 ? { t: d[0], z: d[1], y: d[2], x: d[3] } : { t: d[0], z: null, y: d[1], x: d[2] }
}

/** the index of the depth level: 'surface' the level nearest 0 m (the first of equals), a number the level nearest that depth */
export function levelIndex(z: ArrayLike<number>, depth: 'surface' | number = 'surface'): number {
  const want = depth === 'surface' ? 0 : Math.abs(depth)
  let k = 0
  for (let i = 1; i < z.length; i++) if (Math.abs(Math.abs(z[i]) - want) < Math.abs(Math.abs(z[k]) - want)) k = i
  return k
}

const ascending = (a: Float64Array) => a.length < 2 || a[a.length - 1] >= a[0]
const reversed = (a: Float64Array) => Float64Array.from(a).reverse()

/** CF decoding as xarray's: the fill value and `missing_value` are NaN, then raw * scale_factor + add_offset, in float64 */
function decoder(a: ZArray): (raw: number) => number {
  const f32 = a.dtype.endsWith('f4')
  const asStored = (v: unknown) => (typeof v === 'number' ? (f32 ? Math.fround(v) : v) : null)
  const fills = [a.fill, ...[a.attrs.missing_value].flat()].map(asStored).filter((v): v is number => v !== null && !Number.isNaN(v))
  const scale = typeof a.attrs.scale_factor === 'number' ? a.attrs.scale_factor : null
  const offset = typeof a.attrs.add_offset === 'number' ? a.attrs.add_offset : null
  return (raw) => {
    if (raw !== raw || fills.includes(raw)) return NaN
    let x = raw
    if (scale !== null) x = x * scale
    if (offset !== null) x = x + offset
    return x
  }
}

/** run `tasks` with at most `limit` at once; the first failure rejects, and no task starts after it */
async function pool(tasks: (() => Promise<void>)[], limit: number): Promise<void> {
  let next = 0
  const lane = async () => {
    while (next < tasks.length) {
      try { await tasks[next++]() } catch (e) { next = tasks.length; throw e }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, lane))
}

/**
 * a place's series of one variable of a Copernicus Marine dataset, read from its ARCO Zarr store in the browser (or Node
 * 20+). the rule is om_extract.readers.copernicus (top of this file); the provenance names the dataset version, the store
 * and when it was read
 */
export async function cmemsPlaceSeries(o: ArcoOptions): Promise<ArcoSeries> {
  const net: Net = { requests: 0, bytes: 0 }
  const say = (stage: ArcoProgress['stage'], done = 0, total = 0) => o.onProgress?.({ stage, done, total, bytes: net.bytes })
  const get = getter(o, net)
  const readAt = (o.now ?? (() => new Date()))().toISOString()

  say('catalogue')
  const ds = await resolveArco(o.product, o.dataset, o, net)
  say('metadata')
  const store = await openStore(get, ds.store)
  const arr = store.arrays.get(o.variable)
  if (!arr) throw new ArcoError('not-found', `${ds.item} has no variable ${o.variable} (it has ${[...store.arrays.keys()].filter((k) => store.arrays.get(k)!.shape.length > 1).join(', ')})`)
  const ax = axesOf(arr)
  const axis = (name: string) => {
    const a = store.arrays.get(name)
    if (!a) throw new Error(`${ds.item} has no axis ${name}`)
    return readAxis(get, ds.store, a, net)
  }
  const [lat0, lon0, tRaw, z] = await Promise.all([axis(ax.y), axis(ax.x), axis(ax.t), ax.z ? axis(ax.z) : Promise.resolve(null)])
  const tArr = store.arrays.get(ax.t)!
  const times = cfTimes(tRaw, String(tArr.attrs.units ?? ''), String(tArr.attrs.calendar ?? 'standard'))
  const ez = z ? levelIndex(z, o.depth ?? 'surface') : -1
  o.signal?.throwIfAborted()

  // ---- the cells inside, each lobe on the ascending axes ----
  say('cells')
  const latUp = ascending(lat0), lonUp = ascending(lon0)
  const lat = latUp ? lat0 : reversed(lat0), lon = lonUp ? lon0 : reversed(lon0)
  const ny = lat.length, nx = lon.length
  const dy = ny > 1 ? Math.abs(lat[1] - lat[0]) : 0, dx = nx > 1 ? Math.abs(lon[1] - lon[0]) : 0
  const lobes = placeLobes({ place_id: o.placeId ?? 'place', geometry: toGeometry(o.geometry) })
    .sort((a, b) => (a.id.endsWith(':E') ? 0 : 1) - (b.id.endsWith(':E') ? 0 : 1))       // om-extract: the eastern window first
  const seen = new Set<number>()
  const cellJ: number[] = [], cellI: number[] = []
  const windows: [number, number, number, number][] = []
  for (const lobe of lobes) {
    const [x0, y0, x1, y1] = lobe.bbox
    windows.push([Math.max(x0 - dx, lon[0]), Math.max(y0 - dy, lat[0]), Math.min(x1 + dx, lon[nx - 1]), Math.min(y1 + dy, lat[ny - 1])])
    const polys = lobe.geojson.features.flatMap((f) => (f.geometry ? polygonCoordinates(f.geometry) : []))
    for (const k of centreCells(polys, lon, lat)) {
      if (seen.has(k)) continue
      seen.add(k)
      const j = Math.floor(k / nx), i = k - j * nx
      cellJ.push(latUp ? j : ny - 1 - j)
      cellI.push(lonUp ? i : nx - 1 - i)
    }
  }
  const nCells = cellJ.length
  if (!nCells) throw new ArcoError('no-cells', 'no grid cell centre falls inside the place polygon: the place is too small for this grid')

  // ---- the chunks: the time chunks of the steps asked, the spatial chunks of the cells ----
  const lo = o.start ? boundMs(o.start, false) : -Infinity, hi = o.end ? boundMs(o.end, true) : Infinity
  let t0 = times.findIndex((t) => t >= lo), t1 = -1
  for (let k = times.length - 1; k >= 0; k--) if (times[k] <= hi) { t1 = k; break }
  if (t0 < 0 || t1 < t0) throw new ArcoError('not-found', `${ds.item} has no time step between ${o.start ?? 'its first'} and ${o.end ?? 'its last'}`)
  const [ct, ...rest] = arr.chunks
  const cz = ax.z ? rest[0] : 1, cy = rest[rest.length - 2], cx = rest[rest.length - 1]
  const tiles = new Map<string, { y: number; x: number; cells: number[] }>()
  for (let c = 0; c < nCells; c++) {
    const y = Math.floor(cellJ[c] / cy), x = Math.floor(cellI[c] / cx), k = `${y}.${x}`
    const tile = tiles.get(k)
    if (tile) tile.cells.push(c); else tiles.set(k, { y, x, cells: [c] })
  }
  const blocks: number[] = []
  for (let b = Math.floor(t0 / ct); b <= Math.floor(t1 / ct); b++) blocks.push(b)
  const total = blocks.length * tiles.size
  const maxChunks = o.maxChunks ?? 400
  if (total > maxChunks) throw new ArcoError('too-big', `${total} chunks of ${ds.item} hold this place (${nCells} cells), over the ${maxChunks} read at most in a browser`)

  // ---- read, block by block: a block's steps are summarised once all its tiles are in ----
  const decode = decoder(arr)
  const rows: ArcoRow[] = []
  const grain = grainOf(times.slice(t0, t1 + 1))
  const tmp = new Float64Array(nCells)
  let done = 0, missing = 0
  say('chunks', 0, total)
  const tasks: (() => Promise<void>)[] = []
  for (const b of blocks) {
    const s0 = Math.max(b * ct, t0), s1 = Math.min((b + 1) * ct - 1, t1)       // the steps of this block asked for
    const steps = s1 - s0 + 1
    let vals: Float64Array | null = null
    let left = tiles.size
    for (const tile of tiles.values()) {
      tasks.push(async () => {
        const idx = ax.z ? [b, Math.floor(ez / cz), tile.y, tile.x] : [b, tile.y, tile.x]
        const data = await readChunk(get, ds.store, arr, idx, net)
        vals ??= new Float64Array(steps * nCells).fill(NaN)
        if (!data) missing++
        else {
          const zl = ax.z ? ez % cz : 0
          for (const c of tile.cells) {
            const ly = cellJ[c] - tile.y * cy, lx = cellI[c] - tile.x * cx
            for (let s = 0; s < steps; s++) {
              const tl = s0 + s - b * ct
              vals[s * nCells + c] = decode(data[((tl * cz + zl) * cy + ly) * cx + lx])
            }
          }
        }
        say('chunks', ++done, total)
        if (--left) return
        // every tile of the block is in: its steps
        for (let s = 0; s < steps; s++) {
          let n = 0
          for (let c = 0; c < nCells; c++) { const v = vals[s * nCells + c]; if (v === v) { tmp[c] = v; n++ } else tmp[c] = 0 }
          const t = times[s0 + s]
          if (!n) { rows.push({ period: periodOf(t, grain), time: new Date(t).toISOString(), mean: null, sd: null, n: 0 }); continue }
          const mean = pairwiseSum(tmp, 0, nCells) / n
          for (let c = 0; c < nCells; c++) { const v = vals[s * nCells + c]; tmp[c] = v === v ? (v - mean) * (v - mean) : 0 }
          const sd = n > 1 ? Math.sqrt(pairwiseSum(tmp, 0, nCells) / (n - 1)) : null
          rows.push({ period: periodOf(t, grain), time: new Date(t).toISOString(), mean, sd, n })
        }
        vals = null
      })
    }
  }
  await pool(tasks, o.concurrency ?? 6)
  o.signal?.throwIfAborted()
  if (missing >= total) throw new ArcoError('refused', `Copernicus Marine's store holds none of the ${total} chunks of this place (each answered 403 or 404): it may no longer be open to anonymous reads`)
  rows.sort((a, b) => a.time.localeCompare(b.time))
  if (!rows.some((r) => r.n > 0)) throw new ArcoError('no-values', `the ${nCells} cell centres inside the place have no value at any time step (land or ice mask)`)
  say('done', total, total)

  const doi = ds.doi
  return {
    rows, grain, unit: String(arr.attrs.units ?? ''), cells: nCells,
    provenance: {
      product: ds.product, productTitle: ds.productTitle, doi,
      citation: `E.U. Copernicus Marine Service Information; ${ds.productTitle ?? ds.product}${doi ? `; https://doi.org/${doi}` : ''}`,
      datasetId: ds.datasetId, item: ds.item, version: ds.version, part: ds.part, variable: o.variable,
      itemUrl: ds.itemUrl, store: ds.store, asset: ds.asset, storeModified: store.modified, readAt, placeId: o.placeId ?? null,
      windows, grid: { lonStep: dx, latStep: dy }, level: z ? { index: ez, metres: Math.abs(z[ez]) } : null,
      timeRange: [rows[0].time, rows[rows.length - 1].time], chunks: total, requests: net.requests, bytes: net.bytes,
      missingChunks: missing, method: ARCO_METHOD, engine: { name: '@oceanmetrics/engine/cmems-arco', version: ENGINE_VERSION },
    },
  }
}

// ---- a download ----

const csvCell = (v: unknown) => {
  if (v === null || v === undefined) return ''
  const s = String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * the series as CSV, one row a step, each row carrying what it is (the place, the product, the dataset and its version,
 * the variable, its unit and the depth level): `place_id,product,dataset_id,dataset_version,variable,unit,depth_m,period,mean,sd,n_cells`.
 * numbers at full precision; a step without a value has an empty mean
 */
export function seriesCsv(s: ArcoSeries): string {
  const p = s.provenance
  const head = ['place_id', 'product', 'dataset_id', 'dataset_version', 'variable', 'unit', 'depth_m', 'period', 'mean', 'sd', 'n_cells']
  const fixed = [p.placeId, p.product, p.datasetId, p.version, p.variable, s.unit, p.level ? p.level.metres : null]
  return [head.join(','), ...s.rows.map((r) => [...fixed, r.period, r.mean, r.sd, r.n].map(csvCell).join(','))].join('\n') + '\n'
}

export { centreCells } from './centres.js'
export type { Ring } from './centres.js'
