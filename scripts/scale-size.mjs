// what an app fetches for the colour scale's range (`@oceanmetrics/map/scale`, map 0.8.0): packages/map/src/scale.ts bundled
// alone, minified, gzip -9, as Vite 8 (rolldown) emits it: the modes, the link value, the domain, a place's statistics file and
// an ERDDAP info table read into a range, the picker's and the legend's words, the custom check, and the number format it shares
// with <om-ramp> (rampNumber.ts). used by scripts/size-budget.mjs and packages/map/src/scale.size.test.ts.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'rolldown'

// bytes, gzip. measured on 2026-12-23 at 0.8.0: bundled 3,267 (8,006 minified); set at about 1.4 times the bundle, rounded up (packages/map/README.md "Size").
// 0.9.0: 3,782 (9,333 minified: the union of several places, a tile server's range and modes), budget unchanged
export const SCALE_BUNDLE_BUDGET = 4_600

/** the subpaths' own files in dist, left out of the map line (rampNumber.js is on the ramp's line): the rules, the link key's
 * module (0.9.0, also re-exported by `./layers`), and the reader of `./scale/read` with the statistics Item rules (0.9.0) */
export const SCALE_FILES = /^(scale|scaleLink|scaleRead|statsItem)\.js$/

// bytes, gzip. measured on 2026-12-23 at 0.9.0: the reader bundled with hyparquet and fzstd external (dependencies an app's
// bundle already holds), 3,159 (the Item, the range file, the rules of scale.ts it reads by, and the import() of parquetCodecs.ts
// inlined here), about 1.3 times
export const SCALE_READ_BUNDLE_BUDGET = 4_200
// bytes, gzip: what a first load pays for `scale=` (parseScale and formatScale from `@oceanmetrics/map/layers`, the barrel
// tree-shaken): 425 at 0.9.0 (762 minified), about 1.4 times
export const SCALE_LINK_BUDGET = 600

async function bundle(input, external = [], plugins = []) {
  const r = await build({ input, write: false, platform: 'browser', treeshake: true, logLevel: 'silent', external, plugins, output: { format: 'es', minify: true, codeSplitting: false } })
  const chunks = (r.output ?? r).filter((c) => c.type === 'chunk')
  const code = chunks.map((c) => c.code).join('\n')
  return { chunks: chunks.length, bytes: code.length, gzip: gzipSync(code, { level: 9 }).length }
}

/** `@oceanmetrics/map/scale/read` (src/scaleRead.ts) bundled alone, hyparquet and fzstd external */
export const measureScaleRead = () => bundle(new URL('../packages/map/src/scaleRead.ts', import.meta.url).pathname, ['hyparquet', 'fzstd'])

/** a first load that reads `scale=`: `parseScale` and `formatScale` imported from src/layers.ts, the rest of the barrel shaken off */
export function measureScaleLink() {
  const layers = new URL('../packages/map/src/layers.ts', import.meta.url).pathname
  const code = `import { parseScale, formatScale } from ${JSON.stringify(layers)}\nexport const f = (v) => formatScale(parseScale(v))\n`
  const host = { name: 'host', resolveId: (id) => (id === '\0host' ? id : null), load: (id) => (id === '\0host' ? code : null) }
  return bundle('\0host', [], [host])
}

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

if (import.meta.url === `file://${process.argv[1]}`) console.log(await measureScale(), await measureScaleRead(), await measureScaleLink())
