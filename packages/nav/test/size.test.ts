import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script of the repo, shared with `npm run size`
import { NAV_BUNDLE_BUDGET, SUGGEST_BUNDLE_BUDGET, measureNav, measureSuggest } from '../../../scripts/nav-size.mjs'

describe('the bar a page fetches (define.ts bundled alone, minified, gzip -9)', () => {
  it('is one chunk under the 6 kB target: the element, its stylesheet, the mark and three glyphs', async () => {
    const w = (await measureNav()) as { chunks: number; gzip: number }
    expect(w.chunks).toBe(1)
    expect(w.gzip).toBeLessThanOrEqual(NAV_BUNDLE_BUDGET)
    expect(NAV_BUNDLE_BUDGET).toBeLessThanOrEqual(6_000)
  }, 30_000)

  it('the place suggestions are an entry of their own, one chunk under 2.5 kB, so the bar does not carry them', async () => {
    const s = (await measureSuggest()) as { chunks: number; gzip: number }
    expect(s.chunks).toBe(1)
    expect(s.gzip).toBeLessThanOrEqual(SUGGEST_BUNDLE_BUDGET)
  }, 30_000)
})
