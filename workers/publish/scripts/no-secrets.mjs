// the repo is public: no address but the role address and RFC 2606 examples, and nothing shaped like a real key,
// anywhere in the Worker (source, tests, fixtures, vendored spec, docs, wrangler.toml). secrets live in
// `wrangler secret put` only. exit 1 on any finding; seeded faults prove the patterns still catch one
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname
const SKIP = new Set(['node_modules', 'dist', '.wrangler', 'generated', '.dev.vars'])
const ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g
const ALLOWED = (a) => /@(example\.(org|com|net)|[a-z0-9-]+\.example\.(org|com|net))$/i.test(a) || a.toLowerCase() === 'info@oceanmetrics.io'

/** what a real key looks like; the placeholders used here (`sk_test_dummy`, `whsec_test_dummy`, `price_REPLACE_...`) are too short or not random */
const KEYS = [
  ['a Stripe key', /\b[srp]k_(live|test)_[A-Za-z0-9]{16,}/g],
  ['a Stripe webhook secret', /\bwhsec_[A-Za-z0-9]{24,}/g],
  ['a Stripe price or customer id', /\b(price|cus|sub|prod)_[A-Za-z0-9]{14,}\b/g],
  ['a Resend key', /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/g],
  ['a GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g],
  ['a publish token', /\bomp_[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g],
  ['an AWS or R2 access key', /\bAKIA[0-9A-Z]{16}\b/g],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  // (a KV namespace id is not a secret and has to be in wrangler.toml to deploy; the account id never is)
  ['a Cloudflare account id', /\baccount_id\s*[=:]\s*"?[0-9a-f]{32}"?/g],
]
/** ids that only look random: placeholders spelled in capitals or with `dummy`/`test`/`REPLACE` */
const PLACEHOLDER = /REPLACE|dummy|example|_test_[0-9]\b/i

export function addresses(text) {
  return [...text.matchAll(ADDRESS)].map((m) => m[0]).filter((a) => !ALLOWED(a))
}
export function keys(text) {
  return KEYS.flatMap(([what, re]) => [...text.matchAll(re)].filter((m) => !PLACEHOLDER.test(m[0])).map(() => what))
}

// the seeded faults: built from pieces so this file does not hold one
const rand = 'A1b2C3d4E5f6G7h8I9j0K1l2'
const seeded = [
  ['sk', 'live', rand].join('_'), ['whsec', rand].join('_'), ['ghp', rand + rand].join('_'), ['omp', (rand + rand).slice(0, 43)].join('_'),
  `account_id = "${'0123456789abcdef'.repeat(2)}"`, ['price', '1Q' + rand.slice(0, 14)].join('_'),
]
const missed = seeded.filter((s) => keys(`x ${s} y`).length !== 1)
const fine = 'sk_test_dummy whsec_test_dummy price_small_dummy price_REPLACE_WITH_SMALL_YEARLY cus_test_1 id = "REPLACE_WITH_STAGING_KV_NAMESPACE_ID" ghp_test_dummy'
if (missed.length || keys(fine).length) {
  console.error(`no-secrets: the key patterns no longer behave (${missed.length} seeded keys missed, ${keys(fine).length} placeholders caught)`)
  process.exit(1)
}
if (addresses(`x ${['someone', 'mailbox.test.io'].join('@')} y`).length !== 1 || addresses('a@example.org info@oceanmetrics.io b@sub.example.com').length) {
  console.error('no-secrets: the address pattern no longer catches a seeded address')
  process.exit(1)
}

const files = (dir) => readdirSync(dir).flatMap((n) => {
  if (SKIP.has(n)) return []
  const p = join(dir, n)
  return statSync(p).isDirectory() ? files(p) : [p]
})

let bad = 0
for (const f of files(ROOT)) {
  if (!/\.(ts|mjs|js|json|html|md|toml|txt|sh|yaml|yml)$/.test(f) || f.endsWith('package-lock.json')) continue
  const text = readFileSync(f, 'utf8')
  for (const _ of addresses(text)) { console.error(`no-secrets: ${relative(ROOT, f)}: an address outside example.org/.com/.net`); bad++ }
  for (const what of keys(text)) { console.error(`no-secrets: ${relative(ROOT, f)}: looks like ${what}`); bad++ }
}
if (bad) process.exit(1)
console.log('no-secrets: ok')
