// the rules of <om-timebar> (src/rules.ts): the cases came with them from the places page (web/src/lib/timeBar.test.ts,
// 2026-12-20) but for its statistics reader, which stays in the app; the slice-drawn rule is now the host's `drawn`, and the
// steps without a record (the dataset's own, or its extent) are a series of their own
import { describe, expect, it } from 'vitest'
import {
  addMonths, areaPath, periodEnd, chartAlt, chartKey, clampWin, columns, cursorOf, dateLabel, dayAt, dayOf, defaultPreset, dragWin, extentIndex, extentReach, extentSeries, extentStep,
  extremes, followWin, fullYears, isDrawn, isoOf, isoStepDays, jumpChoices, lastValue, linePath, mapDay, MARK_CHARS, markLabel, MAX_MARKS, move, moveLabel, niceTicks, parseMarks,
  presetChoices, presetWin, PRESETS, reachRange, readouts, recordMarks, snap, spreadMarks, stepDate, stepDays, stepsSeries, stepWord, timeTicks, tOf, toSeries, usual, usualKey, usualOf, valueAxis, valueLabel, winRange, xOf, yearsLabel, type Series,
} from '../src/rules.js'

const D = dayOf
/** a series from [date, value, sd?] */
const series = (rows: [string, number | null, number?][]): Series => toSeries(rows.map(([date, mean_wt, sd]) => ({ date, mean_wt, sd })))
/** a daily series from `from`, `n` days, by a function of the day index */
const daily = (from: string, n: number, f: (i: number) => number | null, sd = 0.5): Series =>
  series(Array.from({ length: n }, (_, i) => [isoOf(D(from) + i), f(i), sd] as [string, number | null, number]))

describe('days', () => {
  it('counts whole days since 1970 and back', () => {
    expect(D('1970-01-02')).toBe(1)
    expect(isoOf(D('2026-12-18'))).toBe('2026-12-18')
    expect(D('2026-12-18T12:00:00Z')).toBe(D('2026-12-18'))
  })
  it('says a day with its day of the month, the first included', () => {
    expect(dateLabel(D('2026-12-01'))).toBe('1 Dec 2026')
    expect(dateLabel(D('1985-04-16'))).toBe('16 Apr 1985')
  })
  it('adds calendar months, shortening the day where the month is shorter', () => {
    expect(isoOf(addMonths(D('2026-11-16'), -1))).toBe('2026-10-16')
    expect(isoOf(addMonths(D('2024-03-31'), -1))).toBe('2024-02-29')
    expect(isoOf(addMonths(D('2023-12-31'), 2))).toBe('2024-02-29')
    expect(isoOf(addMonths(D('2026-02-16'), 12))).toBe('2027-02-16')
  })
})

describe('the series', () => {
  it('takes the area-weighted mean and the SD by ascending day, from dates of any kind', () => {
    const s = toSeries([
      { date: new Date('2026-12-18T00:00:00Z'), mean_wt: 25.06, mean: 25.15, sd: 0.91 },
      { date: '2026-12-16', mean_wt: 25.3, mean: 25.4, sd: 0.7 },
      { date: Date.parse('2026-12-17T00:00:00Z'), mean_wt: null, mean: 25.2, sd: null },
    ])
    expect(Array.from(s.day, isoOf)).toEqual(['2026-12-16', '2026-12-17', '2026-12-18'])
    expect(Array.from(s.value)).toEqual([25.3, 25.2, 25.06])   // the plain mean only where there is no weighted one
    expect(Array.from(s.sd)).toEqual([0.7, NaN, 0.91])
  })
  it('reads `value` before `mean_wt`, and `mean` where neither is', () => {
    const s = toSeries([{ date: '2026-01-01', value: 1, mean_wt: 2 }, { date: '2026-01-02', mean_wt: 3, mean: 4 }, { date: '2026-01-03', mean: 5 }])
    expect(Array.from(s.value)).toEqual([1, 3, 5])
  })
  it('reads a raw parquet DATE (whole days) as it reads milliseconds', () => {
    const s = toSeries([{ date: 20805, mean_wt: 1 }, { date: BigInt(Date.parse('2026-12-19T00:00:00Z')), mean_wt: 2 }])
    expect(Array.from(s.day, isoOf)).toEqual(['2026-12-18', '2026-12-19'])
  })
  it('keeps the last row of a day given twice, and NaN for no value', () => {
    const s = series([['2026-01-01', 1], ['2026-01-01', 2], ['2026-01-02', null]])
    expect(Array.from(s.value)).toEqual([2, NaN])
  })
  it('finds the step as the median spacing', () => {
    expect(stepDays(daily('2026-01-01', 10, (i) => i))).toBe(1)
    expect(stepDays(series([['2026-01-31', 1], ['2026-02-28', 1], ['2026-03-31', 1], ['2026-04-30', 1]]))).toBe(30)   // of 28, 31 and 30
    expect(stepDays(series([['2026-01-01', 1], ['2026-01-09', 1], ['2026-01-17', 1], ['2026-02-10', 1]]))).toBe(8)
    expect(stepDays(series([['2026-01-01', 1]]))).toBe(1)
  })
})

describe('the cursor', () => {
  const s = series([['2026-12-10', 1], ['2026-12-12', 2], ['2026-12-16', 3], ['2026-12-18', 4]])
  it('snaps a day to the nearest step, the earlier of two equally near', () => {
    expect(snap(s, D('2026-12-11'))).toBe(0)   // one day from each: the earlier
    expect(snap(s, D('2026-12-15'))).toBe(2)
    expect(snap(s, D('2026-12-13'))).toBe(1)
    expect(snap(s, D('2020-01-01'))).toBe(0)
    expect(snap(s, D('2030-01-01'))).toBe(3)
    expect(snap(series([]), 5)).toBe(-1)
  })
  it('stands on the step of `t`, read as the map reads it', () => {
    expect(cursorOf(s, '2026-12-16')).toBe(2)
    expect(cursorOf(s, '2026-12')).toBe(0)      // the first step inside December
    expect(cursorOf(s, '2027')).toBe(3)         // no step in 2027: the nearest to its first day
  })
  // regression (the places copy, 2026-12-20): a month was read as its first day and snapped to the nearest step, so on a
  // monthly record held at mid-month the bar stood on 16 February while the map drew 16 March
  it('a year or a month stands on the first step inside it, never the step before it', () => {
    const m = series([['2026-01-16', 1], ['2026-02-16', 2], ['2026-03-16', 3], ['2026-05-16', 5]])
    expect(cursorOf(m, '2026-03')).toBe(2)
    expect(cursorOf(m, '2026-03-01')).toBe(1)   // a day is its nearest step
    expect(cursorOf(m, '2026-04')).toBe(2)      // a month the record skips: the nearest to its first day
    expect(cursorOf(m, '2026')).toBe(0)
    expect(periodEnd('2024-02')).toBe(D('2024-02-29'))
    expect(periodEnd('2024')).toBe(D('2024-12-31'))
    expect(periodEnd('2024-02-03')).toBeNull()
    expect(periodEnd(null)).toBeNull()
  })
  it('without `t` stands on the dataset\'s latest step when known, else on the record\'s last', () => {
    expect(cursorOf(s, null)).toBe(3)
    expect(cursorOf(s, null, D('2026-12-12'))).toBe(1)
  })
  it('round trips: the `t` of every step is read back as that step', () => {
    for (let i = 0; i < s.day.length; i++) expect(cursorOf(s, tOf(s, i))).toBe(i)
    expect(tOf(s, 2)).toBe('2026-12-16')
  })
  it('names the map\'s day: the cursor\'s step, or the day asked for when it lies beyond the record', () => {
    expect(mapDay(s, '2026-12-16', null, 2)).toEqual({ day: D('2026-12-16'), inRecord: true })
    expect(mapDay(s, null, D('2026-12-18'), 2)).toEqual({ day: D('2026-12-18'), inRecord: true })
    expect(mapDay(s, null, D('2026-12-20'), 2)).toEqual({ day: D('2026-12-20'), inRecord: false })   // the dataset is two days ahead of the record
    expect(mapDay(s, null, null, 2)).toEqual({ day: D('2026-12-18'), inRecord: true })
    expect(mapDay(s, '2026-12-13', null, 2)).toEqual({ day: D('2026-12-12'), inRecord: true })       // a hole inside the record: its nearest step
  })
})

describe('moving the cursor', () => {
  const s = daily('2024-01-01', 800, (i) => i)
  it('goes one step, never past either end', () => {
    expect(move(s, 5, 1)).toBe(6)
    expect(move(s, 5, -1)).toBe(4)
    expect(move(s, 0, -1)).toBe(0)
    expect(move(s, 799, 1)).toBe(799)
  })
  it('jumps a week, a calendar month or a year to the nearest step', () => {
    expect(move(s, 40, 1, 'week')).toBe(47)
    expect(isoOf(s.day[move(s, snap(s, D('2024-03-31')), -1, 'month')])).toBe('2024-02-29')
    expect(isoOf(s.day[move(s, snap(s, D('2024-02-29')), 1, 'year')])).toBe('2025-02-28')
  })
  it('still moves a step when the jump lands on the step it left, or beyond the end', () => {
    const m = series([['2026-01-31', 1], ['2026-02-28', 2], ['2026-03-31', 3]])
    expect(move(m, 1, 1, 'week')).toBe(2)       // a week on is nearest this same step: the next one instead
    expect(move(s, 795, 1, 'year')).toBe(799)   // a year on is past the end: the last step
    expect(move(s, 799, 1, 'year')).toBe(799)
  })
  it('offers only jumps longer than the record\'s step, the first named by the step', () => {
    // regression (Ben 2026-12-20): "by month" read as a monthly map; a jump is a length, shown after the word Step
    expect(jumpChoices(1).map((j) => j.label)).toEqual(['1 day', '1 week', '1 month', '1 year'])
    expect(jumpChoices(8).map((j) => j.label)).toEqual(['8 days', '1 month', '1 year'])
    expect(jumpChoices(31).map((j) => j.label)).toEqual(['1 month', '1 year'])
    expect([moveLabel(-1, 'step', jumpChoices(1)), moveLabel(1, 'step', jumpChoices(1))]).toEqual(['Previous step', 'Next step'])
    expect([moveLabel(-1, 'month', jumpChoices(1)), moveLabel(1, 'year', jumpChoices(1))]).toEqual(['Back 1 month', 'On 1 year'])
  })
})

describe('the record high and low', () => {
  it('are the steps of the highest and the lowest value, the earliest of equals, values missing skipped', () => {
    const s = series([['2026-01-01', null], ['2026-01-02', 3], ['2026-01-03', 9], ['2026-01-04', 1], ['2026-01-05', 9], ['2026-01-06', 1]])
    expect(extremes(s)).toEqual({ hi: 2, lo: 3 })
  })
  it('are null for a record with no value', () => {
    expect(extremes(series([['2026-01-01', null]]))).toBeNull()
    expect(extremes(series([]))).toBeNull()
  })
})

describe('the marks on the chart', () => {
  // a week: the high on the 3rd, the low on the 4th, the 7th has no value, so the latest value is the 6th's
  const week = series([['2026-01-01', 5], ['2026-01-02', 3], ['2026-01-03', 9], ['2026-01-04', 1], ['2026-01-05', 4], ['2026-01-06', 6], ['2026-01-07', null]])
  it('the latest value is the last step that has one', () => {
    expect(lastValue(week)).toBe(5)
    expect(lastValue(series([['2026-01-01', null]]))).toBe(-1)
  })
  it('reads the host\'s bookmarks from JSON or an array, the words trimmed', () => {
    expect(parseMarks('[{"t":"2016-08","label":" 2016 bleaching "}]')).toEqual([{ t: '2016-08', label: '2016 bleaching' }])
    expect(parseMarks([{ t: '2026-01-03', label: 'survey' }, { t: '2026', label: 'a year' }, { t: '2026-01-05T12:00:00Z', label: 'an instant' }]).map((b) => b.t))
      .toEqual(['2026-01-03', '2026', '2026-01-05T12:00:00Z'])
  })
  it('a bad value gives no bookmark: not JSON, not an array, nothing', () => {
    for (const v of ['[{"t":"2016-08"', '{"t":"2016-08","label":"x"}', '"2016"', 'null', '', null, undefined, 42, { t: '2016', label: 'x' }]) expect(parseMarks(v), String(v)).toEqual([])
  })
  it('an entry without a date the map can read, or without words, is left out; at most MAX_MARKS, a label at most MARK_CHARS', () => {
    expect(parseMarks([{ t: '2016-13', label: 'no month 13' }, { t: 'August', label: 'no year' }, { t: 2016, label: 'a number' }, { t: '2016', label: '  ' },
      { t: '2016', label: 7 }, null, 'x', { t: '2017', label: 'kept' }])).toEqual([{ t: '2017', label: 'kept' }])
    expect(parseMarks(Array.from({ length: 30 }, (_, i) => ({ t: `${2000 + i}`, label: `y${i}` })))).toHaveLength(MAX_MARKS)
    expect(parseMarks([{ t: '2016', label: 'x'.repeat(200) }])[0].label).toHaveLength(MARK_CHARS)
  })
  it('the record high and low and the latest value, by step', () => {
    expect(recordMarks(week)).toEqual([
      { kind: 'high', i: 2, name: 'Record high' }, { kind: 'low', i: 3, name: 'Record low' }, { kind: 'latest', i: 5, name: 'Latest value' }])
  })
  it('on one step: high, low, latest, then the bookmarks as given', () => {
    const s = series([['2026-01-01', 1], ['2026-01-02', 9]])
    expect(recordMarks(s, [{ t: '2026-01-02', label: 'b' }, { t: '2026-01-02', label: 'a' }]).map((k) => `${k.i}${k.kind}${k.kind === 'mark' ? k.name : ''}`))
      .toEqual(['0low', '1high', '1latest', '1markb', '1marka'])
  })
  it('no record high or low when the record holds one value throughout; nothing for an empty record', () => {
    expect(recordMarks(series([['2026-01-01', 4], ['2026-01-02', 4]])).map((k) => k.kind)).toEqual(['latest'])
    expect(recordMarks(series([]), [{ t: '2026', label: 'x' }])).toEqual([])
  })
  it('without its own marks (`no-marks`) only the bookmarks are drawn', () => {
    expect(recordMarks(week, [{ t: '2026-01-04', label: 'survey' }], false)).toEqual([{ kind: 'mark', i: 3, name: 'survey' }])
  })
  it('a bookmark stands where the map would: a month on the first step inside it; one outside the record is left out', () => {
    const monthly = series([['2016-06-16', 1], ['2016-07-16', 2], ['2016-08-16', 3], ['2016-09-16', 4]])
    const got = recordMarks(monthly, [{ t: '2016-08', label: 'bleaching' }, { t: '2015-01', label: 'before' }, { t: '2017-05-01', label: 'after' }, { t: '2016', label: 'the year' }], false)
    expect(got).toEqual([{ kind: 'mark', i: 0, name: 'the year' }, { kind: 'mark', i: 2, name: 'bleaching' }])
  })
  it('moves marks that would cover each other apart, up or down only, the record\'s own marks staying put', () => {
    // a bookmark two px from the record high, both set above their values: the bookmark moves; a mark far off stays
    expect(spreadMarks([{ x: 100, y: 40, up: true, own: false }, { x: 102, y: 38, up: true, own: true }, { x: 300, y: 40, up: true, own: true }])).toEqual([24, 38, 40])
    // no room above (`min` 8): it goes below instead; a mark set under its value (the low) moves down
    expect(spreadMarks([{ x: 0, y: 10, up: true, own: true }, { x: 0, y: 12, up: true, own: false }])).toEqual([10, 24])
    expect(spreadMarks([{ x: 0, y: 100, up: true, own: true }, { x: 5, y: 100, up: false, own: true }])).toEqual([100, 114])
    // a mark's own `min` (under the cursor's flag): no room above, so below
    expect(spreadMarks([{ x: 0, y: 30, up: true, own: true }, { x: 0, y: 30, up: true, own: false, min: 20 }])).toEqual([30, 44])
    // a third mark on the same spot steps past both
    expect(spreadMarks([{ x: 0, y: 100, up: true, own: true }, { x: 0, y: 100, up: true, own: true }, { x: 0, y: 100, up: true, own: true }])).toEqual([100, 86, 72])
  })
  it('says a mark\'s name, value and day, and the side of the window it is on when outside', () => {
    expect(markLabel('Record high', 30.123, D('2023-08-03'), '°C')).toBe('Record high: 30.12 °C on 3 Aug 2023')
    expect(markLabel('2016 bleaching', NaN, D('2016-08-01'), '°C')).toBe('2016 bleaching: 1 Aug 2016')
    expect(markLabel('Record low', 1, D('2020-02-02'), null, -1)).toBe('Record low: 1.00 on 2 Feb 2020 (before the window)')
    expect(markLabel('Latest value', 1, D('2026-02-02'), null, 1)).toBe('Latest value: 1.00 on 2 Feb 2026 (after the window)')
  })
})

describe('the usual for the day', () => {
  it('counts only the years the record covers whole', () => {
    expect(fullYears(daily('1985-04-01', D('2026-12-18') - D('1985-04-01') + 1, () => 1))).toEqual([1986, 2025])
    expect(fullYears(daily('2020-01-01', 366 + 365, () => 1))).toEqual([2020, 2021])
    expect(fullYears(daily('2020-03-01', 200, () => 1))).toBeNull()
    expect(fullYears(series([]))).toBeNull()
  })
  it('lets a monthly record start and end within a step of the year\'s ends', () => {
    const months = Array.from({ length: 30 }, (_, i) => [isoOf(addMonths(D('2002-07-31'), i)), i] as [string, number])
    const s = series(months)   // 2002-07-31 to 2004-12-31, dated at the end of each month
    expect(fullYears(s, 31)).toEqual([2003, 2004])
  })
  it('keys the same time of year: the calendar day, the month, or the step\'s slot', () => {
    expect(usualKey(D('2024-02-29'), 1)).toBe(usualKey(D('2020-02-29'), 1))
    expect(usualKey(D('2024-03-01'), 1)).toBe(usualKey(D('2023-03-01'), 1))   // not shifted by the leap day
    expect(usualKey(D('2024-07-31'), 31)).toBe(usualKey(D('2023-07-16'), 31))
    expect(usualKey(D('2024-01-09'), 8)).toBe(1)
  })
  it('is the mean of that calendar day over the full years alone', () => {
    // 1 Jul 2019 to 30 Jun 2022: full years 2020 and 2021; the value is the year, so the usual is 2020.5 everywhere
    const s = daily('2019-07-01', D('2022-06-30') - D('2019-07-01') + 1, (i) => new Date((D('2019-07-01') + i) * 864e5).getUTCFullYear())
    const u = usual(s)
    expect(fullYears(s)).toEqual([2020, 2021])
    expect(u[snap(s, D('2019-08-15'))]).toBe(2020.5)   // a part year is given the usual, and does not weigh on it
    expect(u[snap(s, D('2022-03-01'))]).toBe(2020.5)
    expect(u[snap(s, D('2020-02-29'))]).toBe(2020)     // 29 February: the leap years among them
  })
  it('skips missing values and is NaN where no full year holds that time of year', () => {
    const s = series([['2020-01-01', 4], ['2020-12-31', 6], ['2021-01-01', null], ['2021-12-31', 8], ['2022-06-01', 5]])
    const u = usual(s, 1, [2020, 2021])
    expect(Array.from(u)).toEqual([4, 7, 4, 7, NaN])
    expect(Array.from(usual(s, 1, null)).every(Number.isNaN)).toBe(true)
  })
})

describe('the window', () => {
  const first = D('1985-04-01'), last = D('2026-12-18')
  it('offers the presets that say something for the record', () => {
    expect(presetChoices(1, first, last).map((p) => p.label)).toEqual(['30 days', '1 year', '5 years', 'All'])
    expect(presetChoices(31, D('2002-07-31'), D('2023-12-31')).map((p) => p.label)).toEqual(['5 years', 'All'])
    expect(presetChoices(1, D('2026-01-01'), D('2026-03-01')).map((p) => p.label)).toEqual(['30 days', 'All'])
  })
  it('opens on a year of a daily record, five of a monthly one, all of a short one', () => {
    expect(defaultPreset(1, first, last)).toBe('1y')
    expect(defaultPreset(31, D('2002-07-31'), D('2023-12-31'))).toBe('5y')
    expect(defaultPreset(1, D('2026-01-01'), D('2026-03-01'))).toBe('all')
  })
  it('centres a preset on the cursor and moves it inside the record', () => {
    expect(presetWin(30, D('2020-06-16'), first, last)).toEqual([D('2020-06-01'), D('2020-07-01')])
    expect(presetWin(365, last, first, last)).toEqual([last - 365, last])     // at the latest step the window ends there
    expect(presetWin(30, first, first, last)).toEqual([first, first + 30])
    expect(presetWin(Infinity, D('2020-06-16'), first, last)).toEqual([first, last])
    expect(presetWin(PRESETS[2].days, D('2026-06-01'), D('2026-01-01'), last)).toEqual([D('2026-01-01'), last])   // longer than the record: all of it
  })
  it('keeps its length when moved back inside the record', () => {
    expect(clampWin([first - 10, first + 20], first, last)).toEqual([first, first + 30])
    expect(clampWin([last - 5, last + 25], first, last)).toEqual([last - 30, last])
    expect(clampWin([first - 5, last + 5], first, last)).toEqual([first, last])
  })
  it('follows the cursor only when it leaves the window', () => {
    const w: [number, number] = [D('2026-01-01'), D('2026-01-31')]
    expect(followWin(w, D('2026-01-15'), first, last)).toBe(w)
    expect(followWin(w, D('2023-08-12'), first, last)).toEqual([D('2023-07-28'), D('2023-08-27')])
  })
  it('drags the band whole, and an edge alone no closer than the least width', () => {
    const w: [number, number] = [D('2026-01-01'), D('2026-03-01')]
    expect(dragWin(w, 'band', -31, first, last)).toEqual([D('2025-12-01'), D('2026-01-29')])
    expect(dragWin(w, 'band', 9999, first, last)).toEqual([last - 59, last])
    expect(dragWin(w, 'start', 20, first, last)).toEqual([D('2026-01-21'), D('2026-03-01')])
    expect(dragWin(w, 'start', 9999, first, last, 7)).toEqual([D('2026-02-22'), D('2026-03-01')])
    expect(dragWin(w, 'end', -9999, first, last, 7)).toEqual([D('2026-01-01'), D('2026-01-08')])
    expect(dragWin(w, 'end', 9999, first, last)).toEqual([D('2026-01-01'), last])
    expect(dragWin(w, 'start', -99999, first, last)).toEqual([first, D('2026-03-01')])
  })
})

describe('the chart\'s scales', () => {
  it('maps a day to x and back', () => {
    const w: [number, number] = [100, 200]
    expect(xOf(100, w, 500)).toBe(0)
    expect(xOf(150, w, 500)).toBe(250)
    expect(xOf(200, w, 500)).toBe(500)
    expect(dayAt(250, w, 500)).toBe(150)
    expect(dayAt(-40, w, 500)).toBe(100)    // outside the plot: the window's end
    expect(dayAt(9999, w, 500)).toBe(200)
    expect(xOf(7, [7, 7], 300)).toBe(150)
    for (const d of [100, 123, 177, 200]) expect(dayAt(xOf(d, w, 640), w, 640)).toBe(d)
  })
  it('makes round ticks that bound the values', () => {
    expect(niceTicks(21.3, 31.8)).toEqual([20, 25, 30, 35])
    expect(niceTicks(0.12, 0.47)).toEqual([0.1, 0.2, 0.3, 0.4, 0.5])
    expect(niceTicks(240, 2900)).toEqual([0, 1000, 2000, 3000])
    expect(niceTicks(5, 5)).toEqual([4.5, 5, 5.5])   // one value: half a unit either side
  })
  it('fits the value axis to the values, a twentieth beyond each end, with the round ticks inside it', () => {
    expect(valueAxis(19, 31)).toEqual({ min: 18.4, max: 31.6, ticks: [20, 25, 30] })
    expect(valueAxis(5, 5)).toEqual({ min: 4.45, max: 5.55, ticks: [4.5, 5, 5.5] })
  })
  it('ticks days in a short window, months in a year (January as its year), years beyond', () => {
    expect(timeTicks([D('2026-11-18'), D('2026-12-18')], 5).map((t) => t.label)).toEqual(['18 Nov', '24 Nov', '30 Nov', '6 Dec', '12 Dec', '18 Dec'])
    expect(timeTicks([D('2025-12-18'), D('2026-12-18')], 12).map((t) => t.label)).toEqual(['2026', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'])
    expect(timeTicks([D('2025-12-18'), D('2026-12-18')], 5).map((t) => t.label)).toEqual(['2026', 'Apr', 'Jul', 'Oct'])
    expect(timeTicks([D('1985-04-01'), D('2026-12-18')], 9).map((t) => t.label)).toEqual(['1985', '1990', '1995', '2000', '2005', '2010', '2015', '2020', '2025'].slice(1))
    expect(timeTicks([D('2020-06-01'), D('2026-06-01')], 8).map((t) => t.label)).toEqual(['2021', '2022', '2023', '2024', '2025', '2026'])
  })
})

describe('the chart\'s columns', () => {
  const s = series([['2026-01-01', 10, 1], ['2026-01-02', 12, 2], ['2026-01-03', null], ['2026-01-04', 14], ['2026-01-05', 11, 1]])
  const u = new Float64Array([9, 9, 9, 9, NaN])
  it('draws one column a step where the window is sparse: the value, its band and the usual', () => {
    const c = columns(s, u, [D('2026-01-01'), D('2026-01-05')], 400)
    expect(c.binned).toBe(false)
    expect(c.x).toEqual([0, 100, 300, 400])   // the step with no value has no column
    expect(c.mean).toEqual([10, 12, 14, 11])
    expect(c.lo).toEqual(c.mean)
    expect(c.bLo).toEqual([9, 10, 14, 10])
    expect(c.bHi).toEqual([11, 14, 14, 12])   // no SD: the band is the value itself
    expect(c.u).toEqual([9, 9, 9, NaN])
  })
  it('keeps to the steps inside the window', () => {
    expect(columns(s, null, [D('2026-01-02'), D('2026-01-04')], 200).mean).toEqual([12, 14])
    expect(columns(s, null, [D('2027-01-01'), D('2027-02-01')], 200).x).toEqual([])
  })
  it('bins a dense window by pixel: the lowest, the highest and the mean of each', () => {
    const d = daily('2020-01-01', 1000, (i) => i % 10, 1)   // 1000 days in 100 px: 10 a pixel
    const c = columns(d, null, [D('2020-01-01'), D('2020-01-01') + 999], 100)
    expect(c.binned).toBe(true)
    expect(c.x.length).toBe(100)
    expect(c.x[0]).toBe(0.5)
    expect([c.lo[3], c.hi[3], c.bLo[3], c.bHi[3]]).toEqual([0, 9, -1, 10])
    expect(c.mean[3]).toBeCloseTo(4.5, 6)
  })
  it('puts a NaN column in a hole longer than the gap, so no line crosses it', () => {
    const h = series([['2026-01-01', 1], ['2026-01-02', 2], ['2026-01-20', 3], ['2026-01-21', 4]])
    const c = columns(h, null, [D('2026-01-01'), D('2026-01-21')], 200, 1.5)
    expect(c.mean).toEqual([1, 2, NaN, 3, 4])
    expect(linePath(c.x, c.mean, (v) => v)).toBe('M0 1L10 2M190 3L200 4')
    expect(areaPath(c.x, c.lo, c.hi, (v) => v)).toBe('M0 1L10 2L10 2L0 1ZM190 3L200 4L200 4L190 3Z')
    expect(columns(h, null, [D('2026-01-01'), D('2026-01-21')], 200).mean).toEqual([1, 2, 3, 4])   // no gap given: joined
  })
  it('writes a path through the columns and a closed area between two lines', () => {
    expect(linePath([0, 10, 20], [1, NaN, 3], (v) => v * 2)).toBe('M0 2M20 6')
    expect(areaPath([0, 10], [1, 2], [3, 5], (v) => 10 - v)).toBe('M0 7L10 5L10 8L0 9Z')
    expect(areaPath([], [], [], (v) => v)).toBe('')
  })
})

describe('a dataset known by its extent alone', () => {
  it('reads an ISO step in days', () => {
    expect(isoStepDays('P1D')).toBe(1)
    expect(isoStepDays('P8D')).toBe(8)
    expect(isoStepDays('P1M')).toBe(30)
    expect(isoStepDays(null)).toBe(1)
  })
  it('counts monthly steps back by calendar month from the last, on its day of the month', () => {
    const last = D('2026-11-16')
    expect(isoOf(extentStep(last, 0, 30))).toBe('2026-11-16')
    expect(isoOf(extentStep(last, 9, 30))).toBe('2026-02-16')
    expect(isoOf(extentStep(D('2023-12-31'), 10, 30))).toBe('2023-02-28')
    expect(isoOf(extentStep(D('2026-12-18'), 3, 8))).toBe('2026-11-24')
  })
  it('finds the step nearest a day, never past the first or the last', () => {
    const first = D('2002-06-16'), last = D('2026-11-16')
    expect(extentIndex(last, first, last, 30)).toBe(0)
    expect(extentIndex(D('2026-03-01'), first, last, 30)).toBe(9)    // 1 Mar is nearer 16 Feb than 16 Mar
    expect(extentIndex(D('2027-06-01'), first, last, 30)).toBe(0)
    expect(isoOf(extentStep(last, extentIndex(D('1990-01-01'), first, last, 30), 30))).toBe('2002-06-16')
    expect(extentIndex(D('2026-12-10'), D('1985-04-01'), D('2026-12-18'), 1)).toBe(8)
  })
})

describe('the slice on the map', () => {
  it('is drawn when the host says the map has drawn the step of `t`, read as the map reads a date', () => {
    expect(isDrawn('2026-12-16', '2026-12-16')).toBe(true)
    expect(isDrawn('2024-07', '2024-07-01')).toBe(true)
    expect(isDrawn('latest', null)).toBe(true)
    expect(isDrawn('', null)).toBe(true)
  })
  it('is not drawn while the map shows the step before', () => {
    expect(isDrawn('2026-12-15', '2026-12-16')).toBe(false)
    expect(isDrawn('latest', '2026-12-16')).toBe(false)
  })
  it('a host that does not say (no `drawn`) does not hold Play back', () => {
    expect(isDrawn(null, '2026-12-16')).toBe(true)
  })
})

describe('the words', () => {
  it('says a value with its unit', () => {
    expect(valueLabel(25.338, '°C')).toBe('25.34 °C')
    expect(valueLabel(806.5, 'mg m-2 day-1')).toBe('806.5 mg m-2 day-1')
    expect(valueLabel(2938.76, null)).toBe('2939')
  })
  it('gives the place mean, the spread inside the place, and the mean relative to the usual in its own record', () => {
    expect(readouts({ value: 25.34, sd: 0.72, usual: 24.3, years: [1986, 2025], unit: '°C', step: 1 })).toEqual({
      mean: '25.34 °C', spread: '±0.72 °C', against: '+1.04 °C relative to the usual for this day in its own record (1986 to 2025)',
    })
    expect(readouts({ value: 23, sd: NaN, usual: 24.5, years: [2003, 2022], unit: '°C', step: 31 })).toEqual({
      mean: '23.00 °C', spread: null, against: '−1.50 °C relative to the usual for this month in its own record (2003 to 2022)',
    })
  })
  it('leaves out what it cannot say: no usual without a full year, nothing without a value', () => {
    expect(readouts({ value: 25, sd: 1, usual: NaN, years: null, unit: null, step: 1 })).toEqual({ mean: '25.00', spread: '±1.00', against: null })
    expect(readouts({ value: NaN, sd: 1, usual: 24, years: [2020, 2021], unit: '°C', step: 1 })).toBeNull()
  })
  it('never says better or worse', () => {
    const all = [readouts({ value: 31, sd: 1, usual: 28, years: [1986, 2025], unit: '°C', step: 1 }), readouts({ value: 20, sd: 1, usual: 28, years: [1986, 2025], unit: '°C', step: 1 })]
    for (const r of all) expect(`${r!.mean} ${r!.spread} ${r!.against}`).not.toMatch(/better|worse|good|bad|warm|cold|high|low/i)
  })
  it('names the step, the time of year and the full years', () => {
    expect([stepWord(1), stepWord(8), stepWord(31)]).toEqual(['daily', '8-day', 'monthly'])
    expect([usualOf(1), usualOf(8), usualOf(30)]).toEqual(['day', 'time of year', 'month'])
    expect(yearsLabel([1986, 2025])).toBe('1986 to 2025')
    expect(yearsLabel([2020, 2020])).toBe('2020')
  })
  it('says what the chart\'s marks are, only those drawn', () => {
    expect(chartKey(1, true, true)).toBe('line: daily mean of the place · band: spread inside the place (±1 SD across its cells) · dashes: the usual for the day')
    expect(chartKey(31, false, false)).toBe('line: monthly mean of the place')
  })
  it('puts the chart in words', () => {
    const read = readouts({ value: 25.34, sd: 0.72, usual: 24.3, years: [1986, 2025], unit: '°C', step: 1 })
    expect(chartAlt({ title: 'Sea surface temperature from Coral Reef Watch', place: 'Florida Keys National Marine Sanctuary', win: [D('2025-12-18'), D('2026-12-18')], lo: 21.9, hi: 31.3, unit: '°C', cursor: D('2026-12-16'), read })).toBe(
      'Sea surface temperature from Coral Reef Watch in Florida Keys National Marine Sanctuary, 18 Dec 2025 to 18 Dec 2026: the place mean runs from 21.90 °C to 31.30 °C. ' +
      'At 16 Dec 2026 the place mean is 25.34 °C, +1.04 °C relative to the usual for this day in its own record (1986 to 2025).')
    expect(chartAlt({ title: 'T', place: 'P', win: [0, 1], lo: 1, hi: 2, unit: null, cursor: 1, read: null })).toBe('T in P, 1 Jan 1970 to 2 Jan 1970: the place mean runs from 1.00 to 2.00. No value at 2 Jan 1970.')
  })
})

describe('the slider inside the map', () => {
  const s = daily('2026-01-01', 100, (i) => i)   // 1 Jan to 10 Apr 2026

  it('runs along the record\'s steps inside the chart\'s window, end to end', () => {
    expect(winRange(s, [D('2026-01-01'), D('2026-04-10')])).toEqual([0, 99])
    expect(winRange(s, [D('2026-02-01'), D('2026-02-28')])).toEqual([31, 58])
    // a window wider than the record stops at the record's ends
    expect(winRange(s, [D('2025-06-01'), D('2027-01-01')])).toEqual([0, 99])
  })

  it('counts the steps of a record with gaps, not the days', () => {
    const g = series([['2026-01-01', 1], ['2026-01-02', 2], ['2026-01-20', 3], ['2026-02-01', 4]])
    expect(winRange(g, [D('2026-01-02'), D('2026-01-31')])).toEqual([1, 2])
    // no step inside the window: the step nearest its start, as both ends (a slider with one stop)
    expect(winRange(g, [D('2026-01-05'), D('2026-01-10')])).toEqual([1, 1])
    expect(winRange(series([]), [0, 1])).toEqual([-1, -1])
  })

  it('without a record reaches a year of steps back, further when the map is further back, never past the first', () => {
    expect(extentReach(0, 15000)).toBe(365)
    expect(extentReach(900, 15000)).toBe(900)
    expect(extentReach(0, 120)).toBe(120)
    expect(extentReach(0, 400, 24)).toBe(24)     // a monthly dataset: two years of months
    expect(extentReach(5, 0)).toBe(0)
  })
})

describe('the map\'s date', () => {
  it('reads a `t` as the map does: a year is its 1 January, a month its first day, a day itself, an instant its day', () => {
    expect(stepDate('2024')).toBe('2024-01-01')
    expect(stepDate('2024-07')).toBe('2024-07-01')
    expect(stepDate('2024-07-16')).toBe('2024-07-16')
    expect(stepDate('2024-07-16T09:00:00Z')).toBe('2024-07-16')
    expect(stepDate(null)).toBeNull()
    expect(stepDate('latest')).toBeNull()
  })
})

describe('the steps without a record', () => {
  it('the dataset\'s own steps are a series with no value, each day once, in order', () => {
    const s = stepsSeries(['2025-01-09T00:00:00Z', '2025-01-01T00:00:00Z', '2025-01-17T00:00:00Z', '2025-01-17T06:00:00Z', 'soon'])
    expect(Array.from(s.day, isoOf)).toEqual(['2025-01-01', '2025-01-09', '2025-01-17'])
    expect(Array.from(s.value).every(Number.isNaN)).toBe(true)
    expect(stepDays(s)).toBe(8)
  })
  it('the steps of an extent are counted back from the last, a calendar month apart when monthly', () => {
    expect(Array.from(extentSeries(D('2026-08-20'), D('2026-11-16'), 30).day, isoOf)).toEqual(['2026-08-16', '2026-09-16', '2026-10-16', '2026-11-16'].slice(1))
    expect(Array.from(extentSeries(D('2026-12-01'), D('2026-12-18'), 8).day, isoOf)).toEqual(['2026-12-02', '2026-12-10', '2026-12-18'])
    expect(extentSeries(D('2026-12-01'), D('2026-12-18'), 1).day.length).toBe(18)
    expect(extentSeries(D('1985-01-01'), D('2026-12-18'), 1, 400).day.length).toBe(400)
  })
  it('the slider runs along a year of the latest steps, further back with the cursor, never past the first', () => {
    expect(reachRange(15000, 14999)).toEqual([14999 - 365, 14999])
    expect(reachRange(15000, 13000)).toEqual([13000, 14999])
    expect(reachRange(100, 99)).toEqual([0, 99])
    expect(reachRange(400, 399, 24)).toEqual([375, 399])
    expect(reachRange(0, -1)).toEqual([-1, -1])
  })
})
