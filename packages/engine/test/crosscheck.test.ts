// the engine against exactextractr (R), an implementation none of this code shares anything with.
// fixtures/crosscheck/exactextract.json holds, for three NOAA sanctuary outlines on the CRW 5 km grid, the fraction
// of every cell inside the outline as exactextractr's coverage_fraction says it, and for the Florida Keys one day's
// statistics over ERDDAP's own NetCDF. here the engine's gridMask makes the same fractions and its stats_daily
// template the same statistics from the same request as ERDDAP serves it in Parquet (what a browser reads).
// rebuild the fixture with fixtures/crosscheck/build_exactextract.R; never edit it by hand.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FeatureCollection } from 'geojson'
import { gridMask, type MaskCell } from '../src/mask.js'
import { nodeEngine } from './helpers/nodeDb.js'

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FIX = path.join(PKG, 'fixtures')
type Case = { axes: { lon: number[]; lat: number[] }; cells: [number, number, number][]; day?: string; stats?: Record<string, number> }
const R = JSON.parse(fs.readFileSync(path.join(FIX, 'crosscheck', 'exactextract.json'), 'utf8')) as { cases: Record<string, Case> }
const outline = (name: string) => JSON.parse(fs.readFileSync(path.join(FIX, `${name}.geojson`), 'utf8')) as FeatureCollection

const key = (lon: number, lat: number) => `${lon.toFixed(3)},${lat.toFixed(3)}`
const masks = new Map<string, MaskCell[]>()
const maskOf = (name: string) => {
  if (!masks.has(name)) masks.set(name, gridMask(outline(name), R.cases[name].axes.lon, R.cases[name].axes.lat).cells)
  return masks.get(name)!
}

// the two measure a cell's share a little differently: exactextractr in the plane of longitude and latitude, the
// engine by area on the sphere, where the north of a cell is narrower than its south (4e-4 of its width over 0.05
// degrees at 25 N). measured on these outlines: at most 8e-5 on one cell and 1.4e-6 on the sum. the bounds are
// about ten times that, far under the 0.12 to 0.15 of the cells the engine left out until 0.1.4
const CELL = 1e-3        // one cell's fraction
const SUM = 2e-5         // the sum of the fractions, relative

describe('gridMask against exactextractr: the fraction of each grid cell inside an outline', () => {
  for (const name of Object.keys(R.cases)) {
    it(`${name}: the same cells, each with the same fraction`, () => {
      const theirs = new Map(R.cases[name].cells.map(([lon, lat, f]) => [key(lon, lat), f]))
      const ours = new Map(maskOf(name).map((c) => [key(c.lon, c.lat), c.weight]))
      let worst = 0, at = ''
      for (const k of new Set([...theirs.keys(), ...ours.keys()])) {
        const d = Math.abs((ours.get(k) ?? 0) - (theirs.get(k) ?? 0))
        if (d > worst) { worst = d; at = k }
      }
      expect(worst, `largest difference, at cell ${at}`).toBeLessThan(CELL)
      const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0)
      expect(Math.abs(sum(ours) - sum(theirs)) / sum(theirs)).toBeLessThan(SUM)
      // a cell either implementation leaves out is one the other gives next to nothing
      const only = [...theirs.keys()].filter((k) => !ours.has(k)).concat([...ours.keys()].filter((k) => !theirs.has(k)))
      for (const k of only) expect(Math.max(ours.get(k) ?? 0, theirs.get(k) ?? 0), `cell ${k} in one mask only`).toBeLessThan(CELL)
    }, 60_000)
  }
})

describe('stats_daily against R: Florida Keys, Coral Reef Watch SST, 18 December 2026', () => {
  it('the statistics of the day from ERDDAP\'s Parquet are R\'s from its NetCDF', async () => {
    const want = R.cases.FKNMS.stats!
    const e = nodeEngine()
    await e.registerBuffer('crw.parquet', new Uint8Array(fs.readFileSync(path.join(FIX, 'crosscheck', 'crw_sst_fknms_20261218.parquet'))))
    await e.insertMask(maskOf('FKNMS'))
    const rows = await e.runTemplate('stats_daily', { expr: 's."CRW_SST"', slab: "read_parquet('crw.parquet')", mask: 'mask' })
    expect(rows).toHaveLength(1)
    const got = rows[0] as Record<string, number>
    // the cells with a value are the same cells, so what does not weigh a cell by its share is the same number
    expect(Number(got.n)).toBe(want.n)
    for (const k of ['mean', 'sd', 'min', 'max', 'p10', 'p90']) expect(got[k], k).toBeCloseTo(want[k], 9)
    // what does weigh it differs as the fractions do
    expect(Math.abs(got.mean_wt - want.mean_wt), 'mean_wt, in degrees C').toBeLessThan(1e-4)
    expect(Math.abs(got.weight_sum - want.weight_sum) / want.weight_sum, 'weight_sum').toBeLessThan(SUM)
  }, 60_000)
})
