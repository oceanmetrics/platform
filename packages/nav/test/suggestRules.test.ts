// the rules of the bar's place suggestions (suggestRules.ts): what a host may hand the bar, the arrows, the minimum
import { describe, expect, it } from 'vitest'
import { asks, cleanSuggestions, moveActive, SUGGEST_DELAY, SUGGEST_MAX, SUGGEST_MIN } from '../src/suggestRules.js'

describe('what a host search may hand the bar', () => {
  it('keeps a label and an href, and the detail when it is text, trimmed', () => {
    expect(cleanSuggestions([
      { label: ' Florida Keys National Marine Sanctuary ', detail: 'ONMS:FKNMS · NOAA National Marine Sanctuaries', href: '/places/p/ONMS:FKNMS' },
      { label: 'Albanian Exclusive Economic Zone', href: 'https://oceanmetrics.io/places/p/MRGID:5670', detail: '  ' },
    ])).toEqual([
      { label: 'Florida Keys National Marine Sanctuary', detail: 'ONMS:FKNMS · NOAA National Marine Sanctuaries', href: '/places/p/ONMS:FKNMS' },
      { label: 'Albanian Exclusive Economic Zone', href: 'https://oceanmetrics.io/places/p/MRGID:5670' },
    ])
  })

  it('drops an entry without a label or an href, and anything that is not a list, never throwing', () => {
    expect(cleanSuggestions([null, 3, { label: '', href: '/a' }, { label: 'A' }, { href: '/b' }, { label: 'B', href: ' ' }, { label: 'C', href: '/c', detail: 7 }]))
      .toEqual([{ label: 'C', href: '/c' }])
    expect(cleanSuggestions(undefined)).toEqual([])
    expect(cleanSuggestions({ label: 'A', href: '/a' })).toEqual([])
  })

  it('makes a script url harmless', () => {
    expect(cleanSuggestions([{ label: 'x', href: 'javascript:alert(1)' }])[0].href).toBe('#')
  })

  it(`lists at most ${SUGGEST_MAX}, or the host's own cap`, () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ label: `P${i}`, href: `/p/${i}` }))
    expect(cleanSuggestions(many)).toHaveLength(SUGGEST_MAX)
    expect(cleanSuggestions(many, 3).map((s) => s.label)).toEqual(['P0', 'P1', 'P2'])
  })
})

describe('the arrows in the list', () => {
  it('down goes to the first from the field, then on, and wraps from the last to the first', () => {
    expect([moveActive(-1, 3, 1), moveActive(0, 3, 1), moveActive(1, 3, 1), moveActive(2, 3, 1)]).toEqual([0, 1, 2, 0])
  })
  it('up goes to the last from the field or the first', () => {
    expect([moveActive(-1, 3, -1), moveActive(0, 3, -1), moveActive(2, 3, -1)]).toEqual([2, 2, 1])
  })
  it('an empty list has nothing to move to', () => {
    expect(moveActive(0, 0, 1)).toBe(-1)
    expect(moveActive(-1, 0, -1)).toBe(-1)
  })
})

describe('when the host is asked', () => {
  it(`from ${SUGGEST_MIN} characters, spaces at the ends not counted, after a pause of ${SUGGEST_DELAY} ms`, () => {
    expect([asks('f'), asks(' f '), asks('fl'), asks('  fl ')]).toEqual([false, false, true, true])
    expect(asks('flo', 4)).toBe(false)
    expect(SUGGEST_DELAY).toBeGreaterThan(0)
  })
})
