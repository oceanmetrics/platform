// a layer added from a URL (map 0.7.0, `@oceanmetrics/map/layers`; moved from the places site's web/src/lib/map/urlLayer.ts,
// words unchanged): a person pastes the address of any ERDDAP griddap dataset or any Copernicus Marine product, picks a
// variable and, where the data has one, a depth; the app's time control keeps time. the link carries the layer as the
// catalog's do (`layer=grid:<id>:<variable>` or `layer=cmems:<dataset>:<variable>`) and where it is read beside it (`src=`,
// layersLink.ts): the ERDDAP server, or the product. what a paste names is `parseLayerUrl` (layerUrl.ts); a Copernicus
// Marine product is read by `@oceanmetrics/map/cmems` (`ensureCmemsProduct`, which the app's loader hands in, so the tile
// kind stays in its own chunk); an ERDDAP dataset by `@oceanmetrics/engine`'s `readErddapDataset` (its info table, with
// CORS or as JSONP, into the gazetteer's collection shape, so the grid slot slices it as one of the gazetteer's), which the
// app hands in through `erddapReader` (this package does not depend on the engine). an ERDDAP dataset is read from its own
// server with the route that answered (`UrlLayer.fetch`: the patient fetch with CORS, else JSONP; NOAA CoastWatch sends no
// CORS header), never with the gazetteer's. what is read is someone else's text: show it as text. this module imports
// none of the app-side rules it uses (`LayerRules`: the app hands them in, `LAYER_RULES` in layersMenu.ts), so an app can
// load it in a lazy chunk that shares no module with its first load.
import { LAYER_URL_HINT, parseLayerUrl } from './layerUrl.js'
import type { CmemsProductRead } from './cmemsProduct.js'
import type { ErddapLayer, toErddapLayer } from './layersData.js'
import type { LayerChoice, variableLabel } from './layersMenu.js'

export { LAYER_URL_HINT }

/** the app's rules this module uses, handed in by its caller (`LAYER_RULES`): never imported here */
export interface LayerRules {
  toErddapLayer: typeof toErddapLayer
  isAuxVariable: (name: string) => boolean
  variableLabel: typeof variableLabel
  hostOf: (url: string) => string
}

// ---- what `src=` names ----

/** where a data layer is read when it is not the gazetteer's: an ERDDAP server, or a Copernicus Marine product */
export type LayerSrc = { kind: 'erddap'; base: string } | { kind: 'cmems'; product: string }

/**
 * the source of a layer (`src`: as `parseSrc` reads it): an ERDDAP server for a `grid:` key (https, or http on this
 * computer, as `parseLayerUrl` takes it), a product for a `cmems:` key; null for anything else, and the gazetteer's
 * catalog draws the key as before (an old link has no `src=`)
 */
export function layerSrc(layer: string | null | undefined, s: string | null | undefined): LayerSrc | null {
  const m = /^(grid|cmems):([\w.-]+)/.exec(layer ?? '')
  if (!s || !m) return null
  const web = /^https?:\/\//.test(s)
  if (m[1] === 'cmems') return web ? null : { kind: 'cmems', product: s }
  if (!web) return null
  const r = parseLayerUrl(`${s}/griddap/${m[2]}.html`)
  return r.ok && r.source.kind === 'erddap' ? { kind: 'erddap', base: r.source.base } : null
}

// ---- an ERDDAP dataset read from its own server ----

/** an ERDDAP grid read at run time: the layer as an app reads the gazetteer's, how its server is asked, and its depths */
export interface UrlLayer {
  layer: ErddapLayer
  /** the server, as `src=` carries it */
  src: string
  /** every later request to that server: the patient fetch, through JSONP when the server sends no CORS header */
  fetch: typeof fetch
  cors: boolean
  /** a fourth axis between time and latitude (a depth): its name, its values as the server lists them, and which way is down */
  z: { name: string; values: number[]; unit: string | null; up: boolean } | null
  /** the dataset's licence as its server states it (text: shown as text) */
  licence: string | null
}

/** what a reader gives: the collection (the gazetteer's shape), whether the server sent CORS, and the fetch to ask it with */
export interface LayerRead { collection: Record<string, unknown>; cors: boolean; fetch: typeof fetch }
/** reads an ERDDAP dataset from its server: `erddapReader(...)`, or a stand-in in a test */
export type ErddapReader = (base: string, id: string) => Promise<LayerRead>

/**
 * the three functions of `@oceanmetrics/engine` the live reader uses (pass them, not the module: a namespace object as an
 * argument keeps every export of the engine in the bundle)
 */
export interface ErddapEngine {
  readErddapDataset: (base: string, datasetId: string, o?: { fetch?: typeof fetch; jsonp?: typeof fetch }) => Promise<{ collection: unknown; cors: boolean }>
  jsonpFetch: typeof fetch
  patientFetch: (url: string, init?: RequestInit, opts?: { fetchFn?: typeof fetch }) => Promise<Response>
}

/**
 * the live reader over the engine: the first request plain (a server without CORS fails at once and is asked as JSONP),
 * every later one patient on the route that answered
 */
export function erddapReader({ readErddapDataset, jsonpFetch, patientFetch }: ErddapEngine): ErddapReader {
  const patient = (fetchFn?: typeof fetch) => ((u, i) => patientFetch(String(u), i, fetchFn ? { fetchFn } : {})) as typeof fetch
  return async (base, id) => {
    const r = await readErddapDataset(base, id, { fetch: (u, i) => fetch(u, i), jsonp: jsonpFetch })
    return { collection: r.collection as Record<string, unknown>, cors: r.cors, fetch: r.cors ? patient() : patient(jsonpFetch) }
  }
}

/** the read as an app uses it (`toErddapLayer`, the depth axis, the licence) */
export function toUrlLayer(src: string, id: string, read: LayerRead, { toErddapLayer }: Pick<LayerRules, 'toErddapLayer'>): UrlLayer {
  const c = read.collection
  const dims = (c['cube:dimensions'] ?? {}) as Record<string, { axis?: string; values?: unknown; unit?: string | null; positive?: string }>
  const zName = Object.keys(dims).find((k) => dims[k].axis === 'z') ?? null
  const zd = zName ? dims[zName] : null
  const values = Array.isArray(zd?.values) ? zd.values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)) : []
  return {
    layer: toErddapLayer(id, c as never), src, fetch: read.fetch, cors: read.cors,
    z: zName && values.length ? { name: zName, values, unit: zd?.unit ?? null, up: zd?.positive === 'up' || /^(altitude|elevation)$/i.test(zName) } : null,
    licence: typeof c['erddap:license'] === 'string' ? (c['erddap:license'] as string).trim() || null : null,
  }
}

const reads = new Map<string, Promise<UrlLayer>>()

/** an ERDDAP dataset from its server, read once a page (a failure is not kept: a retry reads again); rejects with a sentence */
export function loadUrlLayer(base: string, id: string, rules: Pick<LayerRules, 'toErddapLayer'>, reader: ErddapReader): Promise<UrlLayer> {
  const key = `${base}|${id}`
  let p = reads.get(key)
  if (!p) {
    p = reader(base, id).then((r) => toUrlLayer(base, id, r, rules))
    reads.set(key, p)
    p.catch(() => reads.delete(key))
  }
  return p
}

// ---- its depth (`lvl=`, metres down, as Copernicus Marine's layers) ----

/** a level of the axis as `lvl=` says it: metres down (an altitude axis counts up, so its level is turned round) */
export const levelDepth = (z: Pick<NonNullable<UrlLayer['z']>, 'up'>, v: number): number => Math.round((z.up ? -v : v) * 100) / 100 || 0

/** the level of the axis nearest a depth asked (metres down); the one nearest the surface when none is asked */
export function levelAt(z: Pick<NonNullable<UrlLayer['z']>, 'values' | 'up'>, depth: number | null): number {
  const target = depth == null ? 0 : depth
  return z.values.reduce((b, v) => (Math.abs(levelDepth(z, v) - target) < Math.abs(levelDepth(z, b) - target) ? v : b))
}

/** the collection the slice reads, at the level of the depth asked (`erddap-places:depth`, which `toDataset` reads) */
export function atLevel(u: UrlLayer, depth: number | null): unknown {
  return u.z ? { ...(u.layer.raw as object), 'erddap-places:depth': levelAt(u.z, depth) } : u.layer.raw
}

/** a level in the depth select: "0 m (the top level)", "5 m", "120 m" */
export const levelLabel = (d: number, top: boolean): string => `${d >= 100 ? d.toFixed(0) : String(d)} m${top ? ' (the top level)' : ''}`

/** a depth select's levels from depths in metres down, top first: the value `lvl=` takes ('' for the top) and the words; none for one level */
export function depthChoices(depths: readonly number[]): { value: string; label: string }[] {
  const ds = [...new Set(depths.map((d) => Math.round(d * 100) / 100 || 0))].sort((a, b) => a - b)
  return ds.length < 2 ? [] : ds.map((d, i) => ({ value: i ? String(d) : '', label: levelLabel(d, !i) }))
}

/** the depth select's levels of an ERDDAP dataset's fourth axis */
export const levelChoices = (z: UrlLayer['z']): { value: string; label: string }[] => (z ? depthChoices(z.values.map((v) => levelDepth(z, v))) : [])

/** the select's value for the depth asked: the level drawn ('' for the top) */
export function levelValue(z: UrlLayer['z'], depth: number | null): string {
  if (!z || z.values.length < 2 || depth == null) return ''
  const d = levelDepth(z, levelAt(z, depth))
  return d === Math.min(...z.values.map((v) => levelDepth(z, v))) ? '' : String(d)
}

// ---- the choices and the words ----

/** the variables of a dataset read from a URL as the control's choices: grouped under its title and server, each carrying its source */
export function urlChoices(u: UrlLayer, { isAuxVariable, variableLabel }: Pick<LayerRules, 'isAuxVariable' | 'variableLabel'>): LayerChoice[] {
  const l = u.layer, group = `${l.title} (from ${l.host})`
  return l.variables.filter((v) => !isAuxVariable(v.name)).map((v) => ({ value: `grid:${l.id}:${v.name}`, label: variableLabel(l, v), group, code: `${l.id}:${v.name}`, src: u.src }))
}

/** the line under a layer added from a URL: where it is read and that it is not ours; its licence as its provider states it */
export function urlNote(host: string, licence?: string | null): string {
  const lic = (licence ?? '').replace(/\s+/g, ' ').trim()
  return `Added from a URL: read in your browser from ${host}. Ocean Metrics does not host or check this data; its terms are its provider's${lic ? `: ${lic.length > 280 ? `${lic.slice(0, 279)}…` : lic}` : '.'}`
}

/** the query that draws a layer added from a URL: its key, its source and its depth (none: the top level), every other key kept (`t` too: the time control keeps time) */
export function urlQuery(search: string, v: { layer: string; src: string; lvl: number | null }): string {
  const p = new URLSearchParams(search)
  p.set('layer', v.layer)
  p.set('src', v.src)
  if (v.lvl == null) p.delete('lvl'); else p.set('lvl', String(v.lvl))
  const s = p.toString().replace(/%3A/gi, ':').replace(/%2C/gi, ',').replace(/%2F/gi, '/')
  return s ? `?${s}` : ''
}

// ---- what a paste reads ----

/** what the form shows once a paste is read: an ERDDAP dataset, or a Copernicus Marine product with its layers */
export type Pasted =
  | { kind: 'erddap'; src: string; host: string; title: string; choices: LayerChoice[]; levels: { value: string; label: string }[]; preset: string | null }
  | { kind: 'cmems'; src: string; host: string; title: string; choices: (LayerChoice & { depths?: number[] })[]; preset: string | null }

/** the reading line: what is asked of whom */
export function readingLine(text: string, { hostOf }: Pick<LayerRules, 'hostOf'>): string | null {
  const r = parseLayerUrl(text)
  if (!r.ok) return null
  return r.source.kind === 'erddap' ? `Reading ${r.source.datasetId} from ${hostOf(r.source.base)}…` : `Reading ${r.source.product ?? r.source.dataset} from Copernicus Marine…`
}

/** a CMEMS dataset id names no product: the sentence that asks for one */
export const NO_PRODUCT = (dataset: string) =>
  `${dataset} is a Copernicus Marine dataset; its id does not name its product. Paste the product's page or id instead (as data.marine.copernicus.eu/product/GLOBAL_MULTIYEAR_PHY_001_030).`

/** what a paste needs of `@oceanmetrics/map/cmems` (its module has these exports; an app may hand in its own wrapper of them) */
export interface CmemsPaste {
  cmemsProductOf: (dataset: string) => string | null
  ensureCmemsProduct: (product: string) => Promise<CmemsProductRead>
  cmemsProductMenu: (read: CmemsProductRead) => LayerChoice[]
}

/**
 * read what was pasted: refused in a sentence (`parseLayerUrl`), else the dataset or product read from its server. rejects
 * with a sentence for a dataset or product that cannot be read. `cmems` loads the tile kind (`() => import('@oceanmetrics/map/cmems')`),
 * `reader` reads an ERDDAP dataset (`erddapReader(...)`)
 */
export async function readPaste(text: string, rules: LayerRules, cmems: () => Promise<CmemsPaste>, reader: ErddapReader): Promise<Pasted> {
  const r = parseLayerUrl(text)
  if (!r.ok) throw new Error(r.why)
  const s = r.source
  if (s.kind === 'erddap') {
    const u = await loadUrlLayer(s.base, s.datasetId, rules, reader)
    const choices = urlChoices(u, rules)
    if (!choices.length) throw new Error(`${s.datasetId} on ${u.layer.host} has no variable to draw on the map.`)
    return { kind: 'erddap', src: s.base, host: u.layer.host, title: u.layer.title, choices, levels: levelChoices(u.z), preset: choices[0].value }
  }
  const cm = await cmems()
  const product = s.product ?? (s.dataset ? cm.cmemsProductOf(s.dataset) : null)
  if (!product) throw new Error(NO_PRODUCT(s.dataset ?? text.trim()))
  const read = await cm.ensureCmemsProduct(product)
  const depthsOf = new Map(read.variables.map((v) => [`cmems:${v.dataset}:${v.variable}`, v.depths ?? []]))
  const choices = cm.cmemsProductMenu(read).map((c) => ({ ...c, depths: depthsOf.get(c.value) ?? [] }))
  const want = s.dataset ? choices.find((c) => c.value === `cmems:${s.dataset}:${s.variable ?? ''}`) ?? choices.find((c) => c.value.startsWith(`cmems:${s.dataset}:`)) : null
  return { kind: 'cmems', src: product, host: 'Copernicus Marine', title: read.product.title, choices, preset: (want ?? choices[0])?.value ?? null }
}
