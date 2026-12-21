import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script of the repo, shared with `npm run size`
import { PLACES_UI_BUNDLE_BUDGET, PLACES_UI_MAP_BUDGET, measurePlacesUi, measurePlacesUiMap } from '../../../scripts/places-ui-size.mjs'

describe('what a page fetches for the picker (bundled, minified, gzip -9)', () => {
  it('the entry (the element, its stylesheet, the theme file, the rules, the alias) is under its budget; the gazetteer client is a lazy chunk', async () => {
    const w = (await measurePlacesUi()) as { chunks: number; gzip: number; lazy: number }
    expect(w.chunks).toBeGreaterThan(1)
    expect(w.lazy).toBeGreaterThan(0)
    expect(w.gzip).toBeLessThanOrEqual(PLACES_UI_BUNDLE_BUDGET)
  }, 30_000)
  it('the map binding is one chunk under its budget, MapLibre not in it', async () => {
    const m = (await measurePlacesUiMap()) as { chunks: number; gzip: number }
    expect(m.chunks).toBe(1)
    expect(m.gzip).toBeLessThanOrEqual(PLACES_UI_MAP_BUDGET)
  }, 30_000)
})
