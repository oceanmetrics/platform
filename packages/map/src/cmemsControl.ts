// what an app's layer control needs of a Copernicus Marine layer (map 0.7.0, `@oceanmetrics/map/cmems`; moved from the
// places site's web/src/lib/map/cmems.ts, words unchanged): one capabilities read a product for every reader of the page,
// a product named at run time read once and registered, its layers as the control's choices, the months and depths a layer
// holds (the period control and the depth select step over them), the depth select's words, the menu after the catalog's
// grids, and where the data is. what is the places page's own (its note on tiles not cut to the place, its query helpers)
// stays there.
import { addCmemsProduct, cmemsLayerOf, cmemsLeftOut, gridToCmems, withCmemsChoices, type CmemsProduct, type LatBox } from './cmemsChoices.js'
import { datasetsOf, metres } from './cmemsLayer.js'
import { cmemsProductChoices, productPageUrl, readCmemsProduct, type CmemsProductInfo, type CmemsProductRead } from './cmemsProduct.js'
import { unitText } from './cmemsUnits.js'
import { capabilitiesUrl, layersOf, type WmtsLayer } from './cmemsWmts.js'
import type { LayerChoice, SourceLink } from './layersMenu.js'

// ---- one capabilities read a product ----

interface Got { status: number; body: string }
const read = new WeakMap<typeof fetch, Map<string, Promise<Got>>>()

/**
 * `base`, with a product's capabilities (about 1 MB of XML for the physics) asked once a page: the slot, the control and the
 * time bar all read them. an answer that is not 200, or no answer, is not kept, so a retry asks again. every other request
 * (tiles go through MapLibre, not here; GetLegend, GetFeatureInfo) passes straight through
 */
export function capsFetch(base: typeof fetch = (u, i) => fetch(u, i)): typeof fetch {
  let byUrl = read.get(base)
  if (!byUrl) read.set(base, (byUrl = new Map()))
  const kept = byUrl
  return (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (!/[?&]request=GetCapabilities\b/i.test(url)) return base(input, init)
    let p = kept.get(url)
    if (!p) {
      p = base(url).then(async (r) => ({ status: r.status, body: await r.text() }))
      kept.set(url, p)
      p.then((g) => { if (g.status !== 200) kept.delete(url) }, () => kept.delete(url))
    }
    return p.then((g) => new Response(g.body, { status: g.status }))
  }
}

let page: typeof fetch | null = null
/** the page's one `capsFetch` over the global fetch, made on its first use: the default of every reader here; pass it as a `cmemsSlot`'s `fetch` too */
export const pageCapsFetch: typeof fetch = (input, init) => (page ??= capsFetch())(input, init)

// ---- the key ----

/** `cmems:<dataset>:<variable>` -> its parts; null for any other key */
export function cmemsSpec(key: string | null | undefined): { id: string; variable: string } | null {
  const m = /^cmems:([\w.-]+):([\w.-]+)$/.exec((key ?? '').trim())
  return m ? { id: m[1], variable: m[2] } : null
}

// ---- a product named at run time (`src=`) ----

const products = new Map<string, Promise<CmemsProductRead>>()

/**
 * a product read once a page (its capabilities through the page's one read, and its STAC) and registered, so `cmemsLayerOf`
 * finds its layers; a failure is not kept, so a retry reads again. rejects with the package's sentence
 */
export function ensureCmemsProduct(product: string, fetchFn: typeof fetch = pageCapsFetch): Promise<CmemsProductRead> {
  let p = products.get(product)
  if (!p) {
    p = readCmemsProduct(product, { fetch: fetchFn }).then((r) => { addCmemsProduct(r); return r })
    products.set(product, p)
    p.catch(() => products.delete(product))
  }
  return p
}

/** a product's layers as the control's choices, each carrying the product as its source (`src=`), grouped by dataset and grain */
export const cmemsProductMenu = (r: CmemsProductRead): LayerChoice[] =>
  cmemsProductChoices(r).map((c) => ({ ...c, code: c.value.slice(6), src: r.product.id }))

// ---- the depth select ----

/** a listed depth as `lvl=` writes it: to the centimetre (77.85385131835938 -> "77.85"); the slot draws the listed level nearest */
export const depthKey = (d: number): string => String(Math.round(d * 100) / 100)

/**
 * the select's value for the depth asked: the listed depth nearest it (the slot draws that one), '' for the top level
 * (the first listed, the option that writes no `lvl=`) or when none is asked
 */
export function depthValue(depth: number | null, depths: readonly number[]): string {
  if (depth == null || !depths.length) return ''
  const near = depths.reduce((b, d) => (Math.abs(d - depth) < Math.abs(b - depth) ? d : b))
  return near === depths[0] ? '' : depthKey(near)
}

/** a depth in the select: "0.49 m (the top level)" for the first, then "47.4 m", "1062 m" */
export const depthLabel = (d: number, top: boolean): string => `${metres(d)} m${top ? ' (the top level)' : ''}`

// ---- what a layer holds ----

export interface CmemsInfo {
  product: CmemsProduct & Partial<Pick<CmemsProductInfo, 'page' | 'licence' | 'producer'>>
  /** how its steps go: by month, or by day (a daily dataset of a product read at run time) */
  grain: 'month' | 'day'
  /** the monthly dataset (no version) and the variable: what the published series and the browser's computation read */
  dataset: string
  variable: string
  /** the variable's unit in words ("°C", "PSU", "mg/m³"; '' for none), for the time bar's readouts */
  unit: string
  /** where the tile draws it: the top level of a 3-D variable, the sea floor, or a 2-D field */
  level: 'surface' | 'floor' | 'field'
  /** the variable's name and its product, as the slot's title */
  title: string
  /** the first and last month the layer holds, as first days ("1993-01-01"), or its first and last day; null when the capabilities list none */
  first: string | null
  last: string | null
  /** the depths a 3-D variable offers (metres down, from the top level); empty for a 2-D field or the sea floor */
  depths: number[]
}

/**
 * the months and depths of a layer from its capabilities layers (the multi-year dataset and its interim twin, or one
 * analysis-forecast dataset): the first and last month of them all, and the levels of the first (the twins list the same)
 */
export function cmemsSpan(layers: readonly Pick<WmtsLayer, 'months' | 'elevations' | 'days'>[], level: 'surface' | 'floor' | 'field'): Pick<CmemsInfo, 'first' | 'last' | 'depths'> {
  const months = layers.flatMap((l) => l.months).sort()
  // a daily layer lists no months: its days are one range a dataset (`daysOf`)
  const days = layers.flatMap((l) => (l.days ? [l.days.first, l.days.last] : [])).sort()
  return {
    first: months.length ? `${months[0]}-01` : days[0] ?? null,
    last: months.length ? `${months[months.length - 1]}-01` : days[days.length - 1] ?? null,
    depths: level === 'surface' && layers.length ? layers[0].elevations.map((e) => Math.abs(e)) : [],
  }
}

/**
 * what the control and the time bar need of a `cmems:` key: its product, title, months (or days) and depths; null for a key
 * not offered. `product` (the link's `src=`) is read first when the catalog does not hold the key
 */
export async function cmemsInfo(key: string, fetchFn: typeof fetch = pageCapsFetch, product: string | null = null): Promise<CmemsInfo | null> {
  const spec = cmemsSpec(key)
  // a product named by the link is read (once a page) even when the catalog holds the layer, for its page and licence; when the
  // catalog does not, the layer is the product's and its refusal is the answer
  const known = !!spec && !!cmemsLayerOf(spec)
  const got = spec && product ? await (known ? ensureCmemsProduct(product, fetchFn).catch(() => null) : ensureCmemsProduct(product, fetchFn)) : null
  const found = spec && cmemsLayerOf(spec)
  if (!found) return null
  const { variable } = found
  const p = got?.product.id === found.product.id ? got.product : found.product
  const r = await fetchFn(capabilitiesUrl(p.id))
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  const layers = layersOf(await r.text(), variable.variable, datasetsOf(variable.dataset))
  return {
    product: p, grain: variable.grain ?? 'month', dataset: variable.dataset, variable: variable.variable, unit: unitText(variable.units), level: variable.level,
    title: `${variable.name}, ${p.title}${variable.grain === 'day' ? ', daily' : ''}`, ...cmemsSpan(layers, variable.level),
  }
}

// ---- the menu ----

/** the grids' layers without the variables a tile layer replaces (`gridToCmems`): their links open the tiles instead */
export function withoutReplaced<L extends { id: string; variables: { name: string }[] }>(layers: readonly L[]): L[] {
  return layers.map((l) => ({ ...l, variables: l.variables.filter((v) => !gridToCmems(`grid:${l.id}:${v.name}`)) })).filter((l) => l.variables.length)
}

/**
 * the control's choices, then the Copernicus Marine layers grouped by product (`withCmemsChoices`), each with its code for a
 * tooltip; with the place's `box`, the sea-ice layers only where sea ice can occur
 */
export const cmemsMenu = (choices: readonly LayerChoice[], box?: LatBox | null, current?: string | null): LayerChoice[] =>
  withCmemsChoices(choices, { box, current })
    .map((c) => ('code' in c || !c.value.startsWith('cmems:') ? c : { ...c, code: c.value.slice(6) }))

/** how many Copernicus Marine layers the place's box leaves out (added to the control's "not offered" count) */
export const cmemsHidden = (box: LatBox | null | undefined, current?: string | null): number => cmemsLeftOut({ box, current }).length

// ---- where the data is ----

/**
 * where the data is: the product, by its DOI (its page on the data store when it has none), and the licence its metadata
 * links (a product read at run time)
 */
export const cmemsSources = (p: Pick<CmemsInfo['product'], 'id' | 'title' | 'doi' | 'licence'>): SourceLink[] => [
  p.doi ? { label: `${p.title}, Copernicus Marine (DOI ${p.doi})`, href: `https://doi.org/${p.doi}` } : { label: `${p.title}, Copernicus Marine (${p.id})`, href: productPageUrl(p.id) },
  ...(p.licence ? [{ label: p.licence.title, href: p.licence.href }] : []),
]
