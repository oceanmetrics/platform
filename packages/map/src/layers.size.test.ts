import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script of the repo, shared with `npm run size`
import { LAYERS_BUNDLE_BUDGET, LAYERS_FILES, measureLayers, measureLayersHost } from '../../../scripts/layers-size.mjs'

interface Part { files: string[]; says: Record<string, boolean> }

describe('the layers entry (the data layer\'s rules, bundled alone, minified, gzip -9)', () => {
  it('stays in its budget, one chunk', async () => {
    const r = (await measureLayers()) as { chunks: number; gzip: number }
    expect(r.chunks).toBe(1)
    expect(r.gzip).toBeLessThanOrEqual(LAYERS_BUNDLE_BUDGET)
  }, 30_000)
  it('its own line counts the subpath\'s files, never layerUrl.js (the package index exports it) or cmemsControl.js (the cmems line)', () => {
    expect(['layers.js', 'layersData.js', 'layersLink.js', 'layersMenu.js', 'layersPaste.js', 'layersCell.js', 'layerUrl.js', 'cmemsControl.js', 'layers.d.ts'].map((f) => LAYERS_FILES.test(f)))
      .toEqual([true, true, true, true, true, true, false, false, false])
  })
})

describe('a host that splits them as the places page does', () => {
  // the places page keeps the collections and the key in its first load, the menu with its control, the paste reader in a
  // chunk of its own (handed the rules, so it shares no module with the first load) and the cell words with its map
  it('loads only the collections and the key first, and each other part only with its own chunk', async () => {
    const h = (await measureLayersHost()) as { firstFiles: string[]; firstSays: Record<string, boolean>; control: Part; paste: Part; cells: Part }
    expect(h.firstFiles).toEqual(['layersData.ts', 'layersLink.ts'])
    expect(h.firstSays).toEqual({ menu: false, paste: false, cell: false, data: true })
    expect(h.control.files).toEqual(['layersMenu.ts'])
    expect(h.paste.files).toEqual(['layerUrl.ts', 'layersPaste.ts'])
    expect(h.cells.files).toEqual(['layersCell.ts'])
    expect([h.control.says.menu, h.paste.says.paste, h.cells.says.cell]).toEqual([true, true, true])
  }, 30_000)
})
