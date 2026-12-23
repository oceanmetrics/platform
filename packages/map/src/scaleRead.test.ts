import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FOOTER_BYTES, readDatasetRange, readPlaceRange, scaleReads } from './scaleRead.js'
import { findStatsItem, itemPlaceName, statsItemId, statsItemUrls, statsRecordUrl } from './statsItem.js'
import { SCALE_WHY } from './scale.js'

const ROOT = 'https://storage.example/gazetteer/stats/'
// synthetic statistics files as om-extract writes them (fixtures/stats/: a DATE, the daily lowest and highest cell, the two
// means; with the footer's column statistics, without them, the means alone), written by hyparquet-writer
const fixture = (n: string) => { const b = readFileSync(new URL(`../fixtures/stats/${n}.parquet`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }
const at = (place: string) => ({ item: `${ROOT}items/dhw_5km_CRW_SST_${place.replace(':', '-')}.json`, file: `${ROOT}dhw_5km/CRW_SST/${place}.parquet` })
const item = (place: string, o: { categorical?: boolean; title?: string } = {}) => ({
  properties: {
    title: o.title ?? 'Florida Keys National Marine Sanctuary \u2014 CRW_SST (dhw_5km)',
    'erddap-places:dataset_id': 'dhw_5km', 'erddap-places:variable': 'CRW_SST', 'erddap-places:place_id': place, 'erddap-places:categorical': !!o.categorical,
  },
  assets: { data: { href: `../dhw_5km/CRW_SST/${place}.parquet` } },
})
/** a store of url -> JSON, bytes (a suffix or byte range honoured, Content-Range set, as the storage host does) or a status; else 404 */
function store(files: Record<string, unknown>) {
  const asked: string[] = []
  const fetchFn = (async (url: string, init?: RequestInit) => {
    const range = new Headers(init?.headers).get('Range')
    asked.push(range ? `${url} ${range}` : url)
    const v = files[url]
    if (v === undefined) return new Response('{"error":"not found"}', { status: 404 })
    if (typeof v === 'number') return new Response('', { status: v })
    if (v instanceof ArrayBuffer) {
      const n = v.byteLength
      const suffix = range?.match(/^bytes=-(\d+)$/), span = range?.match(/^bytes=(\d+)-(\d+)$/)
      const [a, b] = suffix ? [Math.max(0, n - Number(suffix[1])), n] : span ? [Number(span[1]), Number(span[2]) + 1] : [0, n]
      return range ? new Response(v.slice(a, b), { status: 206, headers: { 'Content-Range': `bytes ${a}-${b - 1}/${n}` } }) : new Response(v)
    }
    return new Response(JSON.stringify(v))
  }) as unknown as typeof fetch
  return { fetchFn, asked }
}
const unit = (place: string, fetchFn: typeof fetch, ids = [place]) => ({ root: ROOT, dataset: 'dhw_5km', variable: 'CRW_SST', ids, fetch: fetchFn })

describe('the statistics Item of a unit (moved from the places site)', () => {
  it('has no colon in its id', () => expect(statsItemId('dhw_5km', 'CRW_SST', 'ONMS:FKNMS')).toBe('dhw_5km_CRW_SST_ONMS-FKNMS'))
  it('is asked under each id in order', () => {
    expect(statsItemUrls(ROOT, 'dhw_5km', 'CRW_SST', ['ONMS:FKNMS', 'NMS:FKNMS'])).toEqual([
      { url: `${ROOT}items/dhw_5km_CRW_SST_ONMS-FKNMS.json`, placeId: 'ONMS:FKNMS' },
      { url: `${ROOT}items/dhw_5km_CRW_SST_NMS-FKNMS.json`, placeId: 'NMS:FKNMS' },
    ])
  })
  it('its parquet is its data asset inside the root, else the documented path', () => {
    const it0 = (href?: string) => ({ properties: { 'erddap-places:dataset_id': 'dhw_5km', 'erddap-places:variable': 'CRW_SST', 'erddap-places:place_id': 'ONMS:FKNMS' }, assets: { data: { href } } })
    expect(statsRecordUrl(ROOT, `${ROOT}items/x.json`, it0('../dhw_5km/CRW_SST/ONMS:FKNMS.parquet'))).toBe(`${ROOT}dhw_5km/CRW_SST/ONMS:FKNMS.parquet`)
    expect(statsRecordUrl(ROOT, `${ROOT}items/x.json`, it0('../../elsewhere/x.parquet'))).toBe(`${ROOT}dhw_5km/CRW_SST/ONMS:FKNMS.parquet`)
    expect(statsRecordUrl(ROOT, `${ROOT}items/x.json`, it0())).toBe(`${ROOT}dhw_5km/CRW_SST/ONMS:FKNMS.parquet`)
  })
  it('is the first id that has one; none when no id has one (404 or 403); another failure is thrown', async () => {
    const s = store({ [at('NMS:FKNMS').item]: item('NMS:FKNMS') })
    expect((await findStatsItem(ROOT, 'dhw_5km', 'CRW_SST', ['ONMS:FKNMS', 'NMS:FKNMS'], s.fetchFn))?.placeId).toBe('NMS:FKNMS')
    expect(await findStatsItem(ROOT, 'dhw_5km', 'CRW_SST', ['MRGID:1'], store({ [at('MRGID:1').item]: 403 }).fetchFn)).toBeNull()
    await expect(findStatsItem(ROOT, 'dhw_5km', 'CRW_SST', ['MRGID:1'], store({ [at('MRGID:1').item]: 500 }).fetchFn)).rejects.toThrow('HTTP 500')
  })
  it('names its place in its title', () => {
    expect(itemPlaceName('Florida Keys National Marine Sanctuary \u2014 CRW_SST (dhw_5km)', 'dhw_5km', 'CRW_SST')).toBe('Florida Keys National Marine Sanctuary')
    expect([itemPlaceName('CRW_SST statistics', 'dhw_5km', 'CRW_SST'), itemPlaceName('X \u2014 sst (mur)', 'dhw_5km', 'CRW_SST'), itemPlaceName(undefined, 'a', 'b')]).toEqual([null, null, null])
  })
})

describe('the place\'s whole record', () => {
  it('is the lowest and highest daily cell value, from the footer alone: the Item, then one suffix range request', async () => {
    const u = at('ONMS:FKNMS'), s = store({ [u.item]: item('ONMS:FKNMS'), [u.file]: fixture('footer') })
    expect(await readPlaceRange(unit('ONMS:FKNMS', s.fetchFn))).toEqual({ min: 14.47, max: 33.6, basis: 'cell', first: '1985-04-01', last: '2026-12-20', name: 'Florida Keys National Marine Sanctuary', placeId: 'ONMS:FKNMS' })
    expect(s.asked).toEqual([u.item, `${u.file} bytes=-${FOOTER_BYTES}`])
  })
  it('reads the columns of a file written without column statistics', async () => {
    const u = at('ONMS:FKNMS'), s = store({ [u.item]: item('ONMS:FKNMS'), [u.file]: fixture('nostats') })
    expect(await readPlaceRange(unit('ONMS:FKNMS', s.fetchFn))).toMatchObject({ min: 14.47, max: 33.6, basis: 'cell', first: '1985-04-01', last: '2026-12-20' })
  })
  it('is the area-weighted daily mean\'s range when the file has no cell columns', async () => {
    const u = at('ONMS:FKNMS'), s = store({ [u.item]: item('ONMS:FKNMS'), [u.file]: fixture('means') })
    expect(await readPlaceRange(unit('ONMS:FKNMS', s.fetchFn))).toMatchObject({ min: 23.1, max: 29.9, basis: 'mean_wt' })
  })
  it('is carried from an earlier id, and says which', async () => {
    const u = at('NMS:FGBNMS'), s = store({ [u.item]: item('NMS:FGBNMS', { title: 'Flower Garden Banks \u2014 CRW_SST (dhw_5km)' }), [u.file]: fixture('footer') })
    expect(await readPlaceRange(unit('ONMS:FGBNMS', s.fetchFn, ['ONMS:FGBNMS', 'NMS:FGBNMS']))).toMatchObject({ name: 'Flower Garden Banks', placeId: 'NMS:FGBNMS' })
  })
  it('is not had: none published, shares by class, an Item whose file is missing', async () => {
    expect(await readPlaceRange(unit('MRGID:1', store({}).fetchFn))).toEqual({ why: SCALE_WHY.noStats })
    expect(await readPlaceRange(unit('MRGID:1', store({ [at('MRGID:1').item]: item('MRGID:1', { categorical: true }) }).fetchFn))).toEqual({ why: SCALE_WHY.categorical })
    expect(await readPlaceRange(unit('MRGID:1', store({ [at('MRGID:1').item]: item('MRGID:1') }).fetchFn))).toEqual({ why: SCALE_WHY.noStats })
  })
})

describe('the whole dataset', () => {
  const info = (rows: string[][]) => ({ table: { columnNames: ['Row Type', 'Variable Name', 'Attribute Name', 'Data Type', 'Value'], rows } })
  const E = 'https://erddap.example/erddap'
  it('is ERDDAP\'s display range, asked on the route given', async () => {
    const s = store({ [`${E}/info/dhw_5km/index.json`]: info([['attribute', 'CRW_SST', 'colorBarMinimum', 'double', '-2.0'], ['attribute', 'CRW_SST', 'colorBarMaximum', 'double', '34.0']]) })
    expect(await readDatasetRange({ baseUrl: `${E}/`, dataset: 'dhw_5km', variable: 'CRW_SST', unit: 'Celsius', fetch: s.fetchFn })).toEqual({ min: -2, max: 34, source: 'colorBar', converted: false })
    expect(s.asked).toEqual([`${E}/info/dhw_5km/index.json`])
  })
  it('is not had without a server or a range; a server that fails is thrown', async () => {
    expect(await readDatasetRange({ baseUrl: '', dataset: 'x', variable: 'v' })).toEqual({ why: SCALE_WHY.datasetFailed })
    expect(await readDatasetRange({ baseUrl: E, dataset: 'x', variable: 'v', fetch: store({ [`${E}/info/x/index.json`]: info([]) }).fetchFn })).toEqual({ why: SCALE_WHY.noDatasetRange })
    await expect(readDatasetRange({ baseUrl: E, dataset: 'x', variable: 'v', fetch: store({}).fetchFn })).rejects.toThrow('HTTP 404')
  })
})

describe('what the reader loads', () => {
  it('fzstd only by import(), for a file read by its columns: never with the footer, never statically', () => {
    const src = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8')
    for (const f of ['./scaleRead.ts', './parquetFile.ts', './statsItem.ts']) {
      expect(src(f)).not.toMatch(/^import [^\n]*(fzstd|parquetCodecs)/m)
    }
    expect(src('./scaleRead.ts')).toContain("await import('./parquetCodecs.js')")
  })
})

describe('the page\'s reads', () => {
  it('keep an answer: a unit is read once', async () => {
    const u = at('ONMS:FKNMS'), s = store({ [u.item]: item('ONMS:FKNMS'), [u.file]: fixture('footer') })
    const reads = scaleReads()
    await reads.place(unit('ONMS:FKNMS', s.fetchFn))
    await reads.place(unit('ONMS:FKNMS', s.fetchFn))
    expect(s.asked.filter((x) => x === u.item)).toHaveLength(1)
  })
  it('say a failure and forget it, so the next ask reads again', async () => {
    const u = at('ONMS:FKNMS'), reads = scaleReads()
    expect(await reads.place(unit('ONMS:FKNMS', store({ [u.item]: 500 }).fetchFn))).toEqual({ why: SCALE_WHY.statsFailed })
    expect(await reads.place(unit('ONMS:FKNMS', store({ [u.item]: item('ONMS:FKNMS'), [u.file]: fixture('footer') }).fetchFn))).toMatchObject({ min: 14.47 })
    const E = 'https://erddap.example/erddap'
    expect(await reads.dataset({ baseUrl: E, dataset: 'x', variable: 'v', fetch: store({}).fetchFn })).toEqual({ why: SCALE_WHY.datasetFailed })
  })
})
