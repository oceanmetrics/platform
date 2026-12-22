// two views of a map compared (map 0.7.0): the swipe's geometry, keys and words and the two-slot placement moved from the
// Dashboards Map (compare.test.ts, swipeLayers.test.ts, cases unchanged), the general form (two sets of layer ids), and two
// maps kept in step
import type { CustomLayerInterface } from 'maplibre-gl'
import { describe, expect, it } from 'vitest'
import {
  cameraOf, clampSwipe, isSwipeLayer, keySwipe, placeSwipePairs, sameCamera, scissorBox, SIDE_BY_SIDE_MIN_WIDTH, sideBySideFits, swipeAt, swipeLabel,
  swipePercent, swipeRuns, swipeScissor, swipeValueText, swipeX, syncMaps, type Camera, type SyncMap,
} from './compare.js'

describe('the swipe geometry (one map: each side cut by the scissor box)', () => {
  it('the handle sits at the fraction of the box, kept off the edges (erddap-places clipFor\'s inset, here the handle\'s x)', () => {
    expect(swipeX(0.5, 1280)).toBe(640)
    expect(swipeX(0.25, 390)).toBe(98)
    expect(swipeX(0, 390)).toBe(8)
    expect(swipeX(1.4, 1000)).toBe(980)
    expect(clampSwipe(Number.NaN)).toBe(0.5)
  })
  it('the scissor box is the left of the handle, whole height, in drawing-buffer pixels from the bottom-left', () => {
    // 1280 css px at a device pixel ratio of 2: the buffer is 2560 wide, the line at 1280 buffer px = 640 css px
    expect(scissorBox(0.5, 2560, 1800)).toEqual([0, 0, 1280, 1800])
    // a phone at 3x: 390 css px, the handle at 30 %
    expect(scissorBox(0.3, 1170, 1500)).toEqual([0, 0, 351, 1500])
    expect(scissorBox(-1, 1000, 600)).toEqual([0, 0, 20, 600])
  })
  it('regression: the right side is cut to the right of the handle, so it does not show through the left side', () => {
    expect(scissorBox(0.5, 2560, 1800, 'right')).toEqual([1280, 0, 1280, 1800])
    expect(scissorBox(0.3, 1170, 1500, 'right')).toEqual([351, 0, 819, 1500])
    // the two boxes meet at the handle and cover the buffer once
    const [l, r] = [scissorBox(0.37, 999, 10, 'left'), scissorBox(0.37, 999, 10, 'right')]
    expect(l[2] + r[2]).toBe(999)
    expect(r[0]).toBe(l[2])
  })
  it('the handle\'s keys: arrows 5 %, Shift 1 %, PageUp/PageDown 25 %, Home and End to the edges, other keys nothing', () => {
    expect(keySwipe('ArrowLeft', false, 0.5)).toBeCloseTo(0.45, 10)
    expect(keySwipe('ArrowRight', true, 0.5)).toBeCloseTo(0.51, 10)
    expect(keySwipe('PageDown', false, 0.1)).toBe(0.02)
    expect(keySwipe('Home', false, 0.5)).toBe(0.02)
    expect(keySwipe('End', false, 0.5)).toBe(0.98)
    expect(keySwipe('a', false, 0.5)).toBeNull()
  })
  it('the pointer\'s fraction over the box, kept off the edges; the middle for a box of no width', () => {
    expect(swipeAt(300, { left: 100, width: 800 })).toBe(0.25)
    expect(swipeAt(0, { left: 100, width: 800 })).toBe(0.02)
    expect(swipeAt(300, { left: 0, width: 0 })).toBe(0.5)
  })
  it('the handle as a slider says it (the Dashboards Map\'s words)', () => {
    expect(swipeLabel('Jul 2016', 'Jul 2024')).toBe('swipe between Jul 2016 (left) and Jul 2024 (right)')
    expect([swipePercent(0.333), swipePercent(2)]).toEqual([33, 98])
    expect(swipeValueText(0.5, 'Jul 2016')).toBe('50 % Jul 2016')
  })
})

// MapLibre's rules as the placement sees them: addLayer(l, before) inserts just under `before` (on top without it), and
// getStyle() leaves custom layers out; `withOrder` also says getLayersOrder(), custom layers included, as MapLibre 6 does
function fakeMap(ids: string[], withOrder = false) {
  const order = ids.map((id) => ({ id, type: 'fill' }))
  const m = {
    order: () => order.map((l) => l.id),
    getStyle: () => ({ layers: order.filter((l) => l.type !== 'custom') }),
    getLayer: (id: string) => order.find((l) => l.id === id),
    addLayer(l: CustomLayerInterface, before?: string) {
      const at = before ? order.findIndex((x) => x.id === before) : -1
      order.splice(at >= 0 ? at : order.length, 0, { id: l.id, type: 'custom' })
    },
    removeLayer(id: string) { order.splice(order.findIndex((l) => l.id === id), 1) },
    added: new Map<string, CustomLayerInterface>(),
  }
  const add = m.addLayer
  m.addLayer = (l, before) => { m.added.set(l.id, l); add(l, before) }
  return withOrder ? { ...m, getLayersOrder: () => order.map((l) => l.id) } : m
}

describe('the two-slot form (the Dashboards Map)', () => {
  const pair = ['t2:on', 't2:off', 't:on', 't:off'].map((id) => ({ id, type: 'custom', render() {} }) as CustomLayerInterface) as unknown as Parameters<typeof placeSwipePairs>[3]

  it('regression: each slot\'s fill sits inside its own pair (t on, t, t off, t2 on, t2, t2 off), under the places', () => {
    const m = fakeMap(['water', 'slot:grid:fill', 'slot:grid@t2:fill', 'p0:fill', 'labels'])
    expect(placeSwipePairs(m, 'slot:grid:fill', 'slot:grid@t2:fill', pair)).toBe(true)
    expect(m.order()).toEqual(['water', 't:on', 'slot:grid:fill', 't:off', 't2:on', 'slot:grid@t2:fill', 't2:off', 'p0:fill', 'labels'])
  })
  it('placed again (a theme flip, a new period) it moves, it is never doubled; on top when nothing is above', () => {
    const m = fakeMap(['water', 'slot:grid:fill', 'slot:grid@t2:fill'])
    placeSwipePairs(m, 'slot:grid:fill', 'slot:grid@t2:fill', pair)
    placeSwipePairs(m, 'slot:grid:fill', 'slot:grid@t2:fill', pair)
    expect(m.order()).toEqual(['water', 't:on', 'slot:grid:fill', 't:off', 't2:on', 'slot:grid@t2:fill', 't2:off'])
  })
  it('compare off: the pairs go and nothing else is touched', () => {
    const m = fakeMap(['water', 'slot:grid:fill', 'slot:grid@t2:fill'])
    placeSwipePairs(m, 'slot:grid:fill', 'slot:grid@t2:fill', pair)
    expect(placeSwipePairs(m, 'slot:grid:fill', null, pair)).toBe(false)
    expect(m.order()).toEqual(['water', 'slot:grid:fill', 'slot:grid@t2:fill'])
  })
  it('the same order where the map lists its custom layers too (MapLibre 6 getLayersOrder)', () => {
    const m = fakeMap(['water', 'slot:grid:fill', 'slot:grid@t2:fill', 'p0:fill', 'labels'], true)
    placeSwipePairs(m, 'slot:grid:fill', 'slot:grid@t2:fill', pair)
    placeSwipePairs(m, 'slot:grid:fill', 'slot:grid@t2:fill', pair)
    expect(m.order()).toEqual(['water', 't:on', 'slot:grid:fill', 't:off', 't2:on', 'slot:grid@t2:fill', 't2:off', 'p0:fill', 'labels'])
  })
})

describe('the general form: two sets of layer ids', () => {
  // an app's own layers (an SDM's fill and line) over a data layer, with boundaries and labels on top
  const ATLAS = ['background', 'water', 'slot:grid:fill', 'sdm:fill', 'sdm:line', 'eez:line', 'labels']

  it('finds the runs of each side, bottom first; a layer of neither side ends a run and is drawn whole', () => {
    expect(swipeRuns(ATLAS, { left: ['sdm:fill', 'sdm:line'], right: ['slot:grid:fill'] })).toEqual([
      { side: 'right', first: 'slot:grid:fill', last: 'slot:grid:fill', next: 'sdm:fill' },
      { side: 'left', first: 'sdm:fill', last: 'sdm:line', next: 'eez:line' },
    ])
    // the data layer over the app's layers (the order flipped), and a boundary between two of the app's layers
    expect(swipeRuns(['water', 'a:fill', 'eez:line', 'a:line', 'slot:grid:fill', 'labels'], { left: ['a:fill', 'a:line'], right: ['slot:grid:fill'] })).toEqual([
      { side: 'left', first: 'a:fill', last: 'a:fill', next: 'eez:line' },
      { side: 'left', first: 'a:line', last: 'a:line', next: 'slot:grid:fill' },
      { side: 'right', first: 'slot:grid:fill', last: 'slot:grid:fill', next: 'labels' },
    ])
    expect(swipeRuns(['a', 'b'], { left: ['b'], right: ['gone'] })).toEqual([{ side: 'left', first: 'b', last: 'b', next: null }])
    expect(swipeRuns(['a'], { left: [], right: [] })).toEqual([])
  })

  it('brackets each run with its own pair; boundaries and labels stay outside every pair', () => {
    for (const withOrder of [false, true]) {
      const m = fakeMap(ATLAS, withOrder)
      const s = swipeScissor()
      expect(s.place(m, { left: ['sdm:fill', 'sdm:line'], right: ['slot:grid:fill'] })).toBe(2)
      expect(m.order()).toEqual(['background', 'water', 'swipe:0:right', 'slot:grid:fill', 'swipe:0:off', 'swipe:1:left', 'sdm:fill', 'sdm:line', 'swipe:1:off', 'eez:line', 'labels'])
      expect(s.ids).toEqual(['swipe:0:right', 'swipe:0:off', 'swipe:1:left', 'swipe:1:off'])
    }
  })

  it('placed again after the order flips, the old pairs go first: never doubled; removed, nothing else is touched', () => {
    const m = fakeMap(ATLAS, true)
    const s = swipeScissor('cmp')
    s.place(m, { left: ['sdm:fill', 'sdm:line'], right: ['slot:grid:fill'] })
    // the app moves its data layer over its own layers
    m.removeLayer('slot:grid:fill')
    m.addLayer({ id: 'slot:grid:fill', type: 'custom', render() {} } as CustomLayerInterface, 'eez:line')
    s.place(m, { left: ['sdm:fill', 'sdm:line'], right: ['slot:grid:fill'] })
    expect(m.order().filter((id) => !['background', 'water'].includes(id))).toEqual(['cmp:0:left', 'sdm:fill', 'sdm:line', 'cmp:0:off', 'cmp:1:right', 'slot:grid:fill', 'cmp:1:off', 'eez:line', 'labels'])
    s.remove(m)
    expect(m.order()).toEqual(['background', 'water', 'sdm:fill', 'sdm:line', 'slot:grid:fill', 'eez:line', 'labels'])
    expect(s.ids).toEqual([])
  })

  it('each side\'s layer sets the scissor box to its half; the off layer clears it; a handle at null clips nothing', () => {
    const m = fakeMap(ATLAS)
    const s = swipeScissor('swipe', 0.25)
    s.place(m, { left: ['sdm:fill'], right: ['slot:grid:fill'] })
    const calls: string[] = []
    const gl = { drawingBufferWidth: 2000, drawingBufferHeight: 1000, SCISSOR_TEST: 3089, enable: () => calls.push('enable'), disable: () => calls.push('disable'), scissor: (...b: number[]) => calls.push(`scissor ${b.join(' ')}`) }
    const draw = (id: string) => (m.added.get(id)!.render as unknown as (g: typeof gl) => void)(gl)
    draw('swipe:0:right'); draw('swipe:0:off'); draw('swipe:1:left')
    expect(calls).toEqual(['enable', 'scissor 500 0 1500 1000', 'disable', 'enable', 'scissor 0 0 500 1000'])
    let repainted = 0
    s.set(null, { triggerRepaint: () => repainted++ })
    calls.length = 0
    draw('swipe:0:right')
    expect([calls, s.fraction, repainted]).toEqual([[], null, 1])
    s.set(5)
    expect(s.fraction).toBe(0.98)
  })

  it('knows its own layers by their ids, so an app\'s click and clear rules can leave them alone', () => {
    expect(['swipe:0:left', 'swipe:12:off', 'swipe:1:right', 'slot:grid:fill', 'swipe-ish', 'cmp:0:left'].map((id) => isSwipeLayer(id))).toEqual([true, true, true, false, false, false])
    expect(isSwipeLayer('cmp:0:left', 'cmp')).toBe(true)
  })
})

describe('side by side: two maps kept in step', () => {
  // a map as the sync sees it: jumpTo fires its move at once, as MapLibre's does
  function fakeSync(cam: Camera) {
    let c = { ...cam, center: [...cam.center] as [number, number] }
    const fns = new Set<() => void>()
    let jumps = 0
    const m: SyncMap & { move(to: Partial<Camera>): void; jumps(): number; listeners(): number } = {
      on: (_t, fn) => fns.add(fn),
      off: (_t, fn) => fns.delete(fn),
      getCenter: () => ({ lng: c.center[0], lat: c.center[1] }),
      getZoom: () => c.zoom, getBearing: () => c.bearing, getPitch: () => c.pitch,
      jumpTo(o) { jumps++; c = { ...o, center: [...o.center] as [number, number] }; for (const f of [...fns]) f() },
      move(to) { c = { ...c, ...to }; for (const f of [...fns]) f() },
      jumps: () => jumps,
      listeners: () => fns.size,
    }
    return m
  }
  const A: Camera = { center: [-120, 34], zoom: 6, bearing: 0, pitch: 0 }

  it('the second map takes the first one\'s camera at once', () => {
    const a = fakeSync(A), b = fakeSync({ center: [0, 0], zoom: 1, bearing: 10, pitch: 20 })
    syncMaps(a, b)
    expect(cameraOf(b)).toEqual(A)
    expect(a.jumps()).toBe(0)
  })

  it('a move of either map moves the other once, with no echo back', () => {
    const a = fakeSync(A), b = fakeSync(A)
    syncMaps(a, b)
    a.move({ zoom: 7, center: [-119, 33] })
    expect(cameraOf(b)).toEqual({ center: [-119, 33], zoom: 7, bearing: 0, pitch: 0 })
    expect([a.jumps(), b.jumps()]).toEqual([0, 1])
    b.move({ bearing: 30, pitch: 45 })
    expect(cameraOf(a)).toEqual({ center: [-119, 33], zoom: 7, bearing: 30, pitch: 45 })
    expect([a.jumps(), b.jumps()]).toEqual([1, 1])
  })

  it('stopped, the maps move alone and no listener is left behind', () => {
    const a = fakeSync(A), b = fakeSync(A)
    const stop = syncMaps(a, b)
    stop()
    a.move({ zoom: 9 })
    expect(b.getZoom()).toBe(6)
    expect([a.listeners(), b.listeners()]).toEqual([0, 0])
  })

  it('a camera the same to a hair is not jumped to', () => {
    expect(sameCamera(A, { ...A, zoom: 6 + 1e-12 })).toBe(true)
    expect(sameCamera(A, { ...A, pitch: 0.001 })).toBe(false)
  })

  it('offers side by side only where two maps have room', () => {
    expect(SIDE_BY_SIDE_MIN_WIDTH).toBe(900)
    expect([390, 899, 900, 1440].map(sideBySideFits)).toEqual([false, false, true, true])
  })
})
