// a gridded dataset's own time axis, read from its ERDDAP: every step the server holds, so an app can offer each real
// step (days included) as `t=yyyy-mm-dd`, step to the next one that exists, and say which step "Latest" is.
//
// the extent (`fetchTimeExtent`, the info table) gives the first and last instants and an average spacing, which is not
// the steps: a monthly record held at mid-month, an 8-day record, a daily record with a missing day, a step at 09:00Z
// rather than noon. `<base>/griddap/<id>.json?time` lists them, one row each, as ISO instants. the parsing and the step
// rules are pure functions (timeAxis.test.ts); only fetchTimeAxis() touches the network.
import { AXIS_TIMEOUT_MS } from './erddap.js'
import { fetchRetry, type RetryOpts } from './fetchRetry.js'
import { stepLabel } from './extent.js'

/** a dataset's time axis: what the server holds, oldest first */
export interface TimeAxis {
  /** every step's instant as the server writes it (ISO 8601, UTC, `2026-12-19T12:00:00Z`), oldest first, each once */
  steps: string[]
  /** the `t` of each step, as an app writes it in a link: its day (yyyy-mm-dd) where no day holds two steps, else its instant */
  ts: string[]
  /** the median spacing of the steps in days (1 when there are fewer than two) */
  stepDays: number
  /** the spacing as a word: 'daily', '8-day', 'monthly', 'sub-daily' ... (`stepLabel`) */
  stepLabel?: string
}

/** the step a `t` stands on (`pickStep`) */
export interface StepPick {
  /** its index in `steps` */
  index: number
  /** its `t` (`ts[index]`) */
  t: string
  /** its instant, to ask the server for exactly that step */
  at: string
  /** its day, yyyy-mm-dd */
  day: string
  /** whether it lies inside the period asked for (false: the nearest step outside it, or the first or last step) */
  inPeriod: boolean
}

const stripSlash = (s: string) => s.replace(/\/+$/, '')
const DAY_MS = 864e5

// ---- the request ----

/**
 * `<base>/griddap/<id>.json?time`: the whole axis, or `time[(from):1:(to)]` (the brackets percent-encoded, as ERDDAP
 * wants them); without `from` the range starts at the first step (`0`), without `to` it ends at the last (`last`).
 * ERDDAP refuses a value outside the record, so keep `from` and `to` inside it (`fetchTimeExtent`) or leave them out.
 */
export function timeAxisUrl(base: string, datasetId: string, o: { axis?: string; from?: string; to?: string } = {}): string {
  const axis = o.axis ?? 'time'
  const range = o.from || o.to ? `%5B${o.from ? `(${o.from})` : '0'}:1:${o.to ? `(${o.to})` : 'last'}%5D` : ''
  return `${stripSlash(base)}/griddap/${datasetId}.json?${axis}${range}`
}

// ---- parsing ----

/** an axis value as an ISO instant without milliseconds: a string as written, a number as epoch seconds; '' when neither */
function instant(v: unknown): string {
  if (typeof v === 'number' && Number.isFinite(v)) return new Date(v * 1000).toISOString().replace(/\.000Z$/, 'Z')
  if (typeof v !== 'string' || !v) return ''
  const ms = Date.parse(v)
  return Number.isFinite(ms) ? new Date(ms).toISOString().replace(/\.000Z$/, 'Z') : ''
}

/**
 * ERDDAP's `{table: {columnNames, rows}}` for a time axis -> its instants, oldest first, each once. The column is the one
 * named `axis` (else the first); an epoch-seconds number is read as an instant, an empty or unreadable value is dropped.
 */
export function parseTimeAxis(json: unknown, axis = 'time'): string[] {
  const t = (json as { table?: { columnNames?: unknown[]; rows?: unknown[][] } } | null)?.table
  const rows = Array.isArray(t?.rows) ? t.rows : []
  const col = Math.max(0, (t?.columnNames ?? []).indexOf(axis))
  const out = new Set<string>()
  for (const r of rows) { const s = instant(Array.isArray(r) ? r[col] : undefined); if (s) out.add(s) }
  return [...out].sort((a, b) => Date.parse(a) - Date.parse(b))
}

/** the steps as a `TimeAxis`: sorted, each once, their `t` and their spacing */
export function toTimeAxis(instants: readonly string[]): TimeAxis {
  const steps = [...new Set(instants.map(instant).filter(Boolean))].sort((a, b) => Date.parse(a) - Date.parse(b))
  const days = steps.map((s) => s.slice(0, 10))
  const twice = days.some((d, i) => i > 0 && d === days[i - 1])
  const gaps = steps.slice(1).map((s, i) => (Date.parse(s) - Date.parse(steps[i])) / DAY_MS).sort((a, b) => a - b)
  const stepDays = gaps.length ? gaps[gaps.length >> 1] : 1
  return { steps, ts: twice ? steps.slice() : days, stepDays, stepLabel: stepLabel(stepDays) }
}

// ---- the step of a t ----

/** the first and last instant (ms) of the period a `t` names: a year, a month, a day; an instant is itself */
export function periodOf(t: string): [number, number] | null {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(t)
  if (!m) {
    const ms = t.length > 10 ? Date.parse(t) : NaN
    return Number.isFinite(ms) ? [ms, ms] : null
  }
  const y = Number(m[1]), mo = m[2] ? Number(m[2]) - 1 : null, d = m[3] ? Number(m[3]) : null
  if (mo === null) return [Date.UTC(y, 0, 1), Date.UTC(y + 1, 0, 1) - 1]
  if (d === null) return [Date.UTC(y, mo, 1), Date.UTC(y, mo + 1, 1) - 1]
  return [Date.UTC(y, mo, d), Date.UTC(y, mo, d + 1) - 1]
}

/**
 * The step a `t` stands on. `null` (or `'latest'`) is the last step. A period (`2024`, `2024-07`, `2024-07-16`) is the
 * first step inside it, else the step nearest its start, the earlier of two equally near; an instant is the nearest step.
 * ERDDAP answers a date with the nearest step, so on a monthly record held at mid-month the first of March would draw
 * February: asking for the step's own instant (`at`) draws the step said. Before the first step it is the first, after
 * the last the last (`inPeriod` false). null for an empty axis or a `t` that is not a date.
 */
export function pickStep(axis: Pick<TimeAxis, 'steps' | 'ts'>, t: string | null): StepPick | null {
  const n = axis.steps.length
  if (!n) return null
  const at = (index: number, inPeriod: boolean): StepPick =>
    ({ index, t: axis.ts[index], at: axis.steps[index], day: axis.steps[index].slice(0, 10), inPeriod })
  if (t === null || t === 'latest') return at(n - 1, true)
  const p = periodOf(t)
  if (!p) return null
  const ms = (i: number) => Date.parse(axis.steps[i])
  // the first step at or after the period's start (binary search: the steps are sorted)
  let lo = 0, hi = n
  while (lo < hi) { const m = (lo + hi) >> 1; if (ms(m) < p[0]) lo = m + 1; else hi = m }
  if (lo < n && ms(lo) <= p[1]) return at(lo, true)
  if (lo === 0) return at(0, false)
  if (lo === n) return at(n - 1, false)
  return at(p[0] - ms(lo - 1) <= ms(lo) - p[0] ? lo - 1 : lo, false)
}

/**
 * the steps next to `index`, nearest first and the later one of each pair first (Play goes forward): `after` steps on and
 * `before` steps back, never past either end
 */
export function neighbours(axis: Pick<TimeAxis, 'steps'>, index: number, { before = 1, after = 1 }: { before?: number; after?: number } = {}): number[] {
  const out: number[] = []
  const n = axis.steps.length
  if (index < 0 || index >= n) return out
  for (let k = 1; k <= Math.max(before, after); k++) {
    if (k <= after && index + k < n) out.push(index + k)
    if (k <= before && index - k >= 0) out.push(index - k)
  }
  return out
}

// ---- fetch ----

const cache = new Map<string, Promise<TimeAxis>>()

export interface TimeAxisOptions {
  /** the axis's name (default `time`) */
  axis ?: string
  /** a range inside the record (default the whole axis); `to` defaults to `last` */
  from ?: string
  to   ?: string
  /** the fetch to ask with (e.g. `patientFetch`); the default is the global fetch */
  fetch?: typeof fetch
  /** stops this caller's wait; the request itself is shared with every caller of the same url and runs on */
  signal?: AbortSignal
  retry?: Omit<RetryOpts, 'signal' | 'fetchFn'>
}

/**
 * The dataset's time axis from its own ERDDAP (`timeAxisUrl`), memoised per url; a failure is forgotten, so the next
 * call asks again. `AXIS_TIMEOUT_MS` an attempt and one retry of a network error or a 5xx (`fetchRetry`); a 4xx is
 * thrown at once with the server's words. Rejects when the server answers no step.
 */
export function fetchTimeAxis(base: string, datasetId: string, o: TimeAxisOptions = {}): Promise<TimeAxis> {
  const url = timeAxisUrl(base, datasetId, o)
  let p = cache.get(url)
  if (!p) {
    p = fetchRetry(url, { timeoutMs: AXIS_TIMEOUT_MS, ...o.retry, ...(o.fetch ? { fetchFn: o.fetch } : {}) }, async (res) => {
      if (!res.ok) {
        const msg = (await res.text().catch(() => '')).slice(0, 400)
        throw new Error(`${res.status} ${res.statusText} from ERDDAP: ${msg}`.trim())
      }
      const axis = toTimeAxis(parseTimeAxis(await res.json(), o.axis ?? 'time'))
      if (!axis.steps.length) throw new Error(`${datasetId}: the server lists no ${o.axis ?? 'time'} step`)
      return axis
    })
    cache.set(url, p)
    p.catch(() => { if (cache.get(url) === p) cache.delete(url) })
  }
  const signal = o.signal
  if (!signal) return p
  if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException('aborted', 'AbortError'))
  const shared = p
  return new Promise<TimeAxis>((resolve, reject) => {
    const stop = () => reject(signal.reason ?? new DOMException('aborted', 'AbortError'))
    signal.addEventListener('abort', stop, { once: true })
    shared.then((a) => { signal.removeEventListener('abort', stop); resolve(a) },
                (e) => { signal.removeEventListener('abort', stop); reject(e) })
  })
}
