import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script of the repo, shared with `npm run size`
import { SCALE_BUNDLE_BUDGET, SCALE_FILES, SCALE_LINK_BUDGET, SCALE_READ_BUNDLE_BUDGET, measureScale, measureScaleLink, measureScaleRead } from '../../../scripts/scale-size.mjs'
// @ts-expect-error the same
import { RAMP_FILES } from '../../../scripts/ramp-size.mjs'

describe('the scale entry (the colour scale\'s range rules and words, bundled alone, minified, gzip -9)', () => {
  it('stays in its budget, one chunk', async () => {
    const r = (await measureScale()) as { chunks: number; gzip: number }
    expect(r.chunks).toBe(1)
    expect(r.gzip).toBeLessThanOrEqual(SCALE_BUNDLE_BUDGET)
  }, 30_000)
  it('its own line counts its one file; the number format it shares with <om-ramp> is on the ramp line', () => {
    expect(['scale.js', 'scale.d.ts', 'rampNumber.js', 'layers.js', 'scaleLink.js', 'scaleRead.js', 'statsItem.js'].map((f) => SCALE_FILES.test(f))).toEqual([true, false, false, false, true, true, true])
    expect(['rampNumber.js', 'rampScale.js', 'ramps.js'].map((f) => RAMP_FILES.test(f))).toEqual([true, true, false])
  })
})

describe('the reader and the link key (map 0.9.0)', () => {
  it('the reader of ./scale/read stays in its budget, one chunk, hyparquet and fzstd external', async () => {
    const r = (await measureScaleRead()) as { chunks: number; gzip: number }
    expect(r.chunks).toBe(1)
    expect(r.gzip).toBeLessThanOrEqual(SCALE_READ_BUNDLE_BUDGET)
  }, 30_000)
  it('a first load that reads `scale=` from ./layers pays only the link module', async () => {
    const r = (await measureScaleLink()) as { gzip: number }
    expect(r.gzip).toBeLessThanOrEqual(SCALE_LINK_BUDGET)
  }, 30_000)
})
