// `@oceanmetrics/map/scale` (map 0.8.0): what the colours of a gridded layer stretch over, one set of rules for every app.
// a reader asked whether the scale under the Florida Keys map is rescaled for every day (it was: a grid slot without a
// `domain` stretches its ramp over each slice's own values). four modes: this day (the default, as before), this place over
// the layer's whole record (from the place's published statistics), the whole dataset (as its ERDDAP states it) and a custom
// pair of numbers. here: the modes, the link value (`scale=`), the domain a slot draws (`domainFor`, handed to `gridSlot`'s
// `domain`), what a place's statistics file and an ERDDAP info table give, the picker's and the legend's words, and the
// check of a custom pair. plain functions; the one import is the scale's number format (rampNumber.ts), so a host can put
// the picker in a chunk of its own. a fixed mode holds the domain while the reader steps or plays through the days; values
// beyond it take the end colours (MapLibre's `interpolate` clamps), and `GridSlot.outside()` counts them for `outsideLine`.
import { rampNumber } from './rampNumber.js'
import type { OutsideCounts } from './grid.js'

export type { OutsideCounts }

// the modes and the link (`scale=`) are scaleLink.ts since map 0.9.0, so a first load can read the key alone
export { DAY_SCALE, formatScale, linkNumber, parseScale, readNumber, SCALE_MODES, SCALE_PARAM, validRange } from './scaleLink.js'
export type { ScaleChoice, ScaleMode } from './scaleLink.js'
import { DAY_SCALE, linkNumber, readNumber, SCALE_MODES, validRange } from './scaleLink.js'
import type { ScaleChoice, ScaleMode } from './scaleLink.js'

// ---- the domain a slot draws ----

/** what the domain of a mode is made from; each may be missing (not read yet, or not to be had) */
export interface ScaleInputs {
  /** the range of the slice drawn (in a compare, the union of both periods'); null before one arrives */
  slice?: [number, number] | null
  /** the place's whole record (`placeRange`) */
  place?: Pick<PlaceRange, 'min' | 'max'> | null
  /** the dataset's range (`erddapDatasetRange`) */
  dataset?: Pick<DatasetRange, 'min' | 'max'> | null
  /** the custom pair */
  custom?: readonly [number, number] | null
}

/** the range a mode holds the colours to, or null when it has none (this day's, or not known yet) */
function own(mode: ScaleMode, i: ScaleInputs): [number, number] | null {
  const r = mode === 'place' ? (i.place ? [i.place.min, i.place.max] : null)
    : mode === 'dataset' ? (i.dataset ? [i.dataset.min, i.dataset.max] : null)
      : mode === 'custom' ? (i.custom ? [i.custom[0], i.custom[1]] : null) : null
  return r && validRange(r[0], r[1]) ? [r[0], r[1]] : null
}

/**
 * the colour domain of a mode: `day` the slice's range; `place`, `dataset` and `custom` their own range, held whatever the
 * slice, and the slice's while that range is not known (still reading, or not to be had: `scaleLine` says why). null when
 * there is nothing yet: a grid slot then takes its slice's own range, as it does without a `domain`
 */
export function domainFor(mode: ScaleMode, i: ScaleInputs): [number, number] | null {
  return own(mode, i) ?? (i.slice && Number.isFinite(i.slice[0]) && Number.isFinite(i.slice[1]) ? [i.slice[0], i.slice[1]] : null)
}

/** whether the mode's own range is what is drawn (false: a fixed mode fell back to the slice's while its range is not known) */
export const scaleHolds = (mode: ScaleMode, i: ScaleInputs): boolean => mode !== 'day' && own(mode, i) !== null

// ---- the place's whole record (its published statistics) ----

/** a date of a statistics file as a day ("1985-04-01"): a Date, an ISO string, or whole days since 1970 (a raw parquet DATE) */
function dayText(v: unknown): string | null {
  const d = v instanceof Date ? v : typeof v === 'string' ? new Date(`${v.slice(0, 10)}T00:00:00Z`)
    : typeof v === 'number' || typeof v === 'bigint' ? new Date(Number(v) * 864e5) : null
  return d && Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : null
}
const finite = (v: unknown): number | null => {
  const n = typeof v === 'bigint' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

/** what a place's statistics file says of its record: each numeric column's lowest and highest value, and its first and last day */
export interface RecordExtremes {
  columns: Record<string, [number, number]>
  first: string | null
  last: string | null
}

/** a parquet footer as hyparquet's `parquetMetadata` gives it: the parts `footerExtremes` reads */
export interface FooterLike {
  row_groups?: readonly { columns?: readonly { meta_data?: { path_in_schema?: readonly string[]; statistics?: { min_value?: unknown; max_value?: unknown } } }[] }[]
}

/**
 * a statistics file's record read from its parquet footer alone (a few kB by a range request, not the whole file): each
 * column's lowest `min_value` and highest `max_value` over every row group. a column left without statistics in any row
 * group is left out, so the caller reads it instead (`rowExtremes`); the `date` column gives the first and last day
 */
export function footerExtremes(md: FooterLike): RecordExtremes {
  const lo = new Map<string, unknown[]>(), hi = new Map<string, unknown[]>(), missing = new Set<string>()
  const groups = md.row_groups ?? []
  for (const g of groups) {
    for (const c of g.columns ?? []) {
      const name = c.meta_data?.path_in_schema?.join('.')
      if (!name) continue
      const s = c.meta_data?.statistics
      if (s?.min_value === undefined || s?.max_value === undefined || s.min_value === null || s.max_value === null) { missing.add(name); continue }
      lo.set(name, [...(lo.get(name) ?? []), s.min_value])
      hi.set(name, [...(hi.get(name) ?? []), s.max_value])
    }
  }
  const out: RecordExtremes = { columns: {}, first: null, last: null }
  for (const [name, mins] of lo) {
    if (missing.has(name) || mins.length !== groups.length) continue
    const maxs = hi.get(name)!
    if (name === 'date') {
      const a = mins.map(dayText), b = maxs.map(dayText)
      if (a.every(Boolean) && b.every(Boolean)) { out.first = (a as string[]).sort()[0]; out.last = (b as string[]).sort().at(-1)! }
      continue
    }
    const a = mins.map(finite), b = maxs.map(finite)
    if (a.every((x) => x !== null) && b.every((x) => x !== null)) out.columns[name] = [Math.min(...(a as number[])), Math.max(...(b as number[]))]
  }
  return out
}

/** the same from the rows of a file read whole (one written without statistics): the columns asked, and the days of `date` */
export function rowExtremes(rows: readonly Record<string, unknown>[], columns: readonly string[]): RecordExtremes {
  const out: RecordExtremes = { columns: {}, first: null, last: null }
  for (const c of columns) {
    let a = Infinity, b = -Infinity
    for (const r of rows) { const v = finite(r[c]); if (v !== null) { if (v < a) a = v; if (v > b) b = v } }
    if (a <= b) out.columns[c] = [a, b]
  }
  const days = rows.map((r) => dayText(r.date)).filter((d): d is string => !!d).sort()
  if (days.length) { out.first = days[0]; out.last = days.at(-1)! }
  return out
}

/** the columns of a statistics file the place's range is taken from, best first (om-extract's `stats_daily`) */
export const RECORD_COLUMNS = ['min', 'max', 'mean_wt', 'mean'] as const

/**
 * what the place's range is the extremes of: each step's lowest and highest cell (`cell`), or each step's mean; `mixed` for
 * several places whose records are not all of one kind (map 0.9.0, `unionPlaceRanges`)
 */
export type RecordBasis = 'cell' | 'mean_wt' | 'mean' | 'mixed'

/** the place's range over the layer's whole record, and what it is */
export interface PlaceRange { min: number; max: number; basis: RecordBasis; first: string | null; last: string | null }

/**
 * the best range a place's record gives: the lowest of each step's lowest cell value (`min`) and the highest of each
 * step's highest (`max`), the whole range drawn on that place; else, from a file without them, the lowest and highest of
 * each step's area-weighted mean (`mean_wt`), then of its mean. null when none is there or it holds a single value
 */
export function placeRange(r: RecordExtremes): PlaceRange | null {
  const c = r.columns
  const pick = (lo: number | undefined, hi: number | undefined, basis: RecordBasis): PlaceRange | null =>
    lo !== undefined && hi !== undefined && validRange(lo, hi) ? { min: lo, max: hi, basis, first: r.first, last: r.last } : null
  return pick(c.min?.[0], c.max?.[1], 'cell') ?? pick(c.mean_wt?.[0], c.mean_wt?.[1], 'mean_wt') ?? pick(c.mean?.[0], c.mean?.[1], 'mean')
}

/** several places' records as one range, and how many places it is made of */
export interface PlacesRange extends PlaceRange {
  /** the places whose record gave a range */
  count: number
  /** the places asked that have none (no statistics published, shares by class, a read that failed) */
  missing: number
}

/**
 * the range over several places' records (a map that draws several places, map 0.9.0): the lowest and the highest of those
 * that have one, their first and last day, and `basis` theirs when all agree, else `mixed`. null while any is still being
 * read; when none has a range, the first reason one gave (so the picker says why)
 */
export function unionPlaceRanges(reads: readonly ScaleRead<PlaceRange>[]): ScaleRead<PlacesRange> {
  if (!reads.length) return { why: SCALE_WHY.noStats }
  if (reads.some((r) => r == null)) return null
  const got = reads.filter((r): r is PlaceRange => !isUnavailable(r))
  if (!got.length) return reads.find(isUnavailable) as ScaleUnavailable
  const days = (k: 'first' | 'last') => got.map((r) => r[k]).filter((d): d is string => !!d).sort()
  const bases = new Set(got.map((r) => r.basis))
  return {
    min: Math.min(...got.map((r) => r.min)), max: Math.max(...got.map((r) => r.max)),
    basis: bases.size === 1 ? got[0].basis : 'mixed', first: days('first')[0] ?? null, last: days('last').at(-1) ?? null,
    count: got.length, missing: reads.length - got.length,
  }
}

/**
 * the places a union is made of, as the words name them: "the 3 places drawn", with "(2 more have no published statistics)"
 * when some were left out; `one` names a single place (its name)
 */
export function placesWords(r: Pick<PlacesRange, 'count' | 'missing'>, one?: string | null): string {
  const more = r.missing ? ` (${r.missing} more ${r.missing === 1 ? 'has' : 'have'} no published statistics)` : ''
  return (r.count === 1 && one ? one : `the ${r.count} ${r.count === 1 ? 'place' : 'places'} drawn`) + more
}

/** how a layer's steps are named: a day, or a month on a monthly layer (`@oceanmetrics/map/layers` `stepKind`) */
export type ScaleGrain = 'day' | 'month'

/** the years of a record: "1985–2026", one year once; '' when unknown */
export function recordYears(first: string | null, last: string | null): string {
  const a = first?.slice(0, 4) ?? '', b = last?.slice(0, 4) ?? ''
  return a && b ? (a === b ? a : `${a}\u2013${b}`) : a || b
}

/**
 * what the place's range is, as the picker and the legend say it: "lowest and highest daily cell value in Florida Keys
 * National Marine Sanctuary, 1985–2026", or "lowest and highest daily area-weighted mean in …" from a file without cell values
 */
export function placeRangeWords(r: Pick<PlaceRange, 'basis' | 'first' | 'last'>, place: string, grain: ScaleGrain = 'day'): string {
  const per = grain === 'month' ? 'monthly' : 'daily'
  const what = r.basis === 'cell' ? `${per} cell value` : r.basis === 'mean_wt' ? `${per} area-weighted mean`
    : r.basis === 'mixed' ? `${per} cell value (the ${per} mean where a place publishes no cell values)` : `${per} mean`
  const years = recordYears(r.first, r.last)
  return `lowest and highest ${what} in ${place}${years ? `, ${years}` : ''}`
}

// ---- the whole dataset (its ERDDAP's info table) ----

/**
 * where the dataset's range comes from: ERDDAP's own display range for the variable, the range of its values, or (map 0.9.0)
 * the range a tile server draws its own tiles over (`provider`: Copernicus Marine's GetLegend)
 */
export type DatasetSource = 'colorBar' | 'actual_range' | 'provider'

/** the dataset's range of a variable, in the units drawn */
export interface DatasetRange {
  min: number
  max: number
  source: DatasetSource
  /** stated in kelvin and moved to °C, as the layer's values are (the engine's `valueExpr`, `unitLabel`) */
  converted: boolean
  /** with `provider`: who draws the tiles ("Copernicus Marine") */
  by?: string
}

/** a tile server's own range for its layer (Copernicus Marine's GetLegend, `CmemsSlot.legend()`), as a dataset range; null without one */
export function providerRange(min: number | null | undefined, max: number | null | undefined, by = 'Copernicus Marine'): DatasetRange | null {
  return min != null && max != null && validRange(min, max) ? { min, max, source: 'provider', converted: false, by } : null
}

/**
 * the modes a layer drawn by a tile server offers (map 0.9.0): its server colours each tile, so there is no slice in the
 * browser (no day's range) and no place mask (no place's record); the server's own range (`dataset`, the default) or a custom
 * pair it is asked to draw over (Copernicus Marine's style `range:`)
 */
export const TILE_SCALE_MODES: readonly ScaleMode[] = ['dataset', 'custom']

/** a choice read for a layer that offers only `modes`: a mode it does not offer is its first (a tile layer's `day` link is its server's range) */
export function scaleWithin(c: ScaleChoice, modes: readonly ScaleMode[] = SCALE_MODES): ScaleChoice {
  return modes.includes(c.mode) ? c : { mode: modes[0] ?? 'day', custom: null }
}

/** kelvin in the spellings the engine converts to °C (`@oceanmetrics/engine` dataset.ts `KELVIN`) */
const KELVIN = /^(k|kelvin|degree_?k(elvin)?)$/i
/** the offset the engine subtracts from a kelvin value (`(s."v" - 273.15)`) */
export const KELVIN_OFFSET = 273.15

/** an info table as ERDDAP's `info/<dataset>/index.json` gives it: rows of [row type, variable, attribute, type, value] */
export interface ErddapInfoLike { table?: { rows?: readonly unknown[][] } }

/**
 * a variable's range over the whole dataset as its ERDDAP states it (`info/<dataset>/index.json`): `colorBarMinimum` and
 * `colorBarMaximum`, the range ERDDAP itself draws it with, when both are stated and make a range; else its `actual_range`.
 * in the units the layer draws: a variable in kelvin is drawn in °C (the engine subtracts 273.15), so its range is moved the
 * same way. `unit` is the layer's own unit when the app knows it (it decides the conversion, as it does for the values);
 * else the info's `units`. null when the table states neither range
 */
export function erddapDatasetRange(info: ErddapInfoLike | null | undefined, variable: string, unit?: string | null): DatasetRange | null {
  const rows = Array.isArray(info?.table?.rows) ? info!.table!.rows! : []
  const attr = (name: string) => {
    const r = rows.find((x) => Array.isArray(x) && x[0] === 'attribute' && x[1] === variable && x[2] === name)
    return r ? String(r[4] ?? '') : null
  }
  const nums = (s: string | null) => (s ?? '').split(',').map((x) => readNumber(x)).filter((x): x is number => x !== null)
  const kelvin = KELVIN.test((unit ?? attr('units') ?? '').trim())
  const shift = (lo: number, hi: number, source: DatasetSource): DatasetRange | null => {
    if (!validRange(lo, hi)) return null
    return kelvin ? { min: lo - KELVIN_OFFSET, max: hi - KELVIN_OFFSET, source, converted: true } : { min: lo, max: hi, source, converted: false }
  }
  const cbLo = readNumber(attr('colorBarMinimum')), cbHi = readNumber(attr('colorBarMaximum'))
  const cb = cbLo !== null && cbHi !== null ? shift(cbLo, cbHi, 'colorBar') : null
  if (cb) return cb
  const ar = nums(attr('actual_range'))
  return ar.length === 2 ? shift(Math.min(...ar), Math.max(...ar), 'actual_range') : null
}

/** where the dataset's range comes from, as the picker and the legend say it */
export function datasetRangeWords(r: Pick<DatasetRange, 'source' | 'converted' | 'by'>, variable: string): string {
  if (r.source === 'provider') return `the range ${r.by ?? 'the tile server'} draws ${variable} over (its own legend)`
  const what = r.source === 'colorBar'
    ? `ERDDAP's display range for ${variable} (its colorBarMinimum and colorBarMaximum)`
    : `the range of ${variable} over the whole dataset (its actual_range on ERDDAP)`
  return r.converted ? `${what}, converted from kelvin` : what
}

// ---- why a mode cannot be chosen ----

/** a mode's range that cannot be had, and why (a clause, lower case) */
export interface ScaleUnavailable { why: string }

/** the reasons a fixed mode is disabled, in the picker and the legend */
export const SCALE_WHY = {
  /** a layer added from a URL (`src=`) is not one the place's statistics are computed for */
  url: 'a layer added from a URL has no published statistics for this place',
  noStats: 'no statistics are published for this layer at this place',
  categorical: 'the statistics of this layer are shares by class, not values',
  statsFailed: "the place's statistics did not answer; try again later",
  noRecordRange: "the place's statistics hold no range of values",
  noDatasetRange: 'its ERDDAP states no range for this variable (no colorBarMinimum and colorBarMaximum, no actual_range)',
  datasetFailed: 'its ERDDAP did not answer; try again later',
  /** map 0.9.0: a map with no place chosen (the Atlas), and the anomaly of a compare (its scale stays centred on zero) */
  noPlace: 'no place is selected; choose one to hold the colours to its record',
  anomaly: 'the difference between two periods keeps its own scale, centred on zero',
} as const

/** a range read, a reason it cannot be had, or null while it is being read */
export type ScaleRead<T> = T | ScaleUnavailable | null
export const isUnavailable = (r: unknown): r is ScaleUnavailable => !!r && typeof (r as ScaleUnavailable).why === 'string'

// ---- the words ----

/** the picker's title */
export const SCALE_TITLE = 'Colour scale'

/** a mode's name in the picker: "This day" ("This month" on a monthly layer), "This place, whole record", "Whole dataset", "Custom" */
export function scaleLabel(mode: ScaleMode, grain: ScaleGrain = 'day'): string {
  return mode === 'day' ? (grain === 'month' ? 'This month' : 'This day')
    : mode === 'place' ? 'This place, whole record' : mode === 'dataset' ? 'Whole dataset' : 'Custom'
}

/** a range as the words say it: "14.5 to 33.6 °C", in the bar's own number format */
export function rangeText(r: readonly [number, number], units?: string | null): string {
  return `${rampNumber(r[0])} to ${rampNumber(r[1])}${units ? ` ${units}` : ''}`
}

/** what the picker and the legend line are told */
export interface ScaleContext {
  /** the place's name */
  place: string
  /** the variable's code, as ERDDAP names it (CRW_SST) */
  variable: string
  grain?: ScaleGrain
  /** the unit drawn (°C) */
  units?: string | null
  /** the range of the slice drawn (in a compare, the union of both periods') */
  slice?: [number, number] | null
  placeRange?: ScaleRead<PlaceRange>
  datasetRange?: ScaleRead<DatasetRange>
  custom?: readonly [number, number] | null
}

/** one choice of the picker: its words, the range it draws when known, and why it cannot be chosen (null when it can) */
export interface ScaleOption { mode: ScaleMode; label: string; detail: string; range: [number, number] | null; disabled: string | null }

const known = <T>(r: ScaleRead<T> | undefined): T | null => (r && !isUnavailable(r) ? r : null)

/** the picker's choices in order: the four, or those of `modes` (a tile layer's `TILE_SCALE_MODES`) */
export function scaleOptions(c: ScaleContext, modes: readonly ScaleMode[] = SCALE_MODES): ScaleOption[] {
  const g = c.grain ?? 'day'
  const pr = known(c.placeRange), dr = known(c.datasetRange)
  const day: ScaleOption = { mode: 'day', label: scaleLabel('day', g), detail: `the ${g}'s own range, so the colours stretch again each ${g}`, range: c.slice ?? null, disabled: null }
  const place: ScaleOption = {
    mode: 'place', label: scaleLabel('place', g), range: pr ? [pr.min, pr.max] : null,
    detail: pr ? placeRangeWords(pr, c.place, g) : c.placeRange == null ? "reading the place's statistics…" : `not available: ${(c.placeRange as ScaleUnavailable).why}`,
    disabled: isUnavailable(c.placeRange) ? c.placeRange.why : null,
  }
  const dataset: ScaleOption = {
    mode: 'dataset', label: scaleLabel('dataset', g), range: dr ? [dr.min, dr.max] : null,
    detail: dr ? datasetRangeWords(dr, c.variable) : c.datasetRange == null ? "reading the dataset's range from its ERDDAP…" : `not available: ${(c.datasetRange as ScaleUnavailable).why}`,
    disabled: isUnavailable(c.datasetRange) ? c.datasetRange.why : null,
  }
  const custom: ScaleOption = { mode: 'custom', label: scaleLabel('custom', g), detail: 'two numbers of your own, e.g. to put two places on one scale', range: c.custom ? [c.custom[0], c.custom[1]] : null, disabled: null }
  return [day, place, dataset, custom].filter((o) => modes.includes(o.mode))
}

/**
 * the legend's line of the scale chosen: what the colours are held to, with the numbers; a fixed mode that cannot be had
 * (or is still being read) says so and that the colours stretch over this day's range meanwhile
 */
export function scaleLine(choice: ScaleChoice, c: ScaleContext): string {
  const g = c.grain ?? 'day'
  const u = c.units ?? null
  const day = c.slice ? ` (${rangeText(c.slice, u)})` : ''
  const stretch = `the colours stretch over this ${g}'s own range${day}`
  if (choice.mode === 'day') return `${SCALE_TITLE}: this ${g}'s own range${day}, so the colours change from ${g} to ${g}.`
  if (choice.mode === 'custom') {
    return choice.custom && validRange(choice.custom[0], choice.custom[1]) ? `${SCALE_TITLE} held at a custom range: ${rangeText(choice.custom, u)}.` : `${SCALE_TITLE}: ${stretch}.`
  }
  const r = choice.mode === 'place' ? c.placeRange : c.datasetRange
  const label = scaleLabel(choice.mode, g)
  if (r == null) return `${SCALE_TITLE}: reading the range of “${label}”; meanwhile ${stretch}.`
  if (isUnavailable(r)) return `${SCALE_TITLE}: “${label}” is not available (${r.why}), so ${stretch}.`
  const words = choice.mode === 'place' ? `the ${placeRangeWords(r as PlaceRange, c.place, g)}` : datasetRangeWords(r as DatasetRange, c.variable)
  return `${SCALE_TITLE} held at ${words}: ${rangeText([r.min, r.max], u)}.`
}

/** what the legend says when cells are beyond the scale: they take its end colours; null when none is */
export function outsideLine(o: OutsideCounts | null | undefined): string | null {
  if (!o || (!o.below && !o.above)) return null
  const cells = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'cell' : 'cells'}`
  const take = (n: number) => (n === 1 ? 'takes' : 'take')
  if (o.above && o.below) return `${cells(o.above)} above the scale ${take(o.above)} its top colour and ${cells(o.below)} below ${take(o.below)} its bottom colour.`
  return o.above ? `${cells(o.above)} above the scale ${take(o.above)} its top colour.` : `${cells(o.below)} below the scale ${take(o.below)} its bottom colour.`
}

// ---- a custom range ----

/** the check of the two custom fields: the range, or the field at fault and what to say */
export type CustomCheck = { ok: true; range: [number, number] } | { ok: false; field: 'min' | 'max'; message: string }

/** both fields must be numbers and the minimum below the maximum */
export function checkCustom(min: string, max: string): CustomCheck {
  const lo = readNumber(min), hi = readNumber(max)
  if (lo === null) return { ok: false, field: 'min', message: 'The minimum must be a number.' }
  if (hi === null) return { ok: false, field: 'max', message: 'The maximum must be a number.' }
  if (!(lo < hi)) return { ok: false, field: 'max', message: 'The minimum must be below the maximum.' }
  return { ok: true, range: [lo, hi] }
}

/** the custom fields filled from the range drawn now, in the bar's number format (as typed numbers when that format would make them equal) */
export function customPrefill(r: readonly [number, number] | null | undefined): [string, string] {
  if (!r || !validRange(r[0], r[1])) return ['', '']
  const a = rampNumber(r[0]), b = rampNumber(r[1])
  return Number(a) < Number(b) ? [a, b] : [linkNumber(r[0]), linkNumber(r[1])]
}
