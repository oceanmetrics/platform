// what a pasted address names, for "add a layer from a URL" (map 0.6.0): an ERDDAP grid dataset (the server's base and the
// dataset id) or a Copernicus Marine product (its id, with the dataset and variable when the address names them), or why it
// is refused, in a sentence. pure string rules, no request: the reading is `@oceanmetrics/engine` `readErddapDataset` for
// ERDDAP and `@oceanmetrics/map/cmems` `readCmemsProduct` for Copernicus Marine. only https is read (http only from this
// computer), never an address with a user name or password.

/** an ERDDAP dataset: the server's base (`https://coastwatch.pfeg.noaa.gov/erddap`) and the dataset id */
export interface ErddapSource { kind: 'erddap'; base: string; datasetId: string }
/**
 * a Copernicus Marine product: its id, null when only a dataset is named (the catalog may know its product:
 * `cmemsProductOf`); the dataset (without its version suffix) and the variable when the address names them
 */
export interface CmemsSource { kind: 'cmems'; product: string | null; dataset: string | null; variable: string | null }
export type LayerSource = ErddapSource | CmemsSource

/** what `parseLayerUrl` gives: the source, or why the address is refused */
export type LayerUrl = { ok: true; source: LayerSource } | { ok: false; why: string }

/** the two forms an address can take, for a paste box's hint */
export const LAYER_URL_HINT = 'an ERDDAP griddap dataset (…/erddap/griddap/<dataset>.html) or a Copernicus Marine product (data.marine.copernicus.eu/product/<PRODUCT_ID>)'

const PRODUCT = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_\d{3}_\d{3}$/
const CMEMS_DATASET = /^cmems_[A-Za-z0-9_.-]+$/
/** an ERDDAP dataset id: letters, digits and underscores (ERDDAP's own rule) */
const DATASET_ID = /^[A-Za-z0-9_]+$/
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]'])
const withoutVersion = (d: string) => d.replace(/_\d{6}$/, '')
const refuse = (why: string): LayerUrl => ({ ok: false, why })
const cmems = (product: string | null, dataset: string | null = null, variable: string | null = null): LayerUrl =>
  ({ ok: true, source: { kind: 'cmems', product, dataset: dataset ? withoutVersion(dataset) : null, variable } })

/** a WMTS layer name (`<product>/<dataset>/<variable>`) as a source; null for anything else */
function wmtsLayer(name: string | null): LayerUrl | null {
  const bits = (name ?? '').split('/')
  return bits.length === 3 && PRODUCT.test(bits[0]) ? cmems(bits[0], bits[1] || null, bits[2] || null) : null
}

/** a Copernicus Marine address: the data store's product page, the WMTS, the STAC */
function copernicus(u: URL): LayerUrl {
  const parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const q = (k: string) => [...u.searchParams].find(([n]) => n.toLowerCase() === k)?.[1] ?? null
  const fromLayer = wmtsLayer(q('layer'))
  if (fromLayer) return fromLayer
  const i = parts.findIndex(p => p === 'product' || p === 'teroWmts' || p === 'metadata')
  const product = i >= 0 ? parts[i + 1] : undefined
  if (product && PRODUCT.test(product)) {
    const d = q('dataset') ?? (parts[i] === 'metadata' && parts[i + 2] && !/\.json$/.test(parts[i + 2]) ? parts[i + 2] : null)
    return cmems(product, d)
  }
  return refuse(`This Copernicus Marine address names no product: paste the product's page (data.marine.copernicus.eu/product/<PRODUCT_ID>) or its id.`)
}

/** an ERDDAP address: the part before griddap, tabledap, info, wms, files or metadata is the server's base */
function erddap(u: URL): LayerUrl | null {
  const parts = u.pathname.split('/')
  const i = parts.findIndex((p, k) => /^(griddap|tabledap)$/.test(p) || (/^(info|wms|files|metadata)$/.test(p) && parts[k - 1] === 'erddap'))
  const atServer = parts.includes('erddap')
  if (i < 0) return atServer ? refuse(`This names an ERDDAP server but no dataset: open the dataset on it and paste that page's address.`) : null
  const base = `${u.origin}${parts.slice(0, i).join('/')}`
  const what = parts[i]
  // the dataset id: griddap/<id>.html, info/<id>/index.html, wms/<id>/request, files/<id>/, metadata/iso19115/xml/<id>_iso19115.xml
  const raw = what === 'metadata' ? (parts.at(-1) ?? '').replace(/_(iso19115|fgdc)\.xml$/, '') : (parts[i + 1] ?? '').replace(/\..*$/, '')
  if (!raw || raw === 'index' || raw === 'documentation' || !DATASET_ID.test(raw)) {
    return refuse(`This names an ERDDAP server but no dataset: open the dataset on it and paste that page's address.`)
  }
  if (what === 'tabledap') return refuse(`${raw} is a tabledap dataset, a table of points: only griddap datasets (grids) draw as a map layer.`)
  return { ok: true, source: { kind: 'erddap', base, datasetId: raw } }
}

/**
 * what a pasted address names. an ERDDAP address: `…/erddap/griddap/<id>[.html|.graph|.nc|…]`, `…/erddap/info/<id>/index.html`
 * (or `.json`), `…/erddap/wms/<id>/…`, `…/erddap/files/<id>/`; a tabledap one is refused (a table, not a grid). a Copernicus
 * Marine one: `data.marine.copernicus.eu/product/<PRODUCT_ID>[/…][?dataset=…]`, `wmts.marine.copernicus.eu/teroWmts/<PRODUCT_ID>`
 * (or any WMTS request with `LAYER=<product>/<dataset>/<variable>`), `stac.marine.copernicus.eu/metadata/<PRODUCT_ID>/…`, a
 * bare product id (`GLOBAL_MULTIYEAR_PHY_001_030`) or a bare dataset id (`cmems_…`, its product unknown here). anything
 * else, http other than from this computer, an address with a user name or password: refused, with the sentence why
 */
export function parseLayerUrl(input: string): LayerUrl {
  const s = (input ?? '').trim()
  if (!s) return refuse(`Paste the address of ${LAYER_URL_HINT}.`)
  if (PRODUCT.test(s)) return cmems(s)
  if (CMEMS_DATASET.test(s)) return cmems(null, s)
  let u: URL
  try { u = new URL(s) } catch { return refuse(`"${s.slice(0, 80)}" is not a web address: paste the address of ${LAYER_URL_HINT}.`) }
  if (u.protocol === 'http:' && !LOCAL.has(u.hostname)) return refuse(`Only https addresses are read (http only from this computer): try ${s.replace(/^http:/i, 'https:')}.`)
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return refuse(`Only https addresses are read, not ${u.protocol.replace(/:$/, '')}.`)
  if (u.username || u.password) return refuse('An address with a user name or password is not read: the layers drawn here are public.')
  if (/(^|\.)copernicus\.eu$/.test(u.hostname)) return copernicus(u)
  return erddap(u) ?? refuse(`${u.hostname} is not an address of ${LAYER_URL_HINT}.`)
}
