// @vitest-environment happy-dom
// the map binding (`@oceanmetrics/places-ui/map`): the style rules (lifted from the Atlas's mapStyle.ts with their tests)
// and bindPickerMap over a fake map that records what it is told, wired to a real <om-place-picker>
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { OmPlacePicker, collectionOf, definePlacePicker } from '../src/index.js'
import {
  PICKER_CIRCLE_ID, PICKER_FILL_ID, PICKER_LINE_ID, PICKER_SOURCE_ID, bindPickerMap, hitQueries, litIds, paintOf, pickerHitLayerId, pickerLayers,
  pickerSource, pickerStyle, placeOfFeatures, specOf, stateChanges,
} from '../src/map.js'
import type { PickerMapLike, PickerStyle } from '../src/map.js'
import { MAP_COLORS } from '../src/tokens.js'
import { layer, row, stubClient } from './fixtures.js'

beforeAll(() => { vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }); definePlacePicker() })
beforeEach(() => { document.body.innerHTML = '' })
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

describe('the style rules', () => {
  const spec = { pmtiles: 'https://fx.test/s/places.pmtiles', sourceLayer: 's', kind: 'polygon' as const }
  const paint = { line: '#111111', fill: '#222222', chosen: '#333333', hover: '#444444' }
  it('specOf: a vector collection\'s tiles; a raster or derived layer draws nothing of ours', () => {
    expect(specOf(collectionOf(layer('s')))).toEqual({ pmtiles: 'https://fx.test/s/places.pmtiles', sourceLayer: 's', kind: 'polygon' })
    expect(specOf(collectionOf(layer('mr_eez', { kind: 'raster', pmtiles: null, source_layer: null })))).toBeNull()
    expect(specOf(null)).toBeNull()
    expect(specOf(collectionOf(layer('s', { attribution_html: '<a href="https://x.example/">X</a>' })))?.attribution).toBe('<a href="https://x.example/">X</a>')
  })
  it('paintOf: the collection\'s own colours at rest, else the brand\'s; the scheme\'s chosen and hover; the host\'s overrides last', () => {
    expect(paintOf({ paint: { line: '#a85f00', fill: '#e08a1e' } }, 'light')).toEqual({ line: '#a85f00', fill: '#e08a1e', chosen: MAP_COLORS.light.chosen, hover: MAP_COLORS.light.hover })
    expect(paintOf({ paint: null }, 'dark', { chosen: '#ff0000' })).toEqual({ ...MAP_COLORS.dark, chosen: '#ff0000' })
  })
  it('pickerSource: the PMTiles through pmtiles://, a feature\'s place_id its id', () => {
    expect(pickerSource(spec)).toEqual({ type: 'vector', url: 'pmtiles://https://fx.test/s/places.pmtiles', promoteId: { s: 'place_id' } })
  })
  it('pickerSource: the collection\'s credit on the source, for the map\'s attribution control', () => {
    expect(pickerSource({ ...spec, attribution: 'BOEM. Processed by Ocean Metrics.' }).attribution).toBe('BOEM. Processed by Ocean Metrics.')
  })
  it('pickerStyle: the source by its id and the layers, for a host that adds them; null for a collection with no tiles of ours', () => {
    const c = collectionOf(layer('s', { paint: {} }))
    expect(pickerStyle(c, 'light', { chosen: '#333333' })).toEqual({
      sourceId: PICKER_SOURCE_ID, source: pickerSource(specOf(c)!), layers: pickerLayers(specOf(c)!, { ...MAP_COLORS.light, chosen: '#333333' }),
    })
    expect(pickerStyle(collectionOf(layer('mr_eez', { kind: 'raster', pmtiles: null })), 'dark')).toBeNull()
  })
  it('pickerLayers: a fill under a line for areas, a line for lines, circles for points; colours by feature state', () => {
    expect(pickerLayers(spec, paint).map((l) => l.id)).toEqual([PICKER_FILL_ID, PICKER_LINE_ID])
    expect(pickerLayers({ ...spec, kind: 'line' }, paint).map((l) => l.id)).toEqual([PICKER_LINE_ID])
    expect(pickerLayers({ ...spec, kind: 'point' }, paint).map((l) => l.id)).toEqual([PICKER_CIRCLE_ID])
    const fill = pickerLayers(spec, paint)[0] as { paint: Record<string, unknown> }
    expect(fill.paint['fill-color']).toEqual(['case', ['boolean', ['feature-state', 'on'], false], '#333333', '#222222'])
  })
  it('pickerHitLayerId: the fill of an area, the line of a line, the circle of a point', () => {
    expect(['polygon', 'line', 'point'].map((k) => pickerHitLayerId(k as 'polygon'))).toEqual([PICKER_FILL_ID, PICKER_LINE_ID, PICKER_CIRCLE_ID])
  })
  it('hitQueries: the point, then a box of slack about it; a line starts with the box; always arrays', () => {
    expect(hitQueries({ x: 10, y: 20 }, 'polygon')).toEqual([[10, 20], [[5, 15], [15, 25]]])
    expect(hitQueries({ x: 10, y: 20 }, 'line')).toEqual([[[5, 15], [15, 25]]])
    expect(hitQueries({ x: 10, y: 20 }, 'point', 0)).toEqual([[10, 20]])
  })
  it('placeOfFeatures: the first feature with a place_id', () => {
    expect(placeOfFeatures([{ properties: {} }, { properties: { place_id: 'A:1', name: 'Alpha' } }])).toEqual({ id: 'A:1', name: 'Alpha' })
    expect(placeOfFeatures([{ properties: { place_id: 'B:2' } }])).toEqual({ id: 'B:2', name: '' })
    expect(placeOfFeatures([{ properties: null }])).toBeNull()
  })
  it('litIds: the place ids chosen, and every place of the shown collection when it is chosen whole; another whole collection lights nothing', () => {
    const idsOf = (slug: string) => (slug === 's' ? ['S:1', 'S:2'] : null)
    expect([...litIds(['A:1', 'coll:s'], 's', idsOf)]).toEqual(['A:1', 'S:1', 'S:2'])
    expect([...litIds(['A:1', 'coll:t'], 's', idsOf)]).toEqual(['A:1'])
    expect([...litIds(['coll:s'], null, idsOf)]).toEqual([])
    expect([...litIds(['coll:s'], 's', () => null)]).toEqual([])                       // its places not read yet
    expect([...litIds(['coll:noaa_sanctuaries'], 'places', () => ['ONMS:A'])]).toEqual(['ONMS:A'])   // a legacy slug shown is the canonical one
  })
  it('stateChanges: what to switch on and off', () => {
    expect(stateChanges(new Set(['A', 'B']), new Set(['B', 'C']))).toEqual({ on: ['C'], off: ['A'] })
  })
})

// a map that keeps its sources, layers and feature states, and lets a test fire its events
function fakeMap(hits: Record<string, unknown>[] = []) {
  const sources = new Map<string, unknown>(), layers: string[] = [], states = new Map<string, Record<string, unknown>>()
  const handlers = new Map<string, Set<(e: any) => void>>()
  const fits: unknown[] = []
  const map: PickerMapLike & { fire(t: string, e?: unknown): void } = {
    getSource: (id) => sources.get(id),
    addSource: (id, spec) => sources.set(id, spec),
    removeSource: (id) => sources.delete(id),
    getLayer: (id) => (layers.includes(id) ? { id } : undefined),
    addLayer: (spec) => layers.push(spec.id),
    removeLayer: (id) => layers.splice(layers.indexOf(id), 1),
    setFeatureState: (t, s) => states.set(String(t.id), { ...states.get(String(t.id)), ...s }),
    queryRenderedFeatures: () => hits.map((properties) => ({ properties })),
    on: (t, fn) => { if (!handlers.has(t)) handlers.set(t, new Set()); handlers.get(t)!.add(fn) },
    off: (t, fn) => handlers.get(t)?.delete(fn),
    fitBounds: (b) => fits.push(b),
    getCanvas: () => ({ style: { cursor: '' } }),
    fire: (t, e = {}) => { for (const fn of handlers.get(t) ?? []) fn(e) },
  }
  return { map, sources, layers, states, handlers, fits }
}

const LAYERS = [layer('noaa_sanctuaries', { title: 'Sanctuaries', place_type: 'protected_area', n: 2 })]
const ROWS = [
  row('ONMS:FKNMS', 'Florida Keys', 'noaa_sanctuaries', { bbox: [-83, 24, -80, 26] }),
  row('ONMS:CINMS', 'Channel Islands', 'noaa_sanctuaries', { bbox: [-121, 33, -119, 35] }),
]
async function picker(attrs: Record<string, string> = {}): Promise<OmPlacePicker> {
  const el = document.createElement('om-place-picker') as OmPlacePicker
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  el.client = stubClient(LAYERS, ROWS)
  document.body.append(el)
  await flush()
  return el
}

describe('bindPickerMap', () => {
  it('draws the collection shown, frames its places once, and marks the picker `mapped` until destroy()', async () => {
    const el = await picker({ theme: 'light' })
    const f = fakeMap()
    const b = bindPickerMap(el, f.map)
    expect(el.hasAttribute('mapped')).toBe(true)
    expect(f.layers).toEqual([])
    el.open('noaa_sanctuaries')
    await flush()
    expect(f.layers).toEqual([PICKER_FILL_ID, PICKER_LINE_ID])
    expect(f.sources.get(PICKER_SOURCE_ID)).toEqual(pickerSource({ pmtiles: 'https://fx.test/noaa_sanctuaries/places.pmtiles', sourceLayer: 'noaa_sanctuaries', kind: 'polygon' }))
    expect(f.fits).toEqual([[[-121, 24], [-80, 35]]])
    el.showChooser()
    expect(f.layers).toEqual([])
    b.destroy()
    expect(el.hasAttribute('mapped')).toBe(false)
    expect([...f.handlers.values()].every((s) => s.size === 0)).toBe(true)
  })
  it('the selection is lit by feature state, whoever changed it (a tick, or the host\'s `value`)', async () => {
    const el = await picker({ collection: 'noaa_sanctuaries' })
    const f = fakeMap()
    bindPickerMap(el, f.map)
    await flush()
    el.toggle('ONMS:FKNMS')
    await flush()
    expect(f.states.get('ONMS:FKNMS')).toEqual({ on: true })
    el.setAttribute('value', 'ONMS:CINMS')
    await flush()
    expect([f.states.get('ONMS:FKNMS'), f.states.get('ONMS:CINMS')]).toEqual([{ on: false }, { on: true }])
  })
  it('a click on a place chooses it; the place under the pointer lights its row and its feature', async () => {
    const el = await picker({ collection: 'noaa_sanctuaries' })
    const f = fakeMap([{ place_id: 'ONMS:CINMS', name: 'Channel Islands' }])
    bindPickerMap(el, f.map)
    await flush()
    f.map.fire('mousemove', { point: { x: 5, y: 5 } })
    expect(f.states.get('ONMS:CINMS')).toEqual({ hover: true })
    expect((el.shadowRoot!.querySelector('tr.hov') as HTMLElement).dataset.id).toBe('ONMS:CINMS')
    f.map.fire('click', { point: { x: 5, y: 5 } })
    expect(el.value).toEqual(['ONMS:CINMS'])
    f.map.fire('mouseout')
    expect(f.states.get('ONMS:CINMS')).toMatchObject({ hover: false })
  })
  it('a click on a place of the tiles the list does not hold is not chosen', async () => {
    const el = await picker({ collection: 'noaa_sanctuaries' })
    const f = fakeMap([{ place_id: 'ONMS:ELSEWHERE' }])
    bindPickerMap(el, f.map)
    await flush()
    f.map.fire('click', { point: { x: 5, y: 5 } })
    expect(el.value).toEqual([])
  })
  it('"Show on the map" frames a row\'s place; a new style gets the picker\'s layers back', async () => {
    const el = await picker({ collection: 'noaa_sanctuaries' })
    const f = fakeMap()
    bindPickerMap(el, f.map)
    await flush()
    ;(el.shadowRoot!.querySelector('[data-a=show][data-id="ONMS:FKNMS"]') as HTMLElement).click()
    expect(f.fits.at(-1)).toEqual([[-83, 24], [-80, 26]])
    f.sources.clear(); f.layers.length = 0
    f.map.fire('styledata')
    expect(f.layers).toEqual([PICKER_FILL_ID, PICKER_LINE_ID])
  })
  it('addLayers: false: nothing added to the map; onstyle and style() give the source and layers; the states follow once the host\'s style holds the source', async () => {
    const el = await picker({ collection: 'noaa_sanctuaries', value: 'ONMS:FKNMS', theme: 'light' })
    const f = fakeMap()
    const map = { ...f.map, addSource: undefined, addLayer: undefined, removeSource: undefined, removeLayer: undefined }
    const got: (PickerStyle | null)[] = []
    const b = bindPickerMap(el, map, { addLayers: false, onstyle: (s) => got.push(s) })
    await flush()
    expect(got).toHaveLength(1)
    expect(got[0]?.layers.map((l) => l.id)).toEqual([PICKER_FILL_ID, PICKER_LINE_ID])
    expect(b.style()).toEqual(got[0])
    expect([f.sources.size, f.states.size]).toEqual([0, 0])
    // the host's style lands with another collection's source: no state is set on it
    f.sources.set(PICKER_SOURCE_ID, { url: 'pmtiles://https://fx.test/other.pmtiles' })
    f.map.fire('styledata')
    expect(f.states.size).toBe(0)
    // then with the shown collection's: the selection is lit
    f.sources.set(PICKER_SOURCE_ID, got[0]!.source)
    for (const l of got[0]!.layers) f.layers.push(l.id as string)
    f.map.fire('styledata')
    expect(f.states.get('ONMS:FKNMS')).toEqual({ on: true })
    el.showChooser()
    expect(got.at(-1)).toBeNull()
    b.destroy()
  })
  it('regression (Atlas): a whole collection (`coll:<slug>`) lights every place of it, as ids do; a place dropped from it goes dark', async () => {
    const el = await picker({ collection: 'noaa_sanctuaries', value: 'coll:noaa_sanctuaries', 'choose-all': 'collection' })
    const f = fakeMap()
    bindPickerMap(el, f.map)
    await flush()
    expect(el.placeIds('noaa_sanctuaries')).toEqual(['ONMS:CINMS', 'ONMS:FKNMS'])
    expect([f.states.get('ONMS:FKNMS'), f.states.get('ONMS:CINMS')]).toEqual([{ on: true }, { on: true }])
    expect(f.states.has('coll:noaa_sanctuaries')).toBe(false)
    el.toggle('ONMS:FKNMS')                     // the collection is set place by place again, all but this one
    await flush()
    expect(el.value).toEqual(['ONMS:CINMS'])
    expect([f.states.get('ONMS:FKNMS'), f.states.get('ONMS:CINMS')]).toEqual([{ on: false }, { on: true }])
  })
  it('regression (Atlas): a whole collection is lit once its places are read, when the map was bound before the index', async () => {
    const el = document.createElement('om-place-picker') as OmPlacePicker
    el.setAttribute('value', 'coll:noaa_sanctuaries')
    el.client = stubClient(LAYERS, ROWS)
    const f = fakeMap()
    bindPickerMap(el, f.map)
    document.body.append(el)
    await flush()
    expect(f.states.size).toBe(0)
    el.open('noaa_sanctuaries')
    await flush()
    expect([f.states.get('ONMS:FKNMS'), f.states.get('ONMS:CINMS')]).toEqual([{ on: true }, { on: true }])
  })
  it('regression (Atlas): addLayers: false lights a whole collection too, once the host\'s style holds the source', async () => {
    const el = await picker({ collection: 'noaa_sanctuaries', value: 'coll:noaa_sanctuaries', theme: 'light' })
    const f = fakeMap()
    const map = { ...f.map, addSource: undefined, addLayer: undefined, removeSource: undefined, removeLayer: undefined }
    const got: (PickerStyle | null)[] = []
    bindPickerMap(el, map, { addLayers: false, onstyle: (s) => got.push(s) })
    await flush()
    expect(f.states.size).toBe(0)
    f.sources.set(PICKER_SOURCE_ID, got[0]!.source)
    f.map.fire('styledata')
    expect([f.states.get('ONMS:FKNMS'), f.states.get('ONMS:CINMS')]).toEqual([{ on: true }, { on: true }])
    el.value = []
    await flush()
    expect([f.states.get('ONMS:FKNMS'), f.states.get('ONMS:CINMS')]).toEqual([{ on: false }, { on: false }])
  })
  it('fit: false: the map is never moved, neither when a collection is shown nor on "Show on the map"', async () => {
    const el = await picker({ theme: 'light' })
    const f = fakeMap()
    bindPickerMap(el, { ...f.map, fitBounds: undefined }, { fit: false })
    el.open('noaa_sanctuaries')
    await flush()
    ;(el.shadowRoot!.querySelector('[data-a=show][data-id="ONMS:FKNMS"]') as HTMLElement).click()
    expect(f.fits).toEqual([])
    expect(f.layers).toEqual([PICKER_FILL_ID, PICKER_LINE_ID])
  })
})
