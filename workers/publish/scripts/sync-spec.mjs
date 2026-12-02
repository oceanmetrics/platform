#!/usr/bin/env node
// vendor the stac-sdm schemas and conformance fixtures into spec/ from a sibling checkout of oceanmetrics/stac-sdm.
// the Worker never reads the network for a schema: it validates with what is vendored here, compiled at build time
// (scripts/build-validators.mjs). a new version of the spec is a re-run of this script and a commit.
//
//   node scripts/sync-spec.mjs [--from <dir>]     copy (the checkout: --from, $STAC_SDM_DIR, or a sibling `stac-sdm`)
//   node scripts/sync-spec.mjs --check [--warn]   compare only; exit 1 on a difference (0 with --warn, or with no checkout)
//
// what is copied, at the same relative paths as in the spec repo so the manifest's paths hold:
//   conformance/manifest.json, conformance/valid/*.json, conformance/invalid/*.json, and every schema the manifest names.
// a checkout without conformance/ (1.0.0) yields its json-schema/schema.json and a manifest with no fixtures.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const SPEC = resolve(HERE, '../spec')
const args = process.argv.slice(2)
const check = args.includes('--check')
const warn = args.includes('--warn')
const fromArg = args.includes('--from') ? args[args.indexOf('--from') + 1] : null

// the platform checkout's sibling, or the sibling of a worktree's parent folder (platform-wt/<name>/)
const candidates = [fromArg, process.env.STAC_SDM_DIR, resolve(HERE, '../../../../stac-sdm'), resolve(HERE, '../../../../../stac-sdm')].filter(Boolean)
const from = candidates.find((d) => existsSync(join(d, 'json-schema', 'schema.json')))

const sha = (buf) => createHash('sha256').update(buf).digest('hex')
const read = (file) => readFileSync(file)
const git = (...a) => { try { return execFileSync('git', ['-C', from, ...a], { encoding: 'utf8' }).trim() } catch { return '' } }

/** the files to vendor: relative path -> bytes */
function collect() {
  const files = {}
  const manifestPath = join(from, 'conformance', 'manifest.json')
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(read(manifestPath))
    files['conformance/manifest.json'] = read(manifestPath)
    for (const d of ['valid', 'invalid']) {
      const dir = join(from, 'conformance', d)
      if (!existsSync(dir)) continue
      for (const f of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) files[`conformance/${d}/${f}`] = read(join(dir, f))
    }
    for (const s of Object.values(manifest.schemas)) files[s.path] = read(join(from, s.path))
  } else {
    // a checkout before the conformance folder: the one schema, keyed by the version in its $id
    const schema = read(join(from, 'json-schema', 'schema.json'))
    const id = JSON.parse(schema).$id.replace(/#$/, '')
    const version = (/\/v(\d+\.\d+\.\d+)\//.exec(id) ?? [])[1] ?? '0.0.0'
    files['json-schema/schema.json'] = schema
    files['conformance/manifest.json'] = Buffer.from(`${JSON.stringify({
      description: 'Synthesized by sync-spec.mjs: the checkout has no conformance folder.', version,
      schemas: { [`sdm-${version}`]: { id, path: 'json-schema/schema.json' } }, fixtures: [],
    }, null, 2)}\n`)
  }
  return files
}

function vendored() {
  const src = join(SPEC, 'SOURCE.json')
  return existsSync(src) ? JSON.parse(readFileSync(src, 'utf8')) : { files: {} }
}

if (!from) {
  const msg = `sync-spec: no stac-sdm checkout found (tried ${candidates.join(', ')}); set STAC_SDM_DIR or pass --from`
  if (check) { console.log(`${msg}; check skipped`); process.exit(0) }
  console.error(msg)
  process.exit(1)
}

const files = collect()
const hashes = Object.fromEntries(Object.entries(files).map(([p, b]) => [p, sha(b)]))

if (check) {
  const have = vendored().files
  const diff = [
    ...Object.keys(hashes).filter((p) => !(p in have)).map((p) => `+ ${p} (in the checkout, not vendored)`),
    ...Object.keys(have).filter((p) => !(p in hashes)).map((p) => `- ${p} (vendored, gone from the checkout)`),
    ...Object.keys(hashes).filter((p) => p in have && have[p] !== hashes[p]).map((p) => `~ ${p} (differs)`),
    // the vendored bytes themselves still match their recorded hashes
    ...Object.keys(have).filter((p) => !existsSync(join(SPEC, p)) || sha(read(join(SPEC, p))) !== have[p]).map((p) => `! ${p} (spec/ no longer matches SOURCE.json)`),
  ]
  if (!diff.length) { console.log(`sync-spec: spec/ matches ${from} (${Object.keys(hashes).length} files)`); process.exit(0) }
  console.log(`sync-spec: spec/ differs from ${from}:\n  ${diff.join('\n  ')}\n  run \`npm run sync-spec\` to vendor the checkout`)
  process.exit(warn ? 0 : 1)
}

for (const d of ['conformance', 'json-schema']) rmSync(join(SPEC, d), { recursive: true, force: true })
for (const [p, b] of Object.entries(files)) {
  mkdirSync(dirname(join(SPEC, p)), { recursive: true })
  writeFileSync(join(SPEC, p), b)
}
const source = {
  repo: 'oceanmetrics/stac-sdm',
  branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
  commit: git('rev-parse', 'HEAD'),
  // true when the vendored files were not all committed in the checkout (a draft being written)
  dirty: git('status', '--porcelain', '--', 'conformance', 'json-schema') !== '',
  files: hashes,
}
writeFileSync(join(SPEC, 'SOURCE.json'), `${JSON.stringify(source, null, 2)}\n`)
const manifest = JSON.parse(files['conformance/manifest.json'])
console.log(`sync-spec: ${Object.keys(files).length} files from ${from} (${source.branch} ${source.commit.slice(0, 7)}${source.dirty ? ', uncommitted changes' : ''}); schemas: ${Object.keys(manifest.schemas).join(', ')}; fixtures: ${manifest.fixtures.length}`)
