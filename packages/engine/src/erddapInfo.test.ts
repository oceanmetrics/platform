import { describe, expect, it } from 'vitest'
import { toDataset } from './dataset.js'
import { durationOf, ErddapSourceError, erddapInfoUrl, infoAxes, infoVariables, parseErddapInfo, readErddapDataset } from './erddapInfo.js'
import type { InfoTable } from './extent.js'

// info tables written by hand in ERDDAP's form (`info/<id>/index.json`: Row Type, Variable Name, Attribute Name, Data Type,
// Value; the forms of coastwatch's jplMURSST41 and NOAA_DHW, read 2026-12-22): a daily grid, a descending grid on 0..360,
// a grid with a depth axis, a table, and grids the map cannot place
const table = (rows: string[][]): InfoTable => ({ table: { columnNames: ['Row Type', 'Variable Name', 'Attribute Name', 'Data Type', 'Value'], rows } })
const G = (a: string, v: string) => ['attribute', 'NC_GLOBAL', a, 'String', v]
const dim = (name: string, info: string, range: string, extra: string[][] = []) => [['dimension', name, '', 'double', info], ['attribute', name, 'actual_range', 'double', range], ...extra]
const v = (name: string, dims: string, units: string, long: string) => [['variable', name, '', 'double', dims], ['attribute', name, 'long_name', 'String', long], ['attribute', name, 'units', 'String', units]]
const TIME = dim('time', 'nValues=8967, evenlySpaced=false, averageSpacing=1 day 0h 0m 19s', '1.022922E9, 1.7977572E9', [['attribute', 'time', 'units', 'String', 'seconds since 1970-01-01T00:00:00Z']])

const SST = table([
  G('creator_name', 'JPL MUR SST project'), G('creator_url', 'https://podaac.jpl.nasa.gov/'), G('infoUrl', 'https://podaac.jpl.nasa.gov/dataset/MUR-JPL-L4-GLOB-v4.1'),
  G('institution', 'NASA JPL'), G('license', 'Free of charge, with acknowledgement.'), G('summary', 'A daily SST grid.'), G('title', 'Synthetic SST, Global, 0.01°, Daily'),
  ...TIME,
  ...dim('latitude', 'nValues=17999, evenlySpaced=true, averageSpacing=0.01', '-89.99, 89.99'),
  ...dim('longitude', 'nValues=36000, evenlySpaced=true, averageSpacing=0.01', '-179.99, 180.0'),
  ...v('analysed_sst', 'time, latitude, longitude', 'degree_C', 'Analysed Sea Surface Temperature'),
  ...v('mask', 'time, latitude, longitude', '1', 'Sea/Land Field Composite Mask'),
])
const DHW = table([
  G('institution', 'NOAA Coral Reef Watch (CRW)'), G('title', 'Synthetic DHW, 0..360'),
  ...dim('time', 'nValues=15228, evenlySpaced=false, averageSpacing=1 day 0h 1m 2s', '4.812048E8, 1.797768E9'),
  ...dim('latitude', 'nValues=3600, evenlySpaced=true, averageSpacing=-0.049999999999999996', '-89.975, 89.975'),
  ...dim('longitude', 'nValues=7200, evenlySpaced=true, averageSpacing=0.049999999999999996', '0.025, 359.975'),
  ...v('CRW_DHW', 'time, latitude, longitude', 'Celsius weeks', 'degree heating week'),
])
const DEPTH = table([
  G('title', 'Synthetic ocean model, monthly'),
  ...dim('time', 'nValues=24, evenlySpaced=false, averageSpacing=30 days 10h 30m 0s', '1.6094592E9, 1.6699968E9'),
  ...dim('depth', 'nValues=3, evenlySpaced=false, averageSpacing=49.5', '0.5, 99.5', [['attribute', 'depth', 'units', 'String', 'm'], ['attribute', 'depth', 'positive', 'String', 'down']]),
  ...dim('latitude', 'nValues=100, evenlySpaced=true, averageSpacing=0.25', '10.125, 34.875'),
  ...dim('longitude', 'nValues=100, evenlySpaced=true, averageSpacing=0.25', '170.125, 194.875'),
  ...v('thetao', 'time, depth, latitude, longitude', 'degrees_C', 'Temperature'),
])
const BASE = 'https://coastwatch.example.org/erddap'

describe('the info table', () => {
  it('its axes in order, with the count, the signed spacing and the range', () => {
    expect(infoAxes(DHW)).toEqual([
      { name: 'time', n: 15228, spacing: null, range: [481204800, 1797768000], units: null, positive: null },
      { name: 'latitude', n: 3600, spacing: -0.049999999999999996, range: [-89.975, 89.975], units: null, positive: null },
      { name: 'longitude', n: 7200, spacing: 0.049999999999999996, range: [0.025, 359.975], units: null, positive: null },
    ])
    expect(infoAxes(DEPTH)[1]).toEqual({ name: 'depth', n: 3, spacing: 49.5, range: [0.5, 99.5], units: 'm', positive: 'down' })
  })
  it('its data variables with their dimensions, unit and words', () => {
    expect(infoVariables(SST)).toEqual([
      { name: 'analysed_sst', dims: ['time', 'latitude', 'longitude'], units: 'degree_C', longName: 'Analysed Sea Surface Temperature', standardName: null },
      { name: 'mask', dims: ['time', 'latitude', 'longitude'], units: '1', longName: 'Sea/Land Field Composite Mask', standardName: null },
    ])
  })
  it('a spacing in days as an ISO 8601 duration', () => {
    expect([1.0002, 8.0055, 30.44, 365.25, 0.25, 1 / 24, 3.5, 0, undefined, NaN].map(durationOf)).toEqual(['P1D', 'P8D', 'P1M', 'P1Y', 'PT6H', 'PT1H', 'P4D', null, null, null])
  })
})

describe('the info table as the gazetteer\'s collection', () => {
  it('a daily grid: title, extent, step, variables, providers and links, as toDataset reads them', () => {
    const c = parseErddapInfo(SST, { base: `${BASE}/`, datasetId: 'jplMURSST41', cors: true, formats: ['parquet', 'json'] })
    expect([c.id, c.title, c.description, c.license, c['erddap:license']]).toEqual(['erddap/jplMURSST41', 'Synthetic SST, Global, 0.01°, Daily', 'A daily SST grid.', 'other', 'Free of charge, with acknowledgement.'])
    expect(c.extent).toEqual({ spatial: { bbox: [[-180, -89.99, 180, 89.99]] }, temporal: { interval: [['2002-06-01T09:00:00Z', '2026-12-20T09:00:00Z']] } })
    expect(c['cube:dimensions']).toEqual({
      time: { type: 'temporal', extent: ['2002-06-01T09:00:00Z', '2026-12-20T09:00:00Z'], step: 'P1D' },
      latitude: { type: 'spatial', axis: 'y', extent: [-89.99, 89.99], step: 0.01, reference_system: 4326 },
      longitude: { type: 'spatial', axis: 'x', extent: [-179.99, 180], step: 0.01, reference_system: 4326 },
    })
    expect(c['cube:variables']).toEqual({
      analysed_sst: { dimensions: ['time', 'latitude', 'longitude'], type: 'data', unit: 'degree_C', description: 'Analysed Sea Surface Temperature' },
      mask: { dimensions: ['time', 'latitude', 'longitude'], type: 'data', unit: '1', description: 'Sea/Land Field Composite Mask' },
    })
    expect(c.providers).toEqual([
      { name: 'JPL MUR SST project', roles: ['producer'], url: 'https://podaac.jpl.nasa.gov/' },
      { name: 'coastwatch.example.org (ERDDAP)', roles: ['host'], url: BASE },
    ])
    expect(c.links).toEqual([
      { rel: 'about', href: 'https://podaac.jpl.nasa.gov/dataset/MUR-JPL-L4-GLOB-v4.1', title: "The producer's page of the dataset" },
      { rel: 'via', href: `${BASE}/griddap/jplMURSST41.html`, title: 'The dataset on its ERDDAP' },
    ])
    const ds = toDataset(c)
    expect([ds.baseUrl, ds.datasetId, ds.protocol, ds.cors, ds.format, ds.lonRange, ds.latDescending, ds.timeStep, ds.depth]).toEqual([
      BASE, 'jplMURSST41', 'griddap', true, 'parquet', [-179.99, 180], false, 'P1D', undefined,
    ])
    expect(ds.variables.map((x) => [x.name, x.unit])).toEqual([['analysed_sst', 'degree_C'], ['mask', '1']])
  })
  it('a server without CORS (or without Parquet) is read as JSON rows: toDataset gives format jsonp', () => {
    expect(toDataset(parseErddapInfo(SST, { base: BASE, datasetId: 'x', cors: false })).format).toBe('jsonp')
    expect(toDataset(parseErddapInfo(SST, { base: BASE, datasetId: 'x', cors: true, formats: ['json'] })).format).toBe('jsonp')
  })
  it('a descending latitude and a 0..360 longitude are kept as the server has them; the box is in -180..180', () => {
    const c = parseErddapInfo(DHW, { base: BASE, datasetId: 'NOAA_DHW', cors: true })
    expect([c['erddap:lat_descending'], c['erddap:lon_range'], c.extent.spatial.bbox[0]]).toEqual([true, [0.025, 359.975], [-180, -89.975, 180, 89.975]])
    expect(c.providers[0]).toEqual({ name: 'NOAA Coral Reef Watch (CRW)', roles: ['producer'] })
    expect(c.links.map((l) => l.rel)).toEqual(['via'])
  })
  it('a regional grid across the antimeridian on 0..360 has a box with w > e', () => {
    expect(parseErddapInfo(DEPTH, { base: BASE, datasetId: 'model', cors: true }).extent.spatial.bbox[0]).toEqual([170.125, 10.125, -165.125, 34.875])
  })
  it('a depth axis: its levels when read, the one nearest the surface as the level sliced; its range when not read', () => {
    const c = parseErddapInfo(DEPTH, { base: BASE, datasetId: 'model', cors: true, levels: [0.5, 10, 99.5] })
    expect(c['cube:dimensions'].depth).toEqual({ type: 'spatial', axis: 'z', extent: [0.5, 99.5], values: [0.5, 10, 99.5], unit: 'm', positive: 'down' })
    expect([c['erddap-places:depth'], c['cube:dimensions'].time.step, toDataset(c).depth]).toEqual([0.5, 'P1M', 0.5])
    expect(parseErddapInfo(DEPTH, { base: BASE, datasetId: 'model', cors: true })['cube:dimensions'].depth).not.toHaveProperty('values')
  })
  it('a table, a grid with no time, axes not named latitude and longitude, axes in another order: refused in a sentence', () => {
    const tab = table([G('title', 'Buoys'), ...v('time', '', 'seconds since 1970-01-01T00:00:00Z', 'Time'), ...v('wtmp', '', 'degree_C', 'SST')])
    const err = (t: InfoTable) => { try { parseErddapInfo(t, { base: BASE, datasetId: 'd', cors: true }); return null } catch (e) { return [(e as ErddapSourceError).code, (e as Error).message] } }
    expect(err(tab)).toEqual(['not-grid', 'd is a table (tabledap), not a grid: only griddap datasets draw as a map layer.'])
    const tail = ': the map draws grids on time, latitude and longitude, with at most one depth axis between time and latitude.'
    const noTime = table([...dim('latitude', 'nValues=2', '0, 1'), ...dim('longitude', 'nValues=2', '0, 1'), ...v('elevation', 'latitude, longitude', 'm', 'Elevation')])
    expect(err(noTime)).toEqual(['unsupported', `d has no time axis (its axes are latitude, longitude)${tail}`])
    const latLon = table([...TIME, ...dim('lat', 'nValues=2', '0, 1'), ...dim('lon', 'nValues=2', '0, 1'), ...v('sst', 'time, lat, lon', 'K', 'SST')])
    expect(err(latLon)).toEqual(['unsupported', `d has no axes named latitude and longitude (its axes are time, lat, lon)${tail}`])
    const swapped = table([...TIME, ...dim('longitude', 'nValues=2', '0, 1'), ...dim('latitude', 'nValues=2', '0, 1'), ...v('sst', 'time, longitude, latitude', 'K', 'SST')])
    expect(err(swapped)).toEqual(['unsupported', `d has its axes in the order time, longitude, latitude${tail}`])
    expect(err(table([]))).toEqual(['unreadable', "coastwatch.example.org answered, but not with ERDDAP's information about d."])
  })
})

describe('readErddapDataset', () => {
  const PAR = new Uint8Array([80, 65, 82, 49, 0, 0])
  const levels = { table: { columnNames: ['depth'], rows: [[0.5], [10], [99.5]] } }
  function server(o: { cors?: 'ok' | 'none' | 404 | 500 | 'junk'; parquet?: boolean; jsonp?: boolean } = {}) {
    const asked: string[] = []
    const answer = async (u: string) => {
      if (u.endsWith('/info/model/index.json')) return o.cors === 404 ? new Response('Resource not found', { status: 404 }) : o.cors === 500 ? new Response('', { status: 500 }) : new Response(o.cors === 'junk' ? '<html>' : JSON.stringify(DEPTH))
      if (u.includes('.parquet?latitude%5B0%5D')) return o.parquet ? new Response(PAR) : new Response('unsupported', { status: 400 })
      if (u.includes('.json?depth%5B(0.5):1:(99.5)%5D')) return new Response(JSON.stringify(levels))
      return new Response('', { status: 404 })
    }
    const cors = (async (u: string) => { asked.push(`cors ${u}`); if (o.cors === 'none') throw new TypeError('Failed to fetch'); return answer(u) }) as unknown as typeof fetch
    const jsonp = (async (u: string) => { asked.push(`jsonp ${u}`); if (o.jsonp === false) throw new TypeError('no JSONP answer'); return answer(u) }) as unknown as typeof fetch
    return { cors, jsonp, asked }
  }
  it('with CORS: the info, a Parquet probe and the depth levels, all through the given fetch', async () => {
    const s = server({ parquet: true })
    const r = await readErddapDataset(BASE, 'model', { fetch: s.cors, jsonp: s.jsonp })
    expect([r.cors, r.fetch === s.cors, r.collection['erddap:formats'], r.collection['cube:dimensions'].depth.values]).toEqual([true, true, ['parquet', 'json'], [0.5, 10, 99.5]])
    expect(s.asked).toEqual([
      `cors ${erddapInfoUrl(BASE, 'model')}`, `cors ${BASE}/griddap/model.parquet?latitude%5B0%5D`, `cors ${BASE}/griddap/model.json?depth%5B(0.5):1:(99.5)%5D`,
    ])
    expect(toDataset(r.collection).format).toBe('parquet')
  })
  it('with CORS but no Parquet: the slices are JSON rows', async () => {
    const s = server({ parquet: false })
    expect(toDataset((await readErddapDataset(BASE, 'model', { fetch: s.cors, jsonp: s.jsonp })).collection).format).toBe('jsonp')
  })
  it('without CORS: the same requests as JSONP, which becomes the fetch for the server; no Parquet probe', async () => {
    const s = server({ cors: 'none' })
    const r = await readErddapDataset(BASE, 'model', { fetch: s.cors, jsonp: s.jsonp })
    expect([r.cors, r.fetch === s.jsonp, r.collection['erddap:cors'], toDataset(r.collection).format]).toEqual([false, true, false, 'jsonp'])
    expect(s.asked).toEqual([`cors ${erddapInfoUrl(BASE, 'model')}`, `jsonp ${erddapInfoUrl(BASE, 'model')}`, `jsonp ${BASE}/griddap/model.json?depth%5B(0.5):1:(99.5)%5D`])
  })
  it('the failures in sentences: no such dataset, no answer a browser can read, another status, not ERDDAP\'s answer', async () => {
    const read = (o: Parameters<typeof server>[0]) => { const s = server(o); return readErddapDataset(BASE, 'model', { fetch: s.cors, jsonp: s.jsonp }) }
    await expect(read({ cors: 404 })).rejects.toMatchObject({ code: 'not-found', message: 'coastwatch.example.org has no dataset model.' })
    await expect(read({ cors: 'none', jsonp: false })).rejects.toMatchObject({
      code: 'no-access', message: 'coastwatch.example.org did not answer for model: it may be down or have no dataset of that name, or it allows neither CORS nor JSONP, one of which a browser needs to read it.',
    })
    await expect(read({ cors: 500 })).rejects.toMatchObject({ code: 'http', message: 'coastwatch.example.org answered HTTP 500 for the information about model.' })
    await expect(read({ cors: 'junk' })).rejects.toMatchObject({ code: 'unreadable' })
  })
})
