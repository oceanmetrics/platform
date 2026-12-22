// the rules behind a places layer's style (0.8.0, `src/styleRules.ts`, `src/styleWords.ts`): the Atlas's tests
// (`tests/places/overlayStyle.test.ts`, Atlas 0.11.0) one per rule, the ramp colours now `@oceanmetrics/map`'s, and the
// paint drawn through `layerSpec` (addLayer) where the Atlas drew it through its own specs.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import { rampHex } from '@oceanmetrics/map'
import { layerSpec, type Layer } from '../src/index'
import {
  FILL_OPACITIES, GAZETTEER_COLOR, MAX_PLACE_COLORS, PLACE_PALETTE, RAMP_MAX_PLACES, RASTER_REFUSAL, STYLE_WORDS, byName, canStyle,
  defaultColorAt, layerOptions, lookOf, paletteSwatches, placeCapWords, placeColourPaint, placeColors, rampColorsFor, rampMiddle,
  rampPlaceColors, rampRefusal, rampStops, rampTargets, resolveStyle, styleOf, stylePaint, styleWords, swatchBackground,
} from '../src/style'
import { FIXTURES } from './server'

const layers: Layer[] = JSON.parse(readFileSync(FIXTURES + 'index/layers.json', 'utf8')).layers
const by = (s: string) => layers.find((l) => l.slug === s)!
const OKABE = ['#56b4e9', '#009e73', '#cc79a7', '#f0e442', '#d55e00', '#0072b2', '#e69f00']
const A = lookOf(by('fx_leases'))
const PLACES = [
  { id: 'P:3', name: 'Charlie' },
  { id: 'P:1', name: 'alpha' },
  { id: 'P:2', name: 'Bravo' },
]

describe('the categorical palette and default colours', () => {
  it("the places' palette is Okabe-Ito without black, in this order, each colour named", () => {
    expect([...PLACE_PALETTE]).toEqual(OKABE)
    expect(paletteSwatches()[0]).toEqual({ color: '#56b4e9', name: 'sky blue' })
    expect(paletteSwatches().map((s) => s.name)).toEqual(['sky blue', 'bluish green', 'reddish purple', 'yellow', 'vermillion', 'blue', 'orange'])
  })
  it('the first layer drawn keeps its published colours; each after it takes the next palette colour', () => {
    expect(defaultColorAt(0)).toBeNull()
    expect([1, 2, 7, 8].map(defaultColorAt)).toEqual(['#56b4e9', '#009e73', '#e69f00', '#56b4e9'])
  })
  it('two layers drawn with no style differ: the first in its published colours, the second sky blue', () => {
    const a = layerSpec(by('fx_leases'), layerOptions(resolveStyle(A, 0, undefined), null))
    const b = layerSpec(by('fx_aoa'), layerOptions(resolveStyle(lookOf(by('fx_aoa')), 1, undefined), null))
    expect([a.layers[0].paint['fill-color'], a.layers[1].paint['line-color']]).toEqual(['#e08a1e', '#a85f00'])
    expect([b.layers[0].paint['fill-color'], b.layers[1].paint['line-color']]).toEqual(['#56b4e9', '#56b4e9'])
  })
  it('the default colour follows the draw position (a link\'s order), not the manifest\'s', () => {
    const drawn = [{ slug: 'bb', ...A }, { slug: 'aa', ...A }]
    expect([styleOf(drawn, undefined, 'bb')?.line, styleOf(drawn, undefined, 'aa')?.line]).toEqual(['#a85f00', '#56b4e9'])
    expect(styleOf(drawn, undefined, 'cc')).toBeNull()
  })
})

describe("a layer's published look", () => {
  it('a polygon layer: its fill and line colours and its line width', () => {
    expect(A).toEqual({ fillColor: '#e08a1e', lineColor: '#a85f00', lineWidth: 1 })
  })
  it('a point layer: the circle colour for both; a line layer: the line colour for both, its own width', () => {
    expect(lookOf(by('fx_stations'))).toEqual({ fillColor: '#e08a1e', lineColor: '#e08a1e', lineWidth: 1 })
    expect(lookOf(by('fx_lines'))).toEqual({ fillColor: '#a85f00', lineColor: '#a85f00', lineWidth: 1.5 })
  })
  it('a width that changes with the zoom reads as 1; a layer that publishes no colour is the gazetteer blue', () => {
    expect(lookOf({ paint: { line: { 'line-color': '#000000', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1, 10, 2.5] } } }).lineWidth).toBe(1)
    expect(lookOf({ paint: {} })).toEqual({ fillColor: GAZETTEER_COLOR, lineColor: GAZETTEER_COLOR, lineWidth: 1 })
  })
  it("a raster layer cannot take a style, and the control says why", () => {
    expect(canStyle(by('fx_ref'))).toBe(false)
    expect([canStyle(by('fx_leases')), canStyle(by('fx_hs'))]).toEqual([true, true])
    expect(RASTER_REFUSAL).toBe("Drawn from its publisher's own tiles: its places cannot take colours here.")
  })
})

describe('ramps (the colours are @oceanmetrics/map\'s)', () => {
  it('rampStops: the palette as it is, a data ramp as its 11 stops', () => {
    expect([...rampStops('okabe')]).toEqual(OKABE)
    expect(rampStops('viridis')).toEqual(rampHex('viridis'))
    expect(rampStops('viridis')).toHaveLength(11)
    expect([rampStops('viridis')[0], rampStops('viridis')[10]]).toEqual(['#440154', '#fde725'])
    expect([rampStops('spectral_r')[0], rampStops('spectral_r')[10]]).toEqual(['#5e4fa2', '#9e0142'])
  })
  it("rampMiddle: a ramp's middle stop, the palette's first colour", () => {
    expect(rampMiddle('viridis')).toBe('#21908c')
    expect(rampMiddle('spectral_r')).toBe('#ffffbf')
    expect(rampMiddle('okabe')).toBe('#56b4e9')
  })
  it('places run along the ramp in A to Z order of their names (case ignored), low to high', () => {
    expect(Object.fromEntries(rampPlaceColors('viridis', PLACES) ?? [])).toEqual({ 'P:1': '#440154', 'P:2': '#21908c', 'P:3': '#fde725' })
  })
  it('byName: A to Z by name, accents and case ignored, a place with no name by its id, then by id', () => {
    const rows = [{ id: 'z', name: 'Éa' }, { id: 'b', name: '' }, { id: 'y', name: 'eb' }, { id: 'a', name: 'Ea' }]
    expect(byName(rows).map((r) => r.id)).toEqual(['b', 'a', 'z', 'y'])
  })
  it('the palette is dealt in turn, A to Z, starting again after seven', () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({ id: `I${i}`, name: `n${i}` }))
    const colors = rampPlaceColors('okabe', rows)
    expect(rows.map((r) => colors?.get(r.id))).toEqual([...OKABE, OKABE[0], OKABE[1]])
  })
  it("one place takes the ramp's middle", () => {
    expect(rampPlaceColors('viridis', [{ id: 'x', name: 'x' }])?.get('x')).toBe('#21908c')
  })
  it("a place's colour depends on every place of the layer, not on the order they come in", () => {
    const a = rampPlaceColors('magma', PLACES)
    const b = rampPlaceColors('magma', [...PLACES].reverse())
    expect(Object.fromEntries(b ?? [])).toEqual(Object.fromEntries(a ?? []))
  })
  it('an id listed twice is coloured once, and counts once along the ramp', () => {
    expect(Object.fromEntries(rampPlaceColors('viridis', [...PLACES, { id: 'P:2', name: 'Bravo' }]) ?? [])).toEqual({ 'P:1': '#440154', 'P:2': '#21908c', 'P:3': '#fde725' })
  })
  it(`a layer over ${RAMP_MAX_PLACES} places gets no per-place colours (null)`, () => {
    const rows = Array.from({ length: RAMP_MAX_PLACES + 1 }, (_, i) => ({ id: `${i}`, name: '' }))
    expect(rampPlaceColors('viridis', rows)).toBeNull()
    expect(rampPlaceColors('viridis', rows.slice(1))?.size).toBe(RAMP_MAX_PLACES)
  })
  it('rampRefusal: a reason for a layer over the cap, none at or under it or when n is unknown', () => {
    expect(rampRefusal(13061)).toBe(
      "A ramp gives each place its own entry in the map's paint, at most 1,000; this collection has 13,061 " +
        'places. Use one colour, or colour single places.')
    expect(rampRefusal(RAMP_MAX_PLACES)).toBeNull()
    expect(rampRefusal(null)).toBeNull()
  })
})

describe('resolveStyle', () => {
  it('one colour: fill and outline in it; the width and fill steps', () => {
    expect(resolveStyle(A, 0, { color: '#112233', width: 3, fill: 0 })).toEqual({
      mode: 'one', ramp: null, color: '#112233', fill: '#112233', line: '#112233', widthStep: 3, width: 4, fillStep: 0, fillOpacity: 0,
      places: {}, isDefault: false,
    })
  })
  it("a ramp: drawn in the layer's one colour until its places are read", () => {
    const r = resolveStyle(A, 2, { ramp: 'viridis', width: 2 })
    expect([r.mode, r.ramp, r.color, r.fill, r.line, r.width]).toEqual(['ramp', 'viridis', '#009e73', '#009e73', '#009e73', 2.5])
    const first = resolveStyle(A, 0, { ramp: 'viridis' })
    expect(layerOptions(first, null)).toEqual({ fillOpacity: 0.12 })
    expect(layerSpec(by('fx_leases'), layerOptions(first, null)).layers[0].paint['fill-color']).toBe('#e08a1e')
  })
  it('ramp colours made for another ramp are not used (the style changed while they were made)', () => {
    const r = resolveStyle(A, 0, { ramp: 'viridis' })
    const stale = { aa: { ramp: 'magma', colors: new Map([['P:1', '#000000']]) } }
    expect(rampColorsFor(r, stale, 'aa')).toBeNull()
    expect(rampColorsFor(r, { aa: { ...stale.aa, ramp: 'viridis' } }, 'aa')?.get('P:1')).toBe('#000000')
    expect(rampColorsFor(resolveStyle(A, 0, undefined), { aa: { ...stale.aa, ramp: 'viridis' } }, 'aa')).toBeNull()   // one colour
  })
  it('the default style is flagged so the control can say there is nothing to reset; the fill steps', () => {
    expect(resolveStyle(A, 0, undefined).isDefault).toBe(true)
    expect(resolveStyle(A, 0, undefined).fillOpacity).toBe(0.12)
    expect(FILL_OPACITIES).toEqual({ 0: 0, 1: 0.12, 2: 0.35 })
  })
})

describe('the map paint', () => {
  it('no place colour: the plain fallback colour', () => {
    expect(placeColourPaint(null, '#010203')).toBe('#010203')
    expect(placeColourPaint(new Map(), '#010203')).toBe('#010203')
  })
  it('places in their own colour: a match on place_id, then the fallback', () => {
    expect(placeColourPaint({ A: '#ff0000', B: '#00ff00' }, '#010203')).toEqual(['match', ['get', 'place_id'], 'A', '#ff0000', 'B', '#00ff00', '#010203'])
  })
  it("a place's own colour wins over its ramp colour, one entry per id", () => {
    const r = resolveStyle(A, 0, { ramp: 'viridis', places: { B: '#ff0000' } })
    expect([...placeColors(r, new Map([['A', '#111111'], ['B', '#222222']]))]).toEqual([['A', '#111111'], ['B', '#ff0000']])
  })
  it("stylePaint: the one-colour mode ignores a ramp's colours; the fill and outline keep their own fallbacks", () => {
    const r = resolveStyle(A, 0, { places: { A: '#ff0000' } })
    expect(stylePaint(r, new Map([['B', '#123456']]))).toEqual({
      fill: ['match', ['get', 'place_id'], 'A', '#ff0000', '#e08a1e'],
      line: ['match', ['get', 'place_id'], 'A', '#ff0000', '#a85f00'],
    })
  })
  it('layerOptions: the one colour, the width for medium and thick only, the fill and the places\' own colours', () => {
    expect(layerOptions(resolveStyle(A, 0, undefined), null)).toEqual({ fillOpacity: 0.12 })
    expect(layerOptions(resolveStyle(A, 1, { width: 3, fill: 2 }), null)).toEqual({ colour: '#56b4e9', width: 4, fillOpacity: 0.35 })
    const r = resolveStyle(A, 0, { ramp: 'okabe', places: { 'P:2': '#000000' } })
    const o = layerOptions(r, rampPlaceColors('okabe', PLACES))
    expect(Object.fromEntries(o.placeColours as Map<string, string>)).toEqual({ 'P:1': OKABE[0], 'P:2': '#000000', 'P:3': OKABE[2] })
  })
  it('drawn through layerSpec, the paint matches stylePaint and the composed style validates against the MapLibre spec', () => {
    const r = resolveStyle(A, 0, { ramp: 'okabe', places: { 'P:2': '#000000' }, fill: 2 })
    const ramp = rampPlaceColors('okabe', PLACES)
    const s = layerSpec(by('fx_leases'), layerOptions(r, ramp))
    const [fill, line] = s.layers
    expect(fill.paint['fill-color']).toEqual(['match', ['get', 'place_id'], 'P:1', OKABE[0], 'P:2', '#000000', 'P:3', OKABE[2], '#e08a1e'])
    expect(fill.paint['fill-color']).toEqual(stylePaint(r, ramp).fill)
    expect(line.paint['line-color']).toEqual(stylePaint(r, ramp).line)
    expect(fill.paint['fill-opacity']).toBe(0.35)
    const b = layerSpec(by('fx_aoa'), layerOptions(resolveStyle(lookOf(by('fx_aoa')), 1, { color: '#abcdef', width: 3 }), null))
    expect(b.layers[0].paint).toEqual({ 'fill-color': '#abcdef', 'fill-opacity': 0.12 })
    expect(b.layers[1].paint).toEqual({ 'line-color': '#abcdef', 'line-width': 4 })
    const pts = layerSpec(by('fx_stations'), layerOptions(resolveStyle(lookOf(by('fx_stations')), 0, { width: 2, places: { S1: '#ff0000' } }), null))
    expect(pts.layers[0].paint).toEqual({ 'circle-color': ['match', ['get', 'place_id'], 'S1', '#ff0000', '#e08a1e'], 'circle-radius': 4, 'circle-stroke-width': 2.5 })
    const style = {
      version: 8,
      sources: { [s.sourceId]: s.source, [b.sourceId]: b.source, [pts.sourceId]: pts.source },
      layers: [...s.layers, ...b.layers, ...pts.layers],
    }
    expect(validateStyleMin(style as never)).toEqual([])
  })
})

describe("a style's swatch and words", () => {
  it('one colour: the outline colour', () => {
    expect(swatchBackground(resolveStyle(A, 0, { color: '#123456' }))).toBe('#123456')
  })
  it('a data ramp: a smooth gradient of its 11 stops', () => {
    const bg = swatchBackground(resolveStyle(A, 0, { ramp: 'viridis' }))
    expect(bg.startsWith('linear-gradient(to right, #440154, ')).toBe(true)
    expect(bg.endsWith(', #fde725)')).toBe(true)
    expect(bg.split('#')).toHaveLength(12)
  })
  it('the palette: hard steps', () => {
    expect(swatchBackground(resolveStyle(A, 0, { ramp: 'okabe' }))).toBe(
      'linear-gradient(to right, #56b4e9 0% 14.29%, #009e73 14.29% 28.57%, #cc79a7 28.57% 42.86%, ' +
        '#f0e442 42.86% 57.14%, #d55e00 57.14% 71.43%, #0072b2 71.43% 85.71%, #e69f00 85.71% 100%)')
  })
  it('styleWords names the mode and what differs from the default', () => {
    expect(styleWords(resolveStyle(A, 0, undefined))).toBe('one colour')
    expect(styleWords(resolveStyle(A, 0, { ramp: 'cividis', places: { a: '#000000' }, width: 3, fill: 0 }))).toBe(
      'from Cividis, 1 place in their own colour, thick outline, fill none')
    expect(styleWords(resolveStyle(A, 0, { places: { a: '#000000', b: '#000000' } }))).toBe('one colour, 2 places in their own colour')
  })
  it(`placeCapWords: the count, and at ${MAX_PLACE_COLORS} what happens next`, () => {
    expect(placeCapWords(0)).toBe('Up to 20 places can have their own colour.')
    expect(placeCapWords(3)).toBe('3 of 20 places have their own colour.')
    expect(placeCapWords(20)).toBe('20 of 20 places have their own colour, the most a link holds. Remove one to colour another.')
  })
  it("the control's words are the Atlas's", () => {
    expect([STYLE_WORDS.title('EEZ'), STYLE_WORDS.one, STYLE_WORDS.ramp, STYLE_WORDS.single, STYLE_WORDS.reset]).toEqual([
      'Style of EEZ', 'One colour', 'From a ramp', 'Single places', 'Back to the default style'])
    expect(STYLE_WORDS.removeLabel('Gulf')).toBe("Gulf: back to the collection's colour")
  })
})

describe('which ramps are still to make (rampTargets)', () => {
  it('a drawn layer with a ramp and no colours made for that ramp, not over the cap', () => {
    const drawn = [{ slug: 'a', n: 3 }, { slug: 'b', n: 3 }, { slug: 'c', n: RAMP_MAX_PLACES + 1 }, { slug: 'd', n: null }, { slug: 'e', n: 3 }]
    const styles = {
      a: { ramp: 'viridis' as const },
      b: { ramp: 'magma' as const },
      c: { ramp: 'viridis' as const },
      d: { ramp: 'okabe' as const },
      e: { color: '#000000' },
    }
    const made = { b: { ramp: 'magma', colors: new Map() }, a: { ramp: 'cividis', colors: new Map() } }
    expect(rampTargets(drawn, styles, made)).toEqual([{ slug: 'a', ramp: 'viridis' }, { slug: 'd', ramp: 'okabe' }])
    expect(rampTargets(drawn, undefined, made)).toEqual([])
  })
})
