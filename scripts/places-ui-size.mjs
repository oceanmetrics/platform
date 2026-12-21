// what a page fetches for the place picker: packages/places-ui/src/define.ts bundled, minified, gzip -9, as Vite 8
// (rolldown) emits it. the entry chunk is the element, its stylesheet, the theme file, the rules and the sanctuary alias;
// the gazetteer client (@oceanmetrics/places with hyparquet) is a chunk of its own, loaded by `import()` when the picker
// connects (an app that already imports the client shares it). the map binding (`./map`) is measured on its own line.
// used by scripts/size-budget.mjs and packages/places-ui/test/size.test.ts. the package line of size-budget.mjs sums
// dist/**/*.js unbundled and with comments.
import { gzipSync } from 'node:zlib'
import { build } from 'rolldown'

// bytes, gzip. 12,770 (the entry) and 2,486 (the map binding) on 2026-12-21 at 0.1.0, each budget about 1.3 times its
// measure, rounded up (packages/places-ui/README.md "Size"); 14,307 and 2,671 at 0.2.0, 14,480 and 2,788 at 0.3.0, 14,513
// and 2,788 at 0.3.1, budgets unchanged. the client
// chunk (98,275: @oceanmetrics/places with hyparquet and its compressors) is the places package's own, loaded on first
// need, and is not budgeted here.
export const PLACES_UI_BUNDLE_BUDGET = 17_000
export const PLACES_UI_MAP_BUDGET = 3_500

const gz = (code) => gzipSync(code, { level: 9 }).length

async function bundle(file) {
  const input = new URL(`../packages/places-ui/src/${file}`, import.meta.url).pathname
  const r = await build({ input, write: false, platform: 'browser', treeshake: true, logLevel: 'silent', output: { format: 'es', minify: true } })
  return (r.output ?? r).filter((c) => c.type === 'chunk')
}

export async function measurePlacesUi() {
  const chunks = await bundle('define.ts')
  // the entry and the chunks it imports statically (the alias, which the client chunk shares) load at once; the rest is lazy
  const entry = chunks.find((c) => c.isEntry)
  const now = chunks.filter((c) => c === entry || (entry.imports ?? []).includes(c.fileName))
  const lazy = chunks.filter((c) => !now.includes(c))
  return { chunks: chunks.length, gzip: gz(now.map((c) => c.code).join('\n')), lazy: gz(lazy.map((c) => c.code).join('\n')) }
}

export async function measurePlacesUiMap() {
  const chunks = await bundle('map.ts')
  return { chunks: chunks.length, gzip: gz(chunks.map((c) => c.code).join('\n')) }
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(await measurePlacesUi(), await measurePlacesUiMap())
