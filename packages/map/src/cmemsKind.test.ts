import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CMEMS_SOURCE, cmemsKind, cmemsSlot } from './cmemsKind.js'
import type { CmemsSlot } from './cmemsKind.js'
import { parseLayerKey, registerSlotKind, slotFor } from './slot.js'

// the slot over a fake fetch (the product's capabilities, its legend) and a fake map: what it adds, the month it asks, what it says
const P = 'GLOBAL_MULTIYEAR_BGC_001_029'
const DS = 'cmems_mod_glo_bgc_my_0.25deg_P1M-m'
const months = ['1993-01', '2026-09', '2026-10']
const XML = `<Capabilities><Contents><Layer queryable="1"><ows:Identifier>${P}/${DS}_202406/chl</ows:Identifier>`
  + `<Style isDefault="true"><ows:Identifier>cmap:algae</ows:Identifier></Style>`
  + `<Dimension><ows:Identifier>time</ows:Identifier>${months.map(m => `<Value>${m}-01T00:00:00Z</Value>`).join('')}</Dimension>`
  + `<Dimension><ows:Identifier>elevation</ows:Identifier><Default>-0.5057600140571594</Default><Value>-5902.0576171875</Value><Value>-109.7</Value><Value>-0.5057600140571594</Value></Dimension>`
  + `<VariableInformation><Name>Total Chlorophyll</Name><Unit>mg m-3</Unit><MinimumValue>0.0026</MinimumValue><MaximumValue>0.66</MaximumValue></VariableInformation></Layer></Contents></Capabilities>`
const LEGEND = { continuous: { valueMin: 0.0026, valueMax: 0.66, units: 'mg m-3', cmap: { colorMap: Array.from({ length: 4 }, () => [0, 128, 0]) } } }
// the real slice of a product (fixtures/cmems/)
const fixture = (p: string) => readFileSync(new URL(`../fixtures/cmems/${p}.xml`, import.meta.url), 'utf8')

function fakeFetch(o: { caps?: string | number; legend?: boolean } = {}) {
  const asked: string[] = []
  const f = (async (u: string) => {
    asked.push(u)
    if (u.includes('GetCapabilities')) {
      if (typeof o.caps === 'number') return new Response(`<ExceptionReport><Exception>Dataset ${P} not found</Exception></ExceptionReport>`, { status: o.caps })
      return new Response(o.caps ?? XML)
    }
    if (u.includes('GetLegend')) return o.legend === false ? new Response('', { status: 500 }) : new Response(JSON.stringify(LEGEND))
    if (u.includes('GetFeatureInfo')) return new Response(JSON.stringify({ features: [{ properties: { lat: 24.75, lon: -82.25, value: 0.1, units: 'mg m-3' } }] }))
    return new Response('', { status: 404 })
  }) as unknown as typeof fetch
  return { f, asked }
}

function fakeMap() {
  const sources = new Map<string, { tiles: string[]; maxzoom: number; setTiles(t: string[]): void }>()
  const layers: { id: string; before?: string; paint: Record<string, unknown> }[] = []
  const handlers: ((e: unknown) => void)[] = []
  const m = {
    addSource: (id: string, s: { tiles: string[]; maxzoom: number }) => { const src = { ...s, setTiles(t: string[]) { src.tiles = t } }; sources.set(id, src) },
    addLayer: (l: { id: string; paint: Record<string, unknown> }, before?: string) => layers.push({ ...l, before }),
    getLayer: (id: string) => layers.find(l => l.id === id) ?? (id === 'land' ? {} : undefined),
    getSource: (id: string) => sources.get(id),
    removeLayer: (id: string) => layers.splice(layers.findIndex(l => l.id === id), 1),
    removeSource: (id: string) => sources.delete(id),
    on: (_: string, h: (e: unknown) => void) => handlers.push(h),
    off: (_: string, h: (e: unknown) => void) => handlers.splice(handlers.indexOf(h), 1),
    fire: (e: unknown) => handlers.forEach(h => h(e)),
  }
  return { m, sources, layers, handlers }
}

const tick = () => new Promise(r => setTimeout(r, 0))
const spec = { kind: 'cmems' as const, id: DS, variable: 'chl' }

describe('the cmems slot', () => {
  it('mounts one raster source and layer (ids slot:cmems) under the layer asked, at the month of t, from the dataset that holds it', async () => {
    const { f } = fakeFetch()
    const s = (await cmemsKind(spec, { fetch: f })) as CmemsSlot
    const { m, sources, layers } = fakeMap()
    s.mount(m as never, 'land', '2026-09-01')
    expect(layers.map(l => [l.id, l.before])).toEqual([[CMEMS_SOURCE, 'land']])
    expect(layers[0].paint['raster-opacity']).toBe(0.8)
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toContain(`LAYER=${P}%2F${DS}_202406%2Fchl&STYLE=cmap%3Aalgae`)
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toMatch(/TIME=2026-09-01T00%3A00%3A00Z$/)
    expect(sources.get(CMEMS_SOURCE)!.maxzoom).toBe(4)
    expect(s.drawn()).toEqual({ dataset: `${DS}_202406`, month: '2026-09', clamped: null })
    expect(s.level()).toBe('at the surface (0.51 m)')
    expect(s.credit).toContain('https://doi.org/10.48670/moi-00019')
    expect([s.id, s.kind, s.title]).toEqual([`cmems:${DS}:chl`, 'cmems', 'Total Chlorophyll, Global Ocean Biogeochemistry Hindcast'])
  })
  it('a new t asks the same source for other tiles; a month past the record draws the last and says so', async () => {
    const s = (await cmemsKind(spec, { fetch: fakeFetch().f })) as CmemsSlot
    const { m, sources } = fakeMap()
    s.mount(m as never, null, null)
    expect(s.drawn()?.month).toBe('2026-10')
    s.update('2026-12-01')
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toContain('TIME=2026-10-01')
    expect(s.drawn()).toMatchObject({ month: '2026-10', clamped: 'end' })
    expect(s.legend()?.t).toBe('2026-10-01')
  })
  it('a depth draws the listed level nearest it, at mount or by update; null goes back to the top level', async () => {
    const s = await cmemsSlot(spec, { fetch: fakeFetch().f, depth: 100 })
    const { m, sources } = fakeMap()
    s.mount(m as never, null, '2026-09')
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toMatch(/&ELEVATION=-109.7$/)
    expect([s.depth(), s.level()]).toEqual([109.7, 'at 110 m depth'])
    expect(s.depths()).toEqual([0.5057600140571594, 109.7, 5902.0576171875])
    s.update({ depth: 6000 })
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toMatch(/&ELEVATION=-5902.0576171875$/)
    expect(s.drawn()?.month).toBe('2026-09')
    s.update({ t: '2026-10', depth: null })
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).not.toContain('ELEVATION')
    expect([s.depth(), s.level(), s.drawn()?.month]).toEqual([0.5057600140571594, 'at the surface (0.51 m)', '2026-10'])
  })
  it('a 2-D field has no depths, and a depth asked changes nothing', async () => {
    const s = await cmemsSlot({ id: 'cmems_mod_glo_phy_anfc_0.083deg_P1M-m', variable: 'sob' }, { fetch: fakeFetch({ caps: fixture('GLOBAL_ANALYSISFORECAST_PHY_001_024') }).f, depth: 100 })
    const { m, sources } = fakeMap()
    s.mount(m as never, null, '2026-11')
    expect([s.depths(), s.depth(), s.level()]).toEqual([[], null, 'at the sea floor'])
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).not.toContain('ELEVATION')
  })
  it('an analysis-forecast layer draws from its own dataset (the real slice): its record, its grid\'s zoom, its title', async () => {
    const s = await cmemsSlot({ id: 'cmems_mod_glo_phy_anfc_0.083deg_P1M-m', variable: 'sialb' }, { fetch: fakeFetch({ caps: fixture('GLOBAL_ANALYSISFORECAST_PHY_001_024'), legend: false }).f })
    const { m, sources } = fakeMap()
    s.mount(m as never, null, '2020-01')
    expect(s.drawn()).toEqual({ dataset: 'cmems_mod_glo_phy_anfc_0.083deg_P1M-m_202406', month: '2022-06', clamped: 'start' })
    expect(sources.get(CMEMS_SOURCE)!.maxzoom).toBe(6)
    expect(s.title).toBe('Mean albedo over sea ice, Global Ocean Physics Analysis and Forecast')
    expect(s.credit).toBe('E.U. Copernicus Marine Service Information; Global Ocean Physics Analysis and Forecast; https://doi.org/10.48670/moi-00016; tiles from Copernicus Marine\'s WMTS')
    expect(s.legend()?.units).toBe('%')
    expect(s.scale()).toBe('colours viridis from 0.066 to 0.82 %, the range set by Copernicus Marine (capabilities)')
  })
  it('the colours come from GetLegend; without it the range is the capabilities\' and there is no ramp', async () => {
    const a = (await cmemsKind(spec, { fetch: fakeFetch().f })) as CmemsSlot
    a.mount(fakeMap().m as never, null, null)
    await tick(); await tick()
    expect(a.legend()?.ramp).toEqual({ min: 0.0026, max: 0.66, colors: Array(9).fill(`\u0023${'008000'}`) })
    expect(a.scale()).toBe('colours algae from 0.0026 to 0.66 mg/m³, the range set by Copernicus Marine (GetLegend)')
    const b = (await cmemsKind(spec, { fetch: fakeFetch({ legend: false }).f })) as CmemsSlot
    b.mount(fakeMap().m as never, null, null)
    await tick(); await tick()
    expect(b.legend()?.ramp).toBeNull()
    expect(b.scale()).toContain('(capabilities)')
  })
  it('a palette the server draws: the tiles and the legend in it, at mount or by setRamp; another, or null, is the layer\'s own (0.5.0)', async () => {
    const { f, asked } = fakeFetch()
    const { m, sources } = fakeMap()
    const s = (await cmemsKind(spec, { fetch: f, palette: 'haline' } as never)) as CmemsSlot
    s.mount(m as never, null, null)
    await tick(); await tick()
    expect(s.palettes).toContain('haline')
    expect(s.palettes).not.toContain('deep')
    expect(s.ramp()).toBe('haline')
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toContain('STYLE=cmap%3Ahaline')
    expect(asked.filter(u => u.includes('GetLegend')).at(-1)).toContain('STYLE=cmap%3Ahaline')
    expect(s.scale()).toContain('colours haline')
    s.setRamp('balance')
    await tick(); await tick()
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toContain('STYLE=cmap%3Abalance')
    expect(asked.filter(u => u.includes('GetLegend')).at(-1)).toContain('STYLE=cmap%3Abalance')
    s.setRamp('balance_r')                                            // reversed: the style's `inverse`
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toContain('STYLE=cmap%3Abalance%2Cinverse')
    expect(s.ramp()).toBe('balance_r')
    s.setRamp('deep')                                                 // Copernicus Marine draws it in its own palette
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toContain('STYLE=cmap%3Aalgae')
    expect(s.ramp()).toBe('algae')
    s.setRamp('thermal'); s.setRamp(null)
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toContain('STYLE=cmap%3Aalgae')
  })
  it('a custom range: the tiles and the legend asked over it (the style\'s range:), said as a custom range; null is the layer\'s own (0.9.0)', async () => {
    const { f, asked } = fakeFetch()
    const { m, sources } = fakeMap()
    const s = (await cmemsKind(spec, { fetch: f, range: [0.01, 1] } as never)) as CmemsSlot
    s.mount(m as never, null, null)
    await tick(); await tick()
    expect(s.range()).toEqual([0.01, 1])
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toContain('STYLE=cmap%3Aalgae%2Crange%3A0.01%2F1')
    expect(asked.filter(u => u.includes('GetLegend')).at(-1)).toContain('range%3A0.01%2F1')
    expect(s.scale()).toBe('colours algae from 0.010 to 1.00 mg/m³, a custom range, drawn by Copernicus Marine')
    s.setRamp('haline')                                               // a palette keeps the range
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toContain('STYLE=cmap%3Ahaline%2Crange%3A0.01%2F1')
    s.setRange([0.5, 0.2])                                            // not a range: the layer's own
    expect(s.range()).toBeNull()
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).not.toContain('range')
    s.setRange([2, 30])
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toContain('range%3A2%2F30')
    expect(s.ownRange()).toEqual([0.0026, 0.66])                     // the layer's own range beside the custom one (0.10.0)
    s.setRange(null)
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toContain('STYLE=cmap%3Ahaline&')
    await tick(); await tick()
    expect(s.scale()).toContain('the range set by Copernicus Marine (GetLegend)')
  })
  it('a tile the server refuses is said once in the legend, with "no data:" so the app offers Retry; a retry clears it', async () => {
    const s = (await cmemsKind(spec, { fetch: fakeFetch().f })) as CmemsSlot
    const { m, layers } = fakeMap()
    s.mount(m as never, null, '2026-09')
    m.fire({ sourceId: 'p0', error: new Error('x') })
    expect(s.legend()?.problem).toBeNull()
    m.fire({ sourceId: CMEMS_SOURCE, error: Object.assign(new Error('AJAXError: Bad Gateway (502): https://x'), { status: 502 }) })
    expect(s.legend()?.problem).toBe('no data: wmts.marine.copernicus.eu answered HTTP 502')
    s.retry()
    expect(s.legend()?.problem).toBeNull()
    expect(layers).toHaveLength(1)
  })
  it('unmount takes away what mount added and stops listening', async () => {
    const s = (await cmemsKind(spec, { fetch: fakeFetch().f })) as CmemsSlot
    const { m, layers, sources, handlers } = fakeMap()
    s.mount(m as never, null, null)
    s.unmount(m as never)
    expect([layers.length, sources.size, handlers.length]).toEqual([0, 0, 0])
  })
  it('a server without the product, or a variable it does not offer, fails the slot in plain words', async () => {
    await expect(cmemsKind(spec, { fetch: fakeFetch({ caps: 500 }).f })).rejects.toThrow('wmts.marine.copernicus.eu does not have this dataset right now')
    await expect(cmemsKind({ ...spec, variable: 'thetao' }, { fetch: fakeFetch().f })).rejects.toThrow('is not one of the Copernicus Marine layers offered here')
    await expect(cmemsKind({ ...spec, variable: 'o2' }, { fetch: fakeFetch().f })).rejects.toThrow('does not have this dataset right now')
  })
  it('the legend line says the month drawn, and a month moved into the record; under the scrubber the month only when not moved', async () => {
    const s = (await cmemsKind(spec, { fetch: fakeFetch({ legend: false }).f })) as CmemsSlot
    s.mount(fakeMap().m as never, null, '2026-09-01')
    expect(s.legendLine('Sep 2026')).toBe('Layer: Total Chlorophyll, Global Ocean Biogeochemistry Hindcast at Sep 2026 · at the surface (0.51 m) · tiles drawn by Copernicus Marine for the whole ocean, not cut to the places · colours algae from 0.0026 to 0.66 mg/m³, the range set by Copernicus Marine (capabilities)')
    expect(s.monthText()).toBe('Sep 2026')
    s.update('2027-03-01')
    expect(s.legendLine('Mar 2027')).toMatch(/ · Mar 2027 is past the record of this layer: its last month, Oct 2026, is drawn$/)
    expect(s.monthText()).toBeNull()
  })
  it('the click line: the value in the layer\'s unit at the month, or why there is none', async () => {
    const s = (await cmemsKind(spec, { fetch: fakeFetch().f })) as CmemsSlot
    s.mount(fakeMap().m as never, null, '2026-09-01')
    expect(await s.valueLine(-82.2, 24.7, (la, lo) => `${la}/${lo}`)).toBe('Cell: 0.10 mg/m³ in Sep 2026 · 24.75/-82.25 (Copernicus Marine GetFeatureInfo)')
    // the server not answering the click
    const t = (await cmemsKind(spec, { fetch: fakeFetch().f })) as CmemsSlot
    t.mount(fakeMap().m as never, null, '2026-09-01')
    t.valueAt = async () => { throw new TypeError('Failed to fetch') }
    expect(await t.valueLine(0, 0, () => '')).toBe('Cell: wmts.marine.copernicus.eu did not answer')
    // nothing drawn yet: no month to ask at
    const u = (await cmemsKind(spec, { fetch: fakeFetch().f })) as CmemsSlot
    expect(await u.valueLine(0, 0, () => '')).toBe('Cell: no value here (land, or outside the record)')
  })
  it('the value under a click, at the month and depth drawn', async () => {
    const { f, asked } = fakeFetch()
    const s = await cmemsSlot(spec, { fetch: f, depth: 120 })
    s.mount(fakeMap().m as never, null, '2026-09')
    expect(await s.valueAt(-82.2, 24.7)).toEqual({ value: 0.1, units: 'mg m-3', lat: 24.75, lon: -82.25 })
    expect(asked.at(-1)).toContain('TILEMATRIX=4&')
    expect(asked.at(-1)).toMatch(/TIME=2026-09-01T00%3A00%3A00Z&ELEVATION=-109.7$/)
  })
  it('the product\'s capabilities are asked once for every slot of the page', async () => {
    const { f, asked } = fakeFetch()
    await cmemsSlot(spec, { fetch: f })
    await cmemsSlot(spec, { fetch: f })
    expect(asked.filter(u => u.includes('GetCapabilities'))).toHaveLength(1)
  })
  it('registers under the package\'s registry: a cmems: key parses and slotFor makes the slot', async () => {
    registerSlotKind('cmems', cmemsKind)
    const key = parseLayerKey(`cmems:${DS}:chl`)
    expect(key).toEqual({ kind: 'cmems', id: DS, variable: 'chl' })
    expect((await slotFor(key!, { fetch: fakeFetch().f })).title).toBe('Total Chlorophyll, Global Ocean Biogeochemistry Hindcast')
  })
})

// a product read at run time (0.6.0), over the hand-written excerpt of fixtures/cmems-runtime/: a key of it draws when the slot
// is told its product, and a daily layer draws the day of t
describe('the cmems slot of a product read at run time (0.6.0)', () => {
  const RP = 'SYNTH_MULTIYEAR_PHY_999_001'
  const RDAY = 'cmems_mod_syn_phy_my_4.2km_P1D-m'
  const caps = readFileSync(new URL(`../fixtures/cmems-runtime/${RP}.xml`, import.meta.url), 'utf8')
  const stac = readFileSync(new URL('../fixtures/cmems-runtime/product.stac.json', import.meta.url), 'utf8')
  function runtimeFetch() {
    const asked: string[] = []
    const f = (async (u: string) => {
      asked.push(u)
      if (u.includes('GetCapabilities')) return u.includes(RP) ? new Response(caps) : new Response('<ExceptionReport><Exception>Product X not found</Exception></ExceptionReport>', { status: 500 })
      if (u.includes('product.stac.json')) return new Response(stac)
      if (u.includes('GetLegend')) return new Response(JSON.stringify(LEGEND))
      if (u.includes('GetFeatureInfo')) return new Response(JSON.stringify({ features: [{ properties: { lat: 36.02, lon: 14.98, value: 15.25, units: 'degrees_C' } }] }))
      return new Response('', { status: 404 })
    }) as unknown as typeof fetch
    return { f, asked }
  }
  it('a key not in the catalog is refused without its product, and read with it', async () => {
    const day = { kind: 'cmems' as const, id: RDAY, variable: 'thetao' }
    await expect(cmemsSlot({ ...day, variable: 'nope' }, { fetch: runtimeFetch().f })).rejects.toThrow(`${RDAY}:nope is not one of the Copernicus Marine layers offered here`)
    await expect(cmemsSlot(day, { fetch: runtimeFetch().f, product: 'OTHER_PRODUCT_001_002' })).rejects.toThrow('Copernicus Marine has no product OTHER_PRODUCT_001_002')
    await expect(cmemsSlot({ ...day, variable: 'nope' }, { fetch: runtimeFetch().f, product: RP })).rejects.toThrow(`${RDAY}:nope is not a monthly or daily map layer of ${RP}`)
    const s = await cmemsSlot(day, { fetch: runtimeFetch().f, product: RP })
    expect([s.id, s.title]).toEqual([`cmems:${RDAY}:thetao`, 'Temperature, Synthetic Physics Reanalysis, daily'])
    expect(s.credit).toBe("E.U. Copernicus Marine Service Information; Synthetic Physics Reanalysis; https://doi.org/10.0000/synth-001; tiles from Copernicus Marine's WMTS")
  })
  it('a daily layer draws the day of t at its time of day, a month at its first day, a day past the record at the last, and says so in days', async () => {
    const { f, asked } = runtimeFetch()
    const s = await cmemsSlot({ id: RDAY, variable: 'thetao' }, { fetch: f, product: RP })
    const { m, sources } = fakeMap()
    s.mount(m as never, null, '2020-07-15')
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toMatch(/TIME=2020-07-15T00%3A00%3A00Z$/)
    expect(sources.get(CMEMS_SOURCE)!.maxzoom).toBe(7)
    expect(s.drawn()).toEqual({ dataset: `${RDAY}_202311`, month: '2020-07', day: '2020-07-15', clamped: null })
    expect([s.legend()?.t, s.monthText()]).toEqual(['2020-07-15', '15 Jul 2020'])
    s.update('2020-08')
    expect(s.drawn()?.day).toBe('2020-08-01')
    s.update({ t: '2026-12-20', depth: 12 })
    expect(s.drawn()).toMatchObject({ day: '2021-06-30', clamped: 'end' })
    expect(sources.get(CMEMS_SOURCE)!.tiles[0]).toMatch(/TIME=2021-06-30T00%3A00%3A00Z&ELEVATION=-10.536567687988281$/)
    expect(s.legendLine('20 Dec 2026')).toContain('20 Dec 2026 is past the record of this layer: its last day, 30 Jun 2021, is drawn')
    expect([s.level(), s.depths()]).toEqual(['at 10.5 m depth', [1.0182366371154785, 10.536567687988281, 107.37889862060547]])
    expect(await s.valueLine(15, 36, (la, lo) => `${la}, ${lo}`)).toBe('Cell: 15.25 °C on 30 Jun 2021 · 36.02, 14.98 (Copernicus Marine GetFeatureInfo)')
    expect(asked.at(-1)).toMatch(/TIME=2021-06-30T00%3A00%3A00Z&ELEVATION=-10.536567687988281$/)
  })
  it('a product kept for the page needs no option; its monthly layer draws from the multi-year dataset and its interim twin', async () => {
    const { f } = runtimeFetch()
    await cmemsSlot({ id: RDAY, variable: 'bottomT' }, { fetch: f, product: RP })
    const s = await cmemsSlot({ id: 'cmems_mod_syn_phy_my_4.2km_P1M-m', variable: 'thetao' }, { fetch: f })
    s.mount(fakeMap().m as never, null, '2024-03')
    expect(s.drawn()).toEqual({ dataset: 'cmems_mod_syn_phy_myint_4.2km_P1M-m_202311', month: '2021-07', clamped: 'gap' })
    s.update(null)
    expect(s.drawn()).toEqual({ dataset: 'cmems_mod_syn_phy_myint_4.2km_P1M-m_202311', month: '2026-10', clamped: null })
  })
})
