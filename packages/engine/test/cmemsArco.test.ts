// cmems-arco on the synthetic store (fixtures/arco, made by make_fixture.py): the series is the one om-extract's own
// `cell_means` gives over the same store as xarray decodes it, to the last bit (expected.json); then the catalogue, the
// time, the level and the failure rules, one test each
import { beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Feature, MultiPolygon } from 'geojson'
import {
  ArcoError, ENGINE_VERSION, boundMs, cfTimes, clearArcoCache, cmemsPlaceSeries, grainOf, levelIndex, pairwiseSum, periodOf,
  pickItem, seriesCsv, type ArcoOptions, type ArcoSeries,
} from '../src/cmemsArco.js'
import { ARCO_FIX, STAC, STORE, arcoFetch } from './helpers/arcoFetch.js'

interface Case { windows: number[][]; times: string[]; mean: (number | null)[]; sd: (number | null)[]; n: number[]; cells: number }
const EXP = JSON.parse(readFileSync(path.join(ARCO_FIX, 'expected.json'), 'utf8')) as {
  product: string; dataset: string; item: string; pairwise: { values: number[]; sum: number; running: number }; cases: Record<string, Case>
}
const PLACE = JSON.parse(readFileSync(path.join(ARCO_FIX, 'place.geojson'), 'utf8')) as Feature<MultiPolygon>
const PKG = JSON.parse(readFileSync(path.join(ARCO_FIX, '..', '..', 'package.json'), 'utf8')) as { version: string }
const NOW = () => new Date('2026-12-21T12:00:00Z')

const run = (o: Partial<ArcoOptions> = {}, fake = arcoFetch()) =>
  cmemsPlaceSeries({ product: EXP.product, dataset: EXP.dataset, variable: 'tos', geometry: PLACE, placeId: 'SYNTH:1', stacRoot: STAC, fetch: fake.fetch, now: NOW, ...o })

/** the series as om-extract's cell_means writes it: one entry a step */
const asCase = (s: ArcoSeries) => ({ times: s.rows.map((r) => r.time.slice(0, 10)), mean: s.rows.map((r) => r.mean), sd: s.rows.map((r) => r.sd), n: s.rows.map((r) => r.n), cells: s.cells })

beforeEach(() => clearArcoCache())

describe('cmemsPlaceSeries: the series om-extract computes, to the last bit', () => {
  for (const [name, o] of [
    ['tos_surface', {}], ['tos_level_1.5m', { depth: 1.5 }], ['tos_2024-06_to_2024-12', { start: '2024-06', end: '2024-12' }],
    ['chlx', { variable: 'chlx' }],
  ] as [string, Partial<ArcoOptions>][]) {
    it(`${name}: every step's mean, SD and cells with a value, the cells inside and the windows`, async () => {
      const s = await run(o)
      const exp = EXP.cases[name]
      expect(asCase(s)).toEqual({ times: exp.times, mean: exp.mean, sd: exp.sd, n: exp.n, cells: exp.cells })
      expect(s.provenance.windows).toEqual(exp.windows)
    })
  }
  it('a month: its period, its instant, and a step with no value has no mean', async () => {
    const s = await run({ variable: 'chlx' })
    expect(s.grain).toBe('month')
    expect(s.rows[7]).toEqual({ period: '2024-08', time: '2024-08-01T00:00:00.000Z', mean: null, sd: null, n: 0 })
    expect(s.rows[0].period).toBe('2024-01')
    expect(s.unit).toBe('mg m-3')
  })
})

describe('cmemsPlaceSeries: what it read, from where', () => {
  it('the provenance: the newest version of the dataset, its store, the level, the read time and the citation', async () => {
    const s = await run()
    expect(s.provenance).toMatchObject({
      product: 'SYNTH_PRODUCT_000_001', productTitle: 'Synthetic Ocean Reanalysis', doi: '10.0000/synth-00001',
      citation: 'E.U. Copernicus Marine Service Information; Synthetic Ocean Reanalysis; https://doi.org/10.0000/synth-00001',
      datasetId: 'synth_mod_glo_0.25deg_P1M-m', item: 'synth_mod_glo_0.25deg_P1M-m_202411', version: '202411', part: 'default',
      variable: 'tos', itemUrl: `${STAC}SYNTH_PRODUCT_000_001/synth_mod_glo_0.25deg_P1M-m_202411/dataset.stac.json`, store: STORE,
      asset: 'geoChunked', storeModified: 'Mon, 14 Dec 2026 03:07:49 GMT', readAt: '2026-12-21T12:00:00.000Z', placeId: 'SYNTH:1',
      grid: { lonStep: 0.25, latStep: 0.25 }, level: { index: 2, metres: Math.fround(0.494) },
      timeRange: ['2024-01-01T00:00:00.000Z', '2025-02-01T00:00:00.000Z'], engine: { name: '@oceanmetrics/engine/cmems-arco', version: PKG.version },
    })
    expect(s.unit).toBe('degrees_C')
  })
  it('reads only the chunks that hold the place: 3 time blocks x 6 tiles, of which 1 the store never wrote (403, counted as fill)', async () => {
    const fake = arcoFetch()
    const s = await run({}, fake)
    expect(s.provenance.chunks).toBe(18)
    expect(s.provenance.missingChunks).toBe(1)
    const data = fake.asked.filter((u) => u.includes('/tos/')).map((u) => u.split('?')[0].slice(STORE.length + 5)).sort()
    expect(data).toEqual(['0.1.0.0', '0.1.0.1', '0.1.1.0', '0.1.1.1', '0.1.2.0', '0.1.2.1', '1.1.0.0', '1.1.0.1', '1.1.1.0', '1.1.1.1', '1.1.2.0', '1.1.2.1', '2.1.0.0', '2.1.0.1', '2.1.1.0', '2.1.1.1', '2.1.2.0', '2.1.2.1'])
  })
  it('tags every request with the client, as the Copernicus Marine Toolbox tags its own, and never with a user', async () => {
    const fake = arcoFetch()
    await run({}, fake)
    expect(fake.asked.length).toBeGreaterThan(20)
    for (const u of fake.asked) expect(new URL(u).search).toBe(`?x-cop-client=oceanmetrics-engine&x-cop-client-version=${ENGINE_VERSION}`)
    clearArcoCache()
    const bare = arcoFetch()
    await run({ client: false }, bare)
    expect(bare.asked.every((u) => !u.includes('?'))).toBe(true)
  })
  it('reads the catalogue, the metadata and the axes once a page: a second variable asks only for its own chunks', async () => {
    const fake = arcoFetch()
    await run({}, fake)
    const before = fake.asked.length
    await run({ variable: 'chlx' }, fake)
    expect(fake.asked.slice(before).every((u) => u.includes('/chlx/'))).toBe(true)
  })
  it('says what it is doing, and the chunks as they land', async () => {
    const seen: string[] = []
    await run({ onProgress: (p) => seen.push(p.stage === 'chunks' ? `chunks ${p.done}/${p.total}` : p.stage) })
    expect(seen.slice(0, 4)).toEqual(['catalogue', 'metadata', 'cells', 'chunks 0/18'])
    expect(seen.at(-2)).toBe('chunks 18/18')
    expect(seen.at(-1)).toBe('done')
  })
  it('the CSV: one row a step, each saying what it is', async () => {
    const s = await run({ start: '2024-06', end: '2024-07' })
    const lines = seriesCsv(s).trimEnd().split('\n')
    expect(lines[0]).toBe('place_id,product,dataset_id,dataset_version,variable,unit,depth_m,period,mean,sd,n_cells')
    expect(lines[1]).toBe(`SYNTH:1,SYNTH_PRODUCT_000_001,synth_mod_glo_0.25deg_P1M-m,202411,tos,degrees_C,${Math.fround(0.494)},2024-06,${EXP.cases['tos_2024-06_to_2024-12'].mean[0]},${EXP.cases['tos_2024-06_to_2024-12'].sd[0]},73`)
    expect(lines.length).toBe(3)
  })
})

describe('cmemsPlaceSeries: what it refuses', () => {
  it('a place with no cell centre inside: no-cells, in om-extract words', async () => {
    const tiny = { type: 'Polygon' as const, coordinates: [[[21.01, 11.01], [21.1, 11.01], [21.1, 11.1], [21.01, 11.01]]] }
    await expect(run({ geometry: tiny })).rejects.toMatchObject({ name: 'ArcoError', code: 'no-cells', message: 'no grid cell centre falls inside the place polygon: the place is too small for this grid' })
  })
  it('a place whose cells are all land: no-values', async () => {
    const land = { type: 'Polygon' as const, coordinates: [[[22.2, 11.45], [22.3, 11.45], [22.3, 11.55], [22.2, 11.55], [22.2, 11.45]]] }
    await expect(run({ geometry: land })).rejects.toMatchObject({ code: 'no-values' })
  })
  it('a store that refuses every chunk is an error, never an empty series', async () => {
    const closed = arcoFetch((u) => (/\/tos\/\d/.test(u) ? 403 : null))
    await expect(run({}, closed)).rejects.toMatchObject({ code: 'refused', message: expect.stringContaining('holds none of the 18 chunks') })
  })
  it('a place over the chunk limit, before any chunk is read', async () => {
    const fake = arcoFetch()
    await expect(run({ maxChunks: 10 }, fake)).rejects.toMatchObject({ code: 'too-big', message: '18 chunks of synth_mod_glo_0.25deg_P1M-m_202411 hold this place (74 cells), over the 10 read at most in a browser' })
    expect(fake.asked.some((u) => u.includes('/tos/'))).toBe(false)
  })
  it('a variable the dataset does not have, and a dataset the product does not have', async () => {
    await expect(run({ variable: 'zos' })).rejects.toMatchObject({ code: 'not-found', message: 'synth_mod_glo_0.25deg_P1M-m_202411 has no variable zos (it has chlx, tos)' })
    await expect(run({ dataset: 'synth_mod_glo_0.25deg_P1D-x' })).rejects.toMatchObject({ code: 'not-found' })
  })
  it('a server error is asked again, then said with its host', async () => {
    let n = 0
    const flaky = arcoFetch((u) => (u.endsWith('.zmetadata') && n++ < 1 ? 503 : null))
    const s = await run({}, flaky)
    expect(s.cells).toBe(74)
    expect(flaky.asked.filter((u) => u.includes('.zmetadata')).length).toBe(2)
  })
  it('an abort stops it', async () => {
    const ac = new AbortController()
    const p = run({ signal: ac.signal, onProgress: (q) => { if (q.stage === 'chunks' && q.done === 3) ac.abort() } })
    await expect(p).rejects.toThrow()
  })
  it('ArcoError is an Error with a code', () => {
    const e = new ArcoError('too-big', 'x')
    expect(e).toBeInstanceOf(Error)
    expect([e.name, e.code, e.message]).toEqual(['ArcoError', 'too-big', 'x'])
  })
})

describe('the rules under it', () => {
  it('pairwiseSum is numpy\'s sum along a row (not a running sum)', () => {
    expect(pairwiseSum(EXP.pairwise.values)).toBe(EXP.pairwise.sum)
    expect(EXP.pairwise.values.reduce((a, b) => a + b, 0)).toBe(EXP.pairwise.running)
    expect(pairwiseSum([1, 2, 3])).toBe(6)
    expect(pairwiseSum([5, 1, 2, 3, 4], 1, 3)).toBe(6)
  })
  it('pickItem: the version named, else the newest version of the dataset, never a part or another dataset', () => {
    const links = [
      { rel: 'item', href: 'ds_P1M-m_202311/dataset.stac.json' }, { rel: 'item', href: 'ds_P1M-m_202406/dataset.stac.json' },
      { rel: 'item', href: 'ds_P1M-m_202411--ext--coords/dataset.stac.json' }, { rel: 'item', href: 'ds_P1D-m_202412/dataset.stac.json' },
      { rel: 'license', href: 'x' },
    ]
    expect(pickItem(links, 'ds_P1M-m')).toEqual({ item: 'ds_P1M-m_202406', href: 'ds_P1M-m_202406/dataset.stac.json', datasetId: 'ds_P1M-m', version: '202406', part: 'default' })
    expect(pickItem(links, 'ds_P1M-m', '202311')?.item).toBe('ds_P1M-m_202311')
    expect(pickItem(links, 'ds_P1M-m_202311')?.version).toBe('202311')
    expect(pickItem(links, 'ds_P1M-m_202411--ext--coords')).toMatchObject({ datasetId: 'ds_P1M-m', version: '202411', part: 'coords' })
    expect(pickItem(links, 'ds_P1M')).toBeNull()
  })
  it('cfTimes: hours since 1950 as Copernicus Marine writes them, and refuses another calendar', () => {
    expect(cfTimes([0, 24, 375960], 'hours since 1950-01-01', 'gregorian').map((t) => new Date(t).toISOString()))
      .toEqual(['1950-01-01T00:00:00.000Z', '1950-01-02T00:00:00.000Z', '1992-11-21T00:00:00.000Z'])
    expect(cfTimes([1.5], 'days since 2000-01-01 12:00:00')[0]).toBe(Date.UTC(2000, 0, 3, 0))
    expect(() => cfTimes([0], 'hours since 1950-01-01', 'noleap')).toThrow('calendar "noleap" is not read here')
    expect(() => cfTimes([0], 'months since 1950-01-01')).toThrow('time units "months since 1950-01-01" are not read here')
  })
  it('grainOf and periodOf: months, days, else the instant', () => {
    const m = [Date.UTC(2024, 0, 1), Date.UTC(2024, 1, 1), Date.UTC(2024, 2, 1)]
    expect(grainOf(m)).toBe('month')
    expect(grainOf([Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 2), Date.UTC(2024, 0, 3)])).toBe('day')
    expect(grainOf([Date.UTC(2024, 0, 16, 12), Date.UTC(2024, 1, 15)])).toBe('step')
    expect([periodOf(m[1], 'month'), periodOf(m[1], 'day'), periodOf(m[1] + 36e5, 'step')]).toEqual(['2024-02', '2024-02-01', '2024-02-01T01:00:00Z'])
  })
  it('boundMs: a start is the first instant of its period, an end the last', () => {
    expect(boundMs('2024', false)).toBe(Date.UTC(2024, 0, 1))
    expect(boundMs('2024', true)).toBe(Date.UTC(2025, 0, 1) - 1)
    expect(boundMs('2024-02', true)).toBe(Date.UTC(2024, 2, 1) - 1)
    expect(boundMs('2024-02-10', false)).toBe(Date.UTC(2024, 1, 10))
  })
  it('levelIndex: the surface is the level nearest 0 m, a depth the level nearest it, up or down the axis', () => {
    expect(levelIndex([-5.078, -1.556, -0.494])).toBe(2)
    expect(levelIndex([0.494, 1.54, 2.65], 'surface')).toBe(0)
    expect(levelIndex([-5.078, -1.556, -0.494], 2)).toBe(1)
    expect(levelIndex([0.494, 1.54, 2.65], 100)).toBe(2)
  })
  it('ENGINE_VERSION is the package version', () => {
    expect(ENGINE_VERSION).toBe(PKG.version)
  })
})
