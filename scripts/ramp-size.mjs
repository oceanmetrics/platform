// what a page fetches for the colour scale (`@oceanmetrics/map/ramp/define`, map 0.5.0): packages/map/src/rampDefine.ts
// bundled alone, minified, gzip -9, as Vite 8 (rolldown) emits it: <om-ramp>, its rules and the palettes it offers
// (ramps.ts). used by packages/map/src/ramp.size.test.ts.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'rolldown'

// bytes, gzip. measured on 2026-12-22 at 0.5.0: 7,507 (about 18 kB minified; the palettes are about half); set at about 1.4
// times the bundle, rounded up (packages/map/README.md "Size")
export const RAMP_BUNDLE_BUDGET = 9_500

/** the subpath's own files in dist (ramp.js, rampDefine.js, rampElement.js, rampScale.js, and rampNumber.js since 0.8.0: the number
 * format moved out of rampScale.js, shared with `./scale`), left out of the map line */
export const RAMP_FILES = /^ramp(Define|Element|Scale|Number)?\.js$/

export async function measureRamp() {
  const input = new URL('../packages/map/src/rampDefine.ts', import.meta.url).pathname
  const r = await build({ input, write: false, platform: 'browser', treeshake: true, logLevel: 'silent', output: { format: 'es', minify: true, codeSplitting: false } })
  const chunks = (r.output ?? r).filter((c) => c.type === 'chunk')
  const code = chunks.map((c) => c.code).join('\n')
  const dist = new URL('../packages/map/dist/', import.meta.url).pathname
  let files = []
  try { files = readdirSync(dist).filter((f) => RAMP_FILES.test(f)).sort() } catch { /* not built */ }
  const distGzip = files.length ? gzipSync(Buffer.concat(files.map((f) => readFileSync(join(dist, f)))), { level: 9 }).length : 0
  return { chunks: chunks.length, bytes: code.length, gzip: gzipSync(code, { level: 9 }).length, files: files.length, distGzip }
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(await measureRamp())
