import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { allLayers, capabilitiesUrl, cmemsProblem, daysOf, exceptionText, familyOf, featureInfoUrl, featureValue, layersOf, legendRamp, legendUrl, monthsOf, tilePixel, tileTemplate, cmemsDraws, paletteOf, styleFor, withStyleRange, CMEMS_PALETTES } from './cmemsWmts.js'

// a product's capabilities, cut down to their shape as served on 2026-12-20 (two versions of the monthly dataset, a daily one, its interim twin)
const layer = (id: string, times: string[], elev: string | null, def = 'cmap:thermal') => `<Layer queryable="1"><ows:Identifier>${id}</ows:Identifier><ows:Title>t</ows:Title>`
  + `<Style isDefault="false"><ows:Identifier>${def},logScale</ows:Identifier></Style><Style isDefault="true"><ows:Identifier>${def}</ows:Identifier><LegendURL/></Style>`
  + `<Format>image/png</Format><Dimension><ows:Identifier>time</ows:Identifier><ows:UOM>ISO8601</ows:UOM><Default>x</Default>${times.map(t => `<Value>${t}</Value>`).join('')}</Dimension>`
  + (elev ? `<Dimension><ows:Identifier>elevation</ows:Identifier><UnitSymbol>m</UnitSymbol><Default>${elev}</Default><Value>-5000</Value><Value>${elev}</Value></Dimension>` : '')
  + `<ows:Metadata><VariableInformation><Id>v</Id><Unit>degrees_C</Unit><MinimumValue>-1.79</MinimumValue><MaximumValue>29.43</MaximumValue></VariableInformation></ows:Metadata></Layer>`
const P = 'GLOBAL_MULTIYEAR_PHY_001_030'
const XML = `<Capabilities><Contents>`
  + layer(`${P}/cmems_mod_glo_phy_my_0.083deg_P1M-m_202211/thetao`, ['1993-01-01T00:00:00Z'], '-0.49')
  + layer(`${P}/cmems_mod_glo_phy_my_0.083deg_P1M-m_202311/thetao`, ['1993-01-01T00:00:00Z', '1993-02-01T00:00:00Z', '2026-10-01T00:00:00Z'], '-0.49402499198913574')
  + layer(`${P}/cmems_mod_glo_phy_my_0.083deg_P1M-m_202311/zos`, ['1993-01-01T00:00:00Z'], null, 'cmap:viridis')
  + layer(`${P}/cmems_mod_glo_phy_my_0.083deg_P1D-m_202311/thetao`, ['1993-01-01T00:00:00Z/2026-10-31T00:00:00Z/P1D'], '-0.49')
  + layer(`${P}/cmems_mod_glo_phy_myint_0.083deg_P1M-m_202311/thetao`, ['2026-11-01T00:00:00Z/2027-01-01T00:00:00Z/P1M'], '-0.49')
  + `</Contents></Capabilities>`
const FAMS = ['cmems_mod_glo_phy_my_0.083deg_P1M-m', 'cmems_mod_glo_phy_myint_0.083deg_P1M-m']

// the real slice (fixtures/cmems/, trimmed from the capabilities read 2026-12-21)
const fixture = (p: string) => readFileSync(new URL(`../fixtures/cmems/${p}.xml`, import.meta.url), 'utf8')

describe('the capabilities', () => {
  it('asks the product\'s own capabilities (one request, every dataset of the product)', () => {
    expect(capabilitiesUrl(P)).toBe(`https://wmts.marine.copernicus.eu/teroWmts/${P}?service=WMTS&request=GetCapabilities`)
  })
  it('reads the months of a list of instants and of a P1M range; a daily range gives none', () => {
    expect(monthsOf(['1993-02-01T00:00:00Z', '1993-01-01T00:00:00Z'])).toEqual(['1993-01', '1993-02'])
    expect(monthsOf(['2026-11-01T00:00:00Z/2027-02-01T00:00:00Z/P1M'])).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
    expect(monthsOf(['1993-01-01T00:00:00Z/2026-10-31T00:00:00Z/P1D'])).toEqual([])
  })
  it('drops a dataset\'s version suffix, and nothing else', () => {
    expect(familyOf('cmems_mod_glo_phy_my_0.083deg_P1M-m_202311')).toBe('cmems_mod_glo_phy_my_0.083deg_P1M-m')
    expect(familyOf('cmems_mod_glo_phy_my_0.083deg_P1M-m')).toBe('cmems_mod_glo_phy_my_0.083deg_P1M-m')
  })
  it('finds the variable\'s monthly layers of my and myint, the latest version of each, with style, range, unit, months and levels', () => {
    const ls = layersOf(XML, 'thetao', FAMS)
    expect(ls.map(l => l.dataset)).toEqual(['cmems_mod_glo_phy_my_0.083deg_P1M-m_202311', 'cmems_mod_glo_phy_myint_0.083deg_P1M-m_202311'])
    expect(ls[0]).toEqual({
      id: `${P}/cmems_mod_glo_phy_my_0.083deg_P1M-m_202311/thetao`, product: P, dataset: 'cmems_mod_glo_phy_my_0.083deg_P1M-m_202311', variable: 'thetao',
      name: 't', standardName: null, style: 'cmap:thermal', min: -1.79, max: 29.43, units: 'degrees_C', months: ['1993-01', '1993-02', '2026-10'],
      elevation: -0.49402499198913574, elevations: [-0.49402499198913574, -5000], days: null, period: null,
    })
    expect(ls[1].months).toEqual(['2026-11', '2026-12', '2027-01'])
  })
  it('a 2-D variable has no elevation; a variable the product lacks gives nothing', () => {
    expect(layersOf(XML, 'zos', FAMS)[0]).toMatchObject({ style: 'cmap:viridis', elevation: null, elevations: [] })
    expect(layersOf(XML, 'chl', FAMS)).toEqual([])
  })
  it('names a variable by the capabilities\' Name and CF standard name, and lists its levels from the surface down (the real slice)', () => {
    const so = allLayers(fixture(P)).find(l => l.id === `${P}/cmems_mod_glo_phy_my_0.083deg_P1M-m_202311/so`)!
    expect(so).toMatchObject({ name: 'Salinity', standardName: 'sea_water_salinity', units: '1e-3', style: 'cmap:haline', elevation: -0.49402499198913574 })
    expect(so.elevations).toEqual([-0.49402499198913574, -1.5413750410079956, -2.6456689834594727, -5274.7841796875, -5727.9169921875])
    expect(so.months).toEqual(['1993-01', '1993-02', '2026-09', '2026-10'])
    const kd = allLayers(fixture('GLOBAL_ANALYSISFORECAST_BGC_001_028')).find(l => l.variable === 'kd')!
    expect([kd.name, kd.units, kd.dataset]).toEqual(['Diffuse attenuation coeff of light in sea water, averaged over the 400-500 nm range', 'm-1', 'cmems_mod_glo_bgc-optics_anfc_0.25deg_P1M-m_202311'])
  })
  it('without a Name, a layer is named by its title\'s words, the dataset and the variable dropped', () => {
    const x = `<Layer><ows:Identifier>A/d_202311/sob</ows:Identifier><ows:Title>d_202311 - Sea bottom salinity (sob)</ows:Title></Layer>`
    expect(allLayers(x)[0].name).toBe('Sea bottom salinity')
  })
})

// a colour as the ramp gives it (no hex literal in the source, as in the Dashboards viewer the code came from)
const hex = (h: string) => `\u0023${h}`

describe('the requests', () => {
  const l = { id: `${P}/cmems_mod_glo_phy_my_0.083deg_P1M-m_202311/thetao`, style: 'cmap:thermal' }
  it('the tile template: KVP GetTile, EPSG:3857, PNG, the month', () => {
    expect(tileTemplate(l, '2026-06-01T00:00:00Z')).toBe('https://wmts.marine.copernicus.eu/teroWmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0'
      + `&LAYER=${P}%2Fcmems_mod_glo_phy_my_0.083deg_P1M-m_202311%2Fthetao&STYLE=cmap%3Athermal&FORMAT=image%2Fpng`
      + '&TILEMATRIXSET=EPSG%3A3857&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&TIME=2026-06-01T00%3A00%3A00Z')
  })
  it('a level other than the default is asked with ELEVATION (the server draws the listed level; measured 2026-12-21)', () => {
    expect(tileTemplate(l, '2026-06-01T00:00:00Z', -1062.43994140625)).toMatch(/&TIME=2026-06-01T00%3A00%3A00Z&ELEVATION=-1062.43994140625$/)
    expect(tileTemplate(l, '2026-06-01T00:00:00Z', null)).not.toContain('ELEVATION')
  })
  it('the legend as JSON with FORMAT encoded once (the capabilities\' double-encoded form is refused)', () => {
    expect(legendUrl(l)).toBe(`https://wmts.marine.copernicus.eu/teroWmts?SERVICE=WMTS&REQUEST=GetLegend&LAYER=${P}%2Fcmems_mod_glo_phy_my_0.083deg_P1M-m_202311%2Fthetao&STYLE=cmap%3Athermal&FORMAT=application%2Fjson`)
  })
  it('samples the GetLegend colour map evenly over its range', () => {
    const map = Array.from({ length: 256 }, (_, i) => [i, 0, 255 - i])
    const r = legendRamp({ continuous: { valueMin: 0.0026, valueMax: 0.66, units: 'mg m-3', cmap: { colorMap: map } } }, 3)
    expect(r).toEqual({ min: 0.0026, max: 0.66, colors: ['0000ff', '80007f', 'ff0000'].map(hex), units: 'mg m-3' })
    expect(legendRamp({ discrete: {} })).toBeNull()
    expect(legendRamp(null)).toBeNull()
  })
  it('the tile and pixel of a point (the Florida Keys tile of the measured request at zoom 6)', () => {
    expect(tilePixel(-81.575, 24.475, 6)).toMatchObject({ col: 17, row: 27 })
    expect(tilePixel(-180, 0, 1)).toEqual({ col: 0, row: 1, i: 0, j: 0 })
    expect(tilePixel(180, -90, 2)).toMatchObject({ col: 0, row: 3, j: 255 })
  })
  it('GetFeatureInfo at a point, JSON, at the level drawn', () => {
    const u = featureInfoUrl(l, '2026-06-01T00:00:00Z', -81.575, 24.475, 6)
    expect(u).toContain('REQUEST=GetFeatureInfo')
    expect(u).toContain('&TILEMATRIX=6&TILEROW=27&TILECOL=17&I=')
    expect(u).toMatch(/&INFOFORMAT=application%2Fjson&TIME=2026-06-01T00%3A00%3A00Z$/)
    expect(featureInfoUrl(l, '2026-06-01T00:00:00Z', -81.575, 24.475, 6, -100)).toMatch(/&ELEVATION=-100$/)
  })
  it('reads the value and the cell centre from the properties, not the [lat, lon] point', () => {
    const j = { type: 'FeatureCollection', features: [{ geometry: { type: 'Point', coordinates: [24.75, -82.25] }, properties: { lat: 24.75, lon: -82.25, value: 0.1069, units: 'mg m-3' } }] }
    expect(featureValue(j)).toEqual({ value: 0.1069, units: 'mg m-3', lat: 24.75, lon: -82.25 })
    expect(featureValue({ features: [{ properties: { lat: 1, lon: 2, value: null } }] })).toBeNull()
    expect(featureValue({ features: [] })).toBeNull()
  })
})

describe('a failure as the legend says it', () => {
  it('a layer or dataset the server does not know', () => {
    expect(cmemsProblem(new Error('GetCapabilities error: Dataset X not found (HTTP 500)'))).toBe('wmts.marine.copernicus.eu does not have this dataset right now')
    expect(cmemsProblem(new Error('Layer GLOBAL/nope/thetao not found in catalogue (HTTP 400)'))).toBe('wmts.marine.copernicus.eu does not have this dataset right now')
  })
  it('a status, from our words or from MapLibre\'s AJAXError, never the url\'s numbers', () => {
    expect(cmemsProblem(new Error('Invalid time coord (HTTP 400)'))).toBe('wmts.marine.copernicus.eu answered HTTP 400')
    expect(cmemsProblem(Object.assign(new Error('AJAXError: Service Unavailable (503): https://wmts.marine.copernicus.eu/teroWmts?TILEMATRIX=6&TILEROW=27'), { status: 503 }))).toBe('wmts.marine.copernicus.eu answered HTTP 503')
  })
  it('no answer at all', () => {
    expect(cmemsProblem(new TypeError('Failed to fetch'))).toBe('wmts.marine.copernicus.eu did not answer')
  })
  it('the text of an OGC exception report, else the status', () => {
    expect(exceptionText('<ExceptionReport><Exception exceptionCode="x">Dataset Y not found</Exception></ExceptionReport>', 500)).toBe('Dataset Y not found (HTTP 500)')
    expect(exceptionText('<html>oops</html>', 502)).toBe('HTTP 502')
  })
})


describe('a custom range in the style (map 0.9.0)', () => {
  it('replaces the style\'s range: or adds one, after its other options', () => {
    expect(withStyleRange('cmap:thermal', [20, 30])).toBe('cmap:thermal,range:20/30')
    expect(withStyleRange('cmap:algae,logScale,range:0.01/10', [0.1, 5])).toBe('cmap:algae,logScale,range:0.1/5')
    expect(withStyleRange('cmap:thermal', [-1.5, 0.1 + 0.2])).toBe('cmap:thermal,range:-1.5/0.3')
  })
  it('a pair that is not a range leaves the style as it is', () => {
    expect([withStyleRange('cmap:thermal', [30, 20]), withStyleRange('cmap:thermal', [1, 1]), withStyleRange('cmap:thermal', [Number.NaN, 1])]).toEqual(['cmap:thermal', 'cmap:thermal', 'cmap:thermal'])
  })
  it('styleFor: the palette asked, then the range', () => {
    expect(styleFor({ style: 'cmap:algae,range:0.01/10' }, 'haline_r', [0.1, 1])).toBe('cmap:haline,inverse,range:0.1/1')
    expect(styleFor({ style: 'cmap:algae' }, null, null)).toBe('cmap:algae')
  })
})

describe('the palette in the style (map 0.5.0)', () => {
  it('the palette asked in place of the layer\'s own, reversed by `inverse`, its other options kept', () => {
    expect(styleFor({ style: 'cmap:algae' }, 'haline')).toBe('cmap:haline')
    expect(styleFor({ style: 'cmap:algae' }, 'balance_r')).toBe('cmap:balance,inverse')
    expect(styleFor({ style: 'cmap:algae,logScale,range:0.01/10' }, 'dense')).toBe('cmap:dense,logScale,range:0.01/10')
    expect(styleFor({ style: 'cmap:algae,inverse' }, 'algae')).toBe('cmap:algae')
  })
  it('a palette the server does not draw, or none, is the layer\'s own style', () => {
    expect([styleFor({ style: 'cmap:algae' }, 'deep'), styleFor({ style: 'cmap:algae' }, null), styleFor({ style: 'cmap:algae' }, 'gebco_r')]).toEqual(['cmap:algae', 'cmap:algae', 'cmap:algae'])
    expect([cmemsDraws('haline_r'), cmemsDraws('curl'), cmemsDraws(null)]).toEqual([true, false, false])
    expect(CMEMS_PALETTES).toHaveLength(19)
  })
  it('the palette a style draws', () => {
    expect([paletteOf('cmap:algae'), paletteOf('cmap:balance,inverse'), paletteOf('cmap:dense,logScale'), paletteOf('boxfill/x')]).toEqual(['algae', 'balance_r', 'dense', ''])
  })
})

describe('a daily time dimension (0.6.0)', () => {
  it('a P1D range is its first and last day, at the time of day of its start (fractions of a second dropped)', () => {
    expect(daysOf(['2024-01-17T00:00:00.000000000Z/2026-12-20T00:00:00Z/P1D'])).toEqual({ first: '2024-01-17', last: '2026-12-20', at: 'T00:00:00Z' })
    expect(daysOf(['1993-01-01T12:00:00Z/1993-03-31T12:00:00Z/P1D'])).toEqual({ first: '1993-01-01', last: '1993-03-31', at: 'T12:00:00Z' })
  })
  it('several ranges run from the first start to the last end', () => {
    expect(daysOf(['2020-01-01T00:00:00Z/2020-06-30T00:00:00Z/P1D', '2021-01-01T00:00:00Z/2021-02-01T00:00:00Z/P1D']))
      .toEqual({ first: '2020-01-01', last: '2021-02-01', at: 'T00:00:00Z' })
  })
  it('a list of instants a day apart is daily too', () => {
    expect(daysOf(['2026-12-02T00:00:00Z', '2026-12-01T00:00:00Z', '2026-12-03T00:00:00Z'])).toEqual({ first: '2026-12-01', last: '2026-12-03', at: 'T00:00:00Z' })
  })
  it('a monthly list, an hourly range, a single instant or nothing is not', () => {
    expect(daysOf(['1993-01-01T00:00:00Z', '1993-02-01T00:00:00Z'])).toBeNull()
    expect(daysOf(['2024-01-01T00:00:00Z/2024-02-01T00:00:00Z/PT1H'])).toBeNull()
    expect(daysOf(['2024-01-01T00:00:00Z'])).toBeNull()
    expect(daysOf([])).toBeNull()
  })
  it('allLayers reads the days and the sample period of each layer', () => {
    const x = `<Layer><ows:Identifier>P_001_001/d_P1D-m_202511/sst</ows:Identifier><Dimension><ows:Identifier>time</ows:Identifier>`
      + `<Value>2024-01-17T00:00:00Z/2024-02-20T00:00:00Z/P1D</Value></Dimension><DataCubeInformation><admp_sample_period>day</admp_sample_period></DataCubeInformation></Layer>`
    expect(allLayers(x)[0]).toMatchObject({ months: [], days: { first: '2024-01-17', last: '2024-02-20', at: 'T00:00:00Z' }, period: 'day' })
  })
})
