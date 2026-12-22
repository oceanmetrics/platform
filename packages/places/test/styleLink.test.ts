// the style of a places layer in a link (0.8.0, `src/styleLink.ts`): the Atlas's `?ovs=` grammar tests
// (`tests/gazetteer/overlayStyleUrl.test.ts`, Atlas 0.11.0), one per rule, as they were; the Atlas's codec tests stay there.
import { describe, expect, it } from 'vitest'
import { MAX_PLACE_COLORS, MAX_STYLED_LAYERS, STYLE_RAMPS, cleanStyle, escapeId, formatStyles, parseStyles, unescapeId, withStyle } from '../src/style'

describe('the style grammar', () => {
  it('absent value = every layer in its default style', () => {
    expect(parseStyles(null)).toBeUndefined()
    expect(formatStyles(undefined)).toBeNull()
    expect(formatStyles({})).toBeNull()
  })

  it('reads the two documented examples exactly', () => {
    expect(parseStyles('fx_other:c56b4e9,w3;fx_picker:rviridis,pd55e00FXP:GULF')).toEqual({
      fx_other: { color: '#56b4e9', width: 3 },
      fx_picker: { ramp: 'viridis', places: { 'FXP:GULF': '#d55e00' } },
    })
    expect(parseStyles('noaa_sanctuaries:f0,w2')).toEqual({ noaa_sanctuaries: { width: 2, fill: 0 } })
  })

  it('writes entries sorted by slug and tokens in a fixed order (ramp or colour, width, fill, places by id)', () => {
    expect(formatStyles({
      zz: { places: { B: '#000000', A: '#ffffff' }, fill: 2, width: 3, color: '#ABCDEF' },
      aa: { ramp: 'okabe' },
    })).toBe('aa:rokabe;zz:cabcdef,w3,f2,pffffffA,p000000B')
  })

  it('round-trips every ramp, both widths and both fills', () => {
    for (const ramp of STYLE_RAMPS) {
      for (const width of [2, 3] as const) {
        for (const fill of [0, 2] as const) {
          const styles = { x: { ramp, width, fill } }
          expect(parseStyles(formatStyles(styles))).toEqual(styles)
        }
      }
    }
  })

  it('a ramp wins over a colour: the colour is not written', () => {
    expect(formatStyles({ x: { ramp: 'magma', color: '#112233' } })).toBe('x:rmagma')
    expect(parseStyles('x:c112233,rmagma')).toEqual({ x: { ramp: 'magma' } })
  })

  it('defaults are never written: thin outline, faint fill, a style with nothing left', () => {
    expect(formatStyles({ x: { width: 1, fill: 1 } })).toBeNull()
    expect(parseStyles('x:w1,f1')).toBeUndefined()
  })

  it("escapes a place id's %, comma and semicolon, and reads them back", () => {
    const styles = { x: { places: { 'a,b;c%d': '#010203' } } }
    const v = formatStyles(styles)
    expect(v).toBe('x:p010203a%2Cb%3Bc%25d')
    expect(parseStyles(v)).toEqual(styles)
    expect(unescapeId(escapeId('100%;a,b'))).toBe('100%;a,b')
  })

  it('an id needs no separator: the colour before it is always six digits (an id may start with hex)', () => {
    expect(parseStyles('x:pabcdefabc:1')).toEqual({ x: { places: { 'abc:1': '#abcdef' } } })
  })

  it('v1 is the version an unprefixed value reads as; another version is ignored whole', () => {
    expect(parseStyles('v1;x:c010203')).toEqual({ x: { color: '#010203' } })
    expect(parseStyles('v2;x:c010203')).toBeUndefined()
  })

  it('malformed and unknown parts are dropped, never thrown on', () => {
    expect(parseStyles('')).toBeUndefined()
    expect(parseStyles(';;:;BAD SLUG:c010203;x')).toBeUndefined()
    expect(parseStyles('x:cXYZXYZ,rrainbow,w9,f7,p12,q1,c01020')).toBeUndefined()
    expect(parseStyles('x:zz,c010203,later')).toEqual({ x: { color: '#010203' } })
  })

  it('a slug named twice is read from its first entry; a place named twice keeps its first colour', () => {
    expect(parseStyles('x:c010203;x:c040506')).toEqual({ x: { color: '#010203' } })
    expect(parseStyles('x:p010203A,p040506A')).toEqual({ x: { places: { A: '#010203' } } })
  })

  it(`at most ${MAX_PLACE_COLORS} places a layer: later ones are dropped on read and on write`, () => {
    const many = Array.from({ length: MAX_PLACE_COLORS + 5 }, (_, i) => `p000000P${100 + i}`)
    const read = parseStyles(`x:${many.join(',')}`)
    expect(Object.keys(read?.x.places ?? {})).toHaveLength(MAX_PLACE_COLORS)
    expect(Object.keys(read?.x.places ?? {})[MAX_PLACE_COLORS - 1]).toBe(`P${100 + MAX_PLACE_COLORS - 1}`)
    const places = Object.fromEntries(Array.from({ length: MAX_PLACE_COLORS + 5 }, (_, i) => [`P${100 + i}`, '#000000']))
    expect(formatStyles({ x: { places } })?.split(',')).toHaveLength(MAX_PLACE_COLORS)
  })

  it(`at most ${MAX_STYLED_LAYERS} layers`, () => {
    const v = Array.from({ length: MAX_STYLED_LAYERS + 3 }, (_, i) => `c${i}:w2`).join(';')
    expect(Object.keys(parseStyles(v) ?? {})).toHaveLength(MAX_STYLED_LAYERS)
  })
})

describe('style helpers', () => {
  it('cleanStyle drops the defaults and returns null when nothing is left', () => {
    expect(cleanStyle({ width: 1, fill: 1, places: {} })).toBeNull()
    expect(cleanStyle({ color: 'bogus', width: 2 })).toEqual({ width: 2 })
  })
  it("withStyle replaces one layer's style, drops it for null or a default style, and is undefined when none is left", () => {
    const styles = { a: { width: 2 as const }, b: { ramp: 'magma' as const } }
    expect(withStyle(styles, 'a', { fill: 0 })).toEqual({ a: { fill: 0 }, b: { ramp: 'magma' } })
    expect(withStyle(styles, 'b', null)).toEqual({ a: { width: 2 } })
    expect(withStyle({ a: { width: 2 } }, 'a', { width: 1 })).toBeUndefined()
    expect(withStyle(undefined, 'c', { color: '#ABCDEF' })).toEqual({ c: { color: '#abcdef' } })
    expect(styles).toEqual({ a: { width: 2 }, b: { ramp: 'magma' } })      // not changed in place
  })
})
