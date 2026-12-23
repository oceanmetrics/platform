import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  checkCustom, customPrefill, DAY_SCALE, datasetRangeWords, domainFor, erddapDatasetRange, footerExtremes, formatScale, isUnavailable, linkNumber,
  outsideLine, parseScale, placeRange, placeRangeWords, rangeText, readNumber, recordYears, rowExtremes, SCALE_MODES, SCALE_PARAM, SCALE_WHY,
  scaleHolds, scaleLabel, scaleLine, scaleOptions, type ScaleContext,
  placesWords, providerRange, scaleWithin, TILE_SCALE_MODES, unionPlaceRanges, type PlaceRange,
} from './scale.js'
import * as link from './scaleLink.js'
import * as layers from './layers.js'

// ---- the link ----

describe('the link value (`scale=`)', () => {
  it('names its key and the modes in the picker order', () => {
    expect(SCALE_PARAM).toBe('scale')
    expect(SCALE_MODES).toEqual(['day', 'place', 'dataset', 'custom'])
  })
  it('reads place and dataset, in any case', () => {
    expect(parseScale('place')).toEqual({ mode: 'place', custom: null })
    expect(parseScale(' Dataset ')).toEqual({ mode: 'dataset', custom: null })
  })
  it('reads a custom pair, negative and decimal numbers too', () => {
    expect(parseScale('20:30')).toEqual({ mode: 'custom', custom: [20, 30] })
    expect(parseScale('-2:34.5')).toEqual({ mode: 'custom', custom: [-2, 34.5] })
    expect(parseScale('-1.5:-0.25')).toEqual({ mode: 'custom', custom: [-1.5, -0.25] })
    expect(parseScale('1e-5:2E-3')).toEqual({ mode: 'custom', custom: [0.00001, 0.002] })
  })
  it('reads none, day and anything else as this day (a link without the key draws as before)', () => {
    for (const v of [null, undefined, '', 'day', 'week', '30:20', '20:20', '20:', ':30', 'a:b', 'Infinity:1', '1,5:3', '20:30:40']) expect(parseScale(v)).toEqual(DAY_SCALE)
  })
  it('writes no key for this day, the mode for place and dataset, the pair for custom', () => {
    expect(formatScale(DAY_SCALE)).toBeNull()
    expect(formatScale({ mode: 'place', custom: null })).toBe('place')
    expect(formatScale({ mode: 'dataset', custom: [1, 2] })).toBe('dataset')
    expect(formatScale({ mode: 'custom', custom: [-2, 34.5] })).toBe('-2:34.5')
    expect(formatScale({ mode: 'custom', custom: [0.1 + 0.2, 1] })).toBe('0.3:1')
    expect(formatScale({ mode: 'custom', custom: [5, 5] })).toBeNull()
    expect(formatScale({ mode: 'custom', custom: null })).toBeNull()
  })
  it('round-trips every choice it writes', () => {
    for (const c of [{ mode: 'place' as const, custom: null }, { mode: 'dataset' as const, custom: null }, { mode: 'custom' as const, custom: [-2.5, 1e-7] as [number, number] }]) {
      expect(parseScale(formatScale(c))).toEqual(c)
    }
  })
  it('linkNumber: 12 significant digits, never -0', () => {
    expect(linkNumber(22.200000000000003)).toBe('22.2')
    expect(linkNumber(-0)).toBe('0')
    expect(linkNumber(1e-7)).toBe('1e-7')
  })
  it('readNumber: decimals with a sign or an exponent, a typographic minus; nothing else', () => {
    expect([readNumber(' 22.5 '), readNumber('\u22122'), readNumber('.5'), readNumber('5.'), readNumber('+3')]).toEqual([22.5, -2, 0.5, 5, 3])
    expect([readNumber(''), readNumber('1,5'), readNumber('Infinity'), readNumber('0x10'), readNumber(null), readNumber('1e999')]).toEqual([null, null, null, null, null, null])
  })
})

// ---- the domain ----

describe('domainFor', () => {
  const slice: [number, number] = [22.2, 27.1]
  const place = { min: 14.47, max: 33.6 }
  const dataset = { min: -2, max: 34 }
  it('this day is the slice own range, null before a slice', () => {
    expect(domainFor('day', { slice, place, dataset, custom: [0, 1] })).toEqual([22.2, 27.1])
    expect(domainFor('day', {})).toBeNull()
  })
  it('a fixed mode is its own range, whatever the slice', () => {
    expect(domainFor('place', { slice, place })).toEqual([14.47, 33.6])
    expect(domainFor('dataset', { slice, dataset })).toEqual([-2, 34])
    expect(domainFor('custom', { slice, custom: [20, 30] })).toEqual([20, 30])
  })
  it('a fixed mode whose range is not known (or is no range) falls back to the slice', () => {
    expect(domainFor('place', { slice })).toEqual([22.2, 27.1])
    expect(domainFor('dataset', { slice, dataset: { min: 3, max: 3 } })).toEqual([22.2, 27.1])
    expect(domainFor('custom', { slice, custom: [30, 20] })).toEqual([22.2, 27.1])
    expect(domainFor('place', {})).toBeNull()
  })
  it('regression (map 0.8.0): the scale was rescaled every day; a fixed mode gives one domain for two slices with different ranges', () => {
    const a = domainFor('place', { slice: [22.2, 27.1], place }), b = domainFor('place', { slice: [19.8, 25.4], place })
    expect(a).toEqual(b)
    expect(domainFor('day', { slice: [22.2, 27.1] })).not.toEqual(domainFor('day', { slice: [19.8, 25.4] }))
  })
  it('scaleHolds: true only when a fixed mode draws its own range', () => {
    expect([scaleHolds('day', { slice }), scaleHolds('place', { slice }), scaleHolds('place', { place }), scaleHolds('custom', { custom: [1, 2] })]).toEqual([false, false, true, true])
  })
})

// ---- the place's whole record ----

// a parquet footer as hyparquet gives it: two row groups, a column with no statistics in one of them
const FOOTER = {
  row_groups: [
    { columns: [
      { meta_data: { path_in_schema: ['date'], statistics: { min_value: new Date('1985-04-01T00:00:00Z'), max_value: new Date('2005-12-31T00:00:00Z') } } },
      { meta_data: { path_in_schema: ['min'], statistics: { min_value: 14.47, max_value: 30.1 } } },
      { meta_data: { path_in_schema: ['max'], statistics: { min_value: 21.85, max_value: 32.9 } } },
      { meta_data: { path_in_schema: ['mean_wt'], statistics: { min_value: 19.2, max_value: 31.5 } } },
      { meta_data: { path_in_schema: ['n'], statistics: { min_value: 532n, max_value: 536n } } },
      { meta_data: { path_in_schema: ['sd'] } },
    ] },
    { columns: [
      { meta_data: { path_in_schema: ['date'], statistics: { min_value: new Date('2006-01-01T00:00:00Z'), max_value: new Date('2026-12-20T00:00:00Z') } } },
      { meta_data: { path_in_schema: ['min'], statistics: { min_value: 15.2, max_value: 31.41 } } },
      { meta_data: { path_in_schema: ['max'], statistics: { min_value: 22.1, max_value: 33.6 } } },
      { meta_data: { path_in_schema: ['mean_wt'], statistics: { min_value: 19.9, max_value: 32.16 } } },
      { meta_data: { path_in_schema: ['n'], statistics: { min_value: 530n, max_value: 536n } } },
      { meta_data: { path_in_schema: ['sd'], statistics: { min_value: 0.05, max_value: 2.2 } } },
    ] },
  ],
}

describe("a place's statistics file", () => {
  it('footerExtremes: each column over every row group, the days of `date`; a column missing statistics anywhere is left out', () => {
    expect(footerExtremes(FOOTER)).toEqual({
      columns: { min: [14.47, 31.41], max: [21.85, 33.6], mean_wt: [19.2, 32.16], n: [530, 536] },
      first: '1985-04-01', last: '2026-12-20',
    })
    expect(footerExtremes({})).toEqual({ columns: {}, first: null, last: null })
  })
  it('rowExtremes: the same from rows read whole (a file without statistics), any date form', () => {
    const rows = [
      { date: '2024-01-02', min: 20, max: 25, mean_wt: 22 },
      { date: new Date('2023-06-30T00:00:00Z'), min: 18.5, max: null, mean_wt: 21 },
      { date: 19723, min: Number.NaN, max: 26.5, mean_wt: 23 },
    ]
    expect(rowExtremes(rows, ['min', 'max', 'mean_wt', 'mean'])).toEqual({ columns: { min: [18.5, 20], max: [25, 26.5], mean_wt: [21, 23] }, first: '2023-06-30', last: '2024-01-02' })
  })
  it('placeRange: the lowest daily min and highest daily max when both are there (the cell values)', () => {
    expect(placeRange(footerExtremes(FOOTER))).toEqual({ min: 14.47, max: 33.6, basis: 'cell', first: '1985-04-01', last: '2026-12-20' })
  })
  it('placeRange: else the daily area-weighted means, then the daily means; null with neither, or a single value', () => {
    expect(placeRange({ columns: { mean_wt: [19.2, 32.16], mean: [19, 33] }, first: '1985-04-01', last: '2026-12-20' })).toEqual({ min: 19.2, max: 32.16, basis: 'mean_wt', first: '1985-04-01', last: '2026-12-20' })
    expect(placeRange({ columns: { min: [3, 3], mean: [19, 33] }, first: null, last: null })).toEqual({ min: 19, max: 33, basis: 'mean', first: null, last: null })
    expect(placeRange({ columns: { mean: [4, 4] }, first: null, last: null })).toBeNull()
    expect(placeRange({ columns: {}, first: null, last: null })).toBeNull()
  })
  it('placeRangeWords: says exactly what the range is, by the layer grain', () => {
    const r = { basis: 'cell' as const, first: '1985-04-01', last: '2026-12-20' }
    expect(placeRangeWords(r, 'Florida Keys National Marine Sanctuary')).toBe('lowest and highest daily cell value in Florida Keys National Marine Sanctuary, 1985\u20132026')
    expect(placeRangeWords({ ...r, basis: 'mean_wt' }, 'Flower Garden Banks National Marine Sanctuary', 'month')).toBe('lowest and highest monthly area-weighted mean in Flower Garden Banks National Marine Sanctuary, 1985\u20132026')
    expect(placeRangeWords({ basis: 'mean', first: null, last: null }, 'X')).toBe('lowest and highest daily mean in X')
  })
  it('recordYears: one year once, an en dash between two', () => {
    expect([recordYears('2026-01-01', '2026-12-20'), recordYears('1985-04-01', '2026-12-20'), recordYears(null, null)]).toEqual(['2026', '1985\u20132026', ''])
  })
})

// ---- the whole dataset ----

// info tables as ERDDAP's info/<id>/index.json gives them, the rows of one variable written by hand
const info = (rows: string[][]) => ({ table: { columnNames: ['Row Type', 'Variable Name', 'Attribute Name', 'Data Type', 'Value'], rows } })
const CRW = info([
  ['variable', 'CRW_SST', '', 'double', 'time, latitude, longitude'],
  ['attribute', 'CRW_SST', 'colorBarMaximum', 'double', '34.0'],
  ['attribute', 'CRW_SST', 'colorBarMinimum', 'double', '-2.0'],
  ['attribute', 'CRW_SST', 'units', 'String', 'Celsius'],
  ['attribute', 'CRW_SST', 'valid_max', 'double', '50.0'],
])
const MUR_K = info([
  ['variable', 'analysed_sst', '', 'float', 'time, latitude, longitude'],
  ['attribute', 'analysed_sst', 'actual_range', 'float', '271.35, 305.15'],
  ['attribute', 'analysed_sst', 'units', 'String', 'kelvin'],
])

describe('the dataset range from ERDDAP', () => {
  it('takes colorBarMinimum and colorBarMaximum when both are stated (CRW SST: -2 to 34 °C)', () => {
    expect(erddapDatasetRange(CRW, 'CRW_SST')).toEqual({ min: -2, max: 34, source: 'colorBar', converted: false })
  })
  it('else the actual_range, low to high', () => {
    const t = info([['attribute', 'chl', 'actual_range', 'float', '0.01, 64.5'], ['attribute', 'chl', 'colorBarMinimum', 'double', '0.03']])
    expect(erddapDatasetRange(t, 'chl')).toEqual({ min: 0.01, max: 64.5, source: 'actual_range', converted: false })
    expect(erddapDatasetRange(info([['attribute', 'v', 'actual_range', 'float', '9, 2']]), 'v')).toEqual({ min: 2, max: 9, source: 'actual_range', converted: false })
  })
  it('a colour bar that is no range is passed over for the actual_range', () => {
    const t = info([['attribute', 'v', 'colorBarMinimum', 'double', '5'], ['attribute', 'v', 'colorBarMaximum', 'double', '5'], ['attribute', 'v', 'actual_range', 'double', '1, 9']])
    expect(erddapDatasetRange(t, 'v')).toEqual({ min: 1, max: 9, source: 'actual_range', converted: false })
  })
  it('a variable in kelvin is drawn in °C, so its range is moved by 273.15 (a server that gives MUR in kelvin)', () => {
    const r = erddapDatasetRange(MUR_K, 'analysed_sst')!
    expect(r.source).toBe('actual_range')
    expect(r.converted).toBe(true)
    expect(r.min).toBeCloseTo(-1.8, 9)
    expect(r.max).toBeCloseTo(32, 9)
  })
  it('the layer unit decides the conversion when the app knows it', () => {
    expect(erddapDatasetRange(MUR_K, 'analysed_sst', 'degree_C')).toEqual({ min: 271.35, max: 305.15, source: 'actual_range', converted: false })
    expect(erddapDatasetRange(info([['attribute', 'sst', 'colorBarMinimum', 'double', '270'], ['attribute', 'sst', 'colorBarMaximum', 'double', '310']]), 'sst', 'K')?.converted).toBe(true)
  })
  it('null when the table states neither, for another variable, or no table', () => {
    expect(erddapDatasetRange(CRW, 'CRW_SSTANOMALY')).toBeNull()
    expect(erddapDatasetRange(info([['attribute', 'v', 'units', 'String', 'm']]), 'v')).toBeNull()
    expect(erddapDatasetRange(null, 'v')).toBeNull()
    expect(erddapDatasetRange({ table: {} }, 'v')).toBeNull()
  })
  it('datasetRangeWords: says which one was used', () => {
    expect(datasetRangeWords({ source: 'colorBar', converted: false }, 'CRW_SST')).toBe("ERDDAP's display range for CRW_SST (its colorBarMinimum and colorBarMaximum)")
    expect(datasetRangeWords({ source: 'actual_range', converted: true }, 'analysed_sst')).toBe('the range of analysed_sst over the whole dataset (its actual_range on ERDDAP), converted from kelvin')
  })
})

// ---- the words ----

const FK = 'Florida Keys National Marine Sanctuary'
const CTX: ScaleContext = {
  place: FK, variable: 'CRW_SST', units: '°C', slice: [22.2, 27.1],
  placeRange: { min: 14.47, max: 33.6, basis: 'cell', first: '1985-04-01', last: '2026-12-20' },
  datasetRange: { min: -2, max: 34, source: 'colorBar', converted: false },
}

describe('the picker', () => {
  it('scaleLabel: the four names, this month on a monthly layer', () => {
    expect(SCALE_MODES.map((m) => scaleLabel(m))).toEqual(['This day', 'This place, whole record', 'Whole dataset', 'Custom'])
    expect(scaleLabel('day', 'month')).toBe('This month')
  })
  it('rangeText: the bar own number format, the units after the high end', () => {
    expect(rangeText([14.47, 33.6], '°C')).toBe('14.5 to 33.6 °C')
    expect(rangeText([-2, 34])).toBe('-2.00 to 34.0')
  })
  it('scaleOptions: each choice with what it is and the range it draws', () => {
    expect(scaleOptions(CTX)).toEqual([
      { mode: 'day', label: 'This day', detail: "the day's own range, so the colours stretch again each day", range: [22.2, 27.1], disabled: null },
      { mode: 'place', label: 'This place, whole record', detail: `lowest and highest daily cell value in ${FK}, 1985\u20132026`, range: [14.47, 33.6], disabled: null },
      { mode: 'dataset', label: 'Whole dataset', detail: "ERDDAP's display range for CRW_SST (its colorBarMinimum and colorBarMaximum)", range: [-2, 34], disabled: null },
      { mode: 'custom', label: 'Custom', detail: 'two numbers of your own, e.g. to put two places on one scale', range: null, disabled: null },
    ])
  })
  it('scaleOptions: a mode being read says so and can be chosen; one that cannot be had is disabled with the reason', () => {
    const [, place, dataset] = scaleOptions({ ...CTX, placeRange: { why: SCALE_WHY.url }, datasetRange: null })
    expect(place).toEqual({ mode: 'place', label: 'This place, whole record', detail: 'not available: a layer added from a URL has no published statistics for this place', range: null, disabled: SCALE_WHY.url })
    expect(dataset).toEqual({ mode: 'dataset', label: 'Whole dataset', detail: "reading the dataset's range from its ERDDAP…", range: null, disabled: null })
  })
  it('isUnavailable tells a reason from a range', () => {
    expect([isUnavailable({ why: 'x' }), isUnavailable({ min: 1, max: 2 }), isUnavailable(null)]).toEqual([true, false, false])
  })
})

describe('the legend line of the scale', () => {
  it('this day: the slice own range, and that it changes', () => {
    expect(scaleLine(DAY_SCALE, CTX)).toBe('Colour scale: this day\'s own range (22.2 to 27.1 °C), so the colours change from day to day.')
    expect(scaleLine(DAY_SCALE, { ...CTX, grain: 'month', slice: null })).toBe("Colour scale: this month's own range, so the colours change from month to month.")
  })
  it('a fixed mode: what it is held at, with the numbers', () => {
    expect(scaleLine({ mode: 'place', custom: null }, CTX)).toBe(`Colour scale held at the lowest and highest daily cell value in ${FK}, 1985\u20132026: 14.5 to 33.6 °C.`)
    expect(scaleLine({ mode: 'dataset', custom: null }, CTX)).toBe("Colour scale held at ERDDAP's display range for CRW_SST (its colorBarMinimum and colorBarMaximum): -2.00 to 34.0 °C.")
    expect(scaleLine({ mode: 'custom', custom: [20, 30] }, CTX)).toBe('Colour scale held at a custom range: 20.0 to 30.0 °C.')
  })
  it('a fixed mode still being read, or not to be had, says the day range is drawn meanwhile', () => {
    expect(scaleLine({ mode: 'place', custom: null }, { ...CTX, placeRange: null })).toBe("Colour scale: reading the range of “This place, whole record”; meanwhile the colours stretch over this day's own range (22.2 to 27.1 °C).")
    expect(scaleLine({ mode: 'place', custom: null }, { ...CTX, placeRange: { why: SCALE_WHY.noStats } })).toBe("Colour scale: “This place, whole record” is not available (no statistics are published for this layer at this place), so the colours stretch over this day's own range (22.2 to 27.1 °C).")
  })
  it('outsideLine: the cells beyond the scale take its end colours; nothing when none is', () => {
    expect(outsideLine({ below: 0, above: 0 })).toBeNull()
    expect(outsideLine(null)).toBeNull()
    expect(outsideLine({ below: 0, above: 1 })).toBe('1 cell above the scale takes its top colour.')
    expect(outsideLine({ below: 3, above: 0 })).toBe('3 cells below the scale take its bottom colour.')
    expect(outsideLine({ below: 1, above: 1200 })).toBe('1,200 cells above the scale take its top colour and 1 cell below takes its bottom colour.')
  })
})

describe('a custom range', () => {
  it('checkCustom: two numbers, the minimum below the maximum', () => {
    expect(checkCustom('20', ' 30.5 ')).toEqual({ ok: true, range: [20, 30.5] })
    expect(checkCustom('\u22122', '34')).toEqual({ ok: true, range: [-2, 34] })
    expect(checkCustom('', '30')).toEqual({ ok: false, field: 'min', message: 'The minimum must be a number.' })
    expect(checkCustom('20', 'warm')).toEqual({ ok: false, field: 'max', message: 'The maximum must be a number.' })
    expect(checkCustom('30', '20')).toEqual({ ok: false, field: 'max', message: 'The minimum must be below the maximum.' })
    expect(checkCustom('20', '20')).toEqual({ ok: false, field: 'max', message: 'The minimum must be below the maximum.' })
    expect(checkCustom('Infinity', '20')).toEqual({ ok: false, field: 'min', message: 'The minimum must be a number.' })
  })
  it('customPrefill: the range drawn now in the bar format, typed numbers when that format would make them equal', () => {
    expect(customPrefill([22.2, 27.1])).toEqual(['22.2', '27.1'])
    expect(customPrefill([0.001234, 0.001236])).toEqual(['0.001234', '0.001236'])
    expect(customPrefill(null)).toEqual(['', ''])
  })
})

// ---- map 0.9.0 ----

describe('the link key in a module of its own (map 0.9.0)', () => {
  it('scaleLink.ts imports nothing, so a first load reads `scale=` without the words', () => {
    const src = readFileSync(new URL('./scaleLink.ts', import.meta.url), 'utf8')
    expect(src.match(/^import /m)).toBeNull()
  })
  it('the scale and the layers entries give the same functions', () => {
    expect(parseScale).toBe(link.parseScale)
    expect(layers.parseScale).toBe(link.parseScale)
    expect(layers.formatScale).toBe(link.formatScale)
    expect(layers.SCALE_PARAM).toBe('scale')
  })
})

describe('several places drawn (map 0.9.0)', () => {
  const r = (min: number, max: number, basis: PlaceRange['basis'] = 'cell', first = '1985-04-01', last = '2026-12-20'): PlaceRange => ({ min, max, basis, first, last })
  it('is the lowest and highest over the places that have a record, with their first and last day', () => {
    expect(unionPlaceRanges([r(14.47, 33.6), r(16.19, 32.49, 'cell', '1990-01-01', '2026-12-21'), { why: SCALE_WHY.noStats }]))
      .toEqual({ min: 14.47, max: 33.6, basis: 'cell', first: '1985-04-01', last: '2026-12-21', count: 2, missing: 1 })
  })
  it('is mixed when the places\' records are not of one kind, and says so', () => {
    const u = unionPlaceRanges([r(14, 33), r(20, 30, 'mean_wt')])
    expect(u).toMatchObject({ basis: 'mixed', count: 2, missing: 0 })
    expect(placeRangeWords(u as PlaceRange, 'the 2 places drawn')).toBe('lowest and highest daily cell value (the daily mean where a place publishes no cell values) in the 2 places drawn, 1985\u20132026')
  })
  it('waits while a place is being read; with none to be had, says the first reason', () => {
    expect(unionPlaceRanges([r(1, 2), null])).toBeNull()
    expect(unionPlaceRanges([{ why: SCALE_WHY.categorical }, { why: SCALE_WHY.noStats }])).toEqual({ why: SCALE_WHY.categorical })
    expect(unionPlaceRanges([])).toEqual({ why: SCALE_WHY.noStats })
  })
  it('names the places: one by its name, several by their count, and those left out', () => {
    expect(placesWords({ count: 1, missing: 0 }, FK)).toBe(FK)
    expect(placesWords({ count: 3, missing: 0 })).toBe('the 3 places drawn')
    expect(placesWords({ count: 2, missing: 1 })).toBe('the 2 places drawn (1 more has no published statistics)')
    expect(placesWords({ count: 1, missing: 4 }, FK)).toBe(`${FK} (4 more have no published statistics)`)
  })
  it('the legend line of the union', () => {
    const u = unionPlaceRanges([r(14.47, 33.6), r(16.19, 32.49)])
    expect(scaleLine({ mode: 'place', custom: null }, { ...CTX, place: placesWords(u as never), placeRange: u })).toBe('Colour scale held at the lowest and highest daily cell value in the 2 places drawn, 1985\u20132026: 14.5 to 33.6 °C.')
  })
})

describe('a layer drawn by a tile server (map 0.9.0)', () => {
  const tiles: ScaleContext = { ...CTX, slice: null, placeRange: null, datasetRange: providerRange(-1.79, 29.44), variable: 'Temperature' }
  it('offers its server\'s range and a custom one', () => {
    expect(TILE_SCALE_MODES).toEqual(['dataset', 'custom'])
    expect(scaleOptions(tiles, TILE_SCALE_MODES).map((o) => [o.mode, o.label, o.range])).toEqual([['dataset', 'Whole dataset', [-1.79, 29.44]], ['custom', 'Custom', null]])
    expect(scaleOptions(tiles, TILE_SCALE_MODES)[0].detail).toBe('the range Copernicus Marine draws Temperature over (its own legend)')
  })
  it('a link\'s mode it does not offer is its first: no key or `day` is the server\'s range', () => {
    expect(scaleWithin(parseScale(null), TILE_SCALE_MODES)).toEqual({ mode: 'dataset', custom: null })
    expect(scaleWithin(parseScale('place'), TILE_SCALE_MODES)).toEqual({ mode: 'dataset', custom: null })
    expect(scaleWithin(parseScale('20:30'), TILE_SCALE_MODES)).toEqual({ mode: 'custom', custom: [20, 30] })
    expect(scaleWithin(parseScale('place'))).toEqual({ mode: 'place', custom: null })
  })
  it('the provider\'s range, and its line', () => {
    expect(providerRange(1, 1)).toBeNull()
    expect(providerRange(null, 3)).toBeNull()
    expect(scaleLine({ mode: 'dataset', custom: null }, tiles)).toBe('Colour scale held at the range Copernicus Marine draws Temperature over (its own legend): -1.79 to 29.4 °C.')
    expect(datasetRangeWords({ source: 'provider', converted: false }, 'x')).toBe('the range the tile server draws x over (its own legend)')
  })
  it('the reasons a mode is not offered elsewhere: no place chosen, an anomaly', () => {
    expect(SCALE_WHY.noPlace).toBe('no place is selected; choose one to hold the colours to its record')
    expect(SCALE_WHY.anomaly).toBe('the difference between two periods keeps its own scale, centred on zero')
  })
})
