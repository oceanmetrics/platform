import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script of the repo
import { PLACES_STYLE_BUNDLE_BUDGET, measurePlacesStyle } from '../../../scripts/places-style-size.mjs'

describe('the style entry (@oceanmetrics/places/style, bundled alone, minified, gzip -9)', () => {
  it('stays in its budget, one chunk, and takes only the ramps from @oceanmetrics/map (no provider, no geotiff, no h3)', async () => {
    const r = (await measurePlacesStyle()) as { chunks: number; gzip: number; mapModules: string[] }
    expect(r.chunks).toBe(1)
    expect(r.gzip).toBeLessThanOrEqual(PLACES_STYLE_BUNDLE_BUDGET)
    expect(r.mapModules).toEqual(['ramps.js'])
  }, 30_000)
})
