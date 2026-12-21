// the cells of a lattice whose CENTRES fall inside a polygon or on its boundary: the rule of om_extract.readers.copernicus
// `cell_means` (shapely `intersects_xy`, the method of noaa-onms/eco-indicators, R `terra::extract` mean), used by
// `@oceanmetrics/engine/cmems-arco`. it is not `gridMask`: that one weighs the cells a boundary cuts by their share
// (the ERDDAP and COG rule), and its scanline leaves out a centre on a top edge; this one has no weights and counts a
// centre on any edge, a horizontal one and a vertex included, as shapely does.
//
// one pass over the edges per part: each edge adds its crossing to every row it spans (the half-open rule, so a vertex on
// a row is counted once for the even-odd fill), and a horizontal edge or a vertex lying on a row adds itself as boundary.
// a row is then filled between pairs of crossings, ends included. a centre on a slanted edge counts when the crossing
// computed in floating point equals it; shapely's exact predicate may say otherwise on that measure-zero case.

/** first index with a[k] >= x (a ascending) */
function lower(a: ArrayLike<number>, x: number): number {
  let lo = 0, hi = a.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m }
  return lo
}
/** first index with a[k] > x (a ascending) */
function upper(a: ArrayLike<number>, x: number): number {
  let lo = 0, hi = a.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= x) lo = m + 1; else hi = m }
  return lo
}

/** a ring: positions [x, y], closed or not */
export type Ring = readonly (readonly number[])[]

const push = <T>(m: Map<number, T[]>, k: number, v: T) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]) }

/**
 * the cells of the lattice (`lon`, `lat`: centres, both ascending) whose centres are inside `polygons` (a MultiPolygon's
 * coordinates: parts of rings, the first ring of a part its outline, the rest its holes) or on their boundary, as keys
 * `j * lon.length + i`, ascending (row-major: south to north, then west to east)
 */
export function centreCells(polygons: readonly (readonly Ring[])[], lon: ArrayLike<number>, lat: ArrayLike<number>): number[] {
  const nx = lon.length
  const inside = new Set<number>()
  const fill = (j: number, a: number, b: number) => { for (let i = lower(lon, a), e = upper(lon, b); i < e; i++) inside.add(j * nx + i) }
  for (const rings of polygons) {
    const cross = new Map<number, number[]>()                 // row -> x of each crossing
    const edge = new Map<number, [number, number][]>()        // row -> spans of the boundary lying on it
    for (const ring of rings) {
      const n = ring.length
      if (n < 2) continue
      const closed = ring[0][0] === ring[n - 1][0] && ring[0][1] === ring[n - 1][1]
      for (let k = 0, m = closed ? n - 1 : n; k < m; k++) {
        const [ax, ay] = ring[k], [bx, by] = ring[(k + 1) % n]
        for (let j = lower(lat, Math.min(ay, by)), e = upper(lat, Math.max(ay, by)); j < e; j++) {
          const y = lat[j]
          if (ay === by) { push(edge, j, [Math.min(ax, bx), Math.max(ax, bx)]); continue }
          if ((ay > y) !== (by > y)) push(cross, j, ax + ((y - ay) * (bx - ax)) / (by - ay))
          if (ay === y) push(edge, j, [ax, ax])
        }
      }
    }
    for (const [j, xs] of cross) {
      xs.sort((p, q) => p - q)
      for (let k = 0; k + 1 < xs.length; k += 2) fill(j, xs[k], xs[k + 1])
    }
    for (const [j, spans] of edge) for (const [a, b] of spans) fill(j, a, b)
  }
  return [...inside].sort((p, q) => p - q)
}
