// the card's rules, pure (no DOM, no fetch): the card of one metric at one place, the absences, the sparkline, the words
// around them. every word about a value or a status comes from @oceanmetrics/catalog/cards (cardsFor, pickRow,
// absenceText, placeViewHref) and @oceanmetrics/status (the period labels and nouns); nothing here computes a status:
// the status, trend and sentence are the published coverage.parquet's, which oceanmetrics/indicators builds with
// @oceanmetrics/status.
import { absenceText, cardsFor, pickRow, placeViewHref } from '@oceanmetrics/catalog/cards'
import type { CoverageRow, IndicatorCard, IndicatorsManifest } from '@oceanmetrics/catalog/cards'
import { canonicalPlaceId } from '@oceanmetrics/places/alias'
import { grainNoun, nextPeriod, periodX, spanLabel } from '@oceanmetrics/status'
import type { Grain } from '@oceanmetrics/status'

/** the colour scheme: the element's `theme`, else the page's `<html data-theme>`, else the OS (`auto`) */
export function schemeOf(theme: string | null, page: string | null): 'light' | 'dark' | 'auto' {
  for (const v of [theme, page]) if (v === 'light' || v === 'dark') return v
  return 'auto'
}

/** a place id as the catalog keys it: trimmed, and an old sanctuary id (`NMS:FKNMS`) read as its new one (`ONMS:FKNMS`) */
export const placeOf = (attr: string | null): string => canonicalPlaceId((attr ?? '').trim())

/** the published catalog the card reads: the manifest and the coverage rows (any places; only the card's are read) */
export interface CardCatalog {
  manifest: IndicatorsManifest
  rows: CoverageRow[]
}

/**
 * the id the card reads in this catalog: the new id when the catalog has rows for it, else the id as given (a catalog
 * published before the one sanctuary collection keys the sanctuaries `NMS:<CODE>`)
 */
export function placeIn(cat: CardCatalog, attr: string | null): string {
  const id = placeOf(attr)
  const raw = (attr ?? '').trim()
  return id === raw || cat.rows.some((r) => r.place_id === id) || !cat.rows.some((r) => r.place_id === raw) ? id : raw
}

// ---- the card ----

export interface CardOptions {
  /** the catalog root the values urls are under (the Reproduce block) */
  base?: string
  /** the Dashboards app the link opens */
  appUrl?: string
}

export interface MetricCard {
  card: IndicatorCard
  /** the coverage row the card shows (the catalog's pickRow): its sparkline and the place's name */
  row: CoverageRow
}

/**
 * the card of one metric at one place: catalog's cardsFor over the metric alone, and the row it shows (catalog's pickRow,
 * the same rule). null when the manifest does not list the metric or the place has no value of it.
 */
export function metricCardOf(cat: CardCatalog, placeId: string, metricId: string, opts: CardOptions = {}): MetricCard | null {
  const ind = cat.manifest.indicators.find((i) => i.id === metricId)
  if (!ind) return null
  const mine = cat.rows.filter((r) => r.place_id === placeId && r.indicator === metricId)
  const card = cardsFor(mine, { ...cat.manifest, indicators: [ind] }, { placeId, ...opts })[0]
  const row = card ? pickRow(mine, ind) : null
  return card && row ? { card, row } : null
}

// ---- the absences ----

export type CardAbsenceKind = 'nometric' | 'notcomputed' | 'nodata' | 'noplace'

export interface CardAbsence {
  kind: CardAbsenceKind
  text: string
  /** where the reader goes next, and the link's words (and further links after it) */
  href?: string
  linkText?: string
  more?: { href: string; linkText: string }[]
}

/**
 * why there is no card: no place or metric given; the manifest does not list the metric; nobody computed metrics for the
 * place (catalog's own "not computed yet", with its links); or the place has metrics but no value of this one.
 */
export function absenceOf(cat: CardCatalog, placeId: string, metricId: string, appUrl?: string): CardAbsence {
  if (!placeId || !metricId) return { kind: 'noplace', text: 'Name a place and a metric: <om-metric-card place="ONMS:FKNMS" metric="<metric id>">.' }
  const ind = cat.manifest.indicators.find((i) => i.id === metricId)
  if (!ind) return { kind: 'nometric', text: `The metrics catalog (manifest ${cat.manifest.version}) has no metric ${metricId}.`, href: placeViewHref(placeId, null, null, appUrl), linkText: 'This place in Dashboards' }
  if (!cat.rows.some((r) => r.place_id === placeId)) return { ...absenceText('notcomputed', placeId, { appUrl }), kind: 'notcomputed' }
  return { kind: 'nodata', text: `${ind.title}: no value for this place in the metrics catalog.`, href: placeViewHref(placeId, null, null, appUrl), linkText: 'Its other metrics in Dashboards' }
}

// ---- words ----

/** the value as a reader says it: "8.026", "1.254 mg m⁻³", "No Stress 82%" (catalog's value and unit) */
export const valueWords = (c: Pick<IndicatorCard, 'value' | 'unit'>) => (c.unit ? `${c.value} ${c.unit}` : c.value)

/** the data-through line: "Data through 2025" (catalog's period), "All years" for a value over the whole record */
export function throughWords(c: Pick<IndicatorCard, 'grain' | 'period'>): string {
  if (c.grain === 'all') return 'All years'
  return c.period ? `Data through ${c.period}` : ''
}

/** the place as the card names it: the coverage row's name, else its id */
export const placeName = (row: Pick<CoverageRow, 'place_name' | 'place_id'>) => row.place_name || row.place_id

// ---- the sparkline (lifted from the Dashboards viewer's viewer/src/lib/spark.ts, with its tests) ----

/** a period start and its value (null for a gap) */
export type SparkPoint = [string, number | null]

const GRAINS: Grain[] = ['decade', 'year', 'month', 'day']

/**
 * the coverage row's `spark` JSON, either form: `{"t0", "g", "v": [...]}` (consecutive periods from t0 at grain g, null
 * for a gap; oceanmetrics/indicators src/coverage/build.ts encodeSpark) or the older [[period start, value], ...];
 * anything else gives []
 */
export function parseSpark(s: string | null | undefined): SparkPoint[] {
  if (!s) return []
  try {
    const a = JSON.parse(s)
    if (a && !Array.isArray(a) && typeof a.t0 === 'string' && GRAINS.includes(a.g) && Array.isArray(a.v)) {
      const out: SparkPoint[] = []
      let t: string = a.t0
      for (const v of a.v) {
        out.push([t, typeof v === 'number' ? v : null])
        t = nextPeriod(t, a.g)
      }
      return out
    }
    if (!Array.isArray(a)) return []
    return a.filter((p): p is SparkPoint => Array.isArray(p) && typeof p[0] === 'string' && (p[1] === null || typeof p[1] === 'number'))
  } catch {
    return []
  }
}

export interface SparkGeometry {
  /** SVG path data; empty for a single point */
  d: string
  /** the last point with a value, or null for an empty series */
  last: { x: number; y: number } | null
  n: number
}

/** the sparkline's box in px */
export const SPARK_W = 120
export const SPARK_H = 32
export const SPARK_PAD = 3

const r1 = (v: number) => Math.round(v * 10) / 10

/** path and last-point position in a w x h box with `pad` px inside it; a flat series runs along the middle; periods placed by date */
export function sparkGeometry(points: SparkPoint[], w = SPARK_W, h = SPARK_H, pad = SPARK_PAD): SparkGeometry {
  const vals = points.filter((p) => p[1] != null) as [string, number][]
  if (vals.length === 0) return { d: '', last: null, n: 0 }
  const xs = vals.map((p) => periodX(p[0]))
  const ys = vals.map((p) => p[1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs)
  const lo = Math.min(...ys), hi = Math.max(...ys)
  const sx = (x: number) => (x1 === x0 ? w / 2 : pad + ((x - x0) / (x1 - x0)) * (w - 2 * pad))
  const sy = (y: number) => (hi === lo ? h / 2 : h - pad - ((y - lo) / (hi - lo)) * (h - 2 * pad))
  // a null breaks the line: a point joins the previous one only when that one has a value too
  let d = '', joined = false, last = { x: 0, y: 0 }
  for (const [t, v] of points) {
    if (v == null) { joined = false; continue }
    const x = r1(sx(periodX(t))), y = r1(sy(v))
    d += `${joined ? 'L' : 'M'}${x} ${y}`
    joined = true
    last = { x, y }
  }
  return { d: vals.length === 1 ? '' : d, last, n: vals.length }
}

/**
 * the sparkline's text alternative: what it covers, in the status package's words ("Sparkline of 33 years with a value,
 * 1993–2025."); the card's value and caption say the rest. '' without values.
 */
export function sparkWords(points: SparkPoint[], grain: Grain): string {
  const vals = points.filter((p) => p[1] != null)
  if (!vals.length) return ''
  const n = vals.length
  return `Sparkline of ${n} ${grainNoun(grain, n)} with a value, ${spanLabel(vals[0][0], vals[n - 1][0], grain)}.`
}
