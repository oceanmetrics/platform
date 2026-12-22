// what an app fetches for a places layer's style (`@oceanmetrics/places/style`, places 0.8.0): packages/places/src/style.ts
// bundled alone, minified, gzip -9, as Vite 8 (rolldown) emits it: the grammar, the palette, the rules, the words, the
// gestures, the place search they use (`search.ts`) and the ramps it reads from `@oceanmetrics/map` (its `ramps.js` alone:
// `mapModules` lists what of map the bundle holds, so a change that drags in a provider shows here). used by
// packages/places/test/style.size.test.ts. needs `npm run build` first (map is read from its dist, as an app reads it).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'rolldown'

// bytes, gzip. measured on 2026-12-22 at 0.8.0: 6,851 (4,441 without map's ramps, about 2.4 kB of palettes); set at about
// 1.4 times the bundle, rounded up (packages/places/README.md "Size")
export const PLACES_STYLE_BUNDLE_BUDGET = 9_600

/** the subpath's own files in dist (style.js, styleEdit.js, styleLink.js, styleRules.js, styleWords.js), left out of the
 * places line */
export const PLACES_STYLE_FILES = /^style(Edit|Link|Rules|Words)?\.js$/

export async function measurePlacesStyle() {
  const input = new URL('../packages/places/src/style.ts', import.meta.url).pathname
  const r = await build({ input, write: false, platform: 'browser', treeshake: true, logLevel: 'silent', output: { format: 'es', minify: true, codeSplitting: false } })
  const chunks = (r.output ?? r).filter((c) => c.type === 'chunk')
  const code = chunks.map((c) => c.code).join('\n')
  const mapModules = [...new Set(chunks.flatMap((c) => Object.keys(c.modules ?? {})))].filter((m) => /packages\/map\/|@oceanmetrics\/map\//.test(m)).map((m) => m.replace(/.*\//, '')).sort()
  const dist = new URL('../packages/places/dist/', import.meta.url).pathname
  let files = []
  try { files = readdirSync(dist).filter((f) => PLACES_STYLE_FILES.test(f)).sort() } catch { /* not built */ }
  const distGzip = files.length ? gzipSync(Buffer.concat(files.map((f) => readFileSync(join(dist, f)))), { level: 9 }).length : 0
  return { chunks: chunks.length, bytes: code.length, gzip: gzipSync(code, { level: 9 }).length, mapModules, files: files.length, distGzip }
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(await measurePlacesStyle())
