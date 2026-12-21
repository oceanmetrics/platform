// the centre rule of cmems-arco: a cell counts when its centre is inside the polygon or on its boundary (shapely
// intersects_xy, om_extract.readers.copernicus `cell_means`), one rule per test, and the fixture place against the cells
// shapely found (fixtures/arco/expected.json, made by make_fixture.py)
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Feature, MultiPolygon } from 'geojson'
import { centreCells } from './centres.js'

const ARCO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'arco')
const axis = (from: number, step: number, n: number) => Array.from({ length: n }, (_, k) => from + k * step)
/** keys as [lon, lat] centres, to read a failure */
const centres = (keys: number[], lon: number[], lat: number[]) => keys.map((k) => [lon[k % lon.length], lat[Math.floor(k / lon.length)]])

// a lattice of whole numbers 0..5 on both axes
const L = axis(0, 1, 6)
const square = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]

describe('centreCells', () => {
  it('counts the centres on every edge of a square, the top and right ones included', () => {
    expect(centres(centreCells([[square(1, 1, 3, 2)]], L, L), L, L)).toEqual([[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2]])
  })
  it('counts a centre that is a vertex at the top of a triangle', () => {
    expect(centres(centreCells([[[[0.5, 0.5], [3.5, 0.5], [2, 3], [0.5, 0.5]]]], L, L), L, L)).toEqual([[1, 1], [2, 1], [3, 1], [2, 2], [2, 3]])
  })
  it('leaves out the centres inside a hole, and counts those on its boundary', () => {
    const got = centres(centreCells([[square(0.5, 0.5, 4.5, 4.5), square(1.5, 1.5, 3, 3.5)]], L, L), L, L)
    expect(got).not.toContainEqual([2, 2])
    expect(got).not.toContainEqual([2, 3])
    expect(got).toContainEqual([3, 2])      // on the hole's right edge
    expect(got).toContainEqual([3, 3])      // on its right edge, at the top
    expect(got).toContainEqual([1, 1])
    expect(got.length).toBe(16 - 2)
  })
  it('counts a cell once when two parts share it (a shared edge)', () => {
    expect(centreCells([[square(0, 0, 2, 1)], [square(2, 0, 4, 1)]], L, L)).toEqual([0, 1, 2, 3, 4, 6, 7, 8, 9, 10])
  })
  it('reads a ring that is not closed', () => {
    expect(centreCells([[[[1, 1], [3, 1], [3, 2], [1, 2]]]], L, L)).toEqual(centreCells([[square(1, 1, 3, 2)]], L, L))
  })
  it('counts the centre at -180 once for a place split at ±180 (its western part touches -180, the eastern +180)', () => {
    const lon = axis(-180, 0.5, 720), lat = axis(-1, 0.5, 5)
    const west = square(-180, -0.5, -179.2, 0.5), east = square(179.3, -0.5, 180, 0.5)
    const got = centres(centreCells([[west], [east]], lon, lat), lon, lat)
    expect(got.filter(([x]) => x === -180)).toEqual([[-180, -0.5], [-180, 0], [-180, 0.5]])
    expect(got.filter(([x]) => x > 0)).toEqual([[179.5, -0.5], [179.5, 0], [179.5, 0.5]])
    expect(got.length).toBe(3 * 2 + 3)
  })
  it('gives nothing for a polygon between the centres', () => {
    expect(centreCells([[square(1.2, 1.2, 1.8, 1.8)]], L, L)).toEqual([])
  })
  it('the fixture place: the cells shapely.intersects_xy finds, each once, row by row', () => {
    const exp = JSON.parse(readFileSync(path.join(ARCO, 'expected.json'), 'utf8')) as { cells: [number, number][] }
    const f = JSON.parse(readFileSync(path.join(ARCO, 'place.geojson'), 'utf8')) as Feature<MultiPolygon>
    const lat = axis(10, 0.25, 12).map(Math.fround), lon = axis(20, 0.25, 16).map(Math.fround)
    const got = centreCells(f.geometry.coordinates, lon, lat).map((k) => [lat[Math.floor(k / lon.length)], lon[k % lon.length]])
    expect(got).toEqual(exp.cells)
  })
})
