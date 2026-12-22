// @oceanmetrics/map/compare: two views of a map compared (map 0.7.0, README "Compare"). the swipe moved from the Dashboards
// Map's compare mode (viewer/src/lib/map/compare.ts and swipeLayers.ts, rules and words unchanged) and made general: two sets
// of layer ids, each drawn on its own side of a handle, instead of two grid slots. and the side-by-side view's one rule: two
// maps kept in step without an echo. plain functions over the slice of a MapLibre map they use; maplibre-gl is types only.
//
// the swipe is one map, never a second canvas, and nothing is re-laid-out while the handle or the map moves (never a
// `setFilter` per frame): each run of a side's layers in the map's order is bracketed by two custom layers, one that sets the
// WebGL scissor box to its side just under the run and one that clears it just above. MapLibre 6 touches the scissor only in
// its debug drawing, so nothing else is clipped. a straight screen line on the flat map and on the globe alike. layers in
// neither set (boundaries, labels) are drawn whole on both sides.
import type { CustomLayerInterface } from 'maplibre-gl'

// ---- the handle ----

/** the swipe's share of the map width, kept off the edges so the handle stays in reach */
export const SWIPE_MIN = 0.02
export const SWIPE_MAX = 0.98
export const clampSwipe = (f: number) => (Number.isFinite(f) ? Math.min(SWIPE_MAX, Math.max(SWIPE_MIN, f)) : 0.5)

/** the handle's x in CSS pixels at a swipe fraction of a box `width` wide */
export const swipeX = (fraction: number, width: number) => Math.round(clampSwipe(fraction) * width)

/** the fraction under a pointer at `clientX` over a box (its `getBoundingClientRect()`): the middle for a box of no width */
export const swipeAt = (clientX: number, box: { left: number; width: number }) => clampSwipe(box.width ? (clientX - box.left) / box.width : 0.5)

/**
 * the scissor box of a side of the swipe in drawing-buffer pixels, origin bottom-left as WebGL has it, the whole height:
 * `left` from the left edge to the handle, `right` from the handle to the right edge. each side is cut to its own half, so
 * neither shows through the other. the buffer is the canvas at the device pixel ratio, so the line lands on the handle at
 * any ratio
 */
export function scissorBox(fraction: number, bufferWidth: number, bufferHeight: number, side: 'left' | 'right' = 'left'): [number, number, number, number] {
  const x = Math.round(clampSwipe(fraction) * bufferWidth)
  return side === 'left' ? [0, 0, x, bufferHeight] : [x, 0, bufferWidth - x, bufferHeight]
}

/** the handle's keys: arrows move it 5 % (Shift 1 %), Home and End to the edges, PageUp/PageDown 25 %; null for any other key */
export function keySwipe(key: string, shift: boolean, f: number): number | null {
  const step = shift ? 0.01 : 0.05
  switch (key) {
    case 'ArrowLeft': case 'ArrowDown': return clampSwipe(f - step)
    case 'ArrowRight': case 'ArrowUp': return clampSwipe(f + step)
    case 'PageDown': return clampSwipe(f - 0.25)
    case 'PageUp': return clampSwipe(f + 0.25)
    case 'Home': return SWIPE_MIN
    case 'End': return SWIPE_MAX
    default: return null
  }
}

/** the handle as a slider says it: its name, from what is left and right of it */
export const swipeLabel = (left: string, right: string) => `swipe between ${left} (left) and ${right} (right)`
/** the slider's value, 0 to 100 */
export const swipePercent = (f: number) => Math.round(clampSwipe(f) * 100)
/** the slider's value in words: the share of the map the left side holds */
export const swipeValueText = (f: number, left: string) => `${swipePercent(f)} % ${left}`

// ---- the layers of each side ----

/** the slice of a MapLibre map the placement uses (`getLayersOrder` holds custom layers too; without it, the style's layers) */
export interface LayerHost {
  getStyle(): { layers: { id: string }[] }
  getLayersOrder?(): string[]
  getLayer(id: string): unknown
  addLayer(layer: CustomLayerInterface, before?: string): unknown
  removeLayer(id: string): unknown
}

/** a run of one side's layers, next to each other in the map's order: its first and last layer and the layer above it (null: on top) */
export interface SwipeRun { side: 'left' | 'right'; first: string; last: string; next: string | null }

/**
 * the runs of each side's layers in the map's order, bottom first: a layer of neither side (or a side's layer missing from
 * the map) ends a run, so what is between two runs is drawn whole. a layer named on both sides is the left's
 */
export function swipeRuns(order: readonly string[], sides: { left: readonly string[]; right: readonly string[] }): SwipeRun[] {
  const left = new Set(sides.left), right = new Set(sides.right)
  const sideOf = (id: string) => (left.has(id) ? 'left' : right.has(id) ? 'right' : null)
  const out: SwipeRun[] = []
  let run: SwipeRun | null = null
  for (let i = 0; i < order.length; i++) {
    const s = sideOf(order[i])
    if (run && s === run.side) { run.last = order[i]; continue }
    if (run) { run.next = order[i]; out.push(run); run = null }
    if (s) run = { side: s, first: order[i], last: order[i], next: null }
  }
  if (run) out.push(run)
  return out
}

/** the map's layer order, custom layers included where the map says them */
const orderOf = (m: LayerHost) => m.getLayersOrder?.() ?? m.getStyle().layers.map((l) => l.id)

/**
 * bracket each run with its pair, bottom run first: its "on" just under its first layer and its "off" under the layer above
 * it. MapLibre inserts a layer just under the one named, so a run's off and the next run's on, both put under the same
 * layer, land in that order (off, then on); the other order would leave the next run unclipped
 */
function bracketRuns(m: LayerHost, runs: readonly SwipeRun[], pairOf: (run: SwipeRun, i: number) => readonly [CustomLayerInterface, CustomLayerInterface]) {
  runs.forEach((run, i) => {
    const [on, off] = pairOf(run, i)
    m.addLayer(on, run.first)
    m.addLayer(off, run.next ?? undefined)
  })
}

/** the four layers of the two-slot form: [left on, left off, right on, right off] */
export type SwipePairs = readonly [CustomLayerInterface, CustomLayerInterface, CustomLayerInterface, CustomLayerInterface]

/**
 * the two-slot form (the Dashboards Map: the slot at t on the right, its compare slot at t2 on the left): remove the pairs,
 * then (with both layers on the map) bracket `first` with the right pair and `second` with the left. false, with the pairs
 * gone and nothing else touched, when either layer is missing
 */
export function placeSwipePairs(m: LayerHost, first: string | null, second: string | null, pairs: SwipePairs): boolean {
  for (const l of pairs) if (m.getLayer(l.id)) m.removeLayer(l.id)
  if (!first || !second || !m.getLayer(first) || !m.getLayer(second)) return false
  const runs = swipeRuns(orderOf(m), { left: [second], right: [first] })
  bracketRuns(m, runs, (run) => (run.side === 'left' ? [pairs[0], pairs[1]] : [pairs[2], pairs[3]]))
  return true
}

/** a swipe over a map: where its handle is, and its scissor layers around each side's layers */
export interface Swipe {
  /** the handle's fraction of the width, or null: nothing is clipped (the scissor layers stay, and do nothing) */
  readonly fraction: number | null
  /** move the handle; with the map, draw the next frame (nothing else is redrawn: the scissor reads it then) */
  set(fraction: number | null, m?: { triggerRepaint(): void }): void
  /**
   * put the scissor layers around each run of `left` and `right` (layer ids) after removing the last ones: call it again
   * whenever the layers change (a new layer, a restyle, the order flipped). the number of runs bracketed
   */
  place(m: LayerHost, sides: { left: readonly string[]; right: readonly string[] }): number
  /** take the scissor layers off the map */
  remove(m: LayerHost): void
  /** the ids of the scissor layers on the map: an app's click and `clear()` rules leave them alone (`isSwipeLayer`) */
  readonly ids: readonly string[]
}

/** the scissor layers' ids: `<prefix>:<run>:<left|right|off>` */
export const isSwipeLayer = (id: string, prefix = 'swipe') => id.startsWith(`${prefix}:`) && /:(left|right|off)$/.test(id)

/**
 * a swipe of two sets of layers on one map: `left` drawn left of the handle, `right` right of it, every other layer whole.
 * `prefix` names its custom layers (`swipe:0:right`, `swipe:0:off`, ...)
 */
export function swipeScissor(prefix = 'swipe', fraction: number | null = 0.5): Swipe {
  let at: number | null = fraction
  let placed: string[] = []
  const on = (id: string, side: 'left' | 'right'): CustomLayerInterface => ({
    id, type: 'custom', renderingMode: '2d',
    render(gl) {
      if (at == null) return
      const [x, y, w, h] = scissorBox(at, gl.drawingBufferWidth, gl.drawingBufferHeight, side)
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(x, y, w, h)
    },
  })
  const off = (id: string): CustomLayerInterface => ({ id, type: 'custom', renderingMode: '2d', render(gl) { gl.disable(gl.SCISSOR_TEST) } })
  const remove = (m: LayerHost) => {
    for (const id of placed) if (m.getLayer(id)) m.removeLayer(id)
    placed = []
  }
  return {
    get fraction() { return at },
    get ids() { return placed },
    set(f, m) { at = f == null ? null : clampSwipe(f); m?.triggerRepaint() },
    place(m, sides) {
      remove(m)
      const runs = swipeRuns(orderOf(m).filter((id) => !isSwipeLayer(id, prefix)), sides)
      bracketRuns(m, runs, (run, i) => {
        const pair = [on(`${prefix}:${i}:${run.side}`, run.side), off(`${prefix}:${i}:off`)] as const
        placed.push(pair[0].id, pair[1].id)
        return pair
      })
      return runs.length
    },
    remove,
  }
}

// ---- side by side: two maps kept in step ----

/** the slice of a MapLibre map the sync uses */
export interface SyncMap {
  on(type: 'move', fn: () => void): unknown
  off(type: 'move', fn: () => void): unknown
  getCenter(): { lng: number; lat: number }
  getZoom(): number
  getBearing(): number
  getPitch(): number
  jumpTo(o: Camera): unknown
}

/** where a map looks: centre, zoom, bearing and pitch */
export interface Camera { center: [number, number]; zoom: number; bearing: number; pitch: number }

/** a map's camera */
export function cameraOf(m: Pick<SyncMap, 'getCenter' | 'getZoom' | 'getBearing' | 'getPitch'>): Camera {
  const c = m.getCenter()
  return { center: [c.lng, c.lat], zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch() }
}

/** two cameras the same to a hair (1e-9 of a degree or a zoom level): the other map need not move */
export function sameCamera(a: Camera, b: Camera): boolean {
  const near = (x: number, y: number) => Math.abs(x - y) < 1e-9
  return near(a.center[0], b.center[0]) && near(a.center[1], b.center[1]) && near(a.zoom, b.zoom) && near(a.bearing, b.bearing) && near(a.pitch, b.pitch)
}

/**
 * keep maps in step: when one moves (a drag, a zoom, a fly, a jump), the others jump to its camera. the others' own `move`
 * events, which the jump fires at once, are not passed on, so no map echoes back (one flag for all of them). the others
 * take the first map's camera at once. returns the function that stops it (call it before removing a map)
 */
export function syncMaps(first: SyncMap, ...others: SyncMap[]): () => void {
  const maps = [first, ...others]
  let busy = false
  const follow = (from: SyncMap) => {
    if (busy) return
    busy = true
    try {
      const cam = cameraOf(from)
      for (const m of maps) if (m !== from && !sameCamera(cameraOf(m), cam)) m.jumpTo(cam)
    } finally { busy = false }
  }
  const handlers = maps.map((m) => { const fn = () => follow(m); m.on('move', fn); return [m, fn] as const })
  follow(first)
  return () => { for (const [m, fn] of handlers) m.off('move', fn) }
}

/** side by side needs room for two maps: a window at least this wide (CSS pixels); below it, offer the swipe alone */
export const SIDE_BY_SIDE_MIN_WIDTH = 900
export const sideBySideFits = (width: number) => width >= SIDE_BY_SIDE_MIN_WIDTH
