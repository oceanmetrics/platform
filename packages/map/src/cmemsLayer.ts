// the `cmems` kind of the layer slot, its rules in plain functions (cmemsChoices.ts has the layers offered and the keys): the
// month a period draws, the dataset (multi-year `my`, interim `myint`, or analysis-forecast `anfc`) that holds it, the level
// drawn (the top one, or a depth the layer lists), the tiles' zoom, the units in words, the legend line and the credit. the
// WMTS requests and their answers are cmemsWmts.ts; the slot itself (a MapLibre raster source) is cmemsKind.ts. no MapLibre
// here. moved in from the Dashboards viewer (`viewer/src/lib/map/cmemsLayer.ts`, 2026-12-20).
import type { CmemsProduct, CmemsVariable } from './cmemsChoices.js'

// ---- the month drawn ----

const MONTH_WORDS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * the month a period draws, "YYYY-MM": a month is itself, a day is its month, and a year is its January (the grid kind's
 * `stepDate` draws a year at its first day, so both kinds show the same month); null stays null (the record's latest)
 */
export function monthOf(t: string | null | undefined): string | null {
  if (!t) return null
  const m = /^(\d{4})(?:-(\d{1,2}))?/.exec(t)
  return m ? `${m[1]}-${(m[2] ?? '1').padStart(2, '0')}` : null
}

/** a month in words: "2026-06" -> "Jun 2026" */
export function monthWords(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return `${MONTH_WORDS[m - 1]} ${y}`
}

/** the WMTS `TIME` of a month: "2026-06" -> "2026-06-01T00:00:00Z" (a monthly layer lists each month at its first day) */
export const wmtsTime = (month: string) => `${month}-01T00:00:00Z`

/** one dataset's record: its versioned id and the months it holds, ascending */
export interface DatasetRecord { id: string; months: readonly string[] }

/** the multi-year dataset, the interim one that continues it, or an analysis-forecast one, from its id */
export const datasetRole = (id: string): 'my' | 'myint' | 'anfc' | null =>
  (/_myint_/.test(id) ? 'myint' : /_my_/.test(id) ? 'my' : /_anfc_/.test(id) ? 'anfc' : null)

/** the interim twin of a multi-year dataset id (`..._my_...` -> `..._myint_...`) */
export const interimOf = (id: string) => id.replace('_my_', '_myint_')

/** the datasets a key's dataset draws from: a multi-year one and its interim twin, any other alone */
export const datasetsOf = (dataset: string): string[] => (datasetRole(dataset) === 'my' ? [dataset, interimOf(dataset)] : [dataset])

/** which dataset draws a month and which month it draws; `clamped` says how a month outside the records was moved */
export interface MonthPick { dataset: string; month: string; clamped: 'end' | 'start' | 'gap' | null }

/**
 * the dataset that holds the month asked and the month drawn. the multi-year (`my`) and interim (`myint`) datasets cover
 * different years: a month held by one is drawn from it (by `my` when both hold it, the consolidated record); none (null)
 * is the latest month of all; a month after every record draws the last month, before every record the first; a month
 * between the records (none holds it) draws the latest month before it. null when no record holds any month
 */
export function pickDataset(month: string | null, records: readonly DatasetRecord[]): MonthPick | null {
  const rs = records.filter(r => r.months.length).sort((a, b) => Number(datasetRole(a.id) === 'myint') - Number(datasetRole(b.id) === 'myint'))
  if (!rs.length) return null
  const last = rs.reduce((b, r) => (r.months.at(-1)! > b.months.at(-1)! ? r : b))
  if (!month) return { dataset: last.id, month: last.months.at(-1)!, clamped: null }
  const holds = rs.find(r => r.months.includes(month))
  if (holds) return { dataset: holds.id, month, clamped: null }
  if (month > last.months.at(-1)!) return { dataset: last.id, month: last.months.at(-1)!, clamped: 'end' }
  const first = rs.reduce((b, r) => (r.months[0] < b.months[0] ? r : b))
  if (month < first.months[0]) return { dataset: first.id, month: first.months[0], clamped: 'start' }
  let best: { dataset: string; month: string } | null = null
  for (const r of rs) for (const m of r.months) if (m < month && (!best || m > best.month)) best = { dataset: r.id, month: m }
  return { ...best!, clamped: 'gap' }
}

/** what the legend adds when the month asked is not in the record: the grid kind's words (gridLayer.ts `clampLine`), and a gap's */
export function moveLine(asked: string, drawn: string, clamped: 'end' | 'start' | 'gap'): string {
  const d = monthWords(drawn)
  if (clamped === 'end') return `${asked} is past the record of this layer: its last month, ${d}, is drawn`
  if (clamped === 'start') return `${asked} is before the record of this layer: its first month, ${d}, is drawn`
  return `${asked} is not in the record of this layer: the month before it, ${d}, is drawn`
}

// ---- the level drawn ----

/**
 * where a variable is drawn, from its capabilities: a layer with an elevation dimension draws its top level (another depth
 * on request), a 2-D one whose CF standard name ends in `_at_sea_floor` the sea floor, any other 2-D one a field
 */
export function levelOf(hasElevation: boolean, standardName: string | null): CmemsVariable['level'] {
  if (hasElevation) return 'surface'
  return standardName?.endsWith('_at_sea_floor') ? 'floor' : 'field'
}

/**
 * the elevation a depth asks for: the listed elevation (negative metres) nearest `depth` (metres, positive down); null
 * (or no list) is the layer's default, its top level
 */
export function nearestElevation(depth: number | null | undefined, elevations: readonly number[]): number | null {
  if (depth == null || !Number.isFinite(depth) || !elevations.length) return null
  return elevations.reduce((b, e) => (Math.abs(-e - depth) < Math.abs(-b - depth) ? e : b))
}

// ---- the tiles ----

/** the grid step in degrees of a dataset id (`..._0.083deg_...` is 1/12°, `..._0.25deg_...` a quarter degree) */
export function stepOf(dataset: string): number | null {
  const m = /_(\d+(?:\.\d+)?)deg[_-]/.exec(dataset)
  if (!m) return null
  const s = Number(m[1])
  return s === 0.083 ? 1 / 12 : s
}

/**
 * the deepest zoom the tiles are asked at: the first zoom whose 256-px tiles hold a pixel per grid cell, plus one (finer tiles
 * only repeat the cells; MapLibre draws them larger from there). 6 for the 1/12° physics, 4 for the 0.25° biogeochemistry
 */
export function tileMaxZoom(step: number): number {
  const z = Math.ceil(Math.log2(360 / step / 256)) + 1
  return Math.min(10, Math.max(2, z))
}

/** the tiles' opacity over the sea floor, as the grid kind's slice (Dashboards gridLayer.ts SLICE_OPACITY) */
export const TILE_OPACITY = 0.8

// ---- the units ----

const SUPER: Record<string, string> = { 1: '¹', 2: '²', 3: '³', 4: '⁴' }
const sup = (n: number) => String(n).split('').map(d => SUPER[d] ?? d).join('')

/**
 * a capabilities unit (UDUNITS, as Copernicus Marine writes it) in words: "degrees_C" -> "°C", "mmol m-3" -> "mmol/m³",
 * "mg m-3 day-1" -> "mg/m³/day", "m s-1" -> "m/s", "m-1" -> "m⁻¹", "1" (a fraction or pH) -> "", "1e-3" (CF's practical
 * salinity) -> "PSU"; anything else as it is
 */
export function unitText(units: string | null | undefined): string {
  const u = units?.trim() ?? ''
  if (!u || u === '1') return ''
  if (/^degrees?_C$/.test(u)) return '°C'
  if (u === '1e-3') return 'PSU'
  const num: string[] = [], den: { base: string; n: number }[] = []
  for (const p of u.split(/\s+/)) {
    const m = /^([A-Za-z%]+)(-?\d+)?$/.exec(p)
    if (!m) return u
    const n = m[2] ? Number(m[2]) : 1
    if (n < 0) den.push({ base: m[1], n: -n })
    else num.push(n === 1 ? m[1] : `${m[1]}${sup(n)}`)
  }
  if (!num.length) return den.map(d => `${d.base}⁻${sup(d.n)}`).join(' ')
  return [num.join(' '), ...den.map(d => (d.n === 1 ? d.base : `${d.base}${sup(d.n)}`))].join('/')
}

// ---- the legend and the credit ----

/** the layer's title: the variable as the capabilities name it, the product */
export const cmemsTitle = (v: Pick<CmemsVariable, 'name'>, p: Pick<CmemsProduct, 'title'>) => `${v.name}, ${p.title}`

/** how it is drawn, said honestly: the server's tiles, the whole ocean, not cut to the places */
export const CMEMS_VIA = 'tiles drawn by Copernicus Marine for the whole ocean, not cut to the places'

/** the credit line: Copernicus Marine Service, the product and its DOI (the citation form of eco_indicators.py), and where the tiles come from */
export const cmemsCredit = (p: Pick<CmemsProduct, 'title' | 'doi'>) => `E.U. Copernicus Marine Service Information; ${p.title}; https://doi.org/${p.doi}; tiles from Copernicus Marine's WMTS`

const metres = (v: number) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2))

/**
 * where the variable is drawn: "at the surface (0.49 m)", "at 1062 m depth" (a level below the top one, `top` being the
 * layer's default elevation), "at the sea floor", or nothing for a 2-D field
 */
export function levelText(level: CmemsVariable['level'], elevation: number | null, top?: number | null): string {
  if (level === 'floor') return 'at the sea floor'
  if (level !== 'surface') return ''
  if (elevation != null && top != null && elevation !== top) return `at ${metres(Math.abs(elevation))} m depth`
  return `at the surface${elevation != null ? ` (${Math.abs(elevation).toFixed(2)} m)` : ''}`
}

const num = (v: number) => (v === 0 ? '0' : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : Math.abs(v) >= 0.1 ? v.toFixed(2) : v.toPrecision(2))

/**
 * the colour scale in words: the server's colour map and its fixed range, and where it was read ("GetLegend", the server's
 * own legend; "capabilities" when GetLegend did not answer and only the range is known)
 */
export function scaleText(o: { style: string; min: number; max: number; units: string; from: 'GetLegend' | 'capabilities' }): string {
  return `colours ${o.style} from ${num(o.min)} to ${num(o.max)}${o.units ? ` ${o.units}` : ''}, fixed by Copernicus Marine (${o.from})`
}

/**
 * "Layer: <title> at <month> · <level> · tiles drawn by Copernicus Marine ... · <scale>", then why nothing shows when something
 * went wrong, "loading…" until the capabilities are in
 */
export function cmemsLegendLine(o: { title: string; month: string | null; level: string; scale: string; problem: string | null }): string {
  const bits = [`Layer: ${o.title}${o.month ? ` at ${monthWords(o.month)}` : ''}`, o.level, CMEMS_VIA, o.scale].filter(Boolean)
  return bits.join(' · ') + (o.problem ? ` · ${o.problem}` : o.month ? '' : ' · loading…')
}

/** the value under a click, as the legend's "Cell:" line says it: value and unit at the month, the cell centre (Dashboards
 * gridLayer.ts `latLonText`, given by the caller so this module stays apart from the grid kind's), and its source */
export function clickLine(v: { value: number }, centre: string, units: string, month: string): string {
  const val = Math.abs(v.value) >= 1000 ? v.value.toFixed(0) : Math.abs(v.value) >= 100 ? v.value.toFixed(1) : Math.abs(v.value) >= 0.1 ? v.value.toFixed(2) : v.value.toPrecision(2)
  return `Cell: ${val}${units ? ` ${units}` : ''} in ${monthWords(month)} · ${centre} (Copernicus Marine GetFeatureInfo)`
}
