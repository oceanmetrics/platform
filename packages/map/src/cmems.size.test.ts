import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script of the repo, shared with `npm run size`
import { CMEMS_BUNDLE_BUDGET, CMEMS_FILES, CMEMS_NODE_ONLY, measureCmems, measureCmemsHost } from '../../../scripts/cmems-size.mjs'

describe('the cmems entry (bundled alone, minified, gzip -9)', () => {
  it('stays in its budget, one chunk', async () => {
    const c = (await measureCmems()) as { chunks: number; gzip: number }
    expect(c.chunks).toBe(1)
    expect(c.gzip).toBeLessThanOrEqual(CMEMS_BUNDLE_BUDGET)
  }, 30_000)
  it('its own line counts the subpath\'s files, the generator in neither line', () => {
    expect(['cmems.js', 'cmemsKind.js', 'cmemsCatalog.js', 'cmemsBuild.js', 'grid.js'].map(f => [CMEMS_FILES.test(f), CMEMS_NODE_ONLY.test(f)]))
      .toEqual([[true, false], [true, false], [true, false], [false, true], [false, false]])
  })
})

describe('a host that imports the menu and the unit words statically and the slot by import() (the Dashboards viewer)', () => {
  // regression (0.4.1): `unitText` lived in cmemsLayer.ts, so the menu (cmemsChoices.ts) pulled the layer's rules into the
  // host's first load (1.2 kB gzip here; 0.9 kB of the Dashboards' map line)
  it('loads the unit words first and the layer\'s rules only with the slot', async () => {
    const h = (await measureCmemsHost()) as { firstFiles: string[]; lazyFiles: string[]; layerFirst: boolean; unitsFirst: boolean }
    expect(h.unitsFirst).toBe(true)
    expect(h.layerFirst).toBe(false)
    expect(h.firstFiles).toEqual(['cmemsCatalog.ts', 'cmemsChoices.ts', 'cmemsUnits.ts', 'slot.ts'])
    // 0.6.0: the slot reads its capabilities through cmemsProduct.ts (one request a product, shared with `readCmemsProduct`)
    expect(h.lazyFiles).toEqual(['cmemsKind.ts', 'cmemsLayer.ts', 'cmemsProduct.ts', 'cmemsWmts.ts'])
  }, 30_000)
})
