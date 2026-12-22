// the `cmems` kind of the layer slot, what an app needs before any such layer is drawn: the Copernicus Marine layers offered
// (its own map tiles, drawn by its server for the whole ocean) of the monthly datasets of four global products, the
// multi-year Physics Reanalysis and Biogeochemistry Hindcast and the Physics and Biogeochemistry Analysis and Forecast; their
// keys (`layer=cmems:<dataset>:<variable>`), the picker's choices, and the tile equivalent of each grid that USF IMaRS's
// ERDDAP re-served from Copernicus Marine until it removed them (`GRID_TO_CMEMS`, `gridToCmems`). the products, the
// variables and the table are cmemsCatalog.ts, generated from Copernicus Marine's capabilities and product metadata
// (cmemsBuild.ts); the rest of the kind (cmemsLayer.ts: the month drawn, the legend; cmemsWmts.ts: the requests;
// cmemsKind.ts: the slot) is what an app loads when a cmems layer is first chosen. moved in from the Dashboards viewer
// (`viewer/src/lib/map/cmemsChoices.ts`, 2026-12-20).
//
// what server-drawn tiles cannot do: they are not cut to the places, their colour range is the server's (fixed per layer in
// its capabilities; COLORSCALERANGE and VMIN/VMAX are ignored, measured 2026-12-20), and there is no slice in the browser, so
// Compare and Difference are off for this kind (`SERVER_DRAWN_LINE`), said where those controls sit; the palette is one of
// those Copernicus Marine draws (`CmemsSlot.palettes`, map 0.5.0).
import { CMEMS_PRODUCTS, CMEMS_VARIABLES, GRID_TO_CMEMS } from './cmemsCatalog.js'
import { unitText } from './cmemsUnits.js'
import { formatLayerKey, parseLayerKey } from './slot.js'

export { CMEMS_PRODUCTS, CMEMS_VARIABLES, GRID_TO_CMEMS }

export const CMEMS_KIND = 'cmems' as const

/** a Copernicus Marine product, as its own metadata (STAC) names it */
export interface CmemsProduct {
  id: string
  title: string
  doi: string
  /** multi-year (reanalysis or hindcast, from 1993) or analysis-forecast (the last years and the next days) */
  role: 'my' | 'anfc'
}

/** a variable offered, as the product's WMTS capabilities describe it */
export interface CmemsVariable {
  product: string
  /** the monthly dataset without its version suffix: the id of the key (`cmems:<dataset>:<variable>`) */
  dataset: string
  variable: string
  /** the capabilities' name ("Salinity", "Ice concentration") */
  name: string
  /** the CF standard name */
  standardName: string | null
  /** the capabilities' unit as given ("1e-3", "mmol m-3"); `unitText` says it in words */
  units: string
  /** where the tile draws it: the top level of a 3-D variable (another depth on request), the sea floor, or a 2-D field */
  level: 'surface' | 'floor' | 'field'
  /** the time step of its dataset; absent is monthly, as every layer of the catalog (map 0.6.0: a product read at run time can be daily) */
  grain?: 'month' | 'day'
  /** the depths a 3-D variable offers, metres down from the surface (a product read at run time; the catalog's slot reads them) */
  depths?: number[]
}

/** one entry of a layer picker: the hash `layer` value, the words, and the group it sits under */
export interface LayerChoice { value: string; label: string; group?: string }

// ---- the key ----

export const cmemsKey = (v: Pick<CmemsVariable, 'dataset' | 'variable'>) => `${CMEMS_KIND}:${v.dataset}:${v.variable}`

/** whether a hash `layer` is a Copernicus Marine one (server-drawn tiles) */
export const isCmemsLayer = (layer: string | null | undefined): boolean => !!layer && layer.startsWith(`${CMEMS_KIND}:`)

/** the product and the variable a key names, from the catalog, else from a product read at run time (`addCmemsProduct`); null for anything not offered */
export function cmemsLayerOf(spec: { id: string; variable: string | null }): { product: CmemsProduct; variable: CmemsVariable } | null {
  const variable = CMEMS_VARIABLES.find(v => v.dataset === spec.id && v.variable === spec.variable)
  const product = variable && CMEMS_PRODUCTS.find(p => p.id === variable.product)
  if (product && variable) return { product, variable }
  for (const r of RUNTIME.values()) {
    const v = r.variables.find(x => x.dataset === spec.id && x.variable === spec.variable)
    if (v) return { product: r.product, variable: v }
  }
  return null
}

// ---- products read at run time (map 0.6.0) ----

/** a product read at run time (`readCmemsProduct`): its metadata and every map layer its capabilities offer */
export interface CmemsProductLayers { product: CmemsProduct; variables: readonly CmemsVariable[] }

const RUNTIME = new Map<string, CmemsProductLayers>()

/** keep a product read at run time for the page, so its keys resolve as the catalog's do (`cmemsLayerOf`, the slot) */
export function addCmemsProduct(p: CmemsProductLayers): void { RUNTIME.set(p.product.id, p) }

/** the product a dataset (its id with or without the version suffix) belongs to, from the catalog or a product read at run time; null when neither knows it */
export function cmemsProductOf(dataset: string): string | null {
  const d = dataset.replace(/_\d{6}$/, '')
  return CMEMS_VARIABLES.find(v => v.dataset === d)?.product ?? [...RUNTIME.values()].find(r => r.variables.some(v => v.dataset === d))?.product.id ?? null
}

/**
 * the Copernicus Marine key that draws what a grid key of the removed USF IMaRS ERDDAP datasets drew (`GRID_TO_CMEMS`),
 * so an old link or menu entry opens its tile equivalent. an `erddap:` key reads as `grid:`; a key without a variable names
 * the grid's only variable when it has one; null for any other key
 */
export function gridToCmems(key: string | null | undefined): string | null {
  const spec = parseLayerKey(key)
  if (!spec || spec.kind !== 'grid') return null
  if (spec.variable) return GRID_TO_CMEMS[formatLayerKey(spec)] ?? null
  const all = Object.keys(GRID_TO_CMEMS).filter(k => k.startsWith(`grid:${spec.id}:`))
  return all.length === 1 ? GRID_TO_CMEMS[all[0]] : null
}

// ---- the picker's choices ----

/** the group a product's layers sit under in a picker */
export const cmemsGroup = (p: Pick<CmemsProduct, 'title'>) => `Copernicus Marine ${p.title}, monthly`

/** one choice per layer offered, named as the capabilities name it with its unit in words, under its product */
export function cmemsChoices(): LayerChoice[] {
  return CMEMS_VARIABLES.map(v => {
    const u = unitText(v.units)
    return { value: cmemsKey(v), label: `${v.name}${u ? ` (${u})` : ''}`, group: cmemsGroup(CMEMS_PRODUCTS.find(p => p.id === v.product)!) }
  })
}

// ---- sea ice: only where it can occur ----

/** a box of the places a menu serves: [west, south, east, north], degrees */
export type LatBox = readonly [number, number, number, number]

/**
 * the latitudes past which a box can hold sea ice. Copernicus Marine publishes no extent per variable, so its sea-ice fields
 * would be offered at the Florida Keys; these bounds are ours, and loose on purpose (never hide ice where it can occur). The
 * lowest-latitude seasonal sea ice of the world ocean is near 37 N: the Bohai Sea's Laizhou Bay (about 37.2 N) and, in hard
 * winters, the Chesapeake Bay (36.9 N at its mouth); in the south the Antarctic winter ice edge reaches about 55 S at its
 * farthest (NSIDC, "Sea Ice" quick facts). A margin of 2 and 5 degrees: 35 N, 50 S. Moved in from the places site
 * (web 0.9.2, `web/src/lib/map/cmems.ts`), so every app reads one rule.
 */
export const SEA_ICE_NORTH = 35
export const SEA_ICE_SOUTH = -50

/** a sea-ice field, by its CF standard name (sea_ice_*, age_of_sea_ice, *_sea_ice_velocity) or, for snow on the ice, surface_snow_thickness */
export const isSeaIce = (v: Pick<CmemsVariable, 'standardName'>): boolean =>
  /(^|_)sea_ice(_|$)/.test(v.standardName ?? '') || v.standardName === 'surface_snow_thickness'

/** whether a box reaches a latitude where sea ice can occur; no box (a menu for no place, or the whole ocean): yes */
export const seaIceCanReach = (box: LatBox | null | undefined): boolean =>
  !box || box[3] >= SEA_ICE_NORTH || box[1] <= SEA_ICE_SOUTH

const seaIceKeys = (): Set<string> => new Set(CMEMS_VARIABLES.filter(isSeaIce).map(cmemsKey))

/** where a menu is: the box of the places it serves (a union box for several), and the layer the link names (always kept) */
export interface CmemsMenuPlace {
  box?: LatBox | null
  current?: string | null
}

/** the Copernicus Marine sea-ice layers a box cannot reach, less the one the link names: the keys a menu leaves out */
export function cmemsLeftOut(place: CmemsMenuPlace = {}): string[] {
  if (seaIceCanReach(place.box)) return []
  return [...seaIceKeys()].filter(k => k !== place.current)
}

/**
 * the select's choices with the Copernicus Marine layers after the others; one of them is never also "From the link". With
 * the box of the places served, the sea-ice layers only where sea ice can occur (`seaIceCanReach`); the count left out is
 * `cmemsLeftOut(place).length`, for the menu's "not offered" line
 */
export function withCmemsChoices(choices: readonly LayerChoice[], place: CmemsMenuPlace = {}): LayerChoice[] {
  const out = new Set(cmemsLeftOut(place))
  const ours = cmemsChoices().filter(c => !out.has(c.value))
  const keys = new Set(cmemsChoices().map(c => c.value))
  return [...choices.filter(c => !(keys.has(c.value) && c.group === 'From the link')), ...ours]
}

/** what the Map says where Compare and Difference sit when the layer is Copernicus Marine's (its palettes: `CmemsSlot.palettes`, 0.5.0) */
export const SERVER_DRAWN_LINE = 'Compare and Difference need a layer sliced in the browser; Copernicus Marine draws these tiles on its server, in the palettes it offers.'
