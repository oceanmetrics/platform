import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script of the repo, shared with `npm run size`
import { COMPARE_BUNDLE_BUDGET, COMPARE_FILES, measureCompare } from '../../../scripts/compare-size.mjs'

describe('the compare entry (the swipe and the side-by-side sync, bundled alone, minified, gzip -9)', () => {
  it('stays in its budget, one chunk', async () => {
    const r = (await measureCompare()) as { chunks: number; gzip: number }
    expect(r.chunks).toBe(1)
    expect(r.gzip).toBeLessThanOrEqual(COMPARE_BUNDLE_BUDGET)
  }, 30_000)
  it('its own line counts its one file', () => {
    expect(['compare.js', 'compare.d.ts', 'cmems.js', 'layers.js'].map((f) => COMPARE_FILES.test(f))).toEqual([true, false, false, false])
  })
})
