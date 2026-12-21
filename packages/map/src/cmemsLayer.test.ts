import { describe, expect, it } from 'vitest'
import { CMEMS_PRODUCTS, CMEMS_VARIABLES } from './cmemsChoices.js'
import {
  clickLine, CMEMS_VIA, cmemsCredit, cmemsLegendLine, cmemsTitle, datasetRole, datasetsOf, interimOf, levelOf, levelText, monthOf, monthWords, moveLine,
  nearestElevation, pickDataset, scaleText, stepOf, tileMaxZoom, unitText, wmtsTime,
} from './cmemsLayer.js'

const PHY = 'cmems_mod_glo_phy_my_0.083deg_P1M-m'

describe('the month a period draws', () => {
  it('a month is itself, a day its month, a year its January, none the latest', () => {
    expect(monthOf('2024-07')).toBe('2024-07')
    expect(monthOf('2024-07-15')).toBe('2024-07')
    expect(monthOf('2024')).toBe('2024-01')
    expect(monthOf(null)).toBeNull()
    expect(monthOf('latest')).toBeNull()
  })
  it('says a month in words and as the WMTS TIME', () => {
    expect(monthWords('2026-06')).toBe('Jun 2026')
    expect(wmtsTime('2026-06')).toBe('2026-06-01T00:00:00Z')
  })
})

describe('the dataset that holds the month (my, myint or anfc)', () => {
  const my = { id: 'x_my_0.25deg_P1M-m_202406', months: ['1993-01', '1993-02', '2021-05', '2021-06'] }
  const myint = { id: 'x_myint_0.25deg_P1M-m_202406', months: ['2021-06', '2021-07', '2026-10'] }
  it('tells the three apart by id, and names the interim twin', () => {
    expect([datasetRole(my.id), datasetRole(myint.id), datasetRole('x_anfc_y'), datasetRole('x_y')]).toEqual(['my', 'myint', 'anfc', null])
    expect(interimOf(PHY)).toBe('cmems_mod_glo_phy_myint_0.083deg_P1M-m')
  })
  it('a multi-year key draws from its dataset and the interim twin; an analysis-forecast key from its own alone', () => {
    expect(datasetsOf(PHY)).toEqual([PHY, 'cmems_mod_glo_phy_myint_0.083deg_P1M-m'])
    expect(datasetsOf('cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m')).toEqual(['cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m'])
  })
  it('a month held by one is drawn from it; by my when both hold it', () => {
    expect(pickDataset('1993-02', [myint, my])).toEqual({ dataset: my.id, month: '1993-02', clamped: null })
    expect(pickDataset('2021-07', [my, myint])).toEqual({ dataset: myint.id, month: '2021-07', clamped: null })
    expect(pickDataset('2021-06', [myint, my])).toEqual({ dataset: my.id, month: '2021-06', clamped: null })
  })
  it('none is the latest month of all', () => {
    expect(pickDataset(null, [my, myint])).toEqual({ dataset: myint.id, month: '2026-10', clamped: null })
    expect(pickDataset(null, [my])).toEqual({ dataset: my.id, month: '2021-06', clamped: null })
  })
  it('a month after every record draws the last; before every record the first', () => {
    expect(pickDataset('2026-12', [my, myint])).toEqual({ dataset: myint.id, month: '2026-10', clamped: 'end' })
    expect(pickDataset('1990-07', [my, myint])).toEqual({ dataset: my.id, month: '1993-01', clamped: 'start' })
  })
  it('a month between the records draws the latest month before it', () => {
    expect(pickDataset('2000-03', [my, myint])).toEqual({ dataset: my.id, month: '1993-02', clamped: 'gap' })
  })
  it('no record with a month: null', () => {
    expect(pickDataset('2000-01', [{ id: 'a_my_b', months: [] }])).toBeNull()
  })
  it('says a moved month in words', () => {
    expect(moveLine('Dec 2026', '2026-10', 'end')).toBe('Dec 2026 is past the record of this layer: its last month, Oct 2026, is drawn')
    expect(moveLine('1990', '1993-01', 'start')).toBe('1990 is before the record of this layer: its first month, Jan 1993, is drawn')
    expect(moveLine('Mar 2000', '1993-02', 'gap')).toBe('Mar 2000 is not in the record of this layer: the month before it, Feb 1993, is drawn')
  })
})

describe('the level drawn', () => {
  it('a layer with an elevation draws its top level; a 2-D one at the sea floor by its standard name; else a field', () => {
    expect(levelOf(true, 'sea_water_salinity')).toBe('surface')
    expect(levelOf(false, 'sea_water_potential_temperature_at_sea_floor')).toBe('floor')
    expect(levelOf(false, 'sea_water_pressure_at_sea_floor')).toBe('floor')
    expect(levelOf(false, 'sea_ice_area_fraction')).toBe('field')
    expect(levelOf(false, null)).toBe('field')
  })
  it('a depth asks for the listed elevation nearest it; none asks for the default', () => {
    const els = [-0.494, -1.541, -2.646, -1062.44, -5727.917]
    expect(nearestElevation(1000, els)).toBe(-1062.44)
    expect(nearestElevation(0, els)).toBe(-0.494)
    expect(nearestElevation(2, els)).toBe(-1.541)
    expect(nearestElevation(9000, els)).toBe(-5727.917)
    expect(nearestElevation(null, els)).toBeNull()
    expect(nearestElevation(100, [])).toBeNull()
  })
  it('says where the variable is drawn: the top level, a depth below it, the sea floor, or nothing', () => {
    expect(levelText('surface', -0.49402499198913574)).toBe('at the surface (0.49 m)')
    expect(levelText('surface', -0.49402499198913574, -0.49402499198913574)).toBe('at the surface (0.49 m)')
    expect(levelText('surface', -1062.43994140625, -0.49402499198913574)).toBe('at 1062 m depth')
    expect(levelText('surface', -47.37369155883789, -0.494)).toBe('at 47.4 m depth')
    expect(levelText('surface', -1.5413750410079956, -0.494)).toBe('at 1.54 m depth')
    expect(levelText('surface', null)).toBe('at the surface')
    expect(levelText('floor', null)).toBe('at the sea floor')
    expect(levelText('field', -1)).toBe('')
  })
})

describe('the units in words', () => {
  it('says a capabilities unit as a reader writes it', () => {
    expect(['degrees_C', 'mmol m-3', 'mol m-3', 'mg m-3', 'mg m-3 day-1', 'm s-1', 'm-1', '1', '1e-3', '%', 'Pa', 'dbar', 'years', 'm', '', null].map(unitText))
      .toEqual(['°C', 'mmol/m³', 'mol/m³', 'mg/m³', 'mg/m³/day', 'm/s', 'm⁻¹', '', 'PSU', '%', 'Pa', 'dbar', 'years', 'm', '', ''])
  })
  it('keeps a unit it cannot read as it is', () => {
    expect(unitText("MMol' 'M-3")).toBe("MMol' 'M-3")
    expect(unitText('kg m-2 s-1')).toBe('kg/m²/s')
  })
})

describe('the tiles, the legend and the credit', () => {
  it('reads the grid step from the dataset id: 1/12° for 0.083deg', () => {
    expect(stepOf(PHY)).toBe(1 / 12)
    expect(stepOf('cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m')).toBe(0.25)
    expect(stepOf('cmems_mod_glo_phy_my_0.083deg-climatology_P1M-m')).toBe(1 / 12)
    expect(stepOf('no_step_here')).toBeNull()
  })
  it('asks tiles down to a pixel per cell plus one zoom: 6 for 1/12°, 4 for 0.25°', () => {
    expect(tileMaxZoom(1 / 12)).toBe(6)
    expect(tileMaxZoom(0.25)).toBe(4)
    expect(tileMaxZoom(10)).toBe(2)
    expect(tileMaxZoom(0.0001)).toBe(10)
  })
  const thetao = CMEMS_VARIABLES[0], phy = CMEMS_PRODUCTS[0]
  it('titles the layer with the capabilities\' name and its product, and credits Copernicus Marine with the DOI', () => {
    expect(cmemsTitle(thetao, phy)).toBe('Temperature, Global Ocean Physics Reanalysis')
    expect(cmemsCredit(phy)).toBe('E.U. Copernicus Marine Service Information; Global Ocean Physics Reanalysis; https://doi.org/10.48670/moi-00021; tiles from Copernicus Marine\'s WMTS')
  })
  it('says the colour scale and where it was read', () => {
    expect(scaleText({ style: 'cmap:thermal', min: -1.7936, max: 29.439, units: '°C', from: 'GetLegend' })).toBe('colours cmap:thermal from -1.79 to 29.4 °C, fixed by Copernicus Marine (GetLegend)')
    expect(scaleText({ style: 'cmap:matter', min: 0, max: 13.37, units: 'mg/m³/day', from: 'GetLegend' })).toBe('colours cmap:matter from 0 to 13.4 mg/m³/day, fixed by Copernicus Marine (GetLegend)')
    expect(scaleText({ style: 'cmap:algae', min: 0.00263, max: 0.6619, units: 'mg/m³', from: 'capabilities' })).toBe('colours cmap:algae from 0.0026 to 0.66 mg/m³, fixed by Copernicus Marine (capabilities)')
    expect(scaleText({ style: 'cmap:viridis', min: 7.59, max: 8.08, units: '', from: 'capabilities' })).toBe('colours cmap:viridis from 7.59 to 8.08, fixed by Copernicus Marine (capabilities)')
  })
  it('the legend line: the month drawn, the level, the honest line on the tiles, the scale; loading until the month is known; the problem', () => {
    expect(cmemsLegendLine({ title: 'T', month: '2026-06', level: 'at the surface (0.49 m)', scale: 'colours c', problem: null }))
      .toBe(`Layer: T at Jun 2026 · at the surface (0.49 m) · ${CMEMS_VIA} · colours c`)
    expect(cmemsLegendLine({ title: 'T', month: null, level: '', scale: '', problem: null })).toBe(`Layer: T · ${CMEMS_VIA} · loading…`)
    expect(cmemsLegendLine({ title: 'T', month: '2026-06', level: '', scale: '', problem: 'no data: x' })).toBe(`Layer: T at Jun 2026 · ${CMEMS_VIA} · no data: x`)
    expect(CMEMS_VIA).toBe('tiles drawn by Copernicus Marine for the whole ocean, not cut to the places')
  })
  it('the clicked value: value, unit, month, cell centre and source', () => {
    expect(clickLine({ value: 0.10692733526229858 }, '24.75° N, 82.25° W', 'mg/m³', '2026-06')).toBe('Cell: 0.11 mg/m³ in Jun 2026 · 24.75° N, 82.25° W (Copernicus Marine GetFeatureInfo)')
    expect(clickLine({ value: 8.0512 }, '1.00° S, 10.00° E', '', '2026-06')).toBe('Cell: 8.05 in Jun 2026 · 1.00° S, 10.00° E (Copernicus Marine GetFeatureInfo)')
    expect(clickLine({ value: 1234.5 }, 'c', 'dbar', '2026-06')).toBe('Cell: 1235 dbar in Jun 2026 · c (Copernicus Marine GetFeatureInfo)')
  })
})
