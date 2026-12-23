// what an app fetches for the colour scale's range (`@oceanmetrics/map/scale`, map 0.8.0): packages/map/src/scale.ts bundled
// alone, minified, gzip -9, as Vite 8 (rolldown) emits it: the modes, the link value, the domain, a place's statistics file and
// an ERDDAP info table read into a range, the picker's and the legend's words, the custom check, and the number format it shares
// with <om-ramp> (rampNumber.ts). used by scripts/size-budget.mjs and packages/map/src/scale.size.test.ts.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'rolldown'

// bytes, gzip. measured on 2026-12-23 at 0.8.0: bundled 3,267 (8,006 minified); set at about 1.4 times the bundle, rounded up (packages/map/README.md "Size")
export const SCALE_BUNDLE_BUDGET = 4_600

/** the subpath's own file in dist, left out of the map line (rampNumber.js is on the ramp's line) */
export const SCALE_FILES = /^scale\.js$/

export async function measureScale() {
  const input = new URL('../packages/map/src/scale.ts', import.meta.url).pathname
  const r = await build({ input, write: false, platform: 'browser', treeshake: true, logLevel: 'silent', output: { format: 'es', minify: true, codeSplitting: false } })
  const chunks = (r.output ?? r).filter((c) => c.type === 'chunk')
  const code = chunks.map((c) => c.code).join('\n')
  const dist = new URL('../packages/map/dist/', import.meta.url).pathname
  let files = []
  try { files = readdirSync(dist).filter((f) => SCALE_FILES.test(f)).sort() } catch { /* not built */ }
  const distGzip = files.length ? gzipSync(Buffer.concat(files.map((f) => readFileSync(join(dist, f)))), { level: 9 }).length : 0
  return { chunks: chunks.length, bytes: code.length, gzip: gzipSync(code, { level: 9 }).length, files: files.length, distGzip }
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(await measureScale())
