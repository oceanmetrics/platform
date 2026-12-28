import { beforeAll, describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'

// scripts/om-publish.sh against a fake aws and a fake rclone on PATH (scripts/om-publish/fake/): each call is recorded
// as a JSON line, with the files of the staged folder it was given, so a test asserts what would go where
const ROOT = new URL('../', import.meta.url).pathname
const SCRIPT = join(ROOT, 'scripts/om-publish.sh')
const FAKE = join(ROOT, 'scripts/om-publish/fake')
const S3 = 'https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public'

interface Call { tool: 'aws' | 'rclone'; args: string[]; files?: string[]; list?: string[]; text?: string[]; tz?: string }
const bytes = (c: Call, i = 0) => Buffer.from(c.text![i], 'base64')

function run(args: string[], env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'om-publish-test-'))
  const log = join(dir, 'log')
  writeFileSync(log, '')
  const r = spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    // the store is pinned to both and the retirement switch cleared, whatever the host's own environment says (after
    // the cutover a publisher's shell sets OM_STORE=r2 and OM_S3_RETIRED=1); the default store has its own test
    env: { ...process.env, PATH: `${FAKE}:${process.env.PATH}`, OM_RCLONE: join(FAKE, 'rclone-r2.sh'), OM_FAKE_LOG: log,
      OM_HISTORY_DATE: '2026-10-23', OM_STORE: 'both', OM_S3_RETIRED: '', OM_FAKE_FAIL: '', OM_FAKE_AWS_FAIL: '', ...env },
  })
  const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l) as Call)
  return { code: r.status, out: r.stdout, err: r.stderr, calls }
}
const uploads = (calls: Call[]) => calls.filter(c => (c.tool === 'aws' && (c.args[1] === 'sync' || c.args[1] === 'cp') && c.files) || (c.tool === 'rclone' && (c.args[0] === 'copy' || c.args[0] === 'copyto') && c.files))
const store = (c: Call) => c.tool === 'aws' ? 's3' : 'r2'
const typeOf = (c: Call) => c.tool === 'aws' ? c.args[c.args.indexOf('--content-type') + 1]
  : c.args.find((a, i) => c.args[i - 1] === '--header-upload' && a.startsWith('Content-Type: '))?.slice(14)

/** a built catalog folder like oceanmetrics/indicators writes */
function catalog() {
  const d = mkdtempSync(join(tmpdir(), 'om-publish-src-'))
  mkdirSync(join(d, 'values/NMS_CINMS/sst'), { recursive: true })
  mkdirSync(join(d, 'feeds'))
  writeFileSync(join(d, 'indicators.json'), '{}\n')
  writeFileSync(join(d, 'coverage.parquet'), 'PAR1')
  writeFileSync(join(d, 'values/NMS_CINMS/sst/data.parquet'), 'PAR1')
  writeFileSync(join(d, 'feeds/all.xml'), '<feed/>')
  writeFileSync(join(d, 'README.md'), '# indicators')
  writeFileSync(join(d, 'basemap.pmtiles'), 'PMTiles')
  writeFileSync(join(d, '.DS_Store'), '')
  return d
}

describe('om-publish.sh: upload', () => {
  // THE DEFAULT STORE: r2 since the cutover (the one line of the script, STORE="${OM_STORE:-r2}"); it was both
  it('the default store, with OM_STORE unset or empty, is r2: nothing goes to S3, no aws call', () => {
    for (const env of [{ OM_STORE: '' }, { OM_STORE: undefined as unknown as string }]) {
      const r = run([catalog(), 'indicators'], env)
      expect(uploads(r.calls).map(store)).toEqual(['r2', 'r2', 'r2', 'r2', 'r2'])
      expect(r.calls.some(c => c.tool === 'aws')).toBe(false)
      expect(r.out).toContain('on r2 (dry run')
    }
  })
  it('is a dry run by default, R2 first, then S3, every call in its dry-run mode', () => {
    const r = run([catalog(), 'indicators'])
    expect(r.code).toBe(0)
    const u = uploads(r.calls)
    expect(u.length).toBe(10)
    expect(u.slice(0, 5).every(c => store(c) === 'r2')).toBe(true)
    expect(u.slice(5).every(c => store(c) === 's3')).toBe(true)
    for (const c of u) expect(c.args).toContain(c.tool === 'aws' ? '--dryrun' : '--dry-run')
    expect(r.out).toContain('(dry run; --really to upload)')
  })
  it('never deletes: no --delete and never rclone sync, and --delete is refused', () => {
    const r = run([catalog(), 'indicators', '--really'])
    for (const c of r.calls) {
      expect(c.args.some(a => a.startsWith('--delete'))).toBe(false)
      if (c.tool === 'rclone') expect(c.args[0]).not.toBe('sync')
    }
    const d = run([catalog(), 'indicators', '--delete'])
    expect(d.code).toBe(2)
    expect(d.err).toContain('never deletes')
    expect(d.calls).toEqual([])
  })
  it('--really drops the dry-run flags; rclone compares checksums', () => {
    const u = uploads(run([catalog(), 'indicators', '--really']).calls)
    for (const c of u) expect(c.args.some(a => a === '--dryrun' || a === '--dry-run')).toBe(false)
    for (const c of u.filter(c => c.tool === 'rclone')) expect(c.args).toContain('--checksum')
  })
  it('sets the content type by extension, the same on both stores, and leaves out .DS_Store', () => {
    const u = uploads(run([catalog(), 'indicators']).calls)
    const byType = (s: string) => Object.fromEntries(u.filter(c => store(c) === s).map(c => [typeOf(c) ?? '', c.files]))
    const want = {
      'application/json': ['indicators.json'],
      'application/vnd.apache.parquet': ['coverage.parquet', 'values/NMS_CINMS/sst/data.parquet'],
      'application/vnd.pmtiles': ['basemap.pmtiles'],
      'application/xml': ['feeds/all.xml'],
      'text/markdown; charset=utf-8': ['README.md'],
    }
    expect(byType('r2')).toEqual(want)
    expect(byType('s3')).toEqual(want)
  })
  it('--type overrides an extension, --cache-control and --content-encoding reach both tools', () => {
    const u = uploads(run([catalog(), 'indicators', '--type', 'xml=application/atom+xml; charset=utf-8', '--cache-control', 'no-cache', '--content-encoding', 'gzip']).calls)
    const feed = u.filter(c => c.files?.includes('feeds/all.xml'))
    expect(feed.map(typeOf)).toEqual(['application/atom+xml; charset=utf-8', 'application/atom+xml; charset=utf-8'])
    const aws = feed.find(c => c.tool === 'aws')!
    expect(aws.args.slice(aws.args.indexOf('--cache-control'), aws.args.indexOf('--cache-control') + 2)).toEqual(['--cache-control', 'no-cache'])
    expect(aws.args).toContain('--content-encoding')
    const r2 = feed.find(c => c.tool === 'rclone')!
    expect(r2.args).toContain('Cache-Control: no-cache')
    expect(r2.args).toContain('Content-Encoding: gzip')
  })
  it('--last uploads the manifest after every other file, on each store', () => {
    const u = uploads(run([catalog(), 'indicators', '--last', 'indicators.json']).calls)
    for (const s of ['r2', 's3']) {
      const mine = u.filter(c => store(c) === s)
      expect(mine.at(-1)!.files).toEqual(['indicators.json'])
      expect(mine.slice(0, -1).flatMap(c => c.files)).not.toContain('indicators.json')
    }
  })
  it('--include and --exclude choose the files (globs over the relative path, * crosses /)', () => {
    const u = uploads(run([catalog(), 'indicators', '--include', '*.parquet', '--exclude', 'values/*']).calls)
    expect(u.flatMap(c => c.files)).toEqual(['coverage.parquet', 'coverage.parquet'])
  })
  it('a single file keeps its name, or takes --as', () => {
    const d = catalog()
    const u = uploads(run([join(d, 'README.md'), 'indicators', '--as', 'README.md']).calls)
    expect(u.map(c => c.files)).toEqual([['indicators/README.md'], ['indicators/README.md']])
    const v = uploads(run([join(d, 'coverage.parquet'), 'indicators/']).calls)
    expect(v.map(c => c.tool === 'aws' ? c.args[3] : c.args[2])).toEqual(['r2:oceanmetrics-io-public-enam/indicators/coverage.parquet', 's3://oceanmetrics.io-public/indicators/coverage.parquet'])
    const w = uploads(run([join(d, 'coverage.parquet'), 'indicators', '--as', 'cov.parquet']).calls)
    expect(w.map(c => c.files)).toEqual([['indicators/cov.parquet'], ['indicators/cov.parquet']])
  })
  it('--only-r2 and OM_STORE=r2 leave S3 alone; --only-s3 leaves R2 alone; a bad OM_STORE stops', () => {
    for (const r of [run([catalog(), 'indicators', '--only-r2']), run([catalog(), 'indicators'], { OM_STORE: 'r2' })]) {
      expect(r.calls.some(c => c.tool === 'aws')).toBe(false)
      expect(uploads(r.calls).length).toBe(5)
    }
    expect(run([catalog(), 'indicators', '--only-s3']).calls.some(c => c.tool === 'rclone')).toBe(false)
    const bad = run([catalog(), 'indicators'], { OM_STORE: 'gcs' })
    expect(bad.code).toBe(2)
    expect(bad.err).toContain('OM_STORE must be both, r2 or s3')
  })
  it('--keep-history copies the objects that will change to <top>/_history/<date>/ on R2, before the upload', () => {
    const r = run([catalog(), 'indicators', '--keep-history', '--really'], { OM_FAKE_DIFFER: 'indicators.json,coverage.parquet' })
    const i = r.calls.findIndex(c => c.args[0] === 'check')
    expect(r.calls[i].args.slice(1, 3)[1]).toBe('r2:oceanmetrics-io-public-enam/indicators')
    const copy = r.calls[i + 1]
    expect(copy.args.slice(0, 3)).toEqual(['copy', 'r2:oceanmetrics-io-public-enam/indicators', 'r2:oceanmetrics-io-public-enam/indicators/_history/2026-10-23'])
    expect(copy.list).toEqual(['indicators.json', 'coverage.parquet'])
    expect(copy.args).toContain('--ignore-existing')
    expect(copy.args).not.toContain('--dry-run')
    expect(r.calls.slice(0, i).length).toBe(0)
    expect(r.calls.filter(c => c.tool === 'aws' && c.args.join(' ').includes('_history'))).toEqual([])
  })
  it('a deeper prefix keeps its rest under the top prefix\'s _history/; nothing changed copies nothing', () => {
    const r = run([catalog(), 'atlas/aquamaps_eov', '--keep-history'], { OM_FAKE_DIFFER: 'indicators.json' })
    const copy = r.calls.find(c => c.args[0] === 'copy' && c.list)!
    expect(copy.args[2]).toBe('r2:oceanmetrics-io-public-enam/atlas/_history/2026-10-23/aquamaps_eov')
    expect(copy.args).toContain('--dry-run')
    const none = run([catalog(), 'indicators', '--keep-history'])
    expect(none.calls.filter(c => c.list)).toEqual([])
    expect(none.out).toContain('history: nothing overwritten')
  })
  it('a missing rclone wrapper stops with an error naming it', () => {
    const r = run([catalog(), 'indicators'], { OM_RCLONE: '/nonexistent/rclone-r2.sh' })
    expect(r.code).toBe(2)
    expect(r.err).toContain('/nonexistent/rclone-r2.sh is missing')
    expect(r.calls).toEqual([])
  })
  it('refuses an empty prefix, .. and _history/ as a prefix', () => {
    for (const p of ['', 'indicators/../backups', 'indicators/_history/x']) {
      const r = run([catalog(), p])
      expect(r.code).toBe(2)
      expect(r.calls).toEqual([])
    }
  })
  it('the bucket root: refused for any folder or key but the exact keys index.html and README.md', () => {
    const d = catalog()
    for (const args of [[d, '/'], [join(d, 'README.md'), '/', '--as', 'readme.md'], [join(d, 'indicators.json'), '/', '--as', 'indicators.json'],
      [join(d, 'README.md'), '/', '--as', 'gazetteer/index.html'], [join(d, 'README.md'), '/', '--as', 'index.html.bak'], [join(d, 'README.md'), '/', '--as', 'xindex.html']]) {
      const r = run(args)
      expect(r.code, args.join(' ')).toBe(2)
      expect(r.err).toContain('the bucket root takes only the keys: index.html README.md')
      expect(r.calls).toEqual([])
    }
    // a folder holding index.html and anything else is refused too, even with --include of a wider glob
    writeFileSync(join(d, 'index.html'), '<html/>')
    expect(run([d, '/', '--include', '*index.html']).code).toBe(0)   // matches index.html only: the other files have other names
    expect(run([join(d, 'README.md'), '/']).code).toBe(0)
    expect(run([d, '/', '--include', '*.html', '--include', '*.json']).code).toBe(2)
    expect(run([d, '/']).code).toBe(2)
    // no history folder at the root, and a prefix that merely looks like it is still a prefix
    const h = run([join(d, 'index.html'), '/', '--keep-history'])
    expect(h.code).toBe(2)
    expect(h.err).toContain('the bucket root has no history folder')
  })
  it('the bucket root takes index.html on both stores, in the bucket and not in a folder of it', () => {
    const d = catalog()
    writeFileSync(join(d, 'index.html'), '<html>root</html>')
    const r = run([join(d, 'index.html'), '/', '--cache-control', 'no-cache'])
    expect(r.code).toBe(0)
    const u = uploads(r.calls)
    expect(u.map(store)).toEqual(['r2', 's3'])
    expect(u.map(c => c.files)).toEqual([['index.html'], ['index.html']])
    expect(u.map(typeOf)).toEqual(['text/html; charset=utf-8', 'text/html; charset=utf-8'])
    // one file: a single-object copy of the key, never a listing of the whole bucket
    expect(u[0].args.slice(0, 3)).toEqual(['copyto', join(d, 'index.html'), 'r2:oceanmetrics-io-public-enam/index.html'])
    // S3: `s3 cp` of the one key, never `s3 sync` against the bucket root (it would list every object)
    expect(u[1].args.slice(0, 2)).toEqual(['s3', 'cp'])
    expect(u[1].args[3]).toBe('s3://oceanmetrics.io-public/index.html')
    expect(r.calls.some(c => c.tool === 'aws' && c.args[1] === 'sync')).toBe(false)
    expect(u[1].args).toEqual(expect.arrayContaining(['--cache-control', 'no-cache', '--content-type', 'text/html; charset=utf-8']))
    expect(r.out).toContain('r2:oceanmetrics-io-public-enam/index.html')
    expect(r.out).toContain('s3://oceanmetrics.io-public/index.html')
    expect(r.out).not.toMatch(/(enam|public)\/\//)
    for (const c of u) expect(c.args.some(a => a.startsWith('--delete'))).toBe(false)
    // and a folder of pages: the include picks the root page alone, copied without a listing of the whole bucket
    mkdirSync(join(d, 'gazetteer'), { recursive: true })
    writeFileSync(join(d, 'gazetteer/index.html'), '<html>g</html>')
    const f = run([d, '/', '--include', 'index.html', '--cache-control', 'no-cache'])
    expect(f.code).toBe(0)
    const fu = uploads(f.calls)
    expect(fu.flatMap(c => c.files)).toEqual(['index.html', 'index.html'])
    expect(fu[0].args[0]).toBe('copy')
    expect(fu[0].args[1]).toMatch(/\/g\d+$/)
    expect(fu[0].args[2]).toBe('r2:oceanmetrics-io-public-enam')
    expect(fu[0].args).toContain('--no-traverse')
    expect(fu[1].args.slice(0, 2)).toEqual(['s3', 'cp'])
    expect(f.out).not.toContain('//  ')
    expect(f.calls.some(c => c.tool === 'aws' && c.args[1] === 'sync')).toBe(false)
  })
})

// ---- one file: a single-object copy, never a sync of the prefix it lands in ----
describe('om-publish.sh: a single file is one single-object copy per store', () => {
  const file = (name = 'boot.json', body = '{"v":11}\n') => { const d = mkdtempSync(join(tmpdir(), 'om-publish-src-')); writeFileSync(join(d, name), body); return join(d, name) }

  it('regression 2026-11-13: a file into marine-atlas/ is `rclone copyto` and `aws s3 cp` of its key; nothing lists marine-atlas/', () => {
    const f = file()
    const r = run([f, 'marine-atlas'])
    expect(r.code).toBe(0)
    expect(r.calls.map(c => [c.tool, ...c.args.slice(0, c.tool === 'aws' ? 2 : 1)])).toEqual([['rclone', 'copyto'], ['aws', 's3', 'cp']])
    const [r2, s3] = r.calls
    expect(r2.args.slice(0, 3)).toEqual(['copyto', f, 'r2:oceanmetrics-io-public-enam/marine-atlas/boot.json'])
    expect(r2.args).toEqual(expect.arrayContaining(['--checksum', '--dry-run', '--header-upload', 'Content-Type: application/json']))
    expect(s3.args.slice(0, 4)).toEqual(['s3', 'cp', f, 's3://oceanmetrics.io-public/marine-atlas/boot.json'])
    expect(s3.args).toEqual(expect.arrayContaining(['--dryrun', '--content-type', 'application/json']))
    // no prefix sync: no `rclone copy`, `rclone check` or `aws s3 sync`, and no argument that is the bare prefix
    for (const c of r.calls) {
      expect(c.args).not.toContain('r2:oceanmetrics-io-public-enam/marine-atlas')
      expect(c.args).not.toContain('s3://oceanmetrics.io-public/marine-atlas')
      expect(c.args.some(a => a.startsWith('--delete'))).toBe(false)
    }
    expect(r.out).toContain('om-publish: 1 files from')
    expect(r.out).toContain('1 file -> r2:oceanmetrics-io-public-enam/marine-atlas/boot.json  (dry run)')
    expect(r.out).toContain('1 file -> s3://oceanmetrics.io-public/marine-atlas/boot.json  (dry run)')
  })
  it('--really drops the dry-run flags; --as, a deeper prefix, the type of the published name, the headers, --size-only', () => {
    const f = file('page.txt', '<html/>')
    const r = run([f, 'marine-atlas/v11/app/', '--as', 'index.html', '--really', '--cache-control', 'no-cache', '--content-encoding', 'gzip', '--size-only'])
    expect(r.code).toBe(0)
    const [r2, s3] = uploads(r.calls)
    expect(r.calls.length).toBe(2)
    expect(r2.args[2]).toBe('r2:oceanmetrics-io-public-enam/marine-atlas/v11/app/index.html')
    expect(s3.args[3]).toBe('s3://oceanmetrics.io-public/marine-atlas/v11/app/index.html')
    expect([typeOf(r2), typeOf(s3)]).toEqual(['text/html; charset=utf-8', 'text/html; charset=utf-8'])
    expect(r2.args).toEqual(expect.arrayContaining(['--size-only', 'Cache-Control: no-cache', 'Content-Encoding: gzip']))
    expect(r2.args).not.toContain('--checksum')
    expect(s3.args).toEqual(expect.arrayContaining(['--cache-control', 'no-cache', '--content-encoding', 'gzip']))
    for (const c of [r2, s3]) expect(c.args.some(a => a === '--dry-run' || a === '--dryrun')).toBe(false)
    expect(bytes(r2).toString()).toBe('<html/>')
    expect(r.out).not.toContain('dry run')
  })
  it('--type and a name without an extension: the override, or the tool\'s guess', () => {
    const typed = uploads(run([file('feed.xml', '<feed/>'), 'indicators/feeds', '--type', 'xml=application/atom+xml; charset=utf-8', '--only-r2']).calls)
    expect(typed.map(typeOf)).toEqual(['application/atom+xml; charset=utf-8'])
    const bare = run([file('credits', 'x'), 'gazetteer', '--only-r2'])
    expect(uploads(bare.calls).map(typeOf)).toEqual([undefined])
    expect(bare.out).toContain('r2  (guessed)  1 file -> r2:oceanmetrics-io-public-enam/gazetteer/credits')
  })
  it('--only-r2 sends one copyto and nothing to aws; --only-s3 one s3 cp and nothing to rclone', () => {
    const a = run([file(), 'marine-atlas', '--only-r2', '--really'])
    expect(a.calls.map(c => c.tool + ' ' + c.args[0])).toEqual(['rclone copyto'])
    const b = run([file(), 'marine-atlas', '--only-s3', '--really'])
    expect(b.calls.map(c => c.tool + ' ' + c.args.slice(0, 2).join(' '))).toEqual(['aws s3 cp'])
  })
  it('--keep-history asks about that key alone (--files-from-raw --no-traverse), copies it to _history/, then sends it', () => {
    const r = run([file('versions.json', '[]'), 'gazetteer', '--keep-history', '--really'], { OM_FAKE_DIFFER: 'versions.json' })
    expect(r.code).toBe(0)
    expect(r.calls.map(c => c.tool + ' ' + c.args[0])).toEqual(['rclone check', 'rclone copy', 'rclone copyto', 'aws s3'])
    const [check, hist, up] = r.calls
    expect(check.args[2]).toBe('r2:oceanmetrics-io-public-enam/gazetteer')
    expect(check.args).toEqual(expect.arrayContaining(['--one-way', '--no-traverse', '--files-from-raw']))
    expect(check.list).toEqual(['versions.json'])
    expect(hist.args.slice(0, 3)).toEqual(['copy', 'r2:oceanmetrics-io-public-enam/gazetteer', 'r2:oceanmetrics-io-public-enam/gazetteer/_history/2026-10-23'])
    expect(hist.list).toEqual(['versions.json'])
    expect(hist.args).toEqual(expect.arrayContaining(['--no-traverse', '--ignore-existing']))
    expect(up.args[2]).toBe('r2:oceanmetrics-io-public-enam/gazetteer/versions.json')
    // nothing changed: the check, no history copy
    const same = run([file('versions.json', '[]'), 'gazetteer', '--keep-history'])
    expect(same.calls.map(c => c.args[0])).toEqual(['check', 'copyto', 's3'])
    expect(same.out).toContain('history: nothing overwritten')
  })
  it('a folder that holds one file is still a folder: synced as before', () => {
    const d = mkdtempSync(join(tmpdir(), 'om-publish-src-'))
    writeFileSync(join(d, 'boot.json'), '{}')
    const u = uploads(run([d, 'marine-atlas/v11']).calls)
    expect(u.map(c => c.args.slice(0, c.tool === 'aws' ? 2 : 1).join(' '))).toEqual(['copy', 's3 sync'])
    expect(u.map(c => c.files)).toEqual([['boot.json'], ['boot.json']])
  })
})

// ---- get and ls: the authoritative reads, straight from the store ----
const R2B = 'r2/oceanmetrics-io-public-enam'
const S3B = 's3/oceanmetrics.io-public'
/** a fake store: the same small tree on R2 and S3 (their latest.json differ), fixed modified times */
function stores() {
  const d = mkdtempSync(join(tmpdir(), 'om-publish-remote-'))
  const put = (b: string, k: string, body: string | Buffer, iso: string) => {
    mkdirSync(join(d, b, k, '..'), { recursive: true })
    writeFileSync(join(d, b, k), body)
    utimesSync(join(d, b, k), new Date(iso), new Date(iso))
  }
  for (const [b, v] of [[R2B, 'v20261101'], [S3B, 'v20261012']]) {
    put(b, 'obis-h3/latest.json', `{"version":"${v}"}\n`, '2026-11-03T20:51:34Z')
    put(b, 'obis-h3/collection.json', '{"type":"Collection"}\n', '2026-11-03T20:54:16Z')
    put(b, 'obis-h3/v20261101/files.parquet', 'PAR1', '2026-11-02T01:02:03Z')
    put(b, 'obis-h3/v20261101/res=3/p=81.parquet', 'PAR1PAR1', '2026-11-02T04:05:06Z')
    put(b, 'obis-h3/_history/2026-11-01/latest.json', '{"version":"v20261012"}\n', '2026-11-01T00:00:00Z')
    put(b, 'atlas/aquamaps_native/registry_index.json', gzipSync('{"a":1}'), '2026-10-23T00:00:00Z')
    put(b, 'index.html', '<html/>', '2026-10-23T09:37:10Z')
  }
  return d
}
const rcloneCalls = (r: ReturnType<typeof run>) => r.calls.filter(c => c.tool === 'rclone').map(c => c.args[0] + (c.args.includes('--stat') ? ' --stat' : ''))

describe('om-publish.sh get: one object straight from the store', () => {
  it('to stdout (the default and `-`): the stored bytes and nothing else, read from R2 with one stat and one copyto', () => {
    const remote = stores()
    for (const args of [['get', 'obis-h3/latest.json'], ['get', 'obis-h3/latest.json', '-'], ['get', '/obis-h3/latest.json']]) {
      const r = run(args, { OM_FAKE_REMOTE: remote })
      expect(r.code, args.join(' ')).toBe(0)
      expect(r.out).toBe('{"version":"v20261101"}\n')
      expect(rcloneCalls(r)).toEqual(['lsjson --stat', 'copyto'])
      expect(r.calls[0].args).toEqual(['lsjson', '--stat', 'r2:oceanmetrics-io-public-enam/obis-h3/latest.json'])
      expect(r.calls[1].args[1]).toBe('r2:oceanmetrics-io-public-enam/obis-h3/latest.json')
      expect(r.calls.some(c => c.tool === 'aws')).toBe(false)
    }
  })
  it('to a file, and into a folder under the key\'s own name; stdout stays empty', () => {
    const remote = stores()
    const out = mkdtempSync(join(tmpdir(), 'om-publish-out-'))
    const a = run(['get', 'obis-h3/latest.json', join(out, 'last.json')], { OM_FAKE_REMOTE: remote })
    expect(a.code).toBe(0)
    expect(a.out).toBe('')
    expect(readFileSync(join(out, 'last.json'), 'utf8')).toBe('{"version":"v20261101"}\n')
    expect(a.err).toContain(`-> ${join(out, 'last.json')}`)
    const b = run(['get', 'obis-h3/v20261101/res=3/p=81.parquet', out], { OM_FAKE_REMOTE: remote })
    expect(b.code).toBe(0)
    expect(readFileSync(join(out, 'p=81.parquet'), 'utf8')).toBe('PAR1PAR1')
  })
  it('a gzip-at-rest object comes back as stored; a _history/ key and a root key are readable', () => {
    const remote = stores()
    const out = mkdtempSync(join(tmpdir(), 'om-publish-out-'))
    expect(run(['get', 'atlas/aquamaps_native/registry_index.json', join(out, 'r.json')], { OM_FAKE_REMOTE: remote }).code).toBe(0)
    expect(gunzipSync(readFileSync(join(out, 'r.json'))).toString()).toBe('{"a":1}')
    expect(run(['get', 'obis-h3/_history/2026-11-01/latest.json'], { OM_FAKE_REMOTE: remote }).out).toBe('{"version":"v20261012"}\n')
    expect(run(['get', 'index.html'], { OM_FAKE_REMOTE: remote }).out).toBe('<html/>')
  })
  it('no such object, or a prefix: exit 4, nothing on stdout, nothing copied (rclone itself would exit 0 with nothing)', () => {
    const remote = stores()
    const out = mkdtempSync(join(tmpdir(), 'om-publish-out-'))
    for (const key of ['obis-h3/no-such.json', 'obis-h3', 'obis-h3/v20261101', 'nope/deep/x.json']) {
      const r = run(['get', key, join(out, 'x')], { OM_FAKE_REMOTE: remote })
      expect(r.code, key).toBe(4)
      expect(r.out).toBe('')
      expect(r.err).toContain(`no object ${key} in r2:oceanmetrics-io-public-enam`)
      expect(rcloneCalls(r)).toEqual(['lsjson --stat'])
      expect(existsSync(join(out, 'x'))).toBe(false)
    }
    expect(run(['get', 'obis-h3/no-such.json'], { OM_FAKE_REMOTE: remote }).out).toBe('')
  })
  it('the store: R2 for OM_STORE unset, both or r2; S3 only for OM_STORE=s3 or --only-s3', () => {
    const remote = stores()
    for (const env of [{ OM_STORE: '' }, { OM_STORE: 'both' }, { OM_STORE: 'r2' }])
      expect(run(['get', 'obis-h3/latest.json'], { OM_FAKE_REMOTE: remote, ...env }).out).toBe('{"version":"v20261101"}\n')
    expect(run(['get', 'obis-h3/latest.json', '--only-r2'], { OM_FAKE_REMOTE: remote, OM_STORE: 's3' }).out).toBe('{"version":"v20261101"}\n')
    for (const r of [run(['get', 'obis-h3/latest.json'], { OM_FAKE_REMOTE: remote, OM_STORE: 's3' }), run(['get', '--only-s3', 'obis-h3/latest.json'], { OM_FAKE_REMOTE: remote })]) {
      expect(r.out).toBe('{"version":"v20261012"}\n')
      expect(r.calls[0].args[2]).toBe('s3:oceanmetrics.io-public/obis-h3/latest.json')
      expect(r.calls.some(c => c.tool === 'aws')).toBe(false)   // through the wrapper's s3: remote
    }
  })
  it('a failing tool is exit 1 with nothing on stdout, whatever the tool\'s own code', () => {
    const remote = stores()
    for (const fail of ['lsjson', 'copyto']) {
      const r = run(['get', 'obis-h3/latest.json'], { OM_FAKE_REMOTE: remote, OM_FAKE_FAIL: fail })
      expect(r.code, fail).toBe(1)
      expect(r.out).toBe('')
      expect(r.err).toContain('could not read r2:oceanmetrics-io-public-enam/obis-h3/latest.json')
    }
  })
  it('usage: a key is needed, without empty, . or .. segments; the upload options are refused; a missing wrapper is named', () => {
    const remote = stores()
    for (const args of [['get'], ['get', ''], ['get', 'a/../b'], ['get', 'a//b'], ['get', 'obis-h3/'], ['get', 'a', 'b', 'c'],
      ['get', 'obis-h3/latest.json', '--really'], ['get', 'obis-h3/latest.json', '--keep-history'], ['get', 'obis-h3/latest.json', '--as', 'x'],
      ['get', 'obis-h3/latest.json', '--recursive'], ['get', 'obis-h3/latest.json', '--delete']]) {
      const r = run(args, { OM_FAKE_REMOTE: remote })
      expect(r.code, args.join(' ')).toBe(2)
      expect(r.out).toBe('')
      expect(r.calls).toEqual([])
    }
    const w = run(['get', 'obis-h3/latest.json'], { OM_RCLONE: '/nonexistent/rclone-r2.sh', OM_STORE: 's3' })
    expect(w.code).toBe(2)
    expect(w.err).toContain('/nonexistent/rclone-r2.sh is missing')
  })
})

describe('om-publish.sh ls: keys, sizes and modified times straight from the store', () => {
  const lines = (r: ReturnType<typeof run>) => r.out.split('\n').filter(Boolean)
  it('one prefix: "<key>\\t<size>\\t<modified UTC>" per object, whole keys, sorted; a folder is "<key>/\\t\\t"', () => {
    const r = run(['ls', 'obis-h3'], { OM_FAKE_REMOTE: stores() })
    expect(r.code).toBe(0)
    expect(lines(r)).toEqual([
      'obis-h3/_history/\t\t',
      'obis-h3/collection.json\t22\t2026-11-03T20:54:16Z',
      'obis-h3/latest.json\t24\t2026-11-03T20:51:34Z',
      'obis-h3/v20261101/\t\t',
    ])
    expect(r.calls).toHaveLength(1)
    const c = r.calls[0]
    // the listing's own times in UTC (no HEAD per object), and the prefix as a folder (a trailing slash)
    expect(c.args).toEqual(['lsf', '--format', 'pst', '--separator', '\t', '--time-format', 'RFC3339', '--use-server-modtime', 'r2:oceanmetrics-io-public-enam/obis-h3/'])
    expect(c.tz).toBe('UTC')
    expect(run(['ls', '/obis-h3/'], { OM_FAKE_REMOTE: stores() }).out).toBe(r.out)
  })
  it('--recursive: every object below at any depth, no folder lines, sorted by key', () => {
    const r = run(['ls', '--recursive', 'obis-h3'], { OM_FAKE_REMOTE: stores() })
    expect(r.code).toBe(0)
    expect(lines(r)).toEqual([
      'obis-h3/_history/2026-11-01/latest.json\t24\t2026-11-01T00:00:00Z',
      'obis-h3/collection.json\t22\t2026-11-03T20:54:16Z',
      'obis-h3/latest.json\t24\t2026-11-03T20:51:34Z',
      'obis-h3/v20261101/files.parquet\t4\t2026-11-02T01:02:03Z',
      'obis-h3/v20261101/res=3/p=81.parquet\t8\t2026-11-02T04:05:06Z',
    ])
    expect(r.calls[0].args).toEqual(expect.arrayContaining(['-R', '--files-only', '--use-server-modtime', 'r2:oceanmetrics-io-public-enam/obis-h3/']))
    const deep = run(['ls', 'obis-h3/v20261101', '-r'], { OM_FAKE_REMOTE: stores() })
    expect(lines(deep).map(l => l.split('\t')[0])).toEqual(['obis-h3/v20261101/files.parquet', 'obis-h3/v20261101/res=3/p=81.parquet'])
    expect(r.calls.some(c => c.tool === 'aws')).toBe(false)
  })
  it('the bucket root: `ls /` lists it; `ls --recursive /` is refused before any call', () => {
    const r = run(['ls', '/'], { OM_FAKE_REMOTE: stores() })
    expect(lines(r)).toEqual(['atlas/\t\t', 'index.html\t7\t2026-10-23T09:37:10Z', 'obis-h3/\t\t'])
    expect(r.calls[0].args.at(-1)).toBe('r2:oceanmetrics-io-public-enam/')
    const no = run(['ls', '--recursive', '/'], { OM_FAKE_REMOTE: stores() })
    expect(no.code).toBe(2)
    expect(no.err).toContain('the whole bucket is not listed')
    expect(no.calls).toEqual([])
  })
  it('nothing under the prefix: no line, exit 0; the key of one object lists that object', () => {
    const none = run(['ls', 'obis-h3/v99999999'], { OM_FAKE_REMOTE: stores() })
    expect(none.code).toBe(0)
    expect(none.out).toBe('')
    for (const extra of [[], ['--recursive']]) {
      const one = run(['ls', ...extra, 'obis-h3/v20261101/files.parquet'], { OM_FAKE_REMOTE: stores() })
      expect(one.code).toBe(0)
      expect(lines(one)).toEqual(['obis-h3/v20261101/files.parquet\t4\t2026-11-02T01:02:03Z'])
    }
    expect(lines(run(['ls', 'index.html'], { OM_FAKE_REMOTE: stores() }))).toEqual(['index.html\t7\t2026-10-23T09:37:10Z'])
  })
  it('the store: R2 unless OM_STORE=s3 or --only-s3; a failing tool is exit 1; usage errors are exit 2 with no call', () => {
    const s3 = run(['ls', 'obis-h3', '--only-s3'], { OM_FAKE_REMOTE: stores() })
    expect(s3.calls[0].args.at(-1)).toBe('s3:oceanmetrics.io-public/obis-h3/')
    expect(s3.calls.some(c => c.tool === 'aws')).toBe(false)
    expect(run(['ls', 'obis-h3'], { OM_FAKE_REMOTE: stores(), OM_STORE: 'both' }).calls[0].args.at(-1)).toBe('r2:oceanmetrics-io-public-enam/obis-h3/')
    const fail = run(['ls', 'obis-h3'], { OM_FAKE_REMOTE: stores(), OM_FAKE_FAIL: 'lsf' })
    expect(fail.code).toBe(1)
    expect(fail.out).toBe('')
    for (const args of [['ls'], ['ls', 'a', 'b'], ['ls', 'a/../b'], ['ls', 'a//b'], ['ls', 'obis-h3', '--really'], ['ls', 'obis-h3', '--delete'], ['ls', 'obis-h3', '--include', '*.json']]) {
      const r = run(args, { OM_FAKE_REMOTE: stores() })
      expect(r.code, args.join(' ')).toBe(2)
      expect(r.calls).toEqual([])
    }
    // --recursive belongs to ls alone
    expect(run([catalog(), 'indicators', '--recursive']).code).toBe(2)
  })
  it('there is no rm: om-publish never deletes', () => {
    const r = run(['rm', 'obis-h3/latest.json'], { OM_FAKE_REMOTE: stores() })
    expect(r.code).toBe(2)                       // `rm` is no verb: a local path that does not exist
    expect(r.calls).toEqual([])
    // no call of either tool that removes or moves an object
    expect(readFileSync(SCRIPT, 'utf8')).not.toMatch(/(RCLONE"|args=\()\s*(delete|deletefile|purge|rmdirs?|sync|move|moveto)\b|\bs3 (rm|mv)\b|s3api delete/)
  })
})

// ---- R2 alone: no AWS anywhere ----
describe('om-publish.sh: OM_STORE=r2 never touches AWS (no `aws`, no s3: remote), in any mode', () => {
  beforeAll(() => { execFileSync('npm', ['run', 'build', '-w', 'packages/status', '-w', 'packages/catalog'], { cwd: ROOT, stdio: 'pipe' }) }, 180_000)
  /** the fake stores with a release to re-publish and JSON to rewrite on R2 */
  function r2Remote() {
    const d = stores()
    writeFileSync(join(d, R2B, 'obis-h3/collection.json'), `{"links":[{"href":"${S3}/obis-h3/latest.json"}]}\n`)
    writeFileSync(join(d, R2B, 'obis-h3/collection.json.meta.json'), JSON.stringify({ 'content-type': 'application/json' }))
    return d
  }
  function release() {
    const d = mkdtempSync(join(tmpdir(), 'om-publish-src-'))
    mkdirSync(join(d, 'species'), { recursive: true })
    writeFileSync(join(d, 'species/p=1.parquet'), 'PAR1')
    writeFileSync(join(d, 'release.json'), '{}')
    return d
  }
  // every `aws` call fails (a host without AWS credentials), so a run that needed one could not exit 0
  const NO_AWS = { OM_STORE: 'r2', OM_FAKE_AWS_FAIL: '1', AWS_ACCESS_KEY_ID: '', AWS_SECRET_ACCESS_KEY: '', AWS_PROFILE: '',
    AWS_SHARED_CREDENTIALS_FILE: '/dev/null', AWS_CONFIG_FILE: '/dev/null' }
  const modes: [string, () => [string[], Record<string, string>?]][] = [
    ['a folder, dry run', () => [[catalog(), 'indicators']]],
    ['a folder, --really, history, two files differ', () => [[catalog(), 'indicators', '--really', '--keep-history'], { OM_FAKE_DIFFER: 'indicators.json,coverage.parquet' }]],
    ['a release with immutable keys (the guard looks)', () => [[release(), 'obis-h3/v20261201', '--really']]],
    ['an immutable rewrite allowed', () => [[release(), 'obis-h3/v20261201', '--really', '--allow-immutable-rewrite'], { OM_FAKE_DIFFER: 'species/p=1.parquet' }]],
    ['one file, dry run', () => [[join(catalog(), 'README.md'), 'indicators']]],
    ['one file, --really, history', () => [[join(catalog(), 'indicators.json'), 'indicators', '--really', '--keep-history'], { OM_FAKE_DIFFER: 'indicators.json' }]],
    ['one immutable file', () => [[join(release(), 'species/p=1.parquet'), 'obis-h3/v20261201/species', '--really']]],
    ['the bucket root page', () => [[(() => { const d = catalog(); writeFileSync(join(d, 'index.html'), '<html/>'); return join(d, 'index.html') })(), '/', '--really']]],
    ['get to stdout', () => [['get', 'obis-h3/latest.json']]],
    ['ls', () => [['ls', 'obis-h3']]],
    ['ls --recursive', () => [['ls', '--recursive', 'obis-h3']]],
    ['rewrite, dry run', () => [['rewrite', '--from', 's3', '--to', 'storage', 'obis-h3']]],
    ['rewrite, --really', () => [['rewrite', '--from', 's3', '--to', 'storage', '--really', 'obis-h3'], { OM_FAKE_DIFFER: 'x' }]],
  ]
  for (const [name, f] of modes) {
    it(name, () => {
      const [args, env] = f()
      const r = run(args, { OM_FAKE_REMOTE: r2Remote(), ...NO_AWS, ...env })
      expect(r.code, r.err).toBe(0)
      expect(r.calls.length).toBeGreaterThan(0)
      expect(r.calls.filter(c => c.tool === 'aws')).toEqual([])
      for (const c of r.calls) expect(c.args.filter(a => /^s3:|s3:\/\//.test(a)), c.args.join(' ')).toEqual([])
      expect(r.out + r.err).not.toContain('s3://')
    })
  }
  it('--only-r2 is the same promise as OM_STORE=r2', () => {
    const r = run([catalog(), 'indicators', '--really', '--keep-history', '--only-r2'], { ...NO_AWS, OM_STORE: 'both' })
    expect(r.code).toBe(0)
    expect(r.calls.filter(c => c.tool === 'aws' || c.args.some(a => /^s3:/.test(a)))).toEqual([])
  })
  it('the counter-proof: with both stores that same host fails at the first aws call (exit 97, not 0)', () => {
    const r = run([catalog(), 'indicators', '--really'], { ...NO_AWS, OM_STORE: 'both' })
    expect(r.code).toBe(97)
    expect(r.calls.some(c => c.tool === 'aws')).toBe(true)
  })
})

// ---- the end of the S3 bucket ----
describe('om-publish.sh: OM_S3_RETIRED=1 refuses the stores s3 and both', () => {
  const RETIRED = { OM_S3_RETIRED: '1' }
  it('s3 and both stop with exit 2 and a message naming the way out, before any call, in every mode', () => {
    const remote = stores()
    const commands = [[catalog(), 'indicators'], [catalog(), 'indicators', '--really'], [join(catalog(), 'README.md'), 'indicators'],
      ['get', 'obis-h3/latest.json'], ['ls', 'obis-h3'], ['ls', '--recursive', 'obis-h3'], ['rewrite', '--from', 's3', '--to', 'storage', 'obis-h3']]
    for (const env of [{ OM_STORE: 's3' }, { OM_STORE: 'both' }]) {
      for (const args of commands) {
        const r = run(args, { OM_FAKE_REMOTE: remote, ...RETIRED, ...env })
        const what = `${JSON.stringify(env)} ${args.slice(-2).join(' ')}`
        expect(r.code, what).toBe(2)
        expect(r.err, what).toContain('the S3 bucket oceanmetrics.io-public is retired (OM_S3_RETIRED=1)')
        expect(r.err, what).toContain('set OM_STORE=r2 or pass --only-r2')
        expect(r.out).toBe('')
        expect(r.calls, what).toEqual([])
      }
    }
    const only = run([catalog(), 'indicators', '--only-s3'], { ...RETIRED, OM_STORE: 'r2' })
    expect(only.code).toBe(2)
    expect(only.err).toContain("the store is 's3'")
    expect(only.calls).toEqual([])
  })
  it('OM_STORE=r2 and --only-r2 run as ever, and nothing reaches S3', () => {
    const remote = stores()
    for (const [args, env] of [[[catalog(), 'indicators', '--really'], { OM_STORE: 'r2' }], [[catalog(), 'indicators', '--really', '--only-r2'], { OM_STORE: 'both' }],
      [['get', 'obis-h3/latest.json'], { OM_STORE: 'r2' }], [['ls', 'obis-h3', '--only-r2'], { OM_STORE: '' }],
      [[catalog(), 'indicators', '--really'], { OM_STORE: '' }]] as [string[], Record<string, string>][]) {   // the unset default is r2
      const r = run(args, { OM_FAKE_REMOTE: remote, ...RETIRED, ...env })
      expect(r.code, args.join(' ')).toBe(0)
      expect(r.calls.length).toBeGreaterThan(0)
      expect(r.calls.filter(c => c.tool === 'aws' || c.args.some(a => /^s3:/.test(a)))).toEqual([])
    }
  })
  it('only the value 1 retires: unset, empty and 0 leave both stores', () => {
    for (const v of ['', '0']) {
      const r = run([catalog(), 'indicators'], { OM_S3_RETIRED: v })
      expect(r.code, v).toBe(0)
      expect(uploads(r.calls).filter(c => store(c) === 's3').length).toBe(5)
    }
  })
})

describe('om-publish.sh rewrite', () => {
  beforeAll(() => { execFileSync('npm', ['run', 'build', '-w', 'packages/status', '-w', 'packages/catalog'], { cwd: ROOT, stdio: 'pipe' }) }, 180_000)

  /** a fake bucket: two JSON files with path-style hrefs (one gzip-encoded), one with none, one parquet */
  function bucket() {
    const d = mkdtempSync(join(tmpdir(), 'om-publish-remote-'))
    const b = join(d, 's3/oceanmetrics.io-public')
    mkdirSync(join(b, 'obis-h3/v20261012'), { recursive: true })
    mkdirSync(join(b, 'atlas/aquamaps_native'), { recursive: true })
    writeFileSync(join(b, 'obis-h3/collection.json'), `{"links":[{"href":"${S3}/obis-h3/latest.json"},{"href":"${S3}/obis-h3/v20261012/"}]}\n`)
    writeFileSync(join(b, 'obis-h3/collection.json.meta.json'), JSON.stringify({ 'content-type': 'application/json', 'cache-control': 'max-age=300' }))
    writeFileSync(join(b, 'obis-h3/v20261012/item.json'), '{"href":"https://erddap.oceanmetrics.io/erddap/griddap/x"}\n')
    writeFileSync(join(b, 'obis-h3/v20261012/cells.parquet'), 'PAR1')
    writeFileSync(join(b, 'atlas/aquamaps_native/registry_index.json'), gzipSync(`{"cog":"${S3}/marine-atlas/cog/a.tif"}`))
    writeFileSync(join(b, 'atlas/aquamaps_native/registry_index.json.meta.json'), JSON.stringify({ 'content-type': 'application/json', 'content-encoding': 'gzip' }))
    return d
  }

  it('counts per file and in total, reads S3, unzips a gzip-encoded JSON, and writes nothing', () => {
    const r = run(['rewrite', '--from', 'S3_PATH_STYLE', '--to', 'STORAGE_HOST', 'obis-h3', 'atlas/aquamaps_native/registry_index.json'], { OM_FAKE_REMOTE: bucket() })
    expect(r.code).toBe(0)
    expect(r.out.split('\n').filter(l => l.includes('\t') || l.includes('urls in'))).toEqual([
      '1\tatlas/aquamaps_native/registry_index.json',
      '2\tobis-h3/collection.json',
      '0\tobis-h3/v20261012/item.json',
      '3 urls in 2 of 3 files (dry run)',
    ])
    expect(r.calls.find(c => c.args[0] === 'lsf')!.args).toContain('s3:oceanmetrics.io-public/obis-h3')
    expect(uploads(r.calls)).toEqual([])
    expect(r.calls.some(c => c.tool === 'aws')).toBe(false)
  })
  it('--depth limits a prefix listing', () => {
    const r = run(['rewrite', '--from', 's3', '--to', 'storage', '--depth', '1', 'obis-h3'], { OM_FAKE_REMOTE: bucket() })
    expect(r.out).toContain('1 JSON objects')
  })
  it('--really uploads only the changed files, with their own headers, gzip again, history kept', () => {
    const r = run(['rewrite', '--from', 's3', '--to', 'storage', '--really', 'obis-h3', 'atlas/aquamaps_native/registry_index.json'], { OM_FAKE_REMOTE: bucket(), OM_FAKE_DIFFER: 'x' })
    expect(r.code).toBe(0)
    const u = uploads(r.calls)
    expect(u.map(c => [store(c), c.files])).toEqual([
      ['r2', ['aquamaps_native/registry_index.json']], ['s3', ['aquamaps_native/registry_index.json']],
      ['r2', ['collection.json']], ['s3', ['collection.json']],
    ])
    const coll = u.find(c => c.tool === 'aws' && c.files?.includes('collection.json'))!
    expect(coll.args).toContain('s3://oceanmetrics.io-public/obis-h3')
    expect(coll.args.slice(coll.args.indexOf('--cache-control'), coll.args.indexOf('--cache-control') + 2)).toEqual(['--cache-control', 'max-age=300'])
    const reg = u.find(c => c.tool === 'rclone' && c.files?.includes('aquamaps_native/registry_index.json'))!
    expect(reg.args).toContain('Content-Encoding: gzip')
    expect(gunzipSync(bytes(reg)).toString()).toBe('{"cog":"https://storage.oceanmetrics.io/marine-atlas/cog/a.tif"}')
    expect(bytes(coll).toString()).toBe('{"links":[{"href":"https://storage.oceanmetrics.io/obis-h3/latest.json"},{"href":"https://storage.oceanmetrics.io/obis-h3/v20261012/"}]}\n')
    expect(r.calls.filter(c => c.args[0] === 'check').length).toBe(2)
  })
  it('regression 2026-10-23: the headers are read recursively, files only (a nested key is not listed as its folder)', () => {
    // the first live --really read `lsjson -M --files-from-raw` without -R: rclone answered with the top folders
    // (`atlas`, `indicators`, IsDir true) and the upload stopped at `cp .../src/atlas` (nothing uploaded)
    const r = run(['rewrite', '--from', 's3', '--to', 'storage', '--really', 'obis-h3', 'atlas/aquamaps_native/registry_index.json'], { OM_FAKE_REMOTE: bucket(), OM_FAKE_DIFFER: 'x' })
    expect(r.code).toBe(0)
    const ls = r.calls.find(c => c.args[0] === 'lsjson')!
    expect(ls.args).toEqual(expect.arrayContaining(['-M', '-R', '--files-only']))
  })
  it('needs --from, --to and a target', () => {
    expect(run(['rewrite', '--to', 'storage', 'obis-h3']).code).toBe(2)
    expect(run(['rewrite', '--from', 's3', '--to', 'storage']).code).toBe(2)
  })
})

// ---- the staged plan: what is staged, in which groups and order, with which headers, is pinned byte for byte ----
// scripts/om-publish/staging-plan.golden.json was recorded from the per-file implementation (one subprocess per file,
// 13,000 files a minute) before staging became one pass (awk for the types, perl for the symlinks). A change to the plan
// is a change to what reaches the bucket: regenerate it only on purpose (UPDATE_GOLDEN=1 npx vitest run scripts/om-publish.test.ts)
// regenerated on purpose 2026-12-03 for one scenario, "one file with --as": a single file is now `rclone copyto` and
// `aws s3 cp` of its key (the same bytes, key and headers; no staged folder, no listing). the other six are unchanged
const GOLDEN = join(ROOT, 'scripts/om-publish/staging-plan.golden.json')

/** a deterministic tree with the awkward names: upper-case and missing extensions, a dotted folder, spaces, .DS_Store */
function planTree() {
  const d = mkdtempSync(join(tmpdir(), 'om-publish-src-'))
  const names = [
    'collection.json', 'index.html', 'LICENSE', 'README.MD', '.hidden', '.DS_Store', 'x/.DS_Store', 'v1.2/data', 'v1.2/data.JSON',
    'a b/c d.json', 'a b/e.PARQUET', 'items/a.json', 'items/b.json', 'score_1.tif', 'score_1_3857.tif', 'score_2.Tiff', 'feeds/index.json',
    'feeds/a.xml', 'feeds/b.atom', 'changes/latest.json', 'changes/20260101.json', 'changes/20260102.parquet', 'g/h/i/j/k.geojson',
    'm.nc', 'n.gz', 'o.zip', 'p.svg', 'q.jpg', 'r.jpeg', 's.png', 't.pmtiles', 'u.csv', 'v.txt', 'w.md', 'x.unknownext', 'noext/y', 'dir.with.dots/z.json',
  ]
  for (let i = 0; i < 150; i++) names.push(`bulk/b${i % 7}/f${String(i).padStart(3, '0')}.${['json', 'parquet', 'html', 'xml', 'png', 'tif', 'csv', 'bin'][i % 8]}`)
  for (const n of names) {
    mkdirSync(join(d, n, '..'), { recursive: true })
    writeFileSync(join(d, n), n)
  }
  return d
}
const normal = (s: string) => s.replace(/[^\s"]*om-publish-src-[A-Za-z0-9]+/g, '<SRC>').replace(/[^\s"]*om-publish\.[A-Za-z0-9]+/g, '<TMP>').replace(/differ\.\d+/g, 'differ.N')
const plan = (args: string[], env: Record<string, string> = {}) => {
  const r = run(args, env)
  // the immutable-key guard (a read-only `rclone check` into $TMP/imm.*) was added after the golden was recorded: it is not part of the staged plan
  const calls = r.calls.filter(c => !c.args.some(a => /\/imm\.differ$/.test(a)))
  return { code: r.code, out: normal(r.out), err: normal(r.err), calls: calls.map(c => JSON.parse(normal(JSON.stringify(c)))) }
}

describe('om-publish.sh: the staged plan', () => {
  const scenarios: [string, (d: string) => [string[], Record<string, string>?]][] = [
    ['dry run, both stores', d => [[d, 'obis-h3/v1']]],
    ['really, history, two files differ', d => [[d, 'indicators', '--really', '--keep-history'], { OM_FAKE_DIFFER: 'collection.json,items/a.json' }]],
    ['the indicators chain: --last, --type, --cache-control', d => [[d, 'indicators', '--really', '--cache-control', 'public, max-age=300', '--type', 'xml=application/atom+xml; charset=utf-8', '--type', 'BIN=application/x-bin',
      '--last', 'changes/*.parquet', '--last', 'changes/[0-9]*.json', '--last', 'feeds/*.xml', '--last', 'feeds/index.json', '--last', 'changes/latest.json', '--last', 'collection.json']]],
    ['include and exclude', d => [[d, 'gazetteer/x', '--include', '*.json', '--include', '*.png', '--exclude', 'bulk/*', '--exclude', 'a b/*']]],
    ['one file with --as', d => [[join(d, 'collection.json'), 'atlas', '--as', 'catalog.json', '--cache-control', 'no-cache']]],
    ['r2 only, size-only, gzip', d => [[d, 'atlas/aquamaps_native', '--only-r2', '--size-only', '--content-encoding', 'gzip', '--exclude', 'bulk/*']]],
    ['s3 only, the pmtiles and the dotted folder', d => [[d, 'basemap', '--only-s3', '--include', '*.pmtiles', '--include', 'dir.with.dots/*', '--include', 'v1.2/*']]],
  ]
  it('is identical to the recorded plan for the fixture tree, scenario by scenario', () => {
    const got = scenarios.map(([name, f]) => { const d = planTree(); const [args, env] = f(d); return { name, ...plan(args, env) } })
    if (process.env.UPDATE_GOLDEN === '1' || !existsSync(GOLDEN)) writeFileSync(GOLDEN, JSON.stringify(got, null, 1) + '\n')
    const want = JSON.parse(readFileSync(GOLDEN, 'utf8'))
    expect(got.map(g => g.name)).toEqual(want.map((w: { name: string }) => w.name))
    for (let i = 0; i < got.length; i++) expect(got[i], got[i].name).toEqual(want[i])
    expect(got.every(g => g.code === 0)).toBe(true)
  }, 60000)
  it('regression: a folder, a name with spaces and a dotted folder reach the stage with their own content types', () => {
    const d = planTree()
    const u = uploads(run([d, 'p', '--only-r2']).calls)
    const where = (f: string) => u.find(c => c.files?.includes(f))!
    expect(typeOf(where('a b/c d.json'))).toBe('application/json')
    expect(typeOf(where('v1.2/data'))).toBeUndefined()
    expect(typeOf(where('v1.2/data.JSON'))).toBe('application/json')
    expect(typeOf(where('score_2.Tiff'))).toBe('image/tiff')
    expect(u.flatMap(c => c.files!)).not.toContain('.DS_Store')
    expect(u.flatMap(c => c.files!)).not.toContain('x/.DS_Store')
  })
})

// ---- immutable keys: the storage Worker caches them for a year, so they are never overwritten with other bytes ----
// is_immutable() in om-publish.sh MIRRORS isImmutable() in oceanmetrics/places worker/src/paths.ts: the two tables
// below are the Worker's (worker/test/edge.test.ts), keep them in step.
const IMMUTABLE_YES = [
  'obis-h3/v20261012/species_flat/res=3/p=81283ffffffffff.parquet',
  'obis-h3/v20260728/all/res=1/data_0.parquet',
  'obis-h3/v20261012/files.parquet',
  'obis-h3/v20261012/taxon/rank=phylum/taxon=Apicomplexa%20incertae%20sedis/res=1/data_0.parquet',
  'marine-atlas/cog_3857/000108e0a038c385_3857.tif',
  'marine-atlas/v7/cog_3857/000108e0a038c385_3857.tif',
  'marine-atlas/cog/global05/000108e0a038c385.tif',
  'marine-atlas/native/rng_iucn/0007c35e939c220a.pmtiles',
  'atlas/aquamaps_native/registry/v2/registry.parquet',
  'basemap/gebco/v20261101/core.pmtiles',
  'obis-h3/v20261012/A.PARQUET',   // the extension is case-insensitive (the Worker lower-cases it)
]
const IMMUTABLE_NO = [
  'obis-h3/latest.json', 'obis-h3/collection.json', 'obis-h3/v20261012/collection.json', 'obis-h3/v20261012/release.json',
  'obis-h3/v20261012/items/all.json', 'obis-h3/v20261012/README.md', 'obis-h3/vnext/a.parquet', 'obis-h3/v20261012x/a.parquet',
  'obis-h3/_history/2026-10-23/v20261012/files.parquet', 'obis-h3/v20261012/_history/files.parquet',
  'basemap/gebco/core.pmtiles', 'basemap/gebco/far.pmtiles', 'basemap/osm/land.pmtiles',
  'gazetteer/mpa/places.parquet', 'gazetteer/mpa/places.pmtiles', 'gazetteer/layers.json', 'gazetteer/catalog.json',
  'gazetteer/index/crosswalk.parquet',
  'indicators/indicators.json', 'indicators/changes/latest.json', 'indicators/feeds/all.xml', 'indicators/coverage.parquet',
  'indicators/values/indicator=sst/coll=mpa/data.parquet',
  'atlas/catalog.json', 'atlas/aquamaps_eov/collection.json', 'atlas/aquamaps_eov/score_risk_3857.tif',
  'atlas/aquamaps_native/registry.parquet', 'atlas/v2/registry.parquet', 'atlas/aquamaps_native/registry/v2/README.md',
  'marine-atlas/assets.parquet', 'marine-atlas/tables/cog_3857.parquet', 'marine-atlas/v9/manifest.json',
  'marine-atlas/v3/cell.tif', 'marine-atlas/latest.txt', 'marine-atlas/versions.json',
  'marine-atlas/cog_3857/000108E0A038C385_3857.tif', 'marine-atlas/cog_3857/000108e0a038c385_3857.json',
  'atlas-restricted/coll/v1/data.parquet', 'issues/apps-8/v1/a.parquet', 'index.html', 'nc.parquet', '',
  'obis-h3/v1//a.parquet', 'obis-h3/v1/a.parquet/', '/obis-h3/v1/a.parquet', 'obis-h3/v1/.parquet',
]

describe('om-publish.sh: is_immutable() is the Worker\'s isImmutable()', () => {
  const verdicts = (keys: string[]) => spawnSync('bash', ['-c', `OM_PUBLISH_ONLY_FUNCTIONS=1 source "$0"; while IFS= read -r k; do if is_immutable "$k"; then echo yes; else echo no; fi; done`, SCRIPT],
    { encoding: 'utf8', input: keys.join('\n') + '\n' }).stdout.trim().split('\n')
  it('says yes to every immutable key of the Worker\'s table', () => expect(verdicts(IMMUTABLE_YES)).toEqual(IMMUTABLE_YES.map(() => 'yes')))
  it('says no to every mutable key of the Worker\'s table, and to empty segments and a dot-only name', () => expect(verdicts(IMMUTABLE_NO)).toEqual(IMMUTABLE_NO.map(() => 'no')))
})

describe('om-publish.sh: an immutable key is not overwritten with different bytes', () => {
  /** a release folder: an immutable data file, a mutable manifest */
  function release() {
    const d = mkdtempSync(join(tmpdir(), 'om-publish-src-'))
    mkdirSync(join(d, 'species'), { recursive: true })
    writeFileSync(join(d, 'species/p=1.parquet'), 'PAR1')
    writeFileSync(join(d, 'files.parquet'), 'PAR1')
    writeFileSync(join(d, 'release.json'), '{}')
    return d
  }
  const checks = (r: ReturnType<typeof run>) => r.calls.filter(c => c.args[0] === 'check')

  it('stops with exit 3 before any upload, names the keys, and a dry run reports the same', () => {
    for (const extra of [[], ['--really']]) {
      const r = run([release(), 'obis-h3/v20261012', ...extra], { OM_FAKE_DIFFER: 'species/p=1.parquet,files.parquet' })
      expect(r.code).toBe(3)
      expect(r.err).toContain('2 immutable key(s) already exist with different bytes')
      expect(r.err).toContain('obis-h3/v20261012/species/p=1.parquet')
      expect(r.err).toContain('obis-h3/v20261012/files.parquet')
      expect(r.err).toContain('--allow-immutable-rewrite')
      expect(uploads(r.calls)).toEqual([])
      const c = checks(r)[0]
      expect(c.args).toEqual(expect.arrayContaining(['--one-way', 'r2:oceanmetrics-io-public-enam/obis-h3/v20261012']))
    }
  })
  it('--allow-immutable-rewrite goes on and prints the URLs to purge at the edge', () => {
    const r = run([release(), 'obis-h3/v20261012', '--really', '--allow-immutable-rewrite'], { OM_FAKE_DIFFER: 'species/p=1.parquet' })
    expect(r.code).toBe(0)
    expect(r.out).toContain('purge the edge copies by URL')
    expect(r.out).toContain('https://storage.oceanmetrics.io/obis-h3/v20261012/species/p=1.parquet')
    expect(uploads(r.calls).length).toBeGreaterThan(0)
  })
  it('a mutable key that differs (release.json) or an identical immutable file does not stop it', () => {
    expect(run([release(), 'obis-h3/v20261012', '--really'], { OM_FAKE_DIFFER: 'release.json' }).code).toBe(0)
    const same = run([release(), 'obis-h3/v20261012', '--really'])
    expect(same.code).toBe(0)
    expect(checks(same).length).toBeGreaterThan(0)   // it did look
  })
  it('a prefix with no immutable key makes no check at all', () => {
    const r = run([release(), 'gazetteer/mpa'], { OM_FAKE_DIFFER: 'species/p=1.parquet' })
    expect(r.code).toBe(0)
    expect(checks(r)).toEqual([])
  })
  it('a single file (--as) is judged by its published key; only S3 is checked on S3 alone', () => {
    const d = release()
    const r = run([join(d, 'files.parquet'), 'obis-h3/v20261012', '--as', 'x.parquet', '--only-s3'], { OM_FAKE_DIFFER: 'x.parquet' })
    expect(r.code).toBe(3)
    expect(r.err).toContain('obis-h3/v20261012/x.parquet')
    expect(checks(r)[0].args).toContain('s3:oceanmetrics.io-public/obis-h3/v20261012')
    // one file: the check asks about that key alone, it does not list the release folder
    expect(checks(r)[0].args).toContain('--no-traverse')
    expect(checks(r)[0].list).toEqual(['x.parquet'])
    expect(uploads(r.calls)).toEqual([])
    // a folder is checked against the listing, as before
    const folder = run([d, 'obis-h3/v20261012'], { OM_FAKE_DIFFER: 'files.parquet' })
    expect(folder.code).toBe(3)
    expect(checks(folder)[0].args).not.toContain('--no-traverse')
    expect(checks(folder)[0].list).toBeUndefined()
  })
})
