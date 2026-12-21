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
// counted); set at about 1.5 times the bundle, rounded up (packages/map/README.md "Size")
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

if (import.meta.url === `file://${process.argv[1]}`) console.log(await measureCmems())
