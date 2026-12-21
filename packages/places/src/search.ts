// the place search's rules, one implementation for every app (0.7.0; moved from oceanmetrics/places
// `web/src/lib/searchIndex.ts`, audit PLC-08, with its tests): the match tiers, one typo per word, the order of equal
// matches and the copies of one place folded into one hit. plain functions with no imports, no network: the client's
// `search()` runs them over the index, and an app can run them over rows it holds (`@oceanmetrics/places/search`).
import type { IndexPlace } from './types.js'

/** lower case, accents off, trimmed */
export const norm = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** what splits a name or an id into words ("Florida Keys", "ONMS:FKNMS", "Monterey Bay (north)") */
export const WORD_SPLIT = /[\s\-_/,.()'’:]+/

// whether `a` and the first `lb` letters of `b` are at most one edit apart, read in place (no slices: this runs for every
// word of every row a search does not otherwise match)
function edit1(a: string, b: string, lb: number): boolean {
  const la = a.length
  if (la - lb > 1 || lb - la > 1) return false
  let i = 0
  while (i < la && i < lb && a.charCodeAt(i) === b.charCodeAt(i)) i++
  if (i === la && la === lb) return true
  // the rest of a from `ia` equals the rest of b from `ib`, up to b's `lb`
  const rest = (ia: number, ib: number) => {
    if (la - ia !== lb - ib) return false
    for (; ia < la; ia++, ib++) if (a.charCodeAt(ia) !== b.charCodeAt(ib)) return false
    return true
  }
  if (la === lb) {
    if (rest(i + 1, i + 1)) return true                                                   // changed
    return a.charCodeAt(i) === b.charCodeAt(i + 1) && a.charCodeAt(i + 1) === b.charCodeAt(i) && rest(i + 2, i + 2)   // swapped
  }
  return la > lb ? rest(i + 1, i) : rest(i, i + 1)                                        // dropped / added
}

/**
 * whether `a` and `b` are at most one edit apart: one letter added, dropped, changed, or two neighbours swapped
 * ("monterey" ~ "montery", "montrey", "monterrey", "montreey")
 */
export const oneEdit = (a: string, b: string): boolean => a === b || edit1(a, b, b.length)

/** a typed word against a name word: one edit of the word, or of its start as long as the typed word (4 letters or more) */
export function nearWord(typed: string, word: string): boolean {
  const t = typed.length
  if (t < 4) return false
  // one edit leaves the first or the second letter in place, or swaps them: a pair that shares neither cannot be near
  const a0 = typed.charCodeAt(0), a1 = typed.charCodeAt(1), b0 = word.charCodeAt(0), b1 = word.charCodeAt(1)
  if (a0 !== b0 && a1 !== b1 && a0 !== b1 && a1 !== b0) return false
  return edit1(typed, word, word.length) || (word.length > t && (edit1(typed, word, t) || edit1(typed, word, t + 1)))
}

// a row's text normalised once (about 49,500 rows are scored on every keystroke), keyed to the row object: a reloaded
// index is new rows and is normalised again. a row is read, never changed, by the search.
type Normed = { name: string; id: string; kw: string; words: string[]; nNames: number }
const normed = new WeakMap<object, Normed>()
function normOf(p: Pick<IndexPlace, 'name' | 'place_id' | 'keywords'>): Normed {
  let n = normed.get(p)
  if (!n) {
    const name = norm(p.name ?? ''), id = norm(p.place_id ?? '')
    // the words a typo is forgiven against: the name's (the first `nNames`), then the id's ("fknms" of ONMS:FKNMS)
    const names = name.split(WORD_SPLIT).filter(Boolean)
    n = { name, id, kw: norm(p.keywords ?? ''), words: [...names, ...id.split(WORD_SPLIT).filter(Boolean)], nNames: names.length }
    normed.set(p, n)
  }
  return n
}

/** a query normalised once for a whole search: the text and its words */
export interface SearchQuery { q: string; words: string[] }
export function searchQuery(query: string): SearchQuery {
  const q = norm(query ?? '')
  return { q, words: q.split(/\s+/).filter(Boolean) }
}

/**
 * how well a row matches (lower is better), or null for no match. Every word of the query must be in the name or the id
 * (case and accent insensitive), else in the keywords, else one edit from a word of the name or the id:
 * - 0: the id or the name is the query
 * - 1: the name starts with the query, or a keyword is the whole query (a territory "Belgium")
 * - 2: every word starts a word of the name
 * - 3: every word is in the name or the id
 * - 4: a word is only in the keywords
 * - 5: one typo: a word (4 letters or more) one edit from a word of the name or the id, or from its start
 * an empty query matches nothing (null).
 */
export function matchScore(p: Pick<IndexPlace, 'name' | 'place_id' | 'keywords'>, query: string | SearchQuery): number | null {
  const { q, words } = typeof query === 'string' ? searchQuery(query) : query
  if (!words.length) return null
  const { name, id, kw, words: nw, nNames } = normOf(p)
  if (id === q || name === q) return 0
  // a word holds no space, so "in the name or the id" is either one holding it
  const inText = (w: string) => name.includes(w) || id.includes(w)
  if (words.every(inText)) {
    if (name.startsWith(q)) return 1
    return words.every((w) => { for (let i = 0; i < nNames; i++) if (nw[i].startsWith(w)) return true; return false }) ? 2 : 3
  }
  if (kw && words.every((w) => inText(w) || kw.includes(w))) return kw.split(' · ').includes(q) ? 1 : 4
  // one typo: every word is in the name or the id, or one edit from a word of the name or the id
  return words.every((w) => inText(w) || nw.some((x) => nearWord(w, x))) ? 5 : null
}

/** the order of scored rows: the best match first; for equal matches the larger place, then by name, then by collection */
export const byScore = (a: readonly [number, IndexPlace], b: readonly [number, IndexPlace]): number =>
  a[0] - b[0] || (b[1].area_km2 ?? 0) - (a[1].area_km2 ?? 0) || a[1].name.localeCompare(b[1].name) || a[1].collection.localeCompare(b[1].collection)

/**
 * every row that passes `keep` and matches `query` (`matchScore`), best match first (`byScore`). An empty query matches
 * every row kept, all equal (the larger place first): the client's filters alone list places that way.
 */
export function rankRows(rows: readonly IndexPlace[], query: string | SearchQuery, keep?: (p: IndexPlace) => boolean): IndexPlace[] {
  const sq = typeof query === 'string' ? searchQuery(query) : query
  const scored: Array<[number, IndexPlace]> = []
  for (const p of rows) {
    if (keep && !keep(p)) continue
    const s = sq.words.length ? matchScore(p, sq) : 0
    if (s !== null) scored.push([s, p])
  }
  return scored.sort(byScore).map((s) => s[1])
}

/**
 * collapse copies of one place (same `group_id`) into one hit at the position of its first copy: the copy with the
 * lowest `rank` is shown (ties keep the search order) and the others go to its `also`, in rank order.
 * hits without a group_id pass through. the input rows are not modified.
 */
export function groupHits(hits: IndexPlace[], rank: (p: IndexPlace) => number = () => 0): IndexPlace[] {
  const groups = new Map<string, IndexPlace[]>()
  const order: Array<IndexPlace | string> = []
  for (const h of hits) {
    if (!h.group_id) { order.push(h); continue }
    if (!groups.has(h.group_id)) { groups.set(h.group_id, []); order.push(h.group_id) }
    groups.get(h.group_id)!.push(h)
  }
  return order.map((o) => {
    if (typeof o !== 'string') return o
    const [best, ...rest] = groups.get(o)!.map((h, i) => [h, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0])
    return rest.length ? { ...best, also: rest } : best
  })
}
