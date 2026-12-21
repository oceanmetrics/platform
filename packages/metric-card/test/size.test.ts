import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script of the repo, shared with `npm run size`
import { METRIC_CARD_BUNDLE_BUDGET, measureMetricCard } from '../../../scripts/metric-card-size.mjs'

describe('what a page fetches for a card (bundled, minified, gzip -9)', () => {
  it('the entry and the catalog reader together are under the budget; the reader is a lazy chunk', async () => {
    const w = (await measureMetricCard()) as { chunks: number; entry: number; lazy: number; gzip: number }
    expect(w.chunks).toBeGreaterThanOrEqual(2)
    expect(w.lazy).toBeGreaterThan(w.entry)
    expect(w.gzip).toBeLessThanOrEqual(METRIC_CARD_BUNDLE_BUDGET)
  }, 30_000)
})
