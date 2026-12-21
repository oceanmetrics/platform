import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { unitText } from './cmemsUnits.js'
import * as entry from './cmems.js'

describe('the units in words', () => {
  it('says a capabilities unit as a reader writes it', () => {
    expect(['degrees_C', 'mmol m-3', 'mol m-3', 'mg m-3', 'mg m-3 day-1', 'm s-1', 'm-1', '1', '1e-3', '%', 'Pa', 'dbar', 'years', 'm', '', null].map(unitText))
      .toEqual(['°C', 'mmol/m³', 'mol/m³', 'mg/m³', 'mg/m³/day', 'm/s', 'm⁻¹', '', 'PSU', '%', 'Pa', 'dbar', 'years', 'm', '', ''])
  })
  it('keeps a unit it cannot read as it is', () => {
    expect(unitText("MMol' 'M-3")).toBe("MMol' 'M-3")
    expect(unitText('kg m-2 s-1')).toBe('kg/m²/s')
  })
})

describe('the units module (0.4.1)', () => {
  it('is the one the cmems entry exports', () => {
    expect(entry.unitText).toBe(unitText)
  })
  // regression: the menu imported `unitText` from cmemsLayer.ts and so took the layer's rules into a host's first chunk
  it('imports nothing, and the menu takes the words from it, not from the layer\'s rules', () => {
    const src = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8')
    expect(src('./cmemsUnits.ts')).not.toMatch(/^\s*import\b/m)
    expect(src('./cmemsChoices.ts')).not.toMatch(/from '\.\/cmemsLayer\.js'/)
    expect(src('./cmemsChoices.ts')).toMatch(/import \{ unitText \} from '\.\/cmemsUnits\.js'/)
  })
})
