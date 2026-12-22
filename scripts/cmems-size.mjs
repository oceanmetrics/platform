// what an app fetches for the `cmems` kind (`@oceanmetrics/map/cmems`, map 0.4.0): packages/map/src/cmems.ts bundled
// alone, minified, gzip -9, as Vite 8 (rolldown) emits it (the catalog of 30 layers, the rules, the WMTS requests, the
// slot and the key codec it uses; maplibre-gl is types only). also the unbundled sum of its dist/cmems*.js files, which
// the package's `map` line leaves out (cmemsBuild.js, the Node-side generator, counted nowhere). used by
// scripts/size-budget.mjs and packages/map/src/cmems.size.test.ts.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'rolldown'

// bytes, gzip. measured on 2026-12-21 at 0.4.0: bundled 7,280 (22,506 minified), the dist files 12,527 (comments
// counted); set at about 1.5 times the bundle, rounded up (packages/map/README.md "Size"). at 0.4.1: 7,268, the seven
// dist files 12,772 (cmemsUnits.js added). at 0.7.0: 10,520 (9,602 at 0.6.0), the nine dist files 20,901: cmemsControl.js,
// what an app's layer control needs of a Copernicus Marine layer (moved from the places site), budget unchanged, 480 left
export const CMEMS_BUNDLE_BUDGET = 11_000

/** the subpath's own files in dist, which the package line of size-budget.mjs leaves out */
export const CMEMS_FILES = /^cmems(?!Build)[^/]*\.js$/
/** the Node-side generator: in dist for scripts/cmems-catalog.mjs, never imported by an app */
export const CMEMS_NODE_ONLY = /^cmemsBuild\.js$/

export async function measureCmems() {
  const input = new URL('../packages/map/src/cmems.ts', import.meta.url).pathname
  const r = await build({ input, write: false, platform: 'browser', treeshake: true, logLevel: 'silent', output: { format: 'es', minify: true, codeSplitting: false } })
  const chunks = (r.output ?? r).filter((c) => c.type === 'chunk')
  const code = chunks.map((c) => c.code).join('\n')
  const dist = new URL('../packages/map/dist/', import.meta.url).pathname
  const files = readdirSync(dist).filter((f) => CMEMS_FILES.test(f)).sort()
  const distGzip = files.length ? gzipSync(Buffer.concat(files.map((f) => readFileSync(join(dist, f)))), { level: 9 }).length : 0
  return { chunks: chunks.length, bytes: code.length, gzip: gzipSync(code, { level: 9 }).length, files: files.length, distGzip }
}

// ---- a host's split (map 0.4.1) ----

// a host as the Dashboards viewer is built: its map chunk imports the menu, the old-link rule and the unit words from the
// entry statically (cmemsWiring.ts), and the slot through a module of its own loaded by import() (cmemsLazy.ts). the
// layer's rules (cmemsLayer.ts: the month, the legend, the click line) belong to the lazy chunk; at 0.4.0 the unit words
// lived there, so the whole module was pulled into the host's own chunk (about 1.6 kB gzip in the Dashboards' map line).
const HOST = (src) => ({
  host: `import { gridToCmems, isCmemsLayer, SERVER_DRAWN_LINE, unitText, withCmemsChoices } from ${JSON.stringify(src)}
export const menu = (k) => [withCmemsChoices([]), gridToCmems(k), isCmemsLayer(k), SERVER_DRAWN_LINE, unitText('m s-1')]
export const kind = () => import('lazy').then((m) => m.cmemsKind)`,
  lazy: `export { cmemsKind } from ${JSON.stringify(src)}`,
})

/** a sentence of the layer's rules (cmemsLayer.ts `moveLine`), present in a chunk only when the module is */
export const LAYER_SENTINEL = 'is past the record of this layer'

/**
 * the host above bundled with code splitting, minified, gzip -9: what it loads before any import() (its own chunk and the
 * chunks it imports statically, as a page fetches them with the host's chunk) and what only the import() loads, the files
 * of each (`modules`), and where the layer's rules and the unit words went
 */
export async function measureCmemsHost() {
  const src = new URL('../packages/map/src/cmems.ts', import.meta.url).pathname
  const mods = HOST(src)
  const plugin = {
    name: 'cmems-host',
    resolveId: (id) => (id in mods ? `\0${id}` : null),
    load: (id) => (id.startsWith('\0') && id.slice(1) in mods ? mods[id.slice(1)] : null),
  }
  const r = await build({ input: { host: 'host' }, plugins: [plugin], write: false, platform: 'browser', treeshake: true, logLevel: 'silent', output: { format: 'es', minify: true } })
  const chunks = (r.output ?? r).filter((c) => c.type === 'chunk')
  const byName = new Map(chunks.map((c) => [c.fileName, c]))
  const loaded = new Set()
  const visit = (c) => { if (loaded.has(c)) return; loaded.add(c); for (const f of c.imports) visit(byName.get(f)) }
  visit(chunks.find((c) => c.isEntry))
  const lazy = chunks.filter((c) => !loaded.has(c))
  const code = (cs) => cs.map((c) => c.code).join('\n')
  const files = (cs) => cs.flatMap((c) => Object.keys(c.modules)).filter((m) => !m.startsWith('\0')).map((m) => m.split('/').pop()).sort()
  const gz = (s) => (s ? gzipSync(s, { level: 9 }).length : 0)
  const first = code([...loaded])
  return {
    chunks: chunks.length, firstGzip: gz(first), lazyGzip: gz(code(lazy)), firstFiles: files([...loaded]), lazyFiles: files(lazy),
    layerFirst: first.includes(LAYER_SENTINEL), unitsFirst: first.includes('PSU'),
  }
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(await measureCmems(), await measureCmemsHost())
