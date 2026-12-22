// the link keys of the data layer (map 0.7.0; moved from the places site's grammar.test.ts and cmems.test.ts with their cases):
// what `layer=`, `t=`, `src=`, `pal=` and `lvl=` take
import { describe, expect, it } from 'vitest'
import { LEVEL_PARAM, PAL_PARAM, parseDepth, parseLayerParam, parsePal, parsePeriod, parseSrc, SRC_PARAM } from './layersLink.js'

describe('the layer (layer=)', () => {
  it('takes a known slot kind only, and reads erddap: as grid:', () => {
    expect(parseLayerParam('erddap:dhw_5km:CRW_SST')).toBe('grid:dhw_5km:CRW_SST')
    expect(parseLayerParam('cog:aquamaps_eov')).toBe('cog:aquamaps_eov')
    expect(parseLayerParam('cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:so')).toBe('cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:so')
    expect(parseLayerParam('cmems:cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m:dissic')).toBe('cmems:cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m:dissic')
    expect(parseLayerParam('wms:x')).toBeNull()
    expect(parseLayerParam('grid:')).toBeNull()
    expect(parseLayerParam('grid:a b')).toBeNull()
    expect(parseLayerParam(null)).toBeNull()
  })
})

describe('the period (t=)', () => {
  it('takes a year, a month or a day as the period', () => {
    expect(['2024', '2024-07', '2024-07-15'].map(parsePeriod)).toEqual(['2024', '2024-07', '2024-07-15'])
    expect(['24', '2024-13', '2024-07-32', 'latest', ''].map(parsePeriod)).toEqual([null, null, null, null, null])
  })
})

describe('the source of a layer added from a URL (src=)', () => {
  it('reads an http(s) address (an ERDDAP server, its trailing slash dropped) or a Copernicus Marine product id, and nothing else', () => {
    expect(SRC_PARAM).toBe('src')
    expect([
      'https://coastwatch.pfeg.noaa.gov/erddap/', ' GLOBAL_MULTIYEAR_PHY_001_030 ', 'http://localhost:8080/erddap',
      'javascript:alert(1)', 'ftp://x.org/erddap', 'https://x.org/a b', 'global_multiyear', 'SST', '', null, `https://x.org/${'a'.repeat(300)}`,
    ].map(parseSrc)).toEqual([
      'https://coastwatch.pfeg.noaa.gov/erddap', 'GLOBAL_MULTIYEAR_PHY_001_030', 'http://localhost:8080/erddap',
      null, null, null, null, null, null, null, null,
    ])
  })
})

describe('the palette (pal=)', () => {
  it('reads a palette id, reversed or not, and nothing else', () => {
    expect(PAL_PARAM).toBe('pal')
    expect(['haline', 'balance_r', ' Thermal ', '', null, 'a', 'x;y', 'thermal_rr'].map(parsePal)).toEqual(['haline', 'balance_r', 'thermal', null, null, null, null, null])
  })
})

describe('the depth (lvl=)', () => {
  it('takes metres down from 0 to 11,000 from `lvl=` (the Dashboards Map\'s name: its `depth=` is another thing); anything else is the top level', () => {
    expect(LEVEL_PARAM).toBe('lvl')
    expect(['0', '47.37', '1062', '11000'].map(parseDepth)).toEqual([0, 47.37, 1062, 11000])
    expect(['-5', '11001', 'deep', '', null].map(parseDepth)).toEqual([null, null, null, null, null])
  })
})
