// the search over an index of the live size: 50,000 synthetic rows (the live index held 49,489 on 2026-12-21), names
// made of common place words, so most queries match hundreds of rows and the typo tier runs over every row that does not.
// nothing here is gazetteer data. skipped in `npm test` (a timing is no assertion); run it with
//   OM_BENCH=1 npx vitest run packages/places/test/searchBench.test.ts
// and read the table it prints (README "Search", the times of 0.6.0 and 0.7.0).
import { describe, expect, it, vi } from 'vitest'

const N = 50_000
const WORDS = [
  'north', 'south', 'east', 'west', 'bay', 'reef', 'bank', 'canyon', 'island', 'islands', 'point', 'cape', 'sound', 'gulf',
  'shoal', 'ridge', 'harbor', 'lagoon', 'channel', 'strait', 'marine', 'sanctuary', 'reserve', 'park', 'protected', 'area',
  'zone', 'lease', 'block', 'site', 'coral', 'kelp', 'seamount', 'basin', 'shelf', 'coast', 'delta', 'river', 'estuary',
  'head', 'rock', 'key', 'keys', 'florida', 'georgia', 'pacific', 'atlantic', 'santa', 'san', 'port', 'new', 'grand',
  'little', 'great', 'upper', 'lower', 'outer', 'inner', 'federal', 'state', 'national', 'conservation', 'management',
  'fishery', 'closure', 'habitat', 'essential', 'fish', 'barbara', 'cruz', 'diego', 'juan', 'miguel', 'pedro', 'luis',
]
const COLLS = Array.from({ length: 40 }, (_, i) => `syn_coll_${i}`)

// a seeded generator, so every run scores the same rows
function rng(seed: number) {
  return () => { seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff; return seed / 0x7fffffff }
}

function synthRows(): Record<string, unknown>[] {
  const r = rng(42), pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]
  const cap = (w: string) => w[0].toUpperCase() + w.slice(1)
  const out: Record<string, unknown>[] = []
  for (let i = 0; i < N; i++) {
    const n = 2 + Math.floor(r() * 4)
    const name = Array.from({ length: n }, () => cap(pick(WORDS))).join(' ') + (r() < 0.3 ? ` ${Math.floor(r() * 500)}` : '')
    const coll = pick(COLLS), x = -180 + r() * 340, y = -70 + r() * 140
    out.push({
      place_id: `SYN${coll.slice(-2)}:${i}`, name, authority: `SYN${coll.slice(-2)}`, place_type: pick(['mpa', 'lease', 'eez', 'feature']),
      geom_type: pick(['Polygon', 'MultiPolygon', 'Point']), collection: coll, bbox: { xmin: x, ymin: y, xmax: x + 1, ymax: y + 1 },
      centroid_lon: x + 0.5, centroid_lat: y + 0.5, area_km2: Math.floor(r() * 100_000), license: null, attribution: null, version: null,
      updated: null, group_id: r() < 0.1 ? `g${Math.floor(i / 2)}` : null, source_id: null, url: null,
      keywords: r() < 0.2 ? `${cap(pick(WORDS))}land · ${cap(pick(WORDS))}` : null,
    })
  }
  out.push({ ...out[0], place_id: 'SYN:MBNMS', name: 'Monterey Bay', collection: 'syn_coll_0', group_id: null, keywords: null })
  return out
}
const held: { rows: Record<string, unknown>[] } = { rows: [] }

// the index is these rows: no parquet is read
vi.mock('hyparquet', async (orig) => ({
  ...(await orig<typeof import('hyparquet')>()),
  parquetMetadata: () => ({ schema: [] }),
  parquetReadObjects: async () => held.rows,
}))

// what the place picker asks: one hit per place, a preferred collection, its over-fetch of 8 hits (8 * 8 + 40)
const PICKER = { group: true, prefer: ['syn_coll_0'], limit: 104 }
const QUERIES = (rows: Record<string, unknown>[]): Array<[string, object]> => [
  ['bay', PICKER], ['monterey', PICKER], ['montery', PICKER], ['santa barbara', PICKER], ['gulf of mexico', PICKER],
  [String(rows[4242].place_id), PICKER], ['', { collection: 'syn_coll_3', limit: 100 }],
]
const RUNS = 25

describe.runIf(process.env.OM_BENCH)(`search over ${N.toLocaleString('en-US')} synthetic rows`, () => {
  it('times each query (ms, after one warm-up search)', async () => {
    held.rows = synthRows()
    const { createClient } = await import('../src/client.js')
    const fetch = (async () => ({ ok: true, status: 200, statusText: 'OK', arrayBuffer: async () => new ArrayBuffer(8), json: async () => [] })) as unknown as typeof globalThis.fetch
    const c = createClient({ base: 'https://bench.test/', fetch })
    expect(await c.loadIndex()).toHaveLength(N + 1)
    const t0 = performance.now()
    await c.search('bay', PICKER)
    const first = performance.now() - t0
    const out: Record<string, string>[] = [{ query: '(first search, cold)', 'mean ms': first.toFixed(1), 'median ms': '', hits: '' }]
    for (const [q, opts] of QUERIES(held.rows)) {
      const times: number[] = []
      let hits = 0
      for (let i = 0; i < RUNS; i++) {
        const t = performance.now()
        hits = (await c.search(q, opts)).length
        times.push(performance.now() - t)
      }
      times.sort((a, b) => a - b)
      out.push({ query: JSON.stringify(q), 'mean ms': (times.reduce((s, x) => s + x, 0) / times.length).toFixed(1), 'median ms': times[RUNS >> 1].toFixed(1), hits: String(hits) })
    }
    console.table(out)
  }, 120_000)
})
