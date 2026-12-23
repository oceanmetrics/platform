// the colour scale's link value (`scale=`, map 0.9.0: moved out of scale.ts, unchanged): the modes, a choice, and the key's
// read and write. a module of its own with no imports, so a host's first load can parse the link (`@oceanmetrics/map/layers`
// re-exports it beside the other link keys, and `@oceanmetrics/map/scale` does too) without taking the scale's words: a
// module a first load imports arrives whole.

// ---- the modes ----

/**
 * what the colours stretch over: `day` the slice's own range (in a compare, the union of both periods'), `place` the place's
 * lowest and highest value over the layer's whole record, `dataset` the dataset's range as its ERDDAP states it, `custom`
 * two numbers the reader gives
 */
export type ScaleMode = 'day' | 'place' | 'dataset' | 'custom'

/** the modes in the picker's order */
export const SCALE_MODES: readonly ScaleMode[] = ['day', 'place', 'dataset', 'custom']

/** a choice of scale: its mode, and the two numbers of a custom one (null for the other modes) */
export interface ScaleChoice { mode: ScaleMode; custom: [number, number] | null }

/** the default: each slice's own range */
export const DAY_SCALE: ScaleChoice = { mode: 'day', custom: null }

/** a usable range: two finite numbers, the low one below the high one */
export const validRange = (lo: number, hi: number): boolean => Number.isFinite(lo) && Number.isFinite(hi) && lo < hi

// ---- the link (`scale=`) ----

/** the link key of the scale: `scale=place`, `scale=dataset`, `scale=<min>:<max>`; none is this day's own range */
export const SCALE_PARAM = 'scale'

/** a number as the link and the custom fields take it: decimal, an optional sign and exponent; never "Infinity" or "1,5" */
const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i

/** a typed or linked number, else null */
export function readNumber(s: string | null | undefined): number | null {
  const t = (s ?? '').trim().replace(/^\u2212/, '-')
  if (!NUMBER.test(t)) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

/**
 * `scale=` read: `place` and `dataset` their modes; `<min>:<max>` a custom range (two numbers, the first below the second);
 * none, `day` and anything else this day's own range, so an old link or a mistyped one draws as before
 */
export function parseScale(v: string | null | undefined): ScaleChoice {
  const s = (v ?? '').trim().toLowerCase()
  if (s === 'place' || s === 'dataset') return { mode: s, custom: null }
  const i = s.indexOf(':', 1)
  if (i > 0) {
    const lo = readNumber(s.slice(0, i)), hi = readNumber(s.slice(i + 1))
    if (lo !== null && hi !== null && validRange(lo, hi)) return { mode: 'custom', custom: [lo, hi] }
  }
  return DAY_SCALE
}

/** a number as the link writes it: at most 12 significant digits, so 0.1 + 0.2 is written 0.3; never "-0" */
export const linkNumber = (n: number): string => String(Number(n.toPrecision(12)) || 0)

/** a choice as `scale=` writes it; null (no key) for this day's own range, the default, and for a custom pair that is not a range */
export function formatScale(c: ScaleChoice): string | null {
  if (c.mode === 'place' || c.mode === 'dataset') return c.mode
  if (c.mode === 'custom' && c.custom && validRange(c.custom[0], c.custom[1])) return `${linkNumber(c.custom[0])}:${linkNumber(c.custom[1])}`
  return null
}
