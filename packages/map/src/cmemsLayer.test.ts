import { describe, expect, it } from 'vitest'
import { CMEMS_PRODUCTS, CMEMS_VARIABLES } from './cmemsChoices.js'
import {
  clickLine, CMEMS_VIA, cmemsCredit, cmemsLegendLine, cmemsTitle, datasetRole, datasetsOf, dayOf, grainOf, interimOf, levelOf, levelText, monthOf, monthWords,
  moveLine, nearestElevation, paletteWords, periodWords, pickDataset, pickDay, scaleText, stepOf, tileMaxZoom, UNKNOWN_STEP, wmtsTime,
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
    expect(scaleText({ style: 'cmap:thermal', min: -1.7936, max: 29.439, units: '°C', from: 'GetLegend' })).toBe('colours thermal from -1.79 to 29.4 °C, the range set by Copernicus Marine (GetLegend)')
    expect(scaleText({ style: 'cmap:matter', min: 0, max: 13.37, units: 'mg/m³/day', from: 'GetLegend' })).toBe('colours matter from 0 to 13.4 mg/m³/day, the range set by Copernicus Marine (GetLegend)')
    expect(scaleText({ style: 'cmap:algae', min: 0.00263, max: 0.6619, units: 'mg/m³', from: 'capabilities' })).toBe('colours algae from 0.0026 to 0.66 mg/m³, the range set by Copernicus Marine (capabilities)')
    expect(scaleText({ style: 'cmap:viridis', min: 7.59, max: 8.08, units: '', from: 'capabilities' })).toBe('colours viridis from 7.59 to 8.08, the range set by Copernicus Marine (capabilities)')
    // a palette chosen, reversed by the style's `inverse` (map 0.5.1: words, not the style)
    expect(scaleText({ style: 'cmap:balance,inverse', min: -2, max: 2, units: '°C', from: 'GetLegend' })).toBe('colours balance, reversed from -2.00 to 2.00 °C, the range set by Copernicus Marine (GetLegend)')
    expect([paletteWords('cmap:haline'), paletteWords('boxfill/rainbow')]).toEqual(['haline', 'boxfill/rainbow'])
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

describe('a daily layer (0.6.0)', () => {
  it('the day a period draws: a day is itself, a month its first day, a year its 1 January, none the latest', () => {
    expect([dayOf('2024-07-15'), dayOf('2024-07-15T12:00:00Z'), dayOf('2024-07'), dayOf('2024'), dayOf('2024-7-5'), dayOf(null), dayOf('latest')])
      .toEqual(['2024-07-15', '2024-07-15', '2024-07-01', '2024-01-01', '2024-07-05', null, null])
  })
  it('says a month or a day in words', () => {
    expect([periodWords('2026-06'), periodWords('2026-06-05'), periodWords('2026-12-20')]).toEqual(['Jun 2026', '5 Jun 2026', '20 Dec 2026'])
  })
  it('the grain: the sample period first, then the dataset id, then the time values; null for an hourly or yearly layer', () => {
    const days = { first: '2024-01-01' }
    expect(grainOf({ dataset: 'x_P1M-m_202311', months: ['1993-01'], period: 'month' })).toBe('month')
    expect(grainOf({ dataset: 'x_P1M-m_202311', months: [], days, period: 'day' })).toBe('day')
    expect(grainOf({ dataset: 'x_P1D-m_202311', months: ['2024-01'], days: null, period: 'hour' })).toBeNull()
    expect(grainOf({ dataset: 'x_P1Y-m_202211', months: ['1993-01'], period: 'year' })).toBeNull()
    expect(grainOf({ dataset: 'cmems_obs-oc_glo_bgc-plankton_my_l4-multi-4km_P1M_202611', months: ['1997-09'] })).toBe('month')
    expect(grainOf({ dataset: 'cmems_mod_med_phy-sal_my_4.2km_P1D-m_202511', months: [], days })).toBe('day')
    expect(grainOf({ dataset: 'METOFFICE-GLO-SST-L4-NRT-OBS-SST-V2', months: [], days })).toBe('day')
    expect(grainOf({ dataset: 'METOFFICE-GLO-SST-L4-NRT-OBS-SST-V2', months: ['2024-01'] })).toBeNull()
  })
  const my = { id: 'x_my_4km_P1D-m_202511', first: '1993-01-01', last: '2021-06-30' }
  const myint = { id: 'x_myint_4km_P1D-m_202511', first: '2021-08-01', last: '2026-11-30' }
  it('a day held by a record is drawn from it, by my when both hold it; none is the latest day', () => {
    expect(pickDay('2000-02-29', [myint, my])).toEqual({ dataset: my.id, month: '2000-02', day: '2000-02-29', clamped: null })
    expect(pickDay('2024-07-15', [my, myint])).toEqual({ dataset: myint.id, month: '2024-07', day: '2024-07-15', clamped: null })
    expect(pickDay('2021-06-30', [myint, { ...my, last: '2021-09-01' }])).toMatchObject({ dataset: my.id, clamped: null })
    expect(pickDay(null, [my, myint])).toEqual({ dataset: myint.id, month: '2026-11', day: '2026-11-30', clamped: null })
  })
  it('a day past every record draws the last day, before every record the first, in a gap the day before it', () => {
    expect(pickDay('2026-12-20', [my, myint])).toEqual({ dataset: myint.id, month: '2026-11', day: '2026-11-30', clamped: 'end' })
    expect(pickDay('1980-01-01', [my, myint])).toEqual({ dataset: my.id, month: '1993-01', day: '1993-01-01', clamped: 'start' })
    expect(pickDay('2021-07-15', [my, myint])).toEqual({ dataset: my.id, month: '2021-06', day: '2021-06-30', clamped: 'gap' })
    expect(pickDay('2021-07-15', [])).toBeNull()
  })
  it('says a moved day as a day', () => {
    expect(moveLine('Dec 2026', '2026-11-30', 'end')).toBe('Dec 2026 is past the record of this layer: its last day, 30 Nov 2026, is drawn')
    expect(moveLine('15 Jul 2021', '2021-06-30', 'gap')).toBe('15 Jul 2021 is not in the record of this layer: the day before it, 30 Jun 2021, is drawn')
  })
  it('the legend line and the click line name the day', () => {
    expect(cmemsLegendLine({ title: 'SST', month: '2026-12-20', level: '', scale: '', problem: null })).toBe(`Layer: SST at 20 Dec 2026 · ${CMEMS_VIA}`)
    expect(clickLine({ value: 24.512 }, '24.75 N, 82.25 W', '°C', '2026-12-20')).toBe('Cell: 24.51 °C on 20 Dec 2026 · 24.75 N, 82.25 W (Copernicus Marine GetFeatureInfo)')
  })
})

describe('the step of a dataset id in kilometres or metres (0.6.0)', () => {
  it('reads km and m at 111.32 km a degree; nothing for an id that states no step', () => {
    expect(stepOf('cmems_mod_med_phy-sal_my_4.2km_P1D-m')).toBeCloseTo(4.2 / 111.32, 12)
    expect(stepOf('cmems_obs-oc_glo_bgc-plankton_my_l4-multi-4km_P1M')).toBeCloseTo(4 / 111.32, 12)
    expect(stepOf('cmems_obs-oc_glo_bgc-plankton_my_l4-olci-300m_P1M')).toBeCloseTo(0.3 / 111.32, 12)
    expect(stepOf('METOFFICE-GLO-SST-L4-NRT-OBS-SST-V2')).toBeNull()
    expect([tileMaxZoom(4.2 / 111.32), tileMaxZoom(UNKNOWN_STEP)]).toEqual([7, 6])
  })
})

describe('the credit of a product with no DOI (0.6.0)', () => {
  it('names the product by its id', () => {
    expect(cmemsCredit({ id: 'SST_GLO_SST_L4_NRT_OBSERVATIONS_010_001', title: 'Global Ocean OSTIA', doi: '' }))
      .toBe("E.U. Copernicus Marine Service Information; Global Ocean OSTIA; product SST_GLO_SST_L4_NRT_OBSERVATIONS_010_001; tiles from Copernicus Marine's WMTS")
  })
})
