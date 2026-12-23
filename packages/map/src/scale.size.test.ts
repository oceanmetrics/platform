import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script of the repo, shared with `npm run size`
import { SCALE_BUNDLE_BUDGET, SCALE_FILES, measureScale } from '../../../scripts/scale-size.mjs'
// @ts-expect-error the same
import { RAMP_FILES } from '../../../scripts/ramp-size.mjs'

describe('the scale entry (the colour scale\'s range rules and words, bundled alone, minified, gzip -9)', () => {
  it('stays in its budget, one chunk', async () => {
    const r = (await measureScale()) as { chunks: number; gzip: number }
    expect(r.chunks).toBe(1)
    expect(r.gzip).toBeLessThanOrEqual(SCALE_BUNDLE_BUDGET)
  }, 30_000)
  it('its own line counts its one file; the number format it shares with <om-ramp> is on the ramp line', () => {
    expect(['scale.js', 'scale.d.ts', 'rampNumber.js', 'layers.js'].map((f) => SCALE_FILES.test(f))).toEqual([true, false, false, false])
    expect(['rampNumber.js', 'rampScale.js', 'ramps.js'].map((f) => RAMP_FILES.test(f))).toEqual([true, true, false])
  })
})
