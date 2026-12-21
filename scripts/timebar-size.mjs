// what a page fetches for the time bar: packages/timebar/src/define.ts (the element, its two stylesheets, the theme file
// and the rules) bundled alone, minified, gzip -9, as Vite 8 (rolldown) emits it. used by scripts/size-budget.mjs and
// packages/timebar/test/size.test.ts. the package line of size-budget.mjs sums dist/**/*.js unbundled and with comments.
import { gzipSync } from 'node:zlib'
import { build } from 'rolldown'

// bytes, gzip. 11,556 on 2026-12-20 at 0.1.0 (the rules are half of it: the chart's columns, ticks and words), so 15,000
// (packages/timebar/README.md "Size"). 13,484 on 2026-12-21 at 0.2.0 (the marks on the chart), budget unchanged. a page
// loads it when a layer is under the map, never in its first load.
export const TIMEBAR_BUNDLE_BUDGET = 15_000

export async function measureTimebar() {
  const input = new URL('../packages/timebar/src/define.ts', import.meta.url).pathname
  const r = await build({ input, write: false, platform: 'browser', treeshake: true, logLevel: 'silent', output: { format: 'es', minify: true, codeSplitting: false } })
  const chunks = (r.output ?? r).filter((c) => c.type === 'chunk')
  const code = chunks.map((c) => c.code).join('\n')
  return { chunks: chunks.length, bytes: code.length, gzip: gzipSync(code, { level: 9 }).length }
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(await measureTimebar())
