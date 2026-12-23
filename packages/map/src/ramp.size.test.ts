import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script of the repo
import { RAMP_BUNDLE_BUDGET, RAMP_SCALE_BUDGET, measureRamp } from '../../../scripts/ramp-size.mjs'

describe('the ramp entry (<om-ramp> and its palettes, bundled alone, minified, gzip -9)', () => {
  it('stays in its budget: the define and the number format it shares with the colour scale\'s section', async () => {
    const r = (await measureRamp()) as { chunks: number; gzip: number }
    expect(r.chunks).toBeLessThanOrEqual(2)
    expect(r.gzip).toBeLessThanOrEqual(RAMP_BUNDLE_BUDGET)
  }, 30_000)
  it('the chooser\'s colour scale section is one chunk of its own, import()ed, in its budget (map 0.10.0)', async () => {
    const r = (await measureRamp()) as { lazy: { chunks: number; gzip: number } }
    expect(r.lazy.chunks).toBe(1)
    expect(r.lazy.gzip).toBeLessThanOrEqual(RAMP_SCALE_BUDGET)
  }, 30_000)
})
