import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script of the repo, shared with `npm run size`
import { CMEMS_BUNDLE_BUDGET, CMEMS_FILES, CMEMS_NODE_ONLY, measureCmems } from '../../../scripts/cmems-size.mjs'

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
