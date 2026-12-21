// @oceanmetrics/places-ui/map: the picker's map, for a host that has a MapLibre map (in the picker's `map` slot, or its own
// map elsewhere on the page). lifted from the Atlas (`src/lib/placePicker/mapStyle.ts` and the map half of
// PlacePicker.svelte): the shown collection's PMTiles as one source and its layers, painted by feature state (`on` =
// chosen, `hover` = under the pointer or the table row under it), so a collection of thousands of places costs a state per
// chosen place and never a restyle; `promoteId` makes a feature's `place_id` its id. MapLibre is never imported: the host
// passes its map (and registers `pmtiles://` once, `registerPmtiles` of @oceanmetrics/places). the rules are plain
// functions; `bindPickerMap` wires them to a picker and a map.
import type { PlacePickerHoverDetail, PlacePickerShowDetail, PlacePickerViewDetail } from './element.js'
import type { PickBounds, PickerCollection, PlaceKind } from './rules.js'
import { WHOLE_PREFIX, wholeEntry } from './rules.js'
import { MAP_COLORS } from './tokens.js'

/** the collection a map draws */
export interface PickerMapSpec {
  /** absolute https PMTiles URL (the host registers `pmtiles://`) */
  pmtiles: string
  /** the vector layer inside the archive */
  sourceLayer: string
  kind: PlaceKind
  /** the credit the map shows for the tiles (HTML, as MapLibre takes it) */
  attribution?: string | null
}

/** the colours: a place at rest (its outline and its faint fill), a chosen place, the place under the pointer */
export interface PickerPaint { line: string; fill: string; chosen: string; hover: string }

export const PICKER_SOURCE_ID = 'om-picker'
export const PICKER_FILL_ID = 'om-picker-fill'
export const PICKER_LINE_ID = 'om-picker-line'
export const PICKER_CIRCLE_ID = 'om-picker-circle'
/** the tile property that is a place's id (every gazetteer collection's own column), and its name */
export const PICKER_ID_PROPERTY = 'place_id'
export const PICKER_NAME_PROPERTY = 'name'

/** a place at rest, chosen, and each of the two under the pointer */
export const PICKER_FILL_OPACITY = { rest: 0.12, chosen: 0.4, hover: 0.3, chosenHover: 0.6 } as const
export const PICKER_LINE_WIDTH = { rest: 1, chosen: 2.5, hover: 3.5 } as const
export const PICKER_CIRCLE_RADIUS = { rest: 4, chosen: 6, hover: 8 } as const

/** what a vector collection of the picker draws; null for a raster or derived layer (no PMTiles of ours) */
export function specOf(c: Pick<PickerCollection, 'pmtiles' | 'sourceLayer' | 'kind'> & Partial<Pick<PickerCollection, 'attribution'>> | null): PickerMapSpec | null {
  if (!c?.pmtiles || !c.sourceLayer) return null
  return { pmtiles: c.pmtiles, sourceLayer: c.sourceLayer, kind: c.kind, ...(c.attribution ? { attribution: c.attribution } : {}) }
}

/** the paint of a collection: its own published colours at rest (else the brand's), the scheme's chosen and hover, then the host's overrides */
export function paintOf(c: Pick<PickerCollection, 'paint'> | null, scheme: 'light' | 'dark', over: Partial<PickerPaint> = {}): PickerPaint {
  const base = MAP_COLORS[scheme]
  return { line: c?.paint?.line ?? base.line, fill: c?.paint?.fill ?? base.fill, chosen: base.chosen, hover: base.hover, ...over }
}

const state = (name: 'on' | 'hover') => ['boolean', ['feature-state', name], false]
/** by whether the place is chosen: the colour of its fill never follows the pointer */
const byChosen = <T>(chosen: T, rest: T) => ['case', state('on'), chosen, rest]
/** the place under the pointer first, then a chosen one, then the resting look */
const byHover = <T>(hover: T, chosen: T, rest: T) => ['case', state('hover'), hover, state('on'), chosen, rest]

/** the source of a collection's tiles, with its credit when it has one */
export function pickerSource(spec: PickerMapSpec): Record<string, unknown> {
  const src: Record<string, unknown> = { type: 'vector', url: `pmtiles://${spec.pmtiles}`, promoteId: { [spec.sourceLayer]: PICKER_ID_PROPERTY } }
  if (spec.attribution) src.attribution = spec.attribution
  return src
}

/** the layers in draw order: a fill under a line (areas), a line (lines) or circles (points) */
export function pickerLayers(spec: PickerMapSpec, paint: PickerPaint): Record<string, unknown>[] {
  const on = { source: PICKER_SOURCE_ID, 'source-layer': spec.sourceLayer }
  const lineColor = byHover(paint.hover, paint.chosen, paint.line)
  const line = { id: PICKER_LINE_ID, type: 'line', ...on, paint: { 'line-color': lineColor, 'line-width': byHover(PICKER_LINE_WIDTH.hover, PICKER_LINE_WIDTH.chosen, PICKER_LINE_WIDTH.rest) } }
  if (spec.kind === 'line') return [line]
  if (spec.kind === 'point') {
    return [{
      id: PICKER_CIRCLE_ID, type: 'circle', ...on,
      paint: {
        'circle-color': byChosen(paint.chosen, paint.fill),
        'circle-radius': byHover(PICKER_CIRCLE_RADIUS.hover, PICKER_CIRCLE_RADIUS.chosen, PICKER_CIRCLE_RADIUS.rest),
        'circle-stroke-color': lineColor,
        'circle-stroke-width': byHover(2, 1, 1),
      },
    }]
  }
  return [{
    id: PICKER_FILL_ID, type: 'fill', ...on,
    paint: {
      'fill-color': byChosen(paint.chosen, paint.fill),
      'fill-opacity': ['case', state('hover'), byChosen(PICKER_FILL_OPACITY.chosenHover, PICKER_FILL_OPACITY.hover), state('on'), PICKER_FILL_OPACITY.chosen, PICKER_FILL_OPACITY.rest],
    },
  }, line]
}

/** the layer a hover or a click is tested on: the fill of an area, the line of a line, the circle of a point */
export const pickerHitLayerId = (kind: PlaceKind): string => (kind === 'point' ? PICKER_CIRCLE_ID : kind === 'line' ? PICKER_LINE_ID : PICKER_FILL_ID)

/** how far from a place the pointer still answers, in pixels: a place a few pixels wide can be clicked or tapped */
export const PICKER_HIT_SLACK = 5

/** a hit test's geometry: a point, or a box by two corners. always an ARRAY (MapLibre reads a plain `{x, y}` as the whole viewport) */
export type PickerHitQuery = [number, number] | [[number, number], [number, number]]

/**
 * The hit tests for a pointer at `point`, in order, the first that finds a place wins: the point itself (so the place
 * under the pointer is the one chosen where two lie close), then a box of `slack` around it (a small place answers a near
 * miss). A line is too thin to be under the pointer: it starts with the box.
 */
export function hitQueries(point: { x: number; y: number }, kind: PlaceKind, slack = PICKER_HIT_SLACK): PickerHitQuery[] {
  const exact: PickerHitQuery = [point.x, point.y]
  if (!(slack > 0)) return [exact]
  const box: PickerHitQuery = [[point.x - slack, point.y - slack], [point.x + slack, point.y + slack]]
  return kind === 'line' ? [box] : [exact, box]
}

/** the place of the first feature that carries a `place_id` (a feature without one cannot be chosen) */
export function placeOfFeatures(features: readonly { properties?: Record<string, unknown> | null }[]): { id: string; name: string } | null {
  for (const f of features) {
    const id = f.properties?.[PICKER_ID_PROPERTY]
    if (typeof id === 'string' && id) {
      const name = f.properties?.[PICKER_NAME_PROPERTY]
      return { id, name: typeof name === 'string' ? name : '' }
    }
  }
  return null
}

/** what a host that adds the layers itself (`addLayers: false`) puts in its style: the source by its id, and the layers in draw order */
export interface PickerStyle { sourceId: string; source: Record<string, unknown>; layers: Record<string, unknown>[] }

/** the source and layers of a collection, null for one with no tiles of ours */
export function pickerStyle(c: PickerCollection | null, scheme: 'light' | 'dark', colors: Partial<PickerPaint> = {}): PickerStyle | null {
  const spec = specOf(c)
  return spec ? { sourceId: PICKER_SOURCE_ID, source: pickerSource(spec), layers: pickerLayers(spec, paintOf(c, scheme, colors)) } : null
}

/**
 * the places a map lights for a selection: every place id of `value`, and, when `value` holds the shown collection whole
 * (`coll:<slug>`, `choose-all="collection"`), every place of it (`idsOf`: the picker's `placeIds`, null until its places are
 * read). A whole entry of another collection lights nothing: its places are not the ones drawn.
 */
export function litIds(value: readonly string[], shown: string | null, idsOf: (slug: string) => readonly string[] | null | undefined): Set<string> {
  const out = new Set<string>()
  for (const v of value) if (!v.startsWith(WHOLE_PREFIX)) out.add(v)
  if (shown && value.includes(wholeEntry(shown))) for (const id of idsOf(shown) ?? []) out.add(id)
  return out
}

/** the feature-state changes that take the map from one selection to the next */
export function stateChanges(before: ReadonlySet<string>, after: ReadonlySet<string>): { on: string[]; off: string[] } {
  const on: string[] = [], off: string[] = []
  for (const id of after) if (!before.has(id)) on.push(id)
  for (const id of before) if (!after.has(id)) off.push(id)
  return { on, off }
}

// ---- the binding ----

/** the slice of a MapLibre map the binding uses (a `maplibregl.Map` has all of it; with `addLayers: false` and `fit: false` the binding never adds, removes or fits) */
export interface PickerMapLike {
  getSource(id: string): unknown
  addSource?(id: string, spec: any): unknown
  removeSource?(id: string): unknown
  getLayer(id: string): unknown
  addLayer?(spec: any, beforeId?: string): unknown
  removeLayer?(id: string): unknown
  setFeatureState(target: { source: string; sourceLayer?: string; id: string | number }, state: Record<string, unknown>): void
  queryRenderedFeatures(geometry: any, opts?: { layers?: string[] }): Array<{ properties?: Record<string, unknown> | null }>
  on(type: string, fn: (e: any) => void): unknown
  off(type: string, fn: (e: any) => void): unknown
  fitBounds?(bounds: PickBounds | any, opts?: { padding?: number }): unknown
  getCanvas(): { style: { cursor: string } }
  resize?(): unknown
}

/** the slice of `<om-place-picker>` the binding uses */
export interface PickerLike extends EventTarget {
  readonly value: string[]
  readonly collection: PickerCollection | null
  /** the ids of a collection's places, null until they are read: with it a whole collection (`coll:<slug>`) is lit place by place */
  placeIds?(slug: string): string[] | null
  toggle(id: string, opts?: { name?: string; collection?: string | null; listed?: boolean }): boolean
  hover(id: string | null): void
  toggleAttribute(name: string, force?: boolean): boolean
  shadowRoot: ShadowRoot | null
}

export interface BindOptions {
  /** colours instead of the brand's (a chosen place in the host's selection colour, say) */
  colors?: Partial<PickerPaint>
  /** draw the picker's layers under this layer of the map (a label layer), when the map has it */
  beforeId?: string
  /** px around the collection's places, and around one place, when the map frames them */
  padding?: number
  rowPadding?: number
  /** the scheme of the colours; default the picker's (its `theme`, <html data-theme>, else the OS) */
  scheme?: 'light' | 'dark'
  /**
   * false: the binding adds no source or layer; the host puts `style()` in its own style (`onstyle` says when it changes)
   * and the binding sets the feature states once the map holds that source. Default true.
   */
  addLayers?: boolean
  /** with `addLayers: false`, called with the shown collection's source and layers (null for none) whenever they change */
  onstyle?: (style: PickerStyle | null) => void
  /** false: the binding never moves the map (the host frames on `om-place-picker-view` and `-show` itself). Default true. */
  fit?: boolean
}

export interface PickerMapBinding {
  /** draw the selection again (the binding follows the picker's `value` attribute by itself) */
  sync(): void
  /** the shown collection's source and layers in the scheme of now (for a host that adds them: `addLayers: false`), null for none */
  style(): PickerStyle | null
  /** take the picker's layers and listeners off the map */
  destroy(): void
}

const LAYER_IDS = [PICKER_FILL_ID, PICKER_LINE_ID, PICKER_CIRCLE_ID]

/**
 * Draw the picker's shown collection on `map` and keep them in step both ways: the chosen places and the row under the
 * pointer are lit on the map; a click on a place chooses it (a place the list does not hold is not chosen), and the place
 * under the pointer lights its row. The map frames a collection's places when it is shown, and a row's place on "Show on
 * the map". Sets the picker's `mapped` attribute (so its rows offer "Show on the map") until `destroy()`.
 */
export function bindPickerMap(picker: PickerLike, map: PickerMapLike, opts: BindOptions = {}): PickerMapBinding {
  const padding = opts.padding ?? 28, rowPadding = opts.rowPadding ?? 48
  const own = opts.addLayers !== false, fit = opts.fit !== false
  let shown: PickerCollection | null = null
  let spec: PickerMapSpec | null = null
  let applied = new Set<string>()
  let hoverId: string | null = null
  let fitted: string | null = null
  let held: unknown = null                   // the map's source the states were set on: a new one starts with none
  let live = true

  const scheme = (): 'light' | 'dark' => {
    if (opts.scheme) return opts.scheme
    const s = (picker.shadowRoot?.querySelector('.pp') as HTMLElement | null)?.dataset.scheme
    if (s === 'light' || s === 'dark') return s
    return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  const at = (id: string) => ({ source: PICKER_SOURCE_ID, sourceLayer: spec!.sourceLayer, id })

  const style = () => pickerStyle(shown, scheme(), opts.colors)

  function remove() {
    if (own) {
      for (const id of LAYER_IDS) if (map.getLayer(id)) map.removeLayer!(id)
      if (map.getSource(PICKER_SOURCE_ID)) map.removeSource!(PICKER_SOURCE_ID)
    }
    applied = new Set()
    hoverId = null
    held = null
  }

  function draw(c: PickerCollection | null) {
    remove()
    shown = c
    spec = specOf(c)
    const s = style()
    if (!own) opts.onstyle?.(s)
    else if (s) {
      map.addSource!(s.sourceId, s.source)
      const before = opts.beforeId && map.getLayer(opts.beforeId) ? opts.beforeId : undefined
      for (const l of s.layers) map.addLayer!(l, before)
    }
    sync()
  }

  /** the map's source of the shown collection, null until the map holds it (a host's style lands a tick later) */
  function source(): unknown {
    const src = spec && map.getSource(PICKER_SOURCE_ID)
    if (!src || (src as { url?: unknown }).url !== `pmtiles://${spec!.pmtiles}`) return null
    if (src !== held) { held = src; applied = new Set(); hoverId = null }
    return src
  }

  function sync() {
    if (!live || !source()) return
    const next = litIds(picker.value, shown?.slug ?? null, (slug) => picker.placeIds?.(slug))
    const { on, off } = stateChanges(applied, next)
    for (const id of off) map.setFeatureState(at(id), { on: false })
    for (const id of on) map.setFeatureState(at(id), { on: true })
    applied = next
  }

  function light(id: string | null) {
    if (!source() || id === hoverId) return
    if (hoverId !== null) map.setFeatureState(at(hoverId), { hover: false })
    if (id !== null) map.setFeatureState(at(id), { hover: true })
    hoverId = id
  }

  function placeAt(point: { x: number; y: number }): { id: string; name: string } | null {
    if (!spec) return null
    const layer = pickerHitLayerId(spec.kind)
    if (!map.getLayer(layer)) return null
    for (const q of hitQueries(point, spec.kind)) {
      const place = placeOfFeatures(map.queryRenderedFeatures(q, { layers: [layer] }))
      if (place) return place
    }
    return null
  }

  // the picker's side
  const onView = (e: Event) => {
    const d = (e as CustomEvent<PlacePickerViewDetail>).detail
    const c = d.view === 'places' ? d.collection : null
    if ((c?.slug ?? null) !== (shown?.slug ?? null)) draw(c)
    else sync()                              // its places read (the view says their box): a whole collection is lit now
    if (!c) fitted = null
    else if (fit && d.bounds && fitted !== c.slug) { fitted = c.slug; map.fitBounds!(d.bounds, { padding }) }
    // a map in the picker's slot was hidden on the chooser: it takes its size again
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => map.resize?.())
  }
  const onHover = (e: Event) => light((e as CustomEvent<PlacePickerHoverDetail>).detail.id)
  const onShow = (e: Event) => { const d = (e as CustomEvent<PlacePickerShowDetail>).detail; if (fit) map.fitBounds!(d.bounds, { padding: d.id ? rowPadding : padding }) }
  picker.addEventListener('om-place-picker-view', onView)
  picker.addEventListener('om-place-picker-hover', onHover)
  picker.addEventListener('om-place-picker-show', onShow)
  // the picker reflects its selection in `value`, whoever changed it: the binding follows the attribute
  const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(() => sync()) : null
  mo?.observe(picker as unknown as Node, { attributes: true, attributeFilter: ['value'] })

  // the map's side
  const onMove = (e: { point: { x: number; y: number } }) => {
    const place = placeAt(e.point)
    map.getCanvas().style.cursor = place ? 'pointer' : ''
    picker.hover(place?.id ?? null)
  }
  const onOut = () => picker.hover(null)
  const onClick = (e: { point: { x: number; y: number } }) => {
    const place = placeAt(e.point)
    if (place) picker.toggle(place.id, { name: place.name, collection: shown?.slug ?? null, listed: true })
  }
  // a new style (a theme flip) drops the picker's source: it is drawn again; a host's own style has landed: the states follow
  const onStyle = () => { if (live && spec) { if (own && !map.getSource(PICKER_SOURCE_ID)) draw(shown); else sync() } }
  map.on('mousemove', onMove)
  map.on('mouseout', onOut)
  map.on('click', onClick)
  map.on('styledata', onStyle)

  picker.toggleAttribute('mapped', true)
  draw(picker.collection)

  return {
    sync,
    style,
    destroy() {
      if (!live) return
      live = false
      picker.removeEventListener('om-place-picker-view', onView)
      picker.removeEventListener('om-place-picker-hover', onHover)
      picker.removeEventListener('om-place-picker-show', onShow)
      mo?.disconnect()
      map.off('mousemove', onMove)
      map.off('mouseout', onOut)
      map.off('click', onClick)
      map.off('styledata', onStyle)
      remove()
      picker.toggleAttribute('mapped', false)
    },
  }
}
