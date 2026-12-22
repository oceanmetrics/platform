// a Copernicus Marine product read at run time (map 0.6.0): any product a person names (a pasted product page or id), its
// map layers read in the browser from its own WMTS capabilities (CORS open) into the shapes the catalog uses
// (`CmemsProduct`, `CmemsVariable`), with its title, DOI, licence and producer from its product STAC (CORS open too). the
// catalog (cmemsCatalog.ts) offers the monthly layers of four global products, chosen and generated ahead; this module
// offers every monthly and daily layer of the product named, as its capabilities list them, and nothing typed here. the
// capabilities are read with the same regular expressions as the generator (cmemsWmts.ts `allLayers`), so the rules run in
// node and in the browser alike (no DOMParser). the slot reads its capabilities through `loadCaps` too, one request a
// product for the page.
import type { CmemsProduct, CmemsProductLayers, CmemsVariable, LayerChoice } from './cmemsChoices.js'
import { cmemsKey } from './cmemsChoices.js'
import { datasetRole, grainOf, levelOf } from './cmemsLayer.js'
import { unitText } from './cmemsUnits.js'
import { allLayers, capabilitiesUrl, cmemsProblem, exceptionText, familyOf, WMTS_HOST } from './cmemsWmts.js'
import type { WmtsLayer } from './cmemsWmts.js'

/** Copernicus Marine's product metadata (STAC), one `product.stac.json` a product */
export const CMEMS_STAC = 'https://stac.marine.copernicus.eu/metadata'
/** the product metadata of Copernicus Marine's STAC */
export const productStacUrl = (product: string) => `${CMEMS_STAC}/${product}/product.stac.json`
/** the product's page on Copernicus Marine's data store */
export const productPageUrl = (product: string) => `https://data.marine.copernicus.eu/product/${product}`

/** a product read at run time: the catalog's `CmemsProduct` with its page, licence and producer */
export interface CmemsProductInfo extends CmemsProduct {
  /** the product's page on the data store (`productPageUrl`) */
  page: string
  /** the licence its metadata links (`rel: license`); null when it links none */
  licence: { title: string; href: string } | null
  /** the producer its metadata names; null when it names none */
  producer: string | null
}

/** what `readCmemsProduct` gives: the product and one variable a map layer (a dataset, without its version, and a variable) */
export interface CmemsProductRead extends CmemsProductLayers { product: CmemsProductInfo; variables: CmemsVariable[] }

// ---- the rules ----

/**
 * the layers of a capabilities document that a slot can draw: those of a monthly or a daily dataset (`grainOf`: the
 * capabilities' sample period, else the dataset id, else the time values), never a climatology, a static field or an hourly
 * or yearly one; the latest version of each dataset
 */
export function mapLayers(xml: string): WmtsLayer[] {
  const out = new Map<string, WmtsLayer>()
  for (const l of allLayers(xml)) {
    if (/climatology/i.test(l.dataset) || !grainOf(l)) continue
    const k = `${familyOf(l.dataset)}:${l.variable}`
    const had = out.get(k)
    if (!had || had.dataset < l.dataset) out.set(k, l)
  }
  return [...out.values()]
}

/** multi-year (a reanalysis, a hindcast, a reprocessed record) or not, from the product id */
export const productRole = (id: string): CmemsProduct['role'] => (/MULTIYEAR|_MY_|_REP_/.test(id) ? 'my' : 'anfc')

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** the product's metadata from its STAC (null or anything unreadable: its id stands for its title, no DOI) */
export function productInfo(id: string, stac: unknown): CmemsProductInfo {
  const s = (stac && typeof stac === 'object' ? stac : {}) as {
    title?: unknown; 'sci:doi'?: unknown; links?: { rel?: unknown; href?: unknown; title?: unknown }[]; providers?: { name?: unknown; roles?: unknown[] }[]
  }
  const lic = (Array.isArray(s.links) ? s.links : []).find(l => l?.rel === 'license' && /^https:\/\//.test(text(l.href)))
  const producer = (Array.isArray(s.providers) ? s.providers : []).find(p => Array.isArray(p?.roles) && p.roles.includes('producer'))
  return {
    id, title: text(s.title) || id, doi: text(s['sci:doi']), role: productRole(id), page: productPageUrl(id),
    licence: lic ? { title: text(lic.title) || 'Licence', href: text(lic.href) } : null,
    producer: text(producer?.name) || null,
  }
}

/**
 * the product's map layers as variables, one per dataset (without its version) and variable: monthly first, then daily, each
 * in the capabilities' order. an interim dataset (`_myint_`) is drawn by its multi-year twin's key (`datasetsOf`), so it is
 * not listed apart when that twin is
 */
export function productVariables(id: string, xml: string): CmemsVariable[] {
  const layers = mapLayers(xml)
  const has = new Set(layers.map(l => `${familyOf(l.dataset)}:${l.variable}`))
  const out: CmemsVariable[] = []
  for (const l of layers) {
    const dataset = familyOf(l.dataset)
    if (datasetRole(dataset) === 'myint' && has.has(`${dataset.replace('_myint_', '_my_')}:${l.variable}`)) continue
    out.push({
      product: id, dataset, variable: l.variable, name: l.name, standardName: l.standardName, units: l.units ?? '',
      level: levelOf(l.elevations.length > 0 || l.elevation != null, l.standardName), grain: grainOf(l)!, depths: l.elevations.map(e => Math.abs(e)),
    })
  }
  const rank = (v: CmemsVariable) => (v.grain === 'day' ? 1 : 0)
  return out.map((v, i) => [v, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([v]) => v)
}

/** the whole read from the two documents; throws a sentence when the capabilities offer no layer a slot can draw */
export function buildCmemsProduct(id: string, xml: string, stac: unknown): CmemsProductRead {
  const variables = productVariables(id, xml)
  if (!variables.length) throw new Error(`${id} has no monthly or daily map layer on Copernicus Marine's map service (${WMTS_HOST})`)
  return { product: productInfo(id, stac), variables }
}

/** a picker's choices for a product read at run time: each layer named with its unit, under its dataset and time step */
export function cmemsProductChoices(read: CmemsProductLayers): LayerChoice[] {
  return read.variables.map(v => {
    const u = unitText(v.units)
    return { value: cmemsKey(v), label: `${v.name}${u ? ` (${u})` : ''}`, group: `${read.product.title}: ${v.dataset}, ${v.grain === 'day' ? 'daily' : 'monthly'}` }
  })
}

/**
 * a failure to read a product, in words: a product Copernicus Marine does not know (its capabilities answer "... not found"),
 * else `cmemsProblem`'s (the host and the status, or "did not answer")
 */
export function productProblem(e: unknown, id: string): string {
  return /not found/i.test(String((e as Error)?.message ?? e)) ? `Copernicus Marine has no product ${id}` : cmemsProblem(e)
}

// ---- the requests ----

// one capabilities document a product, for the page (a failure is not kept: a retry asks again); kept per fetch function,
// so a test's fake server never answers for another's. moved here from cmemsKind.ts (0.6.0), shared by the slot and the reader
const caps = new WeakMap<typeof fetch, Map<string, Promise<string>>>()
/** the page's fetch, one function, so the slots and the reader share one capabilities request a product */
export const pageFetch: typeof fetch = (u, i) => fetch(u, i)
async function getText(url: string, fetchFn: typeof fetch): Promise<string> {
  const r = await fetchFn(url)
  const body = await r.text()
  if (!r.ok) throw new Error(exceptionText(body, r.status))
  return body
}

/** a product's capabilities, one request a product for the page */
export function loadCaps(product: string, fetchFn: typeof fetch = pageFetch): Promise<string> {
  let byProduct = caps.get(fetchFn)
  if (!byProduct) caps.set(fetchFn, (byProduct = new Map()))
  let p = byProduct.get(product)
  if (!p) {
    p = getText(capabilitiesUrl(product), fetchFn)
    byProduct.set(product, p)
    p.catch(() => byProduct.delete(product))
  }
  return p
}

/** a product id as Copernicus Marine writes it (`GLOBAL_MULTIYEAR_PHY_001_030`, `SST_GLO_SST_L4_NRT_OBSERVATIONS_010_001`) */
export const PRODUCT_ID = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_\d{3}_\d{3}$/

/**
 * a product read in the browser: its capabilities (the layers) and its STAC (title, DOI, licence, producer; when the STAC
 * does not answer, the product is named by its id). rejects with a sentence (`productProblem`) when the capabilities do not
 * answer, or offer no map layer
 */
export async function readCmemsProduct(id: string, opts: { fetch?: typeof fetch } = {}): Promise<CmemsProductRead> {
  if (!PRODUCT_ID.test(id)) throw new Error(`${id} is not a Copernicus Marine product id (such as GLOBAL_MULTIYEAR_PHY_001_030)`)
  const fetchFn = opts.fetch ?? pageFetch
  const stac = fetchFn(productStacUrl(id)).then(r => (r.ok ? r.json() : null)).catch(() => null)
  let xml: string
  try { xml = await loadCaps(id, fetchFn) } catch (e) { throw new Error(productProblem(e, id)) }
  return buildCmemsProduct(id, xml, await stac)
}
