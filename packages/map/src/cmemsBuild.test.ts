import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildCmemsCatalog, catalogSource, CMEMS_SOURCE_PRODUCTS, equivalentLayer, monthlyLayers, USF_CMEMS_GRIDS } from './cmemsBuild.js'
import type { ProductStac } from './cmemsBuild.js'
import { GRID_TO_CMEMS } from './cmemsCatalog.js'
import type { WmtsLayer } from './cmemsWmts.js'

// the slice of the real capabilities and product STAC (fixtures/cmems/, read 2026-12-21; README "Copernicus Marine tiles")
const dir = new URL('../fixtures/cmems/', import.meta.url)
const caps = Object.fromEntries(CMEMS_SOURCE_PRODUCTS.map(p => [p, readFileSync(new URL(`${p}.xml`, dir), 'utf8')]))
const stac = JSON.parse(readFileSync(new URL('products.json', dir), 'utf8')) as ProductStac[]

const L = (dataset: string, variable: string, standardName: string | null): WmtsLayer => ({
  id: `P/${dataset}_202406/${variable}`, product: 'P', dataset: `${dataset}_202406`, variable, name: variable, standardName, style: 's',
  min: null, max: null, units: null, months: [], elevation: null, elevations: [],
})

describe('the tile equivalent of a removed grid\'s variable', () => {
  const my = 'cmems_mod_glo_phy_my_0.083deg_P1M-m', anfc = 'cmems_mod_glo_phy_anfc_0.083deg_P1M-m'
  it('the multi-year layer of the same id and standard name (the longer record)', () => {
    expect(equivalentLayer('so', [L(anfc, 'so', 'sea_water_salinity'), L(my, 'so', 'sea_water_salinity')])?.dataset).toBe(`${my}_202406`)
  })
  it('else the multi-year layer of the same standard name under another id (tob is the reanalysis\'s bottomT)', () => {
    const t = 'sea_water_potential_temperature_at_sea_floor'
    expect(equivalentLayer('tob', [L(anfc, 'tob', t), L(my, 'bottomT', t)])?.variable).toBe('bottomT')
  })
  it('a multi-year layer of the same id but another quantity is not it: the analysis-forecast layer is', () => {
    expect(equivalentLayer('x', [L(anfc, 'x', 'a'), L(my, 'x', 'b')])?.dataset).toBe(`${anfc}_202406`)
  })
  it('no multi-year match: the analysis-forecast layer; no analysis-forecast layer: none', () => {
    expect(equivalentLayer('sialb', [L(anfc, 'sialb', 'sea_ice_albedo'), L(my, 'siconc', 'sea_ice_area_fraction')])?.variable).toBe('sialb')
    expect(equivalentLayer('nope', [L(my, 'nope', 'z')])).toBeNull()
    // without a standard name only the same id can match
    expect(equivalentLayer('v', [L(anfc, 'v', null), L(my, 'w', null)])?.dataset).toBe(`${anfc}_202406`)
  })
})

describe('the monthly layers of a capabilities document', () => {
  it('keeps the monthly datasets of the global products, the latest version of each, and no climatology', () => {
    const ls = monthlyLayers(caps.GLOBAL_MULTIYEAR_PHY_001_030)
    expect(ls.filter(l => l.variable === 'so').map(l => l.dataset)).toEqual(['cmems_mod_glo_phy_my_0.083deg_P1M-m_202311'])
    const v2 = '<Layer><ows:Identifier>P/cmems_mod_glo_bgc-co2_anfc_0.25deg_P1M-m_202311/spco2</ows:Identifier></Layer>'
      + '<Layer><ows:Identifier>P/cmems_mod_glo_bgc-co2_anfc_0.25deg_P1M-m_202411/spco2</ows:Identifier></Layer>'
      + '<Layer><ows:Identifier>P/cmems_mod_glo_bgc-co2_anfc_0.25deg_P1D-m_202411/spco2</ows:Identifier></Layer>'
    expect(monthlyLayers(v2).map(l => l.dataset)).toEqual(['cmems_mod_glo_bgc-co2_anfc_0.25deg_P1M-m_202411'])
  })
})

describe('the catalog (cmemsCatalog.ts)', () => {
  it('is what the generator writes from the slice of the capabilities: regenerate it when this fails', () => {
    const want = catalogSource(buildCmemsCatalog(caps, stac))
    expect(readFileSync(new URL('./cmemsCatalog.ts', import.meta.url), 'utf8')).toBe(want)
  })
  it('maps every variable of the ten removed grids to its tile equivalent: GRID_TO_CMEMS, in full', () => {
    const PHY = 'cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m', BGC = 'cmems:cmems_mod_glo_bgc_my_0.25deg_P1M-m', APHY = 'cmems:cmems_mod_glo_phy_anfc_0.083deg_P1M-m'
    expect(GRID_TO_CMEMS).toEqual({
      'grid:CMEMS_PHY_MONTHLY:so': `${PHY}:so`,
      'grid:cmems_salinity:so': `${PHY}:so`,
      'grid:cmems_biogeochem_nutrients:fe': `${BGC}:fe`,
      'grid:cmems_biogeochem_nutrients:no3': `${BGC}:no3`,
      'grid:cmems_biogeochem_nutrients:po4': `${BGC}:po4`,
      'grid:cmems_biogeochem_nutrients:si': `${BGC}:si`,
      'grid:cmems_biogeochem_phyto:chl': `${BGC}:chl`,
      'grid:cmems_biogeochem_phyto:phyc': `${BGC}:phyc`,
      'grid:cmems_biogeochem_pp:nppv': `${BGC}:nppv`,
      'grid:cmems_biogeochem_pp:o2': `${BGC}:o2`,
      'grid:cmems_biogeochem_carbon:dissic': 'cmems:cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m:dissic',
      'grid:cmems_biogeochem_carbon:ph': `${BGC}:ph`,
      'grid:cmems_biogeochem_carbon:talk': 'cmems:cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m:talk',
      'grid:cmems_biogeochem_co2:spco2': `${BGC}:spco2`,
      'grid:cmems_biogeochem_zoo:zooc': 'cmems:cmems_mod_glo_bgc-plankton_anfc_0.25deg_P1M-m:zooc',
      'grid:cmems_biogeochem_optics:kd': 'cmems:cmems_mod_glo_bgc-optics_anfc_0.25deg_P1M-m:kd',
      'grid:cmems_altimetry:sialb': `${APHY}:sialb`,
      'grid:cmems_altimetry:siage': `${APHY}:siage`,
      'grid:cmems_altimetry:siconc': `${PHY}:siconc`,
      'grid:cmems_altimetry:ist': `${APHY}:ist`,
      'grid:cmems_altimetry:sivelo': `${APHY}:sivelo`,
      'grid:cmems_altimetry:sithick': `${PHY}:sithick`,
      'grid:cmems_altimetry:sisnthick': `${APHY}:sisnthick`,
      'grid:cmems_altimetry:mlotst': `${PHY}:mlotst`,
      'grid:cmems_altimetry:pbo': `${APHY}:pbo`,
      'grid:cmems_altimetry:sob': `${APHY}:sob`,
      'grid:cmems_altimetry:zos': `${PHY}:zos`,
      'grid:cmems_altimetry:tob': `${PHY}:bottomT`,
      'grid:cmems_altimetry:usi': `${PHY}:usi`,
      'grid:cmems_altimetry:vsi': `${PHY}:vsi`,
    })
    expect(Object.keys(GRID_TO_CMEMS)).toHaveLength(Object.values(USF_CMEMS_GRIDS).flat().length)
    expect(Object.keys(USF_CMEMS_GRIDS)).toHaveLength(10)
  })
  it('lists a variable no analysis-forecast layer has as missing, never inventing one', () => {
    const noKd = { ...caps, GLOBAL_ANALYSISFORECAST_BGC_001_028: caps.GLOBAL_ANALYSISFORECAST_BGC_001_028.replace(/<Layer\b[^>]*><ows:Identifier>[^<]*\/kd<\/ows:Identifier>[\s\S]*?<\/Layer>/, '') }
    const cat = buildCmemsCatalog(noKd, stac)
    expect(cat.missing).toEqual(['grid:cmems_biogeochem_optics:kd'])
    expect(cat.gridToCmems['grid:cmems_biogeochem_optics:kd']).toBeUndefined()
    expect(catalogSource(cat)).toContain(' * no WMTS equivalent: grid:cmems_biogeochem_optics:kd')
  })
  it('takes the product\'s title and DOI from its STAC, and refuses a product without them or without capabilities', () => {
    expect(buildCmemsCatalog(caps, stac).products[2]).toEqual({ id: 'GLOBAL_ANALYSISFORECAST_PHY_001_024', title: 'Global Ocean Physics Analysis and Forecast', doi: '10.48670/moi-00016', role: 'anfc' })
    expect(() => buildCmemsCatalog(caps, stac.slice(1))).toThrow('no title or DOI in the product metadata of GLOBAL_MULTIYEAR_PHY_001_030')
    expect(() => buildCmemsCatalog({ ...caps, GLOBAL_MULTIYEAR_BGC_001_029: '' }, stac)).toThrow('no capabilities of GLOBAL_MULTIYEAR_BGC_001_029')
  })
  it('refuses a chosen layer the capabilities do not have', () => {
    const noThetao = { ...caps, GLOBAL_MULTIYEAR_PHY_001_030: caps.GLOBAL_MULTIYEAR_PHY_001_030.replace(/<Layer\b[^>]*><ows:Identifier>[^<]*\/thetao<\/ows:Identifier>[\s\S]*?<\/Layer>/, '') }
    expect(() => buildCmemsCatalog(noThetao, stac)).toThrow('cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao is not a layer of the capabilities read')
  })
})
