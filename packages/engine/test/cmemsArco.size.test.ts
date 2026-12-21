import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script of the repo, shared with `npm run size`
import { CMEMS_ARCO_BUNDLE_BUDGET, CMEMS_ARCO_FILES, measureCmemsArco } from '../../../scripts/cmems-arco-size.mjs'

describe('the cmems-arco entry (bundled alone, minified, gzip -9)', () => {
  it('stays in its budget, one chunk', async () => {
    const c = (await measureCmemsArco()) as { chunks: number; gzip: number }
    expect(c.chunks).toBe(1)
    expect(c.gzip).toBeLessThanOrEqual(CMEMS_ARCO_BUNDLE_BUDGET)
  }, 30_000)
  it('its own line counts the subpath\'s files, and the files it shares with the root stay on the engine line', () => {
    expect(['cmemsArco.js', 'zarrV2.js', 'centres.js', 'lobes.js', 'patient.js', 'wkb.js', 'index.js'].map((f) => CMEMS_ARCO_FILES.test(f)))
      .toEqual([true, true, true, false, false, false, false])
  })
  it('the package root never imports it', async () => {
    const { readFileSync } = await import('node:fs')
    const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8')
    expect(index).not.toMatch(/cmemsArco|zarrV2|centres/)
  })
})
