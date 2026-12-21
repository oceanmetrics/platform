// the generator of cmemsCatalog.ts (run by scripts/cmems-catalog.mjs over the live service, and by cmemsBuild.test.ts over
// fixtures/cmems/): which products are read, which layers are offered, and the rule that finds the tile equivalent of each
// grid of the removed USF IMaRS ERDDAP datasets. every title, unit, standard name, level, product title and DOI comes from
// Copernicus Marine's WMTS capabilities and product STAC, never typed here. Node-side: no app imports it (it is not in the
// `@oceanmetrics/map/cmems` entry, and the size budget leaves it out).
import type { CmemsProduct, CmemsVariable } from './cmemsChoices.js'
import { datasetRole, levelOf } from './cmemsLayer.js'
import { allLayers, familyOf } from './cmemsWmts.js'
import type { WmtsLayer } from './cmemsWmts.js'

/** the products read, in the order the choices list them: the multi-year ones first (the longer record, from 1993) */
export const CMEMS_SOURCE_PRODUCTS = [
  'GLOBAL_MULTIYEAR_PHY_001_030', 'GLOBAL_MULTIYEAR_BGC_001_029', 'GLOBAL_ANALYSISFORECAST_PHY_001_024', 'GLOBAL_ANALYSISFORECAST_BGC_001_028',
] as const

/** the product metadata of Copernicus Marine's STAC (`https://stac.marine.copernicus.eu/metadata/<product>/product.stac.json`) */
export const productStacUrl = (product: string) => `https://stac.marine.copernicus.eu/metadata/${product}/product.stac.json`

const PHY_MY = 'cmems_mod_glo_phy_my_0.083deg_P1M-m'
const BGC_MY = 'cmems_mod_glo_bgc_my_0.25deg_P1M-m'
/** the eleven layers the owner chose for the Dashboards Map on 2026-12-20 (`<dataset>:<variable>`), offered first */
export const CMEMS_CURATED: readonly string[] = [
  ...['thetao', 'so', 'zos', 'mlotst', 'bottomT'].map(v => `${PHY_MY}:${v}`),
  ...['chl', 'o2', 'no3', 'po4', 'ph', 'nppv'].map(v => `${BGC_MY}:${v}`),
]

/**
 * the ten grids USF IMaRS's ERDDAP re-served from Copernicus Marine's analysis-forecast products until it removed every
 * `cmems_*` dataset (each now answers "Currently unknown datasetID"), with their variables as the gazetteer's STAC grid
 * collections list them (`gazetteer/erddap/<id>/collection.json` `cube:variables`, read 2026-12-21)
 */
export const USF_CMEMS_GRIDS: Readonly<Record<string, readonly string[]>> = {
  CMEMS_PHY_MONTHLY: ['so'],
  cmems_salinity: ['so'],
  cmems_biogeochem_nutrients: ['fe', 'no3', 'po4', 'si'],
  cmems_biogeochem_phyto: ['chl', 'phyc'],
  cmems_biogeochem_pp: ['nppv', 'o2'],
  cmems_biogeochem_carbon: ['dissic', 'ph', 'talk'],
  cmems_biogeochem_co2: ['spco2'],
  cmems_biogeochem_zoo: ['zooc'],
  cmems_biogeochem_optics: ['kd'],
  cmems_altimetry: ['sialb', 'siage', 'siconc', 'ist', 'sivelo', 'sithick', 'sisnthick', 'mlotst', 'pbo', 'sob', 'zos', 'tob', 'usi', 'vsi'],
}

/** a monthly dataset of a global product (`..._my_0.083deg_P1M-m`, `...-car_anfc_0.25deg_P1M-m`); not a climatology or an anomaly */
const MONTHLY = /^cmems_mod_glo_[a-z]+(?:-[a-z0-9]+)?_(?:my|myint|anfc)_[\d.]+deg_P1M-m$/

/** the layers of the monthly datasets of a capabilities document, the latest version of each dataset */
export function monthlyLayers(xml: string): WmtsLayer[] {
  const out = new Map<string, WmtsLayer>()
  for (const l of allLayers(xml)) {
    const family = familyOf(l.dataset)
    if (!MONTHLY.test(family)) continue
    const k = `${family}:${l.variable}`
    const had = out.get(k)
    if (!had || had.dataset < l.dataset) out.set(k, l)
  }
  return [...out.values()]
}

/**
 * the tile equivalent of a variable of a removed grid: the grids re-served the analysis-forecast products, so the variable is
 * found there first (its monthly layer of the same id); the multi-year layer that offers the same quantity (the same id with
 * the same CF standard name, else another id with that standard name: `tob` is the reanalysis's `bottomT`) is preferred, for
 * its record from 1993; else the analysis-forecast layer itself. null when no analysis-forecast layer has the variable
 */
export function equivalentLayer(variable: string, layers: readonly WmtsLayer[]): WmtsLayer | null {
  const src = layers.filter(l => datasetRole(l.dataset) === 'anfc' && l.variable === variable).sort((a, b) => a.dataset.localeCompare(b.dataset))[0]
  if (!src) return null
  const my = layers.filter(l => datasetRole(l.dataset) === 'my')
  return my.find(l => l.variable === variable && l.standardName === src.standardName)
    ?? (src.standardName ? my.find(l => l.standardName === src.standardName) : undefined)
    ?? src
}

export interface CmemsCatalog {
  products: CmemsProduct[]
  variables: CmemsVariable[]
  gridToCmems: Record<string, string>
  /** the grid keys with no WMTS equivalent */
  missing: string[]
}

/** one product's metadata as its STAC gives it (`id`, `title`, `sci:doi`) */
export interface ProductStac { id: string; title: string; 'sci:doi': string }

/**
 * the catalog from the capabilities of each product (`caps[product]`) and the products' STAC: the curated layers, then every
 * tile equivalent of a removed grid, each described by its own capabilities; throws when a layer asked is not there
 */
export function buildCmemsCatalog(caps: Readonly<Record<string, string>>, stac: readonly ProductStac[]): CmemsCatalog {
  const products: CmemsProduct[] = CMEMS_SOURCE_PRODUCTS.map(id => {
    const s = stac.find(x => x.id === id)
    if (!s?.title || !s['sci:doi']) throw new Error(`no title or DOI in the product metadata of ${id}`)
    const xml = caps[id]
    if (!xml) throw new Error(`no capabilities of ${id}`)
    return { id, title: s.title, doi: s['sci:doi'], role: /MULTIYEAR/.test(id) ? 'my' : 'anfc' }
  })
  const layers = products.flatMap(p => monthlyLayers(caps[p.id]))
  const gridToCmems: Record<string, string> = {}
  const missing: string[] = []
  for (const [grid, vars] of Object.entries(USF_CMEMS_GRIDS)) {
    for (const v of vars) {
      const l = equivalentLayer(v, layers)
      if (l) gridToCmems[`grid:${grid}:${v}`] = `cmems:${familyOf(l.dataset)}:${l.variable}`
      else missing.push(`grid:${grid}:${v}`)
    }
  }
  const keys = [...new Set([...CMEMS_CURATED, ...Object.values(gridToCmems).map(k => k.slice('cmems:'.length))])]
  const variables = keys.map(k => {
    const [dataset, variable] = k.split(':')
    const l = layers.find(x => familyOf(x.dataset) === dataset && x.variable === variable)
    if (!l) throw new Error(`${k} is not a layer of the capabilities read`)
    return {
      product: l.product, dataset, variable, name: l.name, standardName: l.standardName, units: l.units ?? '',
      level: levelOf(l.elevations.length > 0 || l.elevation != null, l.standardName),
    } satisfies CmemsVariable
  })
  const order = (v: CmemsVariable) => products.findIndex(p => p.id === v.product)
  variables.sort((a, b) => order(a) - order(b))
  return { products, variables, gridToCmems, missing }
}

const q = (s: string | null) => (s == null ? 'null' : JSON.stringify(s))

/** the text of cmemsCatalog.ts */
export function catalogSource(cat: CmemsCatalog): string {
  const lines = [
    '// generated by packages/map/scripts/cmems-catalog.mjs (cmemsBuild.ts `buildCmemsCatalog`) from Copernicus Marine\'s WMTS',
    '// capabilities and product metadata (STAC): never edit it by hand. `npm run cmems:catalog -w packages/map` rewrites it from',
    '// the live service; cmemsBuild.test.ts regenerates it from the slice in fixtures/cmems/ and fails when it differs.',
    'import type { CmemsProduct, CmemsVariable } from \'./cmemsChoices.js\'',
    '',
    '/** the products read, with their title and DOI from their STAC */',
    'export const CMEMS_PRODUCTS: readonly CmemsProduct[] = [',
    ...cat.products.map(p => `  { id: ${q(p.id)}, title: ${q(p.title)}, doi: ${q(p.doi)}, role: ${q(p.role)} },`),
    ']',
    '',
    '/** the layers offered, each as its product\'s capabilities describe it */',
    'export const CMEMS_VARIABLES: readonly CmemsVariable[] = [',
    ...cat.variables.map(v => `  { product: ${q(v.product)}, dataset: ${q(v.dataset)}, variable: ${q(v.variable)}, name: ${q(v.name)}, standardName: ${q(v.standardName)}, units: ${q(v.units)}, level: ${q(v.level)} },`),
    ']',
    '',
    '/**',
    ' * the tile equivalent of each grid of the removed USF IMaRS ERDDAP datasets (cmemsBuild.ts `equivalentLayer`)',
    ...(cat.missing.length ? [` * no WMTS equivalent: ${cat.missing.join(', ')}`] : [' * every variable of the ten grids has one']),
    ' */',
    'export const GRID_TO_CMEMS: Readonly<Record<string, string>> = {',
    ...Object.entries(cat.gridToCmems).map(([k, v]) => `  ${q(k)}: ${q(v)},`),
    '}',
    '',
  ]
  return lines.join('\n')
}
