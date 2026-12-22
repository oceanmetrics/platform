import { describe, expect, it } from 'vitest'
import {
  CMEMS_PRODUCTS, CMEMS_VARIABLES, cmemsChoices, cmemsGroup, cmemsKey, cmemsLayerOf, cmemsLeftOut, GRID_TO_CMEMS, gridToCmems, isCmemsLayer, isSeaIce,
  SEA_ICE_NORTH, SEA_ICE_SOUTH, seaIceCanReach, withCmemsChoices,
} from './cmemsChoices.js'
import type { LatBox } from './cmemsChoices.js'

const PHY = 'cmems_mod_glo_phy_my_0.083deg_P1M-m'
const BGC = 'cmems_mod_glo_bgc_my_0.25deg_P1M-m'
const APHY = 'cmems_mod_glo_phy_anfc_0.083deg_P1M-m'

describe('the layers offered', () => {
  it('the four products, with the title and DOI of their own metadata', () => {
    expect(CMEMS_PRODUCTS.map(p => [p.id, p.doi, p.role])).toEqual([
      ['GLOBAL_MULTIYEAR_PHY_001_030', '10.48670/moi-00021', 'my'], ['GLOBAL_MULTIYEAR_BGC_001_029', '10.48670/moi-00019', 'my'],
      ['GLOBAL_ANALYSISFORECAST_PHY_001_024', '10.48670/moi-00016', 'anfc'], ['GLOBAL_ANALYSISFORECAST_BGC_001_028', '10.48670/moi-00015', 'anfc'],
    ])
  })
  it('the eleven chosen on 2026-12-20 come first, then the tile equivalents of the removed grids, by product', () => {
    expect(CMEMS_VARIABLES.filter(v => v.dataset === PHY).map(v => v.variable)).toEqual(['thetao', 'so', 'zos', 'mlotst', 'bottomT', 'siconc', 'sithick', 'usi', 'vsi'])
    expect(CMEMS_VARIABLES.filter(v => v.dataset === BGC).map(v => v.variable)).toEqual(['chl', 'o2', 'no3', 'po4', 'ph', 'nppv', 'fe', 'si', 'phyc', 'spco2'])
    expect(CMEMS_VARIABLES.filter(v => v.dataset === APHY).map(v => v.variable)).toEqual(['sialb', 'siage', 'ist', 'sivelo', 'sisnthick', 'pbo', 'sob'])
    expect(CMEMS_VARIABLES.filter(v => v.product === 'GLOBAL_ANALYSISFORECAST_BGC_001_028').map(v => `${v.dataset}:${v.variable}`)).toEqual([
      'cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m:dissic', 'cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m:talk',
      'cmems_mod_glo_bgc-plankton_anfc_0.25deg_P1M-m:zooc', 'cmems_mod_glo_bgc-optics_anfc_0.25deg_P1M-m:kd',
    ])
    expect(CMEMS_VARIABLES).toHaveLength(30)
  })
  it('every layer the table opens is offered, and every one offered is a different key', () => {
    const keys = new Set(CMEMS_VARIABLES.map(cmemsKey))
    expect(keys.size).toBe(CMEMS_VARIABLES.length)
    for (const k of Object.values(GRID_TO_CMEMS)) expect(keys.has(k), k).toBe(true)
  })
})

describe('the picker\'s choices', () => {
  it('names each choice as the capabilities name it, with its unit in words, under its product', () => {
    const c = cmemsChoices()
    expect(c[0]).toEqual({ value: `cmems:${PHY}:thetao`, label: 'Temperature (°C)', group: 'Copernicus Marine Global Ocean Physics Reanalysis, monthly' })
    expect(c.find(x => x.value === `cmems:${PHY}:so`)?.label).toBe('Salinity (PSU)')
    expect(c.find(x => x.value === `cmems:${BGC}:nppv`)?.label).toBe('Total Primary Production of Phyto (mg/m³/day)')
    expect(c.find(x => x.value === 'cmems:cmems_mod_glo_bgc-optics_anfc_0.25deg_P1M-m:kd')).toEqual({
      value: 'cmems:cmems_mod_glo_bgc-optics_anfc_0.25deg_P1M-m:kd', label: 'Diffuse attenuation coeff of light in sea water, averaged over the 400-500 nm range (m⁻¹)',
      group: 'Copernicus Marine Global Ocean Biogeochemistry Analysis and Forecast, monthly',
    })
    expect(c).toHaveLength(30)
  })
  it('a unitless layer (pH, ice concentration) has no brackets', () => {
    const c = cmemsChoices()
    expect(c.find(x => x.value.endsWith(':ph'))).toEqual({ value: `cmems:${BGC}:ph`, label: 'PH', group: cmemsGroup(CMEMS_PRODUCTS[1]) })
    expect(c.find(x => x.value.endsWith(':siconc'))?.label).toBe('Ice concentration')
  })
  it('adds the layers after the others, and drops a "From the link" entry that is one of them', () => {
    const base = [{ value: '', label: 'None' }, { value: `cmems:${PHY}:so`, label: 'x', group: 'From the link' }, { value: 'grid:a:b', label: 'A', group: 'A' }]
    const out = withCmemsChoices(base)
    expect(out.slice(0, 2).map(c => c.value)).toEqual(['', 'grid:a:b'])
    expect(out.filter(c => c.value === `cmems:${PHY}:so`)).toHaveLength(1)
    // a cmems key that is not offered stays "From the link" (the slot then says it is not offered)
    expect(withCmemsChoices([{ value: 'cmems:other:v', label: 'other (v)', group: 'From the link' }])[0].group).toBe('From the link')
  })
})

describe('the key', () => {
  it('reads a key back to its product and variable, and refuses one outside the set', () => {
    expect(cmemsLayerOf({ id: BGC, variable: 'chl' })?.product.id).toBe('GLOBAL_MULTIYEAR_BGC_001_029')
    expect(cmemsLayerOf({ id: 'cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m', variable: 'talk' })?.product.id).toBe('GLOBAL_ANALYSISFORECAST_BGC_001_028')
    expect(cmemsLayerOf({ id: BGC, variable: 'thetao' })).toBeNull()
    expect(cmemsLayerOf({ id: PHY, variable: null })).toBeNull()
    expect(cmemsKey({ dataset: PHY, variable: 'zos' })).toBe(`cmems:${PHY}:zos`)
    expect([isCmemsLayer(`cmems:${PHY}:zos`), isCmemsLayer('grid:a:b'), isCmemsLayer(null)]).toEqual([true, false, false])
  })
})

describe('the tile equivalent of a removed grid (gridToCmems)', () => {
  it('a grid key opens its tile equivalent; an erddap: key reads as grid:', () => {
    expect(gridToCmems('grid:cmems_salinity:so')).toBe(`cmems:${PHY}:so`)
    expect(gridToCmems('erddap:cmems_altimetry:tob')).toBe(`cmems:${PHY}:bottomT`)
    expect(gridToCmems('grid:cmems_biogeochem_optics:kd')).toBe('cmems:cmems_mod_glo_bgc-optics_anfc_0.25deg_P1M-m:kd')
  })
  it('a key without a variable opens the grid\'s only variable, and nothing for a grid of several', () => {
    expect(gridToCmems('grid:cmems_biogeochem_zoo')).toBe('cmems:cmems_mod_glo_bgc-plankton_anfc_0.25deg_P1M-m:zooc')
    expect(gridToCmems('grid:cmems_biogeochem_nutrients')).toBeNull()
  })
  it('any other key, a live grid or a cmems key, is not a removed grid', () => {
    expect(gridToCmems('grid:dhw_5km:CRW_SST')).toBeNull()
    expect(gridToCmems('grid:cmems_salinity:thetao')).toBeNull()
    expect(gridToCmems(`cmems:${PHY}:so`)).toBeNull()
    expect(gridToCmems(null)).toBeNull()
  })
})

describe('sea ice only where it can occur (moved in from places web 0.9.2)', () => {
  const ICE = ['siconc', 'sithick', 'usi', 'vsi', 'sialb', 'siage', 'ist', 'sivelo', 'sisnthick'].sort()
  const iceOf = (box: LatBox | null, current: string | null = null) =>
    withCmemsChoices([], { box, current }).filter(c => isCmemsLayer(c.value) && ICE.includes(c.value.split(':')[2])).map(c => c.value.split(':')[2]).sort()
  const FKNMS: LatBox = [-83.1, 24.3, -80.1, 25.8], BOHAI: LatBox = [117.5, 37.1, 122.3, 41.0], OKHOTSK: LatBox = [135, 43.5, 157, 62]
  const ANTARCTIC: LatBox = [-60, -78, -20, -60], ARCTIC: LatBox = [-170, 66, -140, 75], STRADDLE: LatBox = [-125, 30, -118, 35.2]

  it('names the sea-ice fields by their CF standard names (the 9 of the physics products), and nothing else', () => {
    expect(CMEMS_VARIABLES.filter(isSeaIce).map(v => v.variable).sort()).toEqual(ICE)
    expect(isSeaIce({ standardName: 'mole_concentration_of_silicate_in_sea_water' })).toBe(false)
    expect(isSeaIce({ standardName: null })).toBe(false)
  })
  it('the Florida Keys get none of them, and the count left out says so', () => {
    expect(iceOf(FKNMS)).toEqual([])
    expect(cmemsLeftOut({ box: FKNMS })).toHaveLength(9)
  })
  it('the Bohai Sea, the Sea of Okhotsk, the Antarctic and the Arctic keep them all', () => {
    for (const b of [BOHAI, OKHOTSK, ANTARCTIC, ARCTIC]) expect(iceOf(b)).toEqual(ICE)
    expect(cmemsLeftOut({ box: BOHAI })).toEqual([])
  })
  it('a box that only reaches 35 N (or 50 S) keeps them; one just short does not', () => {
    expect(iceOf(STRADDLE)).toEqual(ICE)
    expect(seaIceCanReach([-125, 30, -118, 34.9])).toBe(false)
    expect(seaIceCanReach([150, -50, 160, -45])).toBe(true)
    expect(seaIceCanReach([150, -49.9, 160, -45])).toBe(false)
    expect([SEA_ICE_NORTH, SEA_ICE_SOUTH]).toEqual([35, -50])
  })
  it('no box keeps them, and a sea-ice layer the link names is kept at any place', () => {
    expect(iceOf(null)).toEqual(ICE)
    expect(withCmemsChoices([])).toEqual(withCmemsChoices([], {}))
    const SICONC = 'cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:siconc'
    expect(iceOf(FKNMS, SICONC)).toEqual(['siconc'])
    expect(cmemsLeftOut({ box: FKNMS, current: SICONC })).toHaveLength(8)
  })
})
