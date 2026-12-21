// writes src/cmemsCatalog.ts from Copernicus Marine's WMTS capabilities and product STAC (cmemsBuild.ts): the live service by
// default, or the files of a folder (`--from fixtures/cmems`: <product>.xml and products.json, the slice the test reads).
// run after `npm run build` (it imports dist/): `npm run cmems:catalog -w packages/map [-- --from <dir>]`. no login.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildCmemsCatalog, catalogSource, CMEMS_SOURCE_PRODUCTS, productStacUrl } from '../dist/cmemsBuild.js'
import { capabilitiesUrl } from '../dist/cmemsWmts.js'

const at = process.argv.indexOf('--from')
const from = at > 0 ? process.argv[at + 1] : null
const caps = {}
let stac = []
if (from) {
  for (const p of CMEMS_SOURCE_PRODUCTS) caps[p] = readFileSync(join(from, `${p}.xml`), 'utf8')
  stac = JSON.parse(readFileSync(join(from, 'products.json'), 'utf8'))
} else {
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r }
  for (const p of CMEMS_SOURCE_PRODUCTS) {
    caps[p] = await (await get(capabilitiesUrl(p))).text()
    const s = await (await get(productStacUrl(p))).json()
    stac.push({ id: s.id, title: s.title, 'sci:doi': s['sci:doi'] })
  }
}
const cat = buildCmemsCatalog(caps, stac)
const out = new URL('../src/cmemsCatalog.ts', import.meta.url)
writeFileSync(out, catalogSource(cat))
console.log(`${out.pathname}: ${cat.products.length} products, ${cat.variables.length} layers, ${Object.keys(cat.gridToCmems).length} grid keys mapped${cat.missing.length ? `, no equivalent: ${cat.missing.join(' ')}` : ''}`)
