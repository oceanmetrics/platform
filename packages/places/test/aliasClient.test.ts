import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient } from '../src/index'
import { serveFixtures } from './server'

// the client in front of a gazetteer in three states (test/fixtures/fx_alias, make_alias_fixtures.sh):
//   old   the legacy collection `places` (NMS:<CODE>) alone
//   both  the overlap: `places` and `noaa_sanctuaries` (ONMS:<CODE>)
//   new   `noaa_sanctuaries` alone, places/places.parquet still in the folder (the store keeps old files)
// each also holds fx_mpa, a copy of the Florida Keys under another id (one group_id with the sanctuary rows)
type State = 'old' | 'both' | 'new'
let srv: Awaited<ReturnType<typeof serveFixtures>>
beforeAll(async () => { srv = await serveFixtures() })
afterAll(() => srv.close())

const at = (state: State, over: Parameters<typeof createClient>[0] = {}) => createClient({
  base: srv.base + 'fx_alias/', layersUrl: srv.base + `fx_alias/layers_${state}.json`, indexUrl: srv.base + `fx_alias/index_${state}/places_index.parquet`, ...over,
})
const ref = (f: { id: string; collection: string } | null) => (f ? `${f.id} in ${f.collection}` : null)
/** the fixture files asked for since `from`, without the method and the range */
const asked = (from: number) => [...new Set(srv.requests.slice(from).map((r) => r.split(' ')[1].replace('fx_alias/', '')))]

describe('getPlace by an old id', () => {
  it('the index holds only the new id: NMS:FKNMS is read as ONMS:FKNMS, and no other collection is walked', async () => {
    const from = srv.requests.length
    const f = await at('new').getPlace('NMS:FKNMS')
    expect(ref(f)).toBe('ONMS:FKNMS in noaa_sanctuaries')
    expect(f!.properties.name).toBe('Florida Keys National Marine Sanctuary')
    expect(f!.geometry.type).toBe('Polygon')
    expect(asked(from).sort()).toEqual(['index_new/places_index.parquet', 'layers_new.json', 'noaa_sanctuaries/places.parquet'])
  })
  it('the index still holds the old id: the old row is returned, alone or beside the new one', async () => {
    expect(ref(await at('old').getPlace('NMS:FKNMS'))).toBe('NMS:FKNMS in places')
    expect(ref(await at('both').getPlace('NMS:FKNMS'))).toBe('NMS:FKNMS in places')
  })
  it('a new id is read as itself, and never as the legacy one', async () => {
    expect(ref(await at('both').getPlace('ONMS:FKNMS'))).toBe('ONMS:FKNMS in noaa_sanctuaries')
    expect(ref(await at('new').getPlace('ONMS:CINMS'))).toBe('ONMS:CINMS in noaa_sanctuaries')
    expect(await at('old').getPlace('ONMS:FKNMS')).toBeNull()
  })
  it('an old id no collection holds is null in every state', async () => {
    for (const s of ['old', 'both', 'new'] as const) expect(await at(s).getPlace('NMS:NOPE'), s).toBeNull()
  })
  it('an id that is not an alias reads no index: the lookup is as before', async () => {
    const from = srv.requests.length
    expect(ref(await at('new').getPlace('MPAI:FK1'))).toBe('MPAI:FK1 in fx_mpa')
    expect(asked(from).sort()).toEqual(['fx_mpa/places.parquet', 'layers_new.json'])
  })
  it('without an index the old id is tried as given, then as its canonical form', async () => {
    const c = at('new', { indexUrl: srv.base + 'fx_alias/no_such_index.parquet' })
    expect(ref(await c.getPlace('NMS:FKNMS'))).toBe('ONMS:FKNMS in noaa_sanctuaries')
  })
})

describe('getPlace pinned to a slug', () => {
  it('{ slug: "places" } while the manifest lists it and it holds the id: the old row', async () => {
    expect(ref(await at('old').getPlace('NMS:FKNMS', { slug: 'places' }))).toBe('NMS:FKNMS in places')
    expect(ref(await at('both').getPlace('NMS:FKNMS', { slug: 'places' }))).toBe('NMS:FKNMS in places')
  })
  it('{ slug: "places" } once the manifest lists only noaa_sanctuaries: the new row, and the old folder is never read', async () => {
    const from = srv.requests.length
    expect(ref(await at('new').getPlace('NMS:FKNMS', { slug: 'places' }))).toBe('ONMS:FKNMS in noaa_sanctuaries')
    expect(asked(from)).not.toContain('places/places.parquet')
  })
  it('an old id with the new slug, and a new id with the old slug, both read the new row', async () => {
    expect(ref(await at('new').getPlace('NMS:FKNMS', { slug: 'noaa_sanctuaries' }))).toBe('ONMS:FKNMS in noaa_sanctuaries')
    expect(ref(await at('both').getPlace('NMS:CINMS', { slug: 'noaa_sanctuaries' }))).toBe('ONMS:CINMS in noaa_sanctuaries')
    expect(ref(await at('new').getPlace('ONMS:FKNMS', { slug: 'places' }))).toBe('ONMS:FKNMS in noaa_sanctuaries')
  })
  it('the slug is canonicalised only when the id is not found there: a new id pinned to a listed places is looked up there first', async () => {
    const from = srv.requests.length
    expect(ref(await at('both').getPlace('ONMS:FKNMS', { slug: 'places' }))).toBe('ONMS:FKNMS in noaa_sanctuaries')
    expect(asked(from)).toContain('places/places.parquet')
  })
  it('a pinned lookup of another collection is unchanged', async () => {
    expect(ref(await at('new').getPlace('MPAI:FK1', { slug: 'fx_mpa' }))).toBe('MPAI:FK1 in fx_mpa')
    expect(await at('new').getPlace('NMS:FKNMS', { slug: 'fx_mpa' })).toBeNull()
  })
})

describe('samePlace by an old id', () => {
  const ids = (xs: { place_id: string }[]) => xs.map((x) => x.place_id)
  it('the index holds only the new id: the copies of ONMS:FKNMS, with or without the old slug', async () => {
    expect(ids(await at('new').samePlace('NMS:FKNMS'))).toEqual(['MPAI:FK1'])
    expect(ids(await at('new').samePlace('NMS:FKNMS', { slug: 'places' }))).toEqual(['MPAI:FK1'])
    expect(ids(await at('new').samePlace('ONMS:FKNMS'))).toEqual(['MPAI:FK1'])
  })
  it('the index still holds the old id: its own copies, the new row among them', async () => {
    expect(ids(await at('old').samePlace('NMS:FKNMS'))).toEqual(['MPAI:FK1'])
    expect(ids(await at('both').samePlace('NMS:FKNMS'))).toEqual(['MPAI:FK1', 'ONMS:FKNMS'])
  })
  it('a place without copies has none, by either id', async () => {
    expect(await at('new').samePlace('NMS:CINMS')).toEqual([])
    expect(await at('new').samePlace('NMS:NOPE')).toEqual([])
  })
})

describe('search', () => {
  const ids = (xs: { place_id: string }[]) => xs.map((x) => x.place_id)
  it('an old id as the query finds the new row', async () => {
    expect(ids(await at('new').search('NMS:FKNMS'))).toEqual(['ONMS:FKNMS'])
    expect(ids(await at('old').search('NMS:FKNMS'))).toEqual(['NMS:FKNMS'])
  })
  it('collection: "places" is noaa_sanctuaries once the index holds no row of places, and places itself while it does', async () => {
    expect(ids(await at('new').search('', { collection: 'places' }))).toEqual(['ONMS:FKNMS', 'ONMS:CINMS'])
    expect(ids(await at('both').search('', { collection: 'places' }))).toEqual(['NMS:FKNMS', 'NMS:CINMS'])
    expect(ids(await at('both').search('', { collection: ['places', 'fx_mpa'] }))).toEqual(['MPAI:FK1', 'NMS:FKNMS', 'NMS:CINMS'])
    expect(ids(await at('new').search('', { collection: 'fx_mpa' }))).toEqual(['MPAI:FK1'])
  })
  it('prefer: ["places"] prefers noaa_sanctuaries once the manifest lists no places, and places itself while it does', async () => {
    const top = async (s: State, prefer?: string[]) => {
      const [h] = await at(s).search('florida keys', { group: true, prefer })
      return `${h.place_id} also ${ids(h.also ?? []).join(',')}`
    }
    expect(await top('new')).toBe('MPAI:FK1 also ONMS:FKNMS')                              // by search_rank alone
    expect(await top('new', ['places'])).toBe('ONMS:FKNMS also MPAI:FK1')
    expect(await top('new', ['noaa_sanctuaries'])).toBe('ONMS:FKNMS also MPAI:FK1')
    expect(await top('both', ['places'])).toBe('NMS:FKNMS also MPAI:FK1,ONMS:FKNMS')
  })
})

describe('creditsFor by an old id', () => {
  const NEW = 'NOAA Office of National Marine Sanctuaries (fixture). Processed by Ocean Metrics.'
  const OLD = 'Legacy sanctuaries fixture. Processed by Ocean Metrics.'
  it('the index holds only the new id: the new row is credited, by id or by a pinned pair', async () => {
    expect(await at('new').creditsFor('NMS:FKNMS')).toBe(NEW)
    expect(await at('new').creditsFor({ collection: 'places', place_id: 'NMS:FKNMS' })).toBe(NEW)
    expect(await at('new').creditsFor({ place_id: 'NMS:CINMS' })).toBe(NEW)
  })
  it('the index still holds the old id: the old row is credited', async () => {
    expect(await at('both').creditsFor('NMS:FKNMS')).toBe(OLD)
    expect(await at('both').creditsFor({ collection: 'places', place_id: 'NMS:FKNMS' })).toBe(OLD)
  })
  it('an id no row holds is skipped', async () => {
    expect(await at('new').creditsFor('NMS:NOPE')).toBe('')
  })
})
