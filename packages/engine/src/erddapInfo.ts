// an ERDDAP grid dataset named at run time (engine 0.4.0): a person pastes a dataset's address (`@oceanmetrics/map`
// `parseLayerUrl` gives the server's base and the dataset id), and its `info/<id>/index.json` is read in the browser into
// the STAC Collection shape the gazetteer publishes for its own ERDDAP datasets (`erddap/<id>/collection.json`), so
// `toDataset`, `lobeAxes`, `sliceSource` and an app's grid slot read a pasted dataset as they read a published one. the
// info is read with CORS when the server sends it, else as JSONP (`jsonpFetch`); the route that worked is handed back as
// the `fetch` for every later request to that server. griddap only: a table (tabledap, no dimensions) is refused, and so
// is a grid the map cannot place (no time axis, axes not named latitude and longitude, more than one other axis). the
// parsing is pure (erddapInfo.test.ts, on info tables written by hand); only `readErddapDataset` touches the network.
import { fetchAxis } from './erddap.js'
import { parseInfoExtent, parseSpacing, type InfoTable } from './extent.js'
import { hostOf } from './fetchRetry.js'
import { jsonpFetch } from './jsonp.js'

const stripSlash = (s: string) => s.replace(/\/+$/, '')
/** the dataset's information as JSON (ERDDAP's `info/<id>/index.json`) */
export const erddapInfoUrl = (base: string, datasetId: string) => `${stripSlash(base)}/info/${datasetId}/index.json`
/** the dataset's own griddap page on its server */
export const griddapPageUrl = (base: string, datasetId: string) => `${stripSlash(base)}/griddap/${datasetId}.html`

/** why a dataset cannot be read: none of that name, no answer a browser can read, a table, a grid the map cannot place, not ERDDAP's answer */
export type ErddapProblem = 'not-found' | 'no-access' | 'not-grid' | 'unsupported' | 'http' | 'unreadable'

/** a failure to read a pasted dataset, with a sentence to show as it is (`message`) and its kind (`code`) */
export class ErddapSourceError extends Error {
  constructor(readonly code: ErddapProblem, message: string) {
    super(message)
    this.name = 'ErddapSourceError'
  }
}

// ---- the info table ----

/** one axis of a grid, as its info rows give it */
export interface InfoAxis {
  name: string
  /** values on the axis (`nValues`); null when not stated */
  n: number | null
  /** the average spacing in the axis's own units, signed (negative: the axis descends); null when not stated */
  spacing: number | null
  /** its `actual_range`, low to high; null when not stated */
  range: [number, number] | null
  units: string | null
  /** `positive` ("down" for a depth, "up" for an altitude); null when not stated */
  positive: string | null
}

/** one data variable: its dimensions in order, unit and words */
export interface InfoVariable { name: string; dims: string[]; units: string | null; longName: string | null; standardName: string | null }

const rowsOf = (info: InfoTable) => (Array.isArray(info?.table?.rows) ? info.table.rows : []).map((r) => (Array.isArray(r) ? r : []).map((c) => (c == null ? '' : String(c))))
const attr = (rows: string[][], v: string, a: string) => rows.find((r) => r[0] === 'attribute' && r[1] === v && r[2] === a)?.[4] ?? null

/** the axes of the info table, in its order (the `dimension` rows) */
export function infoAxes(info: InfoTable): InfoAxis[] {
  const rows = rowsOf(info)
  return rows.filter((r) => r[0] === 'dimension' && r[1]).map((r) => {
    const n = Number(/nValues=(\d+)/.exec(r[4])?.[1])
    const sp = /averageSpacing=([^,]+)/.exec(r[4])?.[1]?.trim()
    const range = (attr(rows, r[1], 'actual_range') ?? '').split(',').map((x) => Number(x.trim()))
    return {
      name: r[1], n: Number.isFinite(n) ? n : null,
      spacing: sp != null && sp !== '' && Number.isFinite(Number(sp)) ? Number(sp) : null,
      range: range.length === 2 && range.every(Number.isFinite) ? [Math.min(...range), Math.max(...range)] as [number, number] : null,
      units: attr(rows, r[1], 'units'), positive: attr(rows, r[1], 'positive'),
    }
  })
}

/** the data variables of the info table (the `variable` rows) */
export function infoVariables(info: InfoTable): InfoVariable[] {
  const rows = rowsOf(info)
  return rows.filter((r) => r[0] === 'variable' && r[1]).map((r) => ({
    name: r[1], dims: r[4].split(',').map((d) => d.trim()).filter(Boolean),
    units: attr(rows, r[1], 'units'), longName: attr(rows, r[1], 'long_name'), standardName: attr(rows, r[1], 'standard_name'),
  }))
}

/**
 * an average spacing in days as an ISO 8601 duration: a day or more in whole days (P1D, P8D), a month (27 to 32 days) P1M,
 * a year (360 to 367 days) P1Y, less than a day in hours (PT6H); null when unknown
 */
export function durationOf(days: number | null | undefined): string | null {
  if (days == null || !Number.isFinite(days) || days <= 0) return null
  if (days < 1) return `PT${Math.max(1, Math.round(days * 24))}H`
  if (days >= 27 && days <= 32) return 'P1M'
  if (days >= 360 && days <= 367) return 'P1Y'
  return `P${Math.round(days)}D`
}

/** the STAC Collection of a dataset read at run time: the fields the gazetteer's `erddap/<id>/collection.json` gives that its readers use */
export interface ErddapCollection {
  type: 'Collection'
  id: string
  title: string
  description: string
  license: string
  extent: { spatial: { bbox: number[][] }; temporal: { interval: (string | null)[][] } }
  providers: { name: string; roles: string[]; url?: string }[]
  links: { rel: string; href: string; title: string }[]
  'cube:dimensions': Record<string, Record<string, unknown>>
  'cube:variables': Record<string, { dimensions: string[]; type: 'data'; unit: string | null; description: string }>
  'erddap:base_url': string
  'erddap:dataset_id': string
  'erddap:protocol': 'griddap'
  'erddap:cors': boolean
  'erddap:formats': string[]
  'erddap:lon_range': [number, number]
  'erddap:lat_descending': boolean
  /** the level nearest the surface of a grid with a fourth axis (a depth): the level sliced unless the app asks for another */
  'erddap-places:depth'?: number
  /** the dataset's own licence text, as its server gives it (untrusted text: show it as text) */
  'erddap:license'?: string
}

/** a [w, s, e, n] box from the longitude and latitude ranges; a 0..360 frame read as -180..180 (a box across the antimeridian has w > e) */
function bboxOf(lon: [number, number] | null, lat: [number, number] | null): number[] {
  const [s, n] = lat ?? [-90, 90]
  if (!lon) return [-180, s, 180, n]
  if (lon[1] - lon[0] >= 359.5) return [-180, s, 180, n]
  const w = lon[0] > 180 ? lon[0] - 360 : lon[0], e = lon[1] > 180 ? lon[1] - 360 : lon[1]
  return [w, s, e, n]
}
const web = (href: string | null) => (href && /^https?:\/\/[^\s]+$/.test(href) ? href : null)

/**
 * the info table as a STAC Collection (`ErddapCollection`). `cors` says how the server answered (false: JSONP, and the
 * slices are read as JSON rows); `levels` are the values of the fourth axis when the caller read them (`readErddapDataset`
 * does), else only its range is given. throws an `ErddapSourceError` for a table (`not-grid`) and for a grid the map
 * cannot place (`unsupported`)
 */
export function parseErddapInfo(info: InfoTable, o: { base: string; datasetId: string; cors: boolean; formats?: string[]; levels?: number[] }): ErddapCollection {
  const id = o.datasetId
  const rows = rowsOf(info)
  if (!rows.length) throw new ErddapSourceError('unreadable', `${hostOf(o.base)} answered, but not with ERDDAP's information about ${id}.`)
  const axes = infoAxes(info)
  if (!axes.length) throw new ErddapSourceError('not-grid', `${id} is a table (tabledap), not a grid: only griddap datasets draw as a map layer.`)
  const vars = infoVariables(info)
  const order = (vars[0]?.dims.length ? vars[0].dims : axes.map((a) => a.name))
  const say = (why: string) => new ErddapSourceError('unsupported', `${id} ${why}: the map draws grids on time, latitude and longitude, with at most one depth axis between time and latitude.`)
  if (!order.includes('time')) throw say(`has no time axis (its axes are ${order.join(', ')})`)
  if (!order.includes('latitude') || !order.includes('longitude')) throw say(`has no axes named latitude and longitude (its axes are ${order.join(', ')})`)
  const ok = order[0] === 'time' && order.at(-2) === 'latitude' && order.at(-1) === 'longitude' && order.length <= 4
  if (!ok) throw say(`has its axes in the order ${order.join(', ')}`)
  const data = vars.filter((v) => v.dims.join(',') === order.join(','))
  if (!data.length) throw new ErddapSourceError('unsupported', `${id} has no data variable on its axes (${order.join(', ')}).`)
  const ax = (name: string) => axes.find((a) => a.name === name) ?? null
  const lat = ax('latitude'), lon = ax('longitude'), z = order.length === 4 ? ax(order[1]) : null
  const extent = parseInfoExtent(info)
  const timeStep = durationOf(extent?.stepDays ?? parseSpacing(rows.find((r) => r[0] === 'dimension' && r[1] === 'time')?.[4] ?? ''))
  const g = (a: string) => attr(rows, 'NC_GLOBAL', a)
  const producer = g('creator_name') ?? g('institution')
  const about = web(g('infoUrl'))
  const levels = o.levels?.length ? o.levels : z?.n === 1 && z.range ? [z.range[0]] : undefined
  const dims: Record<string, Record<string, unknown>> = {
    time: { type: 'temporal', extent: [extent?.start ?? null, extent?.end ?? null], step: timeStep },
    ...(z ? { [z.name]: { type: 'spatial', axis: 'z', extent: z.range, ...(levels ? { values: levels } : {}), unit: z.units, ...(z.positive ? { positive: z.positive } : {}) } } : {}),
    latitude: { type: 'spatial', axis: 'y', extent: lat?.range ?? null, step: lat?.spacing != null ? Math.abs(lat.spacing) : null, reference_system: 4326 },
    longitude: { type: 'spatial', axis: 'x', extent: lon?.range ?? null, step: lon?.spacing != null ? Math.abs(lon.spacing) : null, reference_system: 4326 },
  }
  const surface = levels ? levels.reduce((b, v) => (Math.abs(v) < Math.abs(b) ? v : b)) : z?.range ? (Math.abs(z.range[0]) <= Math.abs(z.range[1]) ? z.range[0] : z.range[1]) : undefined
  const licence = g('license')
  return {
    type: 'Collection', id: `erddap/${id}`, title: g('title') ?? id, description: g('summary') ?? '', license: 'other',
    extent: { spatial: { bbox: [bboxOf(lon?.range ?? null, lat?.range ?? null)] }, temporal: { interval: [[extent?.start ?? null, extent?.end ?? null]] } },
    providers: [
      ...(producer ? [{ name: producer, roles: ['producer'], ...(web(g('creator_url')) ? { url: web(g('creator_url'))! } : {}) }] : []),
      { name: `${hostOf(o.base)} (ERDDAP)`, roles: ['host'], url: stripSlash(o.base) },
    ],
    links: [
      ...(about ? [{ rel: 'about', href: about, title: "The producer's page of the dataset" }] : []),
      { rel: 'via', href: griddapPageUrl(o.base, id), title: 'The dataset on its ERDDAP' },
    ],
    'cube:dimensions': dims,
    'cube:variables': Object.fromEntries(data.map((v) => [v.name, { dimensions: v.dims, type: 'data' as const, unit: v.units, description: v.longName ?? v.name }])),
    'erddap:base_url': stripSlash(o.base), 'erddap:dataset_id': id, 'erddap:protocol': 'griddap', 'erddap:cors': o.cors, 'erddap:formats': o.formats ?? [],
    'erddap:lon_range': lon?.range ?? [-180, 180], 'erddap:lat_descending': (lat?.spacing ?? 1) < 0,
    ...(surface != null ? { 'erddap-places:depth': surface } : {}),
    ...(licence ? { 'erddap:license': licence } : {}),
  }
}

// ---- the requests ----

/** per-attempt timeout of the info request, as `fetchTimeExtent`'s */
const INFO_MS = 30_000
/** the most values of a fourth axis read for a depth picker (a model's 50 levels, a 100-level ocean grid) */
export const MAX_LEVELS = 200

/** what `readErddapDataset` gives: the collection, how the server answered, and the fetch to read it with from now on */
export interface ErddapDatasetRead {
  collection: ErddapCollection
  /** true: the server sends CORS; false: it answered as JSONP */
  cors: boolean
  /** the route that worked (the given fetch, or `jsonpFetch`): pass it as the `fetch` of `lobeAxes`, `fetchTimeExtent`, `fetchTimeAxis`, `sliceSource` */
  fetch: typeof fetch
}

export interface ReadErddapOptions {
  /** the fetch for a server that sends CORS (default the global fetch; e.g. `patientFetch`) */
  fetch?: typeof fetch
  /** the fetch for one that does not (default `jsonpFetch`) */
  jsonp?: typeof fetch
  signal?: AbortSignal
}

const within = (signal?: AbortSignal) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(INFO_MS)]) : AbortSignal.timeout(INFO_MS))

/**
 * a griddap dataset read from its server: the info table (with CORS, else as JSONP), whether the server serves Parquet to
 * this page (a one-value `.parquet` request; else the slices are read as JSON rows), and the values of a fourth axis (at most
 * `MAX_LEVELS`). rejects with an `ErddapSourceError` whose message is a sentence to show
 */
export async function readErddapDataset(base: string, datasetId: string, o: ReadErddapOptions = {}): Promise<ErddapDatasetRead> {
  const cors = o.fetch ?? ((u, i) => fetch(u, i))
  const jsonp = o.jsonp ?? jsonpFetch
  const host = hostOf(base)
  const url = erddapInfoUrl(base, datasetId)
  let route: typeof fetch = cors, viaCors = true
  let res: Response
  try {
    res = await cors(url, { signal: within(o.signal) })
  } catch (e) {
    if (o.signal?.aborted) throw e
    // no CORS (or no network): the same request as JSONP, which a browser reads from any server
    route = jsonp
    viaCors = false
    try { res = await jsonp(url, { signal: within(o.signal) }) } catch (e2) {
      if (o.signal?.aborted) throw e2
      throw new ErddapSourceError('no-access', `${host} did not answer for ${datasetId}: it may be down or have no dataset of that name, or it allows neither CORS nor JSONP, one of which a browser needs to read it.`)
    }
  }
  if (res.status === 404) throw new ErddapSourceError('not-found', `${host} has no dataset ${datasetId}.`)
  if (!res.ok) throw new ErddapSourceError('http', `${host} answered HTTP ${res.status} for the information about ${datasetId}.`)
  let info: InfoTable
  try { info = await res.json() } catch { throw new ErddapSourceError('unreadable', `${host} answered, but not with ERDDAP's information about ${datasetId}.`) }
  const first = parseErddapInfo(info, { base, datasetId, cors: viaCors })
  // the slices: Parquet when this server serves it to this page (one latitude value, a few hundred bytes), else JSON rows
  let formats = ['json']
  if (viaCors) {
    const probe = `${stripSlash(base)}/griddap/${datasetId}.parquet?latitude%5B0%5D`
    const p = await cors(probe, { signal: within(o.signal) }).catch(() => null)
    const head = p?.ok ? new Uint8Array(await p.arrayBuffer().catch(() => new ArrayBuffer(0))).slice(0, 4) : null
    if (head && String.fromCharCode(...head) === 'PAR1') formats = ['parquet', 'json']
  }
  // the levels of a fourth axis, for a depth picker
  const zName = Object.keys(first['cube:dimensions']).find((k) => first['cube:dimensions'][k].axis === 'z')
  const z = zName ? infoAxes(info).find((a) => a.name === zName) : null
  let levels: number[] | undefined
  if (z?.range && z.n != null && z.n > 1 && z.n <= MAX_LEVELS) {
    levels = await fetchAxis(base, datasetId, z.name, z.range[0], z.range[1], (z.spacing ?? 1) < 0, o.signal, { fetchFn: route, attempts: 1 }).catch(() => undefined)
  }
  return { collection: parseErddapInfo(info, { base, datasetId, cors: viaCors, formats, levels }), cors: viaCors, fetch: route }
}
