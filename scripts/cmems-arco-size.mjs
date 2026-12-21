// what an app fetches for Copernicus Marine's stores read in the browser (`@oceanmetrics/engine/cmems-arco`, engine
// 0.3.0): packages/engine/src/cmemsArco.ts bundled alone, minified, gzip -9, as Vite 8 (rolldown) emits it (the STAC
// lookup, the Zarr v2 and blosc-lz4 reader, the centre rule, the series; the place lobes, the WKB reader and the patient
// fetch it shares with the engine's root). also the unbundled sum of its own dist files (cmemsArco, zarrV2, centres),
// which the package's `engine` line leaves out. used by scripts/size-budget.mjs and packages/engine/test/cmemsArco.size.test.ts.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'rolldown'

// bytes, gzip. measured on 2026-12-21 at 0.3.0: bundled 8,819 (20,728 minified), the dist files 12,554 (comments counted);
// set at about 1.5 times the bundle, rounded up (packages/engine/README.md "Size")
export const CMEMS_ARCO_BUNDLE_BUDGET = 13_500

/** the subpath's own files in dist, which the package line of size-budget.mjs leaves out */
export const CMEMS_ARCO_FILES = /^(cmemsArco|zarrV2|centres)\.js$/

export async function measureCmemsArco() {
  const input = new URL('../packages/engine/src/cmemsArco.ts', import.meta.url).pathname
  const r = await build({ input, write: false, platform: 'browser', treeshake: true, logLevel: 'silent', output: { format: 'es', minify: true, codeSplitting: false } })
  const chunks = (r.output ?? r).filter((c) => c.type === 'chunk')
  const code = chunks.map((c) => c.code).join('\n')
  const dist = new URL('../packages/engine/dist/', import.meta.url).pathname
  const files = readdirSync(dist).filter((f) => CMEMS_ARCO_FILES.test(f)).sort()
  const distGzip = files.length ? gzipSync(Buffer.concat(files.map((f) => readFileSync(join(dist, f)))), { level: 9 }).length : 0
  return { chunks: chunks.length, bytes: code.length, gzip: gzipSync(code, { level: 9 }).length, files: files.length, distGzip }
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(await measureCmemsArco())
