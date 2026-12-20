// the time axis reader: the url, the parse, the step of a t and the neighbours, on fixtures in ERDDAP's own shape
// (fixtures/timeaxis/: the last ten steps of Coral Reef Watch's dhw_5km on PacIOOS as it answered on 2026-12-20, and three
// synthetic axes), and the fetch on a stubbed fetch. no network.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchTimeAxis, neighbours, parseTimeAxis, periodOf, pickStep, timeAxisUrl, toTimeAxis } from './timeAxis.js'

const FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'timeaxis')
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'))
const axisOf = (f: string) => toTimeAxis(parseTimeAxis(read(f)))
const BASE = 'https://pae-paha.pacioos.hawaii.edu/erddap/'

describe('timeAxisUrl', () => {
  it('the whole axis, or a range with its brackets encoded; a missing end is the first or the last step', () => {
    expect(timeAxisUrl(BASE, 'dhw_5km')).toBe('https://pae-paha.pacioos.hawaii.edu/erddap/griddap/dhw_5km.json?time')
    expect(timeAxisUrl(BASE, 'dhw_5km', { from: '2026-12-10' }))
      .toBe('https://pae-paha.pacioos.hawaii.edu/erddap/griddap/dhw_5km.json?time%5B(2026-12-10):1:last%5D')
    expect(timeAxisUrl(BASE, 'dhw_5km', { from: '2026-01-01', to: '2026-02-01' }))
      .toBe('https://pae-paha.pacioos.hawaii.edu/erddap/griddap/dhw_5km.json?time%5B(2026-01-01):1:(2026-02-01)%5D')
    expect(timeAxisUrl(BASE, 'dhw_5km', { to: '2000-01-01' }))
      .toBe('https://pae-paha.pacioos.hawaii.edu/erddap/griddap/dhw_5km.json?time%5B0:1:(2000-01-01)%5D')
    expect(timeAxisUrl(BASE, 'x', { axis: 'date' })).toBe('https://pae-paha.pacioos.hawaii.edu/erddap/griddap/x.json?date')
  })
})

describe('parseTimeAxis and toTimeAxis', () => {
  it('a daily axis as the server wrote it: ten steps at noon, each t its day, daily', () => {
    const a = axisOf('dhw_5km_tail.json')
    expect(a.steps).toHaveLength(10)
    expect(a.steps[0]).toBe('2026-12-10T12:00:00Z')
    expect(a.steps[9]).toBe('2026-12-19T12:00:00Z')
    expect(a.ts[0]).toBe('2026-12-10')
    expect(a.ts[9]).toBe('2026-12-19')
    expect(a.stepDays).toBe(1)
    expect(a.stepLabel).toBe('daily')
  })
  it('a monthly axis held at mid-month with a month missing: its steps as they are, monthly', () => {
    const a = axisOf('monthly_mid.json')
    expect(a.steps).toHaveLength(17)
    expect(a.ts.slice(9, 12)).toEqual(['2024-10-16', '2024-11-16', '2025-01-16'])
    expect(a.stepDays).toBe(31)
    expect(a.stepLabel).toBe('monthly')
  })
  it('an 8-day axis: 8-day', () => {
    const a = axisOf('eightday.json')
    expect(a.ts).toEqual(['2025-01-01', '2025-01-09', '2025-01-17', '2025-01-25', '2025-02-02', '2025-02-10', '2025-02-18', '2025-02-26'])
    expect(a.stepLabel).toBe('8-day')
  })
  it('epoch seconds are instants; a day with two steps makes every t an instant', () => {
    const a = axisOf('sixhourly_epoch.json')
    expect(a.steps.slice(0, 2)).toEqual(['2025-03-01T00:00:00Z', '2025-03-01T06:00:00Z'])
    expect(a.ts).toEqual(a.steps)
    expect(a.stepDays).toBe(0.25)
    expect(a.stepLabel).toBe('sub-daily')
  })
  it('sorted, each step once, unreadable values dropped, the column named by the axis', () => {
    const json = { table: { columnNames: ['depth', 'time'], rows: [[0, '2025-01-03T00:00:00Z'], [0, '2025-01-01T00:00:00Z'], [0, ''], [0, 'NaN'], [0, '2025-01-03T00:00:00.000Z'], [0, null]] } }
    expect(parseTimeAxis(json)).toEqual(['2025-01-01T00:00:00Z', '2025-01-03T00:00:00Z'])
    expect(parseTimeAxis(null)).toEqual([])
    expect(parseTimeAxis({ table: {} })).toEqual([])
    expect(toTimeAxis([])).toEqual({ steps: [], ts: [], stepDays: 1, stepLabel: 'daily' })
  })
})

describe('periodOf', () => {
  it('a year, a month, a day, an instant; anything else null', () => {
    expect(periodOf('2024')).toEqual([Date.UTC(2024, 0, 1), Date.UTC(2025, 0, 1) - 1])
    expect(periodOf('2024-02')).toEqual([Date.UTC(2024, 1, 1), Date.UTC(2024, 2, 1) - 1])
    expect(periodOf('2024-02-29')).toEqual([Date.UTC(2024, 1, 29), Date.UTC(2024, 2, 1) - 1])
    expect(periodOf('2024-02-29T09:00:00Z')).toEqual([Date.UTC(2024, 1, 29, 9), Date.UTC(2024, 1, 29, 9)])
    expect(periodOf('latest')).toBeNull()
    expect(periodOf('')).toBeNull()
  })
})

describe('pickStep', () => {
  const daily = axisOf('dhw_5km_tail.json')
  const monthly = axisOf('monthly_mid.json')
  const eight = axisOf('eightday.json')
  const six = axisOf('sixhourly_epoch.json')
  it('null and "latest" are the last step', () => {
    expect(pickStep(daily, null)).toEqual({ index: 9, t: '2026-12-19', at: '2026-12-19T12:00:00Z', day: '2026-12-19', inPeriod: true })
    expect(pickStep(daily, 'latest')?.index).toBe(9)
  })
  it('a day of a daily axis is that step, with its own instant to ask for', () => {
    expect(pickStep(daily, '2026-12-12')).toEqual({ index: 2, t: '2026-12-12', at: '2026-12-12T12:00:00Z', day: '2026-12-12', inPeriod: true })
  })
  it('a month of a mid-month axis is the step inside it, never the month before (the first of March drew February)', () => {
    expect(pickStep(monthly, '2024-03')?.t).toBe('2024-03-16')
    expect(pickStep(monthly, '2024-03')?.inPeriod).toBe(true)
    // a day is a period of its own: no step on the first of March, so the nearest, which is February's
    expect(pickStep(monthly, '2024-03-01')).toMatchObject({ t: '2024-02-16', inPeriod: false })
  })
  it('a month the axis skips is the nearest step, said to be outside it', () => {
    expect(pickStep(monthly, '2024-12')).toMatchObject({ t: '2024-11-16', inPeriod: false })
  })
  it('a year is its first step', () => {
    expect(pickStep(monthly, '2025')).toMatchObject({ t: '2025-01-16', inPeriod: true })
  })
  it('a day between two 8-day steps is the nearer, the earlier of two equally near', () => {
    expect(pickStep(eight, '2025-01-12')?.t).toBe('2025-01-09')
    expect(pickStep(eight, '2025-01-13')?.t).toBe('2025-01-09')
    expect(pickStep(eight, '2025-01-14')?.t).toBe('2025-01-17')
  })
  it('before the first step is the first, after the last the last, both outside the period', () => {
    expect(pickStep(daily, '2020-01-01')).toMatchObject({ index: 0, inPeriod: false })
    expect(pickStep(daily, '2027-01-01')).toMatchObject({ index: 9, inPeriod: false })
  })
  it('on a sub-daily axis a day is its first step and an instant the nearest', () => {
    expect(pickStep(six, '2025-03-02')?.t).toBe('2025-03-02T00:00:00Z')
    expect(pickStep(six, '2025-03-01T07:00:00Z')?.t).toBe('2025-03-01T06:00:00Z')
  })
  it('an empty axis or a t that is not a date: null', () => {
    expect(pickStep(toTimeAxis([]), null)).toBeNull()
    expect(pickStep(daily, 'soon')).toBeNull()
  })
})

describe('neighbours', () => {
  const a = toTimeAxis(['2025-01-01', '2025-01-02', '2025-01-03', '2025-01-04', '2025-01-05'].map((d) => `${d}T12:00:00Z`))
  it('nearest first, the later of each pair first, bounded by the ends', () => {
    expect(neighbours(a, 2)).toEqual([3, 1])
    expect(neighbours(a, 2, { before: 2, after: 2 })).toEqual([3, 1, 4, 0])
    expect(neighbours(a, 4, { before: 2, after: 2 })).toEqual([3, 2])
    expect(neighbours(a, 0, { before: 1, after: 3 })).toEqual([1, 2, 3])
    expect(neighbours(a, 2, { before: 0, after: 1 })).toEqual([3])
    expect(neighbours(a, -1)).toEqual([])
  })
})

describe('fetchTimeAxis', () => {
  const body = fs.readFileSync(path.join(FIX, 'dhw_5km_tail.json'), 'utf8')
  it('asks the axis url once for every caller, and forgets a failure', async () => {
    const urls: string[] = []
    let fail = true
    const fetchFn = (async (u: string) => {
      urls.push(u)
      if (fail) { fail = false; return new Response('Error {\n  code=404;\n  message=Not Found: Currently unknown datasetID=nope_a\n}', { status: 404, statusText: 'Not Found' }) }
      return new Response(body, { status: 200 })
    }) as unknown as typeof fetch
    await expect(fetchTimeAxis(BASE, 'nope_a', { fetch: fetchFn })).rejects.toThrow('404 Not Found from ERDDAP: Error {\n  code=404;\n  message=Not Found: Currently unknown datasetID=nope_a\n}')
    expect(urls).toHaveLength(1)
    const [a, b] = await Promise.all([fetchTimeAxis(BASE, 'nope_a', { fetch: fetchFn }), fetchTimeAxis(BASE, 'nope_a', { fetch: fetchFn })])
    expect(a).toBe(b)
    expect(a.ts.at(-1)).toBe('2026-12-19')
    expect(urls).toEqual([timeAxisUrl(BASE, 'nope_a'), timeAxisUrl(BASE, 'nope_a')])
  })
  it('a 404 is asked once, not retried', async () => {
    let n = 0
    const fetchFn = (async () => { n++; return new Response('Not Found', { status: 404 }) }) as unknown as typeof fetch
    await expect(fetchTimeAxis(BASE, 'nope_b', { fetch: fetchFn })).rejects.toThrow(/^404/)
    expect(n).toBe(1)
  })
  it('an axis with no step is a failure', async () => {
    const fetchFn = (async () => new Response('{"table":{"columnNames":["time"],"rows":[]}}')) as unknown as typeof fetch
    await expect(fetchTimeAxis(BASE, 'empty_c', { fetch: fetchFn })).rejects.toThrow('empty_c: the server lists no time step')
  })
  it('a caller\'s signal stops its own wait, not the shared request', async () => {
    let answer!: (r: Response) => void
    const fetchFn = (() => new Promise<Response>((r) => { answer = r })) as unknown as typeof fetch
    const ctl = new AbortController()
    const mine = fetchTimeAxis(BASE, 'slow_d', { fetch: fetchFn, signal: ctl.signal })
    const other = fetchTimeAxis(BASE, 'slow_d', { fetch: fetchFn })
    ctl.abort(new Error('moved on'))
    await expect(mine).rejects.toThrow('moved on')
    answer(new Response(body))
    expect((await other).steps).toHaveLength(10)
  })
})
