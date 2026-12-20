import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script of the repo, shared with `npm run size`
import { TIMEBAR_BUNDLE_BUDGET, measureTimebar } from '../../../scripts/timebar-size.mjs'

describe('the time bar a page fetches (define.ts bundled alone, minified, gzip -9)', () => {
  it('is one chunk under its budget: the element, its stylesheets, the theme file and the rules', async () => {
    const w = (await measureTimebar()) as { chunks: number; gzip: number }
    expect(w.chunks).toBe(1)
    expect(w.gzip).toBeLessThanOrEqual(TIMEBAR_BUNDLE_BUDGET)
  }, 30_000)
})
