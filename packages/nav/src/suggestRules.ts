// the rules of the bar's place suggestions (`@oceanmetrics/nav/suggest`), pure (no DOM): what a host's search may hand
// the bar, how the arrows move through the list, and the timing. suggest.ts only renders what these return.
import { safeHref } from './items.js'

/** one place the bar suggests: what the list shows and where a pick goes */
export interface NavSuggestion {
  /** the place's name */
  label: string
  /** a second, quieter line: its id and layer ("ONMS:FKNMS · NOAA National Marine Sanctuaries") */
  detail?: string
  /** where a pick goes (the place's page) */
  href: string
}

/** fewer characters than this ask for nothing: one letter matches half the gazetteer */
export const SUGGEST_MIN = 2
/** the pause after a key before the host is asked (ms): a word typed at speed is one question, not one per letter */
export const SUGGEST_DELAY = 150
/** the most places listed: the rest are a search away (Enter) */
export const SUGGEST_MAX = 8

/**
 * what a host's search returned, as the bar lists it: entries with a non-blank label and an href (a script url made
 * harmless, `safeHref`), the detail only when it is text, at most `max`. anything else is dropped, never thrown on
 */
export function cleanSuggestions(v: unknown, max: number = SUGGEST_MAX): NavSuggestion[] {
  if (!Array.isArray(v)) return []
  const out: NavSuggestion[] = []
  for (const o of v as Partial<NavSuggestion>[]) {
    if (out.length >= max) break
    if (!o || typeof o.label !== 'string' || !o.label.trim() || typeof o.href !== 'string' || !o.href.trim()) continue
    out.push({ label: o.label.trim(), href: safeHref(o.href.trim()), ...(typeof o.detail === 'string' && o.detail.trim() ? { detail: o.detail.trim() } : {}) })
  }
  return out
}

/**
 * the option an arrow moves to in a list of `n` (-1: none, the field itself): down from none or the last goes to the
 * first, up from none or the first goes to the last (the list wraps, as a combobox's does)
 */
export function moveActive(i: number, n: number, dir: 1 | -1): number {
  if (n <= 0) return -1
  if (dir === 1) return i < 0 || i >= n - 1 ? 0 : i + 1
  return i <= 0 ? n - 1 : i - 1
}

/** whether text is long enough to ask the host (`SUGGEST_MIN` characters, spaces at the ends not counted) */
export const asks = (text: string, min: number = SUGGEST_MIN): boolean => text.trim().length >= min
