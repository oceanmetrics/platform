// what a page fetches for the colour scale (`@oceanmetrics/map/ramp/define`, map 0.5.0): packages/map/src/rampDefine.ts
// bundled alone, minified, gzip -9, as Vite 8 (rolldown) emits it: <om-ramp>, its rules and the palettes it offers
// (ramps.ts). used by packages/map/src/ramp.size.test.ts.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'rolldown'

// bytes, gzip. measured on 2026-12-22 at 0.5.0: 7,507 (about 18 kB minified; the palettes are about half); set at about 1.4
// times the bundle, rounded up (packages/map/README.md "Size"). 0.10.0: 8,550 (the chooser: the colour scale's state, a tap on
// pointerup, the bar's hit area; its section is a chunk of its own, below), budget unchanged
export const RAMP_BUNDLE_BUDGET = 9_500

/** the subpath's own files in dist (ramp.js, rampDefine.js, rampElement.js, rampScale.js, and rampNumber.js since 0.8.0: the number
 * format moved out of rampScale.js, shared with `./scale`), left out of the map line */
export const RAMP_FILES = /^ramp(Define|Element|Scale|Number|ScaleMenu)?\.js$/

/** bytes, gzip: the colour scale's section of the chooser (rampScaleMenu.ts with scale.ts), its own chunk, import()ed by the element
 * the first time it is given scale modes (map 0.10.0): 3,201 at 0.10.0, about 1.4 times */
export const RAMP_SCALE_BUDGET = 4_400

export async function measureRamp() {
  const input = new URL('../packages/map/src/rampDefine.ts', import.meta.url).pathname
  // split as an app's bundler splits it: the define's own chunks (what a page fetches to draw a bar), and the colour scale's
  // section, which the element import()s (map 0.10.0)
  const r = await build({ input, write: false, platform: 'browser', treeshake: true, logLevel: 'silent', output: { format: 'es', minify: true } })
  const chunks = (r.output ?? r).filter((c) => c.type === 'chunk')
  const own = chunks.filter((c) => !c.isDynamicEntry)
  const lazy = chunks.filter((c) => c.isDynamicEntry)
  const code = own.map((c) => c.code).join('\n')
  const lazyCode = lazy.map((c) => c.code).join('\n')
  const dist = new URL('../packages/map/dist/', import.meta.url).pathname
  let files = []
  try { files = readdirSync(dist).filter((f) => RAMP_FILES.test(f)).sort() } catch { /* not built */ }
  const distGzip = files.length ? gzipSync(Buffer.concat(files.map((f) => readFileSync(join(dist, f)))), { level: 9 }).length : 0
  return {
    chunks: own.length, bytes: code.length, gzip: gzipSync(code, { level: 9 }).length, files: files.length, distGzip,
    lazy: { chunks: lazy.length, bytes: lazyCode.length, gzip: lazy.length ? gzipSync(lazyCode, { level: 9 }).length : 0 },
  }
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(await measureRamp())
