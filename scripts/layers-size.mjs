// what an app fetches for the data layer's rules (`@oceanmetrics/map/layers`, map 0.7.0): packages/map/src/layers.ts bundled
// alone, minified, gzip -9, as Vite 8 (rolldown) emits it (the ERDDAP collections, the link keys, the menu, the legend and
// period words, a layer from a URL and the cell words; no dependency). also a host's split, as the places page loads them:
// the collection and the key in its first load, the menu with the control, the paste reader with the form, the cell words
// with the map. used by scripts/size-budget.mjs and packages/map/src/layers.size.test.ts.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'rolldown'

// bytes, gzip. measured on 2026-12-22 at 0.7.0: bundled 7,360 (17,791 minified), the six dist files 14,002 (comments counted);
// in a host's split 1,853 first, 1,097 with the control, 2,496 with the paste form (with layerUrl.ts), 731 with the map. set at
// about 1.4 times the bundle, rounded up (packages/map/README.md "Size")
export const LAYERS_BUNDLE_BUDGET = 10_500

/** the subpath's own files in dist (layers.js, layersData.js, layersLink.js, layersMenu.js, layersPaste.js, layersCell.js), left out of the map line */
export const LAYERS_FILES = /^layers(Data|Link|Menu|Paste|Cell)?\.js$/

const gz = (s) => (s ? gzipSync(s, { level: 9 }).length : 0)

export async function measureLayers() {
  const input = new URL('../packages/map/src/layers.ts', import.meta.url).pathname
  const r = await build({ input, write: false, platform: 'browser', treeshake: true, logLevel: 'silent', output: { format: 'es', minify: true, codeSplitting: false } })
  const chunks = (r.output ?? r).filter((c) => c.type === 'chunk')
  const code = chunks.map((c) => c.code).join('\n')
  const dist = new URL('../packages/map/dist/', import.meta.url).pathname
  let files = []
  try { files = readdirSync(dist).filter((f) => LAYERS_FILES.test(f)).sort() } catch { /* not built */ }
  const distGzip = files.length ? gzipSync(Buffer.concat(files.map((f) => readFileSync(join(dist, f)))), { level: 9 }).length : 0
  return { chunks: chunks.length, bytes: code.length, gzip: gz(code), files: files.length, distGzip }
}

// ---- a host's split ----

// a host as the places page is built: its first load reads the catalog's collections, the link key and the loading words;
// the control (a lazy chunk) the menu, the legend line and the links; the paste form's reader (a lazy chunk of its own) is
// handed the rules by its caller; the map (a lazy chunk) the cell words
const HOST = (src) => ({
  host: `import { gridTitle, loadErddapLayers, parseLayerParam, stageLine } from ${JSON.stringify(src)}
export const first = (k) => [parseLayerParam(k), loadErddapLayers('https://x/'), gridTitle, stageLine]
export const control = () => import('control')
export const paste = () => import('paste')
export const map = () => import('cells')`,
  control: `export { LAYER_RULES, layerChoices, legendLine, sourceLinks } from ${JSON.stringify(src)}`,
  paste: `export { readPaste, urlNote, levelChoices } from ${JSON.stringify(src)}`,
  cells: `export { cellWords, tileCellLines } from ${JSON.stringify(src)}`,
})

/** a sentence of each part, present in a chunk only when its module is */
export const SENTINELS = { menu: 'From the link', paste: 'Added from a URL', cell: 'of this cell is inside the place', data: 'Finding the grid cells inside the place' }

/**
 * the host above bundled with code splitting, minified, gzip -9: what it loads before any import() and each lazy chunk, with
 * the source files in each and the sentences each holds
 */
export async function measureLayersHost() {
  const src = new URL('../packages/map/src/layers.ts', import.meta.url).pathname
  const mods = HOST(src)
  const plugin = {
    name: 'layers-host',
    resolveId: (id) => (id in mods ? `\0${id}` : null),
    load: (id) => (id.startsWith('\0') && id.slice(1) in mods ? mods[id.slice(1)] : null),
  }
  const r = await build({ input: { host: 'host' }, plugins: [plugin], write: false, platform: 'browser', treeshake: true, logLevel: 'silent', output: { format: 'es', minify: true } })
  const chunks = (r.output ?? r).filter((c) => c.type === 'chunk')
  const byName = new Map(chunks.map((c) => [c.fileName, c]))
  const reach = (c, seen = new Set()) => { if (seen.has(c)) return seen; seen.add(c); for (const f of c.imports) reach(byName.get(f), seen); return seen }
  const first = reach(chunks.find((c) => c.isEntry))
  const files = (cs) => [...new Set([...cs].flatMap((c) => Object.keys(c.modules)).filter((m) => !m.startsWith('\0')).map((m) => m.split('/').pop()))].sort()
  const says = (cs) => Object.fromEntries(Object.entries(SENTINELS).map(([k, s]) => [k, [...cs].some((c) => c.code.includes(s))]))
  // a lazy root and what it imports beyond the first load
  const part = (name) => {
    const root = chunks.find((c) => c.facadeModuleId === `\0${name}`)
    const own = [...reach(root)].filter((c) => !first.has(c))
    return { gzip: gz(own.map((c) => c.code).join('\n')), files: files(own), says: says(own) }
  }
  const code = [...first].map((c) => c.code).join('\n')
  return { chunks: chunks.length, firstGzip: gz(code), firstFiles: files(first), firstSays: says(first), control: part('control'), paste: part('paste'), cells: part('cells') }
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(await measureLayers(), JSON.stringify(await measureLayersHost(), null, 1))
