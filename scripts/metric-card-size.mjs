// what a page fetches for a metric card: packages/metric-card/src/define.ts bundled, minified, gzip -9, as Vite 8
// (rolldown) emits it. the entry chunk is the element, its stylesheet, the theme file, the glyphs, the rules and the card
// rules it imports from @oceanmetrics/catalog/cards and @oceanmetrics/status; the catalog reader (@oceanmetrics/catalog/indicators
// with hyparquet) is a chunk of its own, loaded by `import()` when the first card connects. a card always needs both, so
// the line budgets the two together. used by scripts/size-budget.mjs and packages/metric-card/test/size.test.ts. the package
// line of size-budget.mjs sums dist/**/*.js unbundled and with comments.
import { gzipSync } from 'node:zlib'
import { build } from 'rolldown'

// bytes, gzip. 24,890 on 2026-12-21 at 0.1.0 (the entry 7,809, the reader chunk 17,081), the budget about 1.3 times the
// measure, rounded up (packages/metric-card/README.md "Size")
export const METRIC_CARD_BUNDLE_BUDGET = 32_000

const gz = (code) => gzipSync(code, { level: 9 }).length

export async function measureMetricCard() {
  const input = new URL('../packages/metric-card/src/define.ts', import.meta.url).pathname
  const r = await build({ input, write: false, platform: 'browser', treeshake: true, logLevel: 'silent', output: { format: 'es', minify: true } })
  const chunks = (r.output ?? r).filter((c) => c.type === 'chunk')
  const entry = chunks.find((c) => c.isEntry)
  const now = chunks.filter((c) => c === entry || (entry.imports ?? []).includes(c.fileName))
  const lazy = chunks.filter((c) => !now.includes(c))
  const entryGz = gz(now.map((c) => c.code).join('\n'))
  const lazyGz = gz(lazy.map((c) => c.code).join('\n'))
  return { chunks: chunks.length, entry: entryGz, lazy: lazyGz, gzip: entryGz + lazyGz }
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(await measureMetricCard())
