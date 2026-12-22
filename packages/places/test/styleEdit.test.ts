// what each gesture of a places layer's style control does to its style (0.8.0, `src/styleEdit.ts`): the Atlas's tests
// (`tests/places/overlayStyleEdit.test.ts`, Atlas 0.11.0) as they were, but for the place search, which now ranks by the
// one place search of every app (`matchScore`) where the Atlas filtered by the picker's table rule.
import { describe, expect, it } from 'vitest'
import {
  FIRST_RAMP, PLACE_MATCHES, nextPlaceColor, normalizeHex, placeMatches, withColor, withFill, withMode, withPlaceColor, withRamp, withWidth,
} from '../src/style'

describe('style gestures', () => {
  it('normalizeHex: #rgb and #rrggbb (any case) to lowercase #rrggbb, else null', () => {
    expect(normalizeHex('#ABC')).toBe('#aabbcc')
    expect(normalizeHex('D55E00')).toBe('#d55e00')
    expect(normalizeHex('red')).toBeNull()
    expect(normalizeHex(undefined)).toBeNull()
  })
  it('withColor sets one colour and drops a ramp; null goes back to the default colour', () => {
    expect(withColor({ ramp: 'viridis', width: 2 }, '#ABC')).toEqual({ color: '#aabbcc', width: 2 })
    expect(withColor({ color: '#aabbcc', width: 2 }, null)).toEqual({ width: 2 })
    expect(withColor({ color: '#aabbcc' }, null)).toBeNull()
  })
  it('withRamp sets a ramp and drops the one colour; places stay', () => {
    expect(withRamp({ color: '#aabbcc', places: { A: '#000000' } }, 'magma')).toEqual({ ramp: 'magma', places: { A: '#000000' } })
  })
  it("withMode: 'ramp' starts on the distinct colours unless a ramp is set; 'one' drops the ramp", () => {
    expect(FIRST_RAMP).toBe('okabe')
    expect(withMode(undefined, 'ramp')).toEqual({ ramp: 'okabe' })
    expect(withMode({ ramp: 'cividis' }, 'ramp')).toEqual({ ramp: 'cividis' })
    expect(withMode({ ramp: 'cividis', fill: 0 }, 'one')).toEqual({ fill: 0 })
    expect(withMode({ color: '#010203' }, 'one')).toEqual({ color: '#010203' })
  })
  it('withWidth / withFill: the default step leaves nothing to write', () => {
    expect(withWidth(undefined, 3)).toEqual({ width: 3 })
    expect(withWidth({ width: 3 }, 1)).toBeNull()
    expect(withFill(undefined, 0)).toEqual({ fill: 0 })
    expect(withFill({ fill: 0, width: 2 }, 1)).toEqual({ width: 2 })
  })
})

describe('single places', () => {
  it("adds, recolours and removes a place's own colour", () => {
    const a = withPlaceColor(undefined, 'A', '#FF0000')
    expect(a).toEqual({ style: { places: { A: '#ff0000' } }, refused: null })
    const b = withPlaceColor(a.style ?? undefined, 'A', '#00ff00')
    expect(b.style).toEqual({ places: { A: '#00ff00' } })
    expect(withPlaceColor(b.style ?? undefined, 'A', null)).toEqual({ style: null, refused: null })
  })
  it('past the cap a new place is refused with the reason; a place already coloured may change', () => {
    const full = { places: { A: '#000000', B: '#000000' } }
    expect(withPlaceColor(full, 'C', '#ffffff', 2)).toEqual({
      style: full,
      refused: 'At most 2 places can have their own colour. Remove one to colour another.',
    })
    expect(withPlaceColor(full, 'B', '#ffffff', 2).style).toEqual({ places: { A: '#000000', B: '#ffffff' } })
  })
  it("nextPlaceColor: the first palette colour the style's places do not use", () => {
    expect(nextPlaceColor(undefined)).toBe('#56b4e9')
    expect(nextPlaceColor({ places: { A: '#56b4e9' } })).toBe('#009e73')
  })
})

describe('the place search of "Colour a place"', () => {
  const rows = [
    { id: 'X:1', name: 'Keys Reef' },
    { id: 'X:2', name: 'Gulf Banks' },
    { id: 'X:3', name: 'Reef Shoal' },
  ]
  it('an empty box lists nothing', () => {
    expect(placeMatches(rows, '', undefined)).toEqual([])
    expect(placeMatches(rows, '   ', undefined)).toEqual([])
  })
  it('the best match first (a name that starts with the word before a word inside a name), by the one place search', () => {
    expect(placeMatches(rows, 'reef', undefined).map((r) => r.id)).toEqual(['X:3', 'X:1'])
  })
  it('the places coloured already are left out', () => {
    expect(placeMatches(rows, 'reef', { places: { 'X:3': '#000000' } }).map((r) => r.id)).toEqual(['X:1'])
  })
  it('an id finds its place', () => {
    expect(placeMatches(rows, 'x:2', undefined).map((r) => r.name)).toEqual(['Gulf Banks'])
  })
  it('one typo is forgiven, and equal matches come A to Z', () => {
    expect(placeMatches(rows, 'reff', undefined).map((r) => r.name)).toEqual(['Keys Reef', 'Reef Shoal'])
  })
  it(`at most ${PLACE_MATCHES}`, () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: `${i}`, name: 'Reef' }))
    expect(placeMatches(many, 'reef', undefined)).toHaveLength(PLACE_MATCHES)
    expect(placeMatches(many, 'reef', undefined, 2).map((r) => r.id)).toEqual(['0', '1'])
  })
})
