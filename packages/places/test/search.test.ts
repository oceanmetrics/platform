// the place search's rules (src/search.ts) and the client's search over them. the rule tests are oceanmetrics/places'
// `web/src/lib/searchIndex.test.ts` (audit PLC-08) as they were, the ranking tests run through `client.search()` and
// `searchWithTotal()` over synthetic rows (the parquet reader is stubbed: these rows are the index). no gazetteer data.
import { describe, expect, it, vi } from 'vitest'
import { LEGACY_SANCTUARIES_COLL, SANCTUARIES_COLL } from '../src/alias'
import type { IndexPlace } from '../src/types'

// the index of a client is the rows its fetch hands out (each answer a buffer of its own, mapped to rows here)
const indexOf = new WeakMap<ArrayBuffer, readonly object[]>()
vi.mock('hyparquet', async (orig) => ({
  ...(await orig<typeof import('hyparquet')>()),
  parquetMetadata: () => ({ schema: [] }),
  parquetReadObjects: async ({ file }: { file: ArrayBuffer }) => indexOf.get(file) ?? [],
}))
const { createClient, groupHits, matchScore, nearWord, norm, oneEdit, rankRows, searchQuery } = await import('../src/index')

const P = (place_id: string, name: string, collection: string, area_km2: number | null = null, extra: Partial<IndexPlace> = {}) =>
  ({ place_id, name, collection, area_km2, group_id: null, keywords: null, ...extra }) as IndexPlace

/** a client whose index is `rows()` (read again after `configure`, as a reload reads the file again); no manifest */
function clientOver(rows: () => readonly object[]) {
  const fetch = (async (url: string) => {
    if (String(url).endsWith('.json')) return { ok: false, status: 404, statusText: 'Not Found' }
    const buf = new ArrayBuffer(8)
    indexOf.set(buf, rows())
    return { ok: true, status: 200, statusText: 'OK', arrayBuffer: async () => buf }
  }) as unknown as typeof globalThis.fetch
  return createClient({ base: 'https://fx.test/', fetch })
}
const ids = (hs: IndexPlace[]) => hs.map((h) => h.place_id)

describe('one typo', () => {
  it('one letter added, dropped, changed or two neighbours swapped; not two edits', () => {
    expect(['montery', 'monterrey', 'montarey', 'montreey', 'monterey'].map((w) => oneEdit(w, 'monterey'))).toEqual([true, true, true, true, true])
    expect(oneEdit('mntry', 'monterey')).toBe(false)
    expect(oneEdit('montrye', 'monterey')).toBe(false)
  })

  it('a typed word of four letters or more against a word or its start', () => {
    expect(nearWord('flroida', 'florida')).toBe(true)
    expect(nearWord('flor', 'florida')).toBe(true)
    expect(nearWord('flro', 'florida')).toBe(true)
    expect(nearWord('fla', 'florida')).toBe(false)       // too short to forgive
    expect(nearWord('glorid', 'florida')).toBe(true)
  })

  it('the first two letters: an edit there (changed, swapped, added, dropped) is still one edit; two are not', () => {
    expect(['xonterey', 'omnterey', 'xmonterey', 'onterey'].map((w) => nearWord(w, 'monterey'))).toEqual([true, true, true, true])
    expect(nearWord('xyonterey', 'monterey')).toBe(false)
    expect(nearWord('omntreey', 'monterey')).toBe(false)
  })

  it('the edge of a word read in place: a typed word one letter longer than the word, or the word shorter than the typed one', () => {
    expect(oneEdit('reefs', 'reef')).toBe(true)
    expect(oneEdit('ree', 'reef')).toBe(true)
    expect(oneEdit('reed', 'reef')).toBe(true)
    expect(oneEdit('rfee', 'reef')).toBe(false)
    expect(nearWord('reef', 'red')).toBe(false)
    expect(nearWord('keyss', 'keys')).toBe(true)
  })

  it('norm: lower case, accents off, trimmed', () => {
    expect(norm('  Bahía de Cádiz ')).toBe('bahia de cadiz')
  })
})

describe('the match tiers (PLC-08: the best match first, not the largest place)', () => {
  const keys = P('ONMS:FKNMS', 'Florida Keys', SANCTUARIES_COLL, 9900)
  it('exact, name prefix, every word a word start, substring, keyword, one typo, none', () => {
    expect(matchScore(keys, 'florida keys')).toBe(0)
    expect(matchScore(keys, 'ONMS:FKNMS')).toBe(0)
    expect(matchScore(keys, 'flor')).toBe(1)
    expect(matchScore(keys, 'keys flo')).toBe(2)
    expect(matchScore(keys, 'eys')).toBe(3)
    expect(matchScore(P('X:1', 'Gulf', 'l', null, { keywords: 'coral reef · lagoon' }), 'reef')).toBe(4)
    expect(matchScore(P('X:1', 'Gulf', 'l', null, { keywords: 'coral reef · lagoon' }), 'lagoon')).toBe(1)
    expect(matchScore(keys, 'florda keys')).toBe(5)
    expect(matchScore(keys, 'fknm')).toBe(3)
    expect(matchScore(keys, 'fknsm')).toBe(5)              // a swapped pair in the id's code
    expect(matchScore(keys, 'georgia')).toBeNull()
  })

  it('a query normalised once (searchQuery) scores as the text does; an empty query matches nothing', () => {
    expect(matchScore(keys, searchQuery('  KEYS flo '))).toBe(2)
    expect(matchScore(keys, '')).toBeNull()
  })

  it('a name split at . \' ’ : too (a word after an apostrophe starts a word)', () => {
    expect(matchScore(P('X:2', "O'Neill Reef", 'l'), 'neill')).toBe(2)
    expect(matchScore(P('X:3', 'St.Augustine Bank', 'l'), 'augustine')).toBe(2)
  })

  it('regression: a huge EEZ that only contains the text no longer leads a small exact match', async () => {
    const rows = [P('MR:1', 'United States Exclusive Economic Zone (Monterey section)', 'eez', 3_000_000), P('ONMS:MBNMS', 'Monterey Bay', SANCTUARIES_COLL, 15_000)]
    const c = clientOver(() => rows)
    expect(ids(await c.search('monterey bay'))).toEqual(['ONMS:MBNMS'])
    expect(ids(await c.search('monterey'))).toEqual(['ONMS:MBNMS', 'MR:1'])
  })

  it('equal matches: the larger place first, then by name', async () => {
    const c = clientOver(() => [P('A', 'Reef small', 'l', 5), P('B', 'Reef big', 'l', 500), P('C', 'Reef none', 'l', null)])
    expect(ids(await c.search('reef'))).toEqual(['B', 'A', 'C'])
  })
})

describe('client.search() ranks by the rules', () => {
  const rows = [
    P('T:5', 'Montereyish Flats', 'l', 9_000_000),            // nothing but a typo of "montery"
    P('ONMS:MBNMS', 'Monterey Bay', SANCTUARIES_COLL, 15_000),
    P('T:9', 'Gulf', 'l', 1),
  ]
  it('regression: "montery" finds Monterey Bay (0.6.0 found nothing: it had no typo tier)', async () => {
    const c = clientOver(() => rows)
    expect(ids(await c.search('montery', { group: true, prefer: [SANCTUARIES_COLL], limit: 8 }))).toContain('ONMS:MBNMS')
    // a typo of a word and of a word's start are one tier: the larger place first, as in every tier
    expect(ids(await c.search('montery'))).toEqual(['T:5', 'ONMS:MBNMS'])
    expect(ids(await clientOver(() => rows.slice(1)).search('montery'))).toEqual(['ONMS:MBNMS'])
  })

  it('every tier in order through the client: 0 exact, 1 prefix, 2 word starts, 3 substring, 4 keyword, 5 one typo', async () => {
    const c = clientOver(() => [
      P('T:5', 'Bayside Kelp', 'l', 6), P('T:4', 'Shelf', 'l', 5, { keywords: 'kelp bed' }), P('T:3', 'Skelp Ridge', 'l', 4),
      P('T:2', 'North Kelp', 'l', 3), P('T:1', 'Kelp Forest', 'l', 2), P('T:0', 'Kelp', 'l', 1), P('T:x', 'Bay', 'l', 7),
    ])
    expect(ids(await c.search('kelp'))).toEqual(['T:0', 'T:1', 'T:5', 'T:2', 'T:3', 'T:4'])
    expect(ids(await c.search('klep'))).toEqual(['T:5', 'T:2', 'T:1', 'T:0'])   // one typo: equal, the larger first
  })

  it('deliberate change from 0.6.0: tier 2 needs EVERY word to start a word of the name, not the first word alone', async () => {
    // "bay ter": both words are in "Monterey Bay", "bay" starts a word and "ter" does not. 0.6.0 ranked it 2 with "Bay Point
    // Terrace" (every word a word start) and, the larger, ahead of it; it is now a substring match (3), after it
    const c = clientOver(() => [P('A', 'Monterey Bay', 'l', 10), P('B', 'Bay Point Terrace', 'l', 1)])
    expect(ids(await c.search('bay ter'))).toEqual(['B', 'A'])
    expect([matchScore(P('A', 'Monterey Bay', 'l'), 'bay ter'), matchScore(P('B', 'Bay Point Terrace', 'l'), 'bay ter')]).toEqual([3, 2])
  })

  it('an empty query lists by filter, the larger place first', async () => {
    const c = clientOver(() => rows)
    expect(ids(await c.search('', { collection: 'l' }))).toEqual(['T:5', 'T:9'])
  })

  it('rankRows: the same order over rows an app holds, no client, no network', () => {
    expect(ids(rankRows(rows, 'montery'))).toEqual(['T:5', 'ONMS:MBNMS'])
    expect(ids(rankRows(rows, 'montery', (p) => p.collection === 'l'))).toEqual(['T:5'])
  })

  it('the text of a row is normalised once per loaded index: a reloaded index (configure) is read and normalised again', async () => {
    let name = 'Monterey Bay'
    const c = clientOver(() => [P('ONMS:MBNMS', name, SANCTUARIES_COLL, 15_000)])
    expect(ids(await c.search('monterey'))).toEqual(['ONMS:MBNMS'])
    name = 'Carmel Bay'
    expect(ids(await c.search('carmel'))).toEqual([])          // the same index: not read again
    c.configure({})
    expect(ids(await c.search('carmel'))).toEqual(['ONMS:MBNMS'])
    expect(ids(await c.search('monterey'))).toEqual([])
  })
})

describe('searchWithTotal: "12 of N"', () => {
  const rows = Array.from({ length: 30 }, (_, i) => P(`R:${i}`, `Reef ${i}`, 'l', 100 - i))
  it('the first `limit` hits and the count of all of them; the hits are search()\'s', async () => {
    const c = clientOver(() => rows)
    const r = await c.searchWithTotal('reef', { limit: 12 })
    expect([r.hits.length, r.total]).toEqual([12, 30])
    expect(ids(r.hits)).toEqual(ids(await c.search('reef', { limit: 12 })))
    expect((await c.searchWithTotal('reef', { limit: 24 })).hits).toHaveLength(24)
    expect((await c.searchWithTotal('reef')).hits).toHaveLength(20)                  // the default limit, as search()
    expect(await c.searchWithTotal('georgia')).toEqual({ hits: [], total: 0 })
  })

  it('a layer scope keeps its layer only; the legacy sanctuary slug reads as the canonical one once the index no longer holds it', async () => {
    const rs = [P('ONMS:A', 'Reef A', SANCTUARIES_COLL), P('B', 'Reef B', 'other')]
    expect(ids((await clientOver(() => rs).searchWithTotal('reef', { collection: [LEGACY_SANCTUARIES_COLL] })).hits)).toEqual(['ONMS:A'])
    const both = [...rs, P('NMS:A', 'Reef A', LEGACY_SANCTUARIES_COLL)]
    expect(ids((await clientOver(() => both).searchWithTotal('reef', { collection: [LEGACY_SANCTUARIES_COLL] })).hits)).toEqual(['NMS:A'])
  })

  it('copies of one place: one hit per group, the preferred copy shown and the rest in `also`, counted once', async () => {
    const c = clientOver(() => [
      P('MPA:1', 'Channel Islands', 'mpa', 4000, { group_id: 'g' }),
      P('ONMS:CINMS', 'Channel Islands', SANCTUARIES_COLL, 3800, { group_id: 'g' }),
      P('X:9', 'Channel Islands Harbor', 'harbors', 1),
    ])
    const r = await c.searchWithTotal('channel islands', { group: true, prefer: [SANCTUARIES_COLL] })
    expect(r.total).toBe(2)
    expect(r.hits[0].place_id).toBe('ONMS:CINMS')
    expect(r.hits[0].also?.map((a) => a.place_id)).toEqual(['MPA:1'])
    expect((await c.searchWithTotal('channel islands')).total).toBe(3)                // ungrouped: every row
  })

  it('`keep` judges the copy shown after grouping: a hit it drops is neither returned nor counted', async () => {
    const c = clientOver(() => [
      ...rows.slice(0, 5),
      P('MPA:1', 'Reef pair', 'mpa', 1, { group_id: 'g' }), P('ONMS:X', 'Reef pair', SANCTUARIES_COLL, 1, { group_id: 'g' }),
    ])
    const keep = (h: IndexPlace) => h.collection !== 'l'
    const r = await c.searchWithTotal('reef', { group: true, prefer: [SANCTUARIES_COLL], keep })
    expect([ids(r.hits), r.total]).toEqual([['ONMS:X'], 1])
    expect(r.hits[0].also?.map((a) => a.place_id)).toEqual(['MPA:1'])               // the copies it does not show stay in `also`
    expect(ids(await c.search('reef', { group: true, prefer: [SANCTUARIES_COLL], keep, limit: 1 }))).toEqual(['ONMS:X'])
  })
})

describe('copies of one place', () => {
  it('groupHits keeps the first copy\'s position and the lowest rank shown', () => {
    const h = [P('a', 'n', 'x', 0, { group_id: 'g' }), P('b', 'o', 'x'), P('c', 'n', 'y', 0, { group_id: 'g' })]
    expect(groupHits(h, (p) => (p.collection === 'y' ? 0 : 1)).map((p) => p.place_id)).toEqual(['c', 'b'])
  })
})
