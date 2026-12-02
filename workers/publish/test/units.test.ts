// the pure rules, one small fixture each: names and keys, plans and quota, media types and magic bytes, the multipart
// reader, tokens, and the structural checks of an Item. plus what wrangler.toml may and may not hold
import { describe, expect, it } from 'vitest'
import { parseBearer, newToken } from '../src/auth'
import { decrypt, encrypt, keys, multihash, sameText, sha256Hex } from '../src/crypto'
import { ALLOWED_TYPES, KINDS, baseType, contentType, fileNameFor, kindOf, textProblem } from '../src/media'
import { boundaryOf, find, readAll, readParts } from '../src/multipart'
import { isAssetKey, isFileName, isItemId, isSlug, parseItemPath, parseReviewPath, publicLinks, reviewedId, reviewedKeys, rootCatalogKey, slugify, userKeys } from '../src/paths'
import { DEFAULT_PLANS, UNLIMITED, checkQuota, effectivePlan, planOfPrice, plansOf, plansOk } from '../src/plans'
import { mergeItem, newCollection, removeItem } from '../src/stac'
import { checkItem, findingLine } from '../src/validate'
import wrangler from '../wrangler.toml?raw'
import { KEY, MIB, SDM_11, form, sdmItem, utf8 } from './helpers'

const GIB = 1024 * MIB

describe('names', () => {
  it('a user or collection slug is lower case, starts and ends with a letter or digit, and has no `..` or `--`', () => {
    for (const ok of ['a', 'alice', 'emi-lab', 'models_2019', 'v1.2', 'a'.repeat(64)]) expect(isSlug(ok), ok).toBe(true)
    for (const bad of ['', 'Alice', '-a', 'a-', 'a--b', 'a..b', 'a/b', 'a b', '.', '..', 'a'.repeat(65), 'é']) expect(isSlug(bad), bad).toBe(false)
  })
  it('no user, collection or item is `v<digits>` alone: the storage Worker caches data files under such a folder for a year', () => {
    for (const bad of ['v1', 'v20261101', 'V2']) {
      expect(isSlug(bad.toLowerCase()), bad).toBe(false)
      expect(isItemId(bad), bad).toBe(false)
      expect(parseItemPath(`/v1/collections/alice/models/items/${bad}`), bad).toBeNull()
    }
    expect(parseItemPath('/v1/collections/alice/v2/items/cod')).toBeNull()
    for (const ok of ['v1.2', 'v2-gam', 'cod-v2', 'v']) expect(isItemId(ok), ok).toBe(true)
  })
  it('an item id is the client\'s: either case, digits, `_ . -`; never a path', () => {
    for (const ok of ['Gadus_morhua.GAM-v2', 'a', 'a--b', 'A'.repeat(160)]) expect(isItemId(ok), ok).toBe(true)
    for (const bad of ['', '.hidden', '..', 'a..b', 'a/b', 'a\\b', 'a b', 'a%2Fb', 'A'.repeat(161)]) expect(isItemId(bad), bad).toBe(false)
  })
  it('file names and asset keys', () => {
    expect(isFileName('surface.tif')).toBe(true)
    for (const bad of ['.env', '../x.tif', 'a/b.tif', '', 'a..tif']) expect(isFileName(bad), bad).toBe(false)
    expect(isAssetKey('data')).toBe(true)
    expect(isAssetKey('fig:roc')).toBe(true)
    expect(isAssetKey('a/b')).toBe(false)
  })
  it('slugify makes a user name of a display name', () => {
    expect(slugify('Example Marine Institute')).toBe('example-marine-institute')
    expect(slugify('  Ærø -- Lab (日本)  ')).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    expect(slugify('日本')).toBe('')
    expect(slugify('x'.repeat(80)).length).toBe(40)
  })
  it('the item route parses to its parts, and to null when any segment is unsafe', () => {
    expect(parseItemPath('/v1/collections/alice/models/items/Gadus_morhua.v2')).toEqual({ user: 'alice', collection: 'models', item: 'Gadus_morhua.v2' })
    for (const p of ['/v1/collections/Alice/models/items/a', '/v1/collections/alice/a--b/items/a', '/v1/collections/alice/models/items/a%2Fb', '/v1/collections/alice/models/items/%2E%2E', '/v1/collections/alice/models/items/a/b', '/v1/collections/alice/models/items/%ZZ'])
      expect(parseItemPath(p), p).toBeNull()
    expect(parseReviewPath('/v1/review/alice/models/a')).toMatchObject({ item: 'a', action: 'submit' })
    expect(parseReviewPath('/v1/review/alice/models/a/approve')).toMatchObject({ action: 'approve' })
    expect(parseReviewPath('/v1/review/alice/models/a/reject')).toMatchObject({ action: 'reject' })
    expect(parseReviewPath('/v1/review/alice/models/a/delete')).toBeNull()
  })
  it('the key layout: atlas/community/<user>/<collection>/..., and the reviewed copy under one id', () => {
    const ref = { user: 'alice', collection: 'models', item: 'cod' }
    const k = userKeys('atlas/community', ref)
    expect(k).toEqual({ dir: 'atlas/community/alice/models', collection: 'atlas/community/alice/models/collection.json', item: 'atlas/community/alice/models/items/cod.json', assets: 'atlas/community/alice/models/items/cod/' })
    expect(reviewedId(ref)).toBe('alice--models--cod')
    expect(reviewedKeys('atlas/community_reviewed', ref)).toMatchObject({ collection: 'atlas/community_reviewed/collection.json', item: 'atlas/community_reviewed/items/alice--models--cod.json', assets: 'atlas/community_reviewed/items/alice--models--cod/' })
    expect(rootCatalogKey('atlas/community_reviewed')).toBe('atlas/catalog.json')
    const links = publicLinks(k, { data: 'surface.tif' }, 'https://oceanmetrics.io/atlas/', 'https://storage.example.org')
    expect(links.assets.data).toBe('https://storage.example.org/atlas/community/alice/models/items/cod/surface.tif')
    expect(links.atlas).toBe(`https://oceanmetrics.io/atlas/?collection=${encodeURIComponent(links.collection)}`)
  })
})

describe('plans and quota', () => {
  it('the defaults: free 10 MiB, small 1 GiB, large 10 GiB, internal unlimited', () => {
    expect(DEFAULT_PLANS).toMatchObject({ free: { quota_bytes: 10 * MIB }, small: { quota_bytes: GIB }, large: { quota_bytes: 10 * GIB }, internal: { quota_bytes: null } })
  })
  it('the PLANS var merges over the defaults; a malformed var or entry is ignored and reported', () => {
    const env = { PLANS: JSON.stringify({ small: { quota_bytes: 5 * GIB, price: 'price_small_dummy' }, team: { quota_bytes: 50 * GIB } }) }
    expect(plansOf(env)).toMatchObject({ free: { quota_bytes: 10 * MIB }, small: { quota_bytes: 5 * GIB, price: 'price_small_dummy' }, team: { quota_bytes: 50 * GIB } })
    expect(plansOk(env)).toBe(true)
    expect(planOfPrice(env, 'price_small_dummy')).toBe('small')
    expect(planOfPrice(env, 'price_other_dummy')).toBeNull()
    expect(planOfPrice(env, undefined)).toBeNull()
    for (const PLANS of ['{not json', '[]', '{"small":{"quota_bytes":"big"}}', '{"small":{"quota_bytes":-1}}']) {
      expect(plansOk({ PLANS }), PLANS).toBe(false)
      expect(plansOf({ PLANS }).small.quota_bytes, PLANS).toBe(GIB)
    }
  })
  it('the plan in force: the account\'s own quota, then a granted plan, then an active paid plan, then free', () => {
    const env = { PLANS: undefined, MAX_ITEM_BYTES: undefined }
    const paid = (status: string) => ({ plan: 'small', quota_bytes: GIB, status, current_period_end: null, customer: 'cus_test_1', updated: '' }) as any
    expect(effectivePlan({}, null, env)).toMatchObject({ plan: 'free', quota_bytes: 10 * MIB, unlimited: false, source: 'free', max_item_bytes: 10 * MIB })
    for (const s of ['active', 'trialing', 'past_due']) expect(effectivePlan({}, paid(s), env), s).toMatchObject({ plan: 'small', quota_bytes: GIB, source: 'paid', max_item_bytes: 90 * MIB })
    for (const s of ['canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused']) expect(effectivePlan({}, paid(s), env), s).toMatchObject({ plan: 'free', quota_bytes: 10 * MIB })
    expect(effectivePlan({ plan: 'large' }, paid('active'), env)).toMatchObject({ plan: 'large', quota_bytes: 10 * GIB, source: 'granted' })
    expect(effectivePlan({ plan: 'internal' }, null, env)).toMatchObject({ plan: 'internal', quota_bytes: UNLIMITED, unlimited: true, max_item_bytes: 90 * MIB })
    expect(effectivePlan({ quota_bytes: 123 }, paid('active'), env)).toMatchObject({ plan: 'small', quota_bytes: 123, source: 'override', max_item_bytes: 123 })
    expect(effectivePlan({ plan: 'no-such-plan' }, null, env).plan).toBe('free')
    expect(effectivePlan({}, null, { PLANS: undefined, MAX_ITEM_BYTES: '1000' }).max_item_bytes).toBe(1000)
  })
  it('checkQuota releases what a re-publish replaces before it counts', () => {
    expect(checkQuota(100, 0, 100)).toEqual({ ok: true, used: 0, remaining: 0 })
    expect(checkQuota(101, 0, 100)).toMatchObject({ ok: false, remaining: -1 })
    expect(checkQuota(60, 80, 100)).toMatchObject({ ok: false })
    expect(checkQuota(60, 80, 100, 50)).toEqual({ ok: true, used: 30, remaining: 10 })
    expect(checkQuota(1, 0, UNLIMITED).ok).toBe(true)
    // over quota already (a plan ended): nothing more fits, a same-size re-publish still does
    expect(checkQuota(1, 500, 100).ok).toBe(false)
    expect(checkQuota(50, 500, 100, 450).ok).toBe(true)
  })
})

describe('media types', () => {
  it('the allow-list', () => {
    expect(ALLOWED_TYPES).toEqual(['image/tiff', 'application/vnd.apache.parquet', 'application/vnd.pmtiles', 'image/png', 'application/pdf', 'image/svg+xml', 'application/json', 'text/csv'])
    expect(kindOf('image/tiff; application=geotiff; profile=cloud-optimized')?.id).toBe('cog')
    expect(kindOf('IMAGE/PNG')?.id).toBe('png')
    expect(kindOf('application/geo+json')?.id).toBe('json')
    for (const t of ['application/octet-stream', 'text/html', 'text/plain', 'application/x-r-data', 'image/jpeg', '', null, 42, 'not a type']) expect(kindOf(t), String(t)).toBeNull()
    expect(baseType(' Text/CSV ; charset=utf-8')).toBe('text/csv')
  })
  it('magic bytes: each kind accepts its own start and refuses another\'s', () => {
    const heads: Record<string, Uint8Array> = {
      cog: Uint8Array.from([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0]),
      parquet: utf8('PAR1....'),
      pmtiles: utf8('PMTiles\x03'),
      png: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pdf: utf8('%PDF-1.7'),
      svg: utf8('  <svg xmlns="http://www.w3.org/2000/svg"/>'),
      json: utf8('\n{"a":1}'),
    }
    for (const k of KINDS.filter((k) => k.id !== 'csv'))
      for (const [id, head] of Object.entries(heads)) expect(k.head(head), `${k.id} given ${id}`).toBe(k.id === id)
    const cog = KINDS.find((k) => k.id === 'cog')!
    for (const h of [[0x4d, 0x4d, 0x00, 0x2a], [0x49, 0x49, 0x2b, 0x00], [0x4d, 0x4d, 0x00, 0x2b]]) expect(cog.head(Uint8Array.from(h))).toBe(true)   // big-endian, BigTIFF
    expect(cog.head(Uint8Array.from([0x49, 0x49]))).toBe(false)
    const parquet = KINDS.find((k) => k.id === 'parquet')!
    expect(parquet.tail!(utf8('....PAR1'))).toBe(true)
    expect(parquet.tail!(utf8('PAR1....'))).toBe(false)
    expect(KINDS.find((k) => k.id === 'csv')!.head(Uint8Array.from([0x49, 0x49, 0x2a, 0x00]))).toBe(false)
  })
  it('text files are read whole: JSON must parse, an SVG must be one without active content, all must be UTF-8', () => {
    const kind = (id: string) => KINDS.find((k) => k.id === id)!
    expect(textProblem(kind('json'), utf8('{"a":[1,2]}'))).toBeNull()
    expect(textProblem(kind('json'), utf8('{"a":'))).toBeTruthy()
    expect(textProblem(kind('csv'), utf8('a,b\n1,2\n'))).toBeNull()
    expect(textProblem(kind('csv'), Uint8Array.from([0x61, 0xff, 0xfe]))).toMatch(/UTF-8/)
    expect(textProblem(kind('svg'), utf8('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>'))).toBeNull()
    expect(textProblem(kind('svg'), utf8('<html><body/></html>'))).toBeTruthy()
    for (const active of ['<svg><script>x</script></svg>', '<svg onload="x()"/>', '<svg><a href="javascript:x()"/></svg>', '<svg><foreignObject/></svg>', '<svg><iframe src="https://example.org/"/></svg>'])
      expect(textProblem(kind('svg'), utf8(active)), active).toMatch(/active content/)
  })
  it('the stored file name: the uploaded name when safe and of the kind, else the href\'s, else the asset key', () => {
    const cog = KINDS.find((k) => k.id === 'cog')!
    expect(fileNameFor('data', cog, 'surface.tif', './x.tif')).toBe('surface.tif')
    expect(fileNameFor('data', cog, 'blob', './maps/Cod%20v2.TIFF?x=1')).toBe('data.tif')        // a space is not safe
    expect(fileNameFor('data', cog, 'blob', 'https://example.org/maps/cod.tiff#a')).toBe('cod.tiff')
    expect(fileNameFor('data', cog, '../../etc/passwd', './evil.png')).toBe('data.tif')
    expect(fileNameFor('fig:roc', KINDS.find((k) => k.id === 'png')!, null, null)).toBe('fig_roc.png')
    expect(contentType('text/csv', KINDS.find((k) => k.id === 'csv')!)).toBe('text/csv; charset=utf-8')
    expect(contentType('image/tiff; application=geotiff\r\nx-evil: 1', cog)).toBe('image/tiff')
  })
})

describe('the multipart reader', () => {
  const bytes = Uint8Array.from({ length: 5000 }, (_, i) => (i * 31) % 256)
  // a body that holds CR LF, dashes and most of the boundary itself: none of them ends a part
  const tricky = utf8('line\r\n--\r\n------omtest7MA4YWxkTrZu0g\r\n--x')
  const f = form([['item', '{"id":"a"}'], ['asset:data', { bytes, filename: 'a.tif', type: 'image/tiff' }], ['asset:odd', { bytes: tricky, filename: 'odd.csv', type: 'text/csv' }], ['asset:empty', { bytes: new Uint8Array(0), filename: 'e.csv' }]])
  const stream = (size: number) => new ReadableStream<Uint8Array>({
    start(c) { for (let i = 0; i < f.body.length; i += size) c.enqueue(f.body.slice(i, i + size)); c.close() },
  })
  const all = async (size: number) => {
    const out: { name: string; filename: string | null; type: string | null; body: Uint8Array }[] = []
    for await (const p of readParts(stream(size), boundaryOf(f.type)!)) out.push({ name: p.name, filename: p.filename, type: p.type, body: await readAll(p, 1e6) })
    return out
  }

  it('reads the boundary of a Content-Type, quoted or not; null for another type', () => {
    expect(boundaryOf('multipart/form-data; boundary=abc')).toBe('abc')
    expect(boundaryOf('Multipart/Form-Data; charset=utf-8; boundary="a b c"')).toBe('a b c')
    for (const t of [null, '', 'application/json', 'multipart/form-data', 'multipart/mixed; boundary=abc']) expect(boundaryOf(t), String(t)).toBeNull()
    expect(find(utf8('abcabd'), utf8('abd'))).toBe(3)
    expect(find(utf8('abc'), utf8('x'))).toBe(-1)
  })
  it('yields the same parts however the body is cut into chunks: 1 byte, 7, 64, 1000, all at once', async () => {
    for (const size of [1, 7, 64, 1000, f.body.length]) {
      const parts = await all(size)
      expect(parts.map((p) => p.name), String(size)).toEqual(['item', 'asset:data', 'asset:odd', 'asset:empty'])
      expect(new TextDecoder().decode(parts[0].body)).toBe('{"id":"a"}')
      expect(parts[1]).toMatchObject({ filename: 'a.tif', type: 'image/tiff' })
      expect(parts[1].body, String(size)).toEqual(bytes)
      expect(parts[2].body, String(size)).toEqual(tricky)
      expect(parts[3].body.length).toBe(0)
    }
  })
  it('a part that is not read is skipped; a part over its limit is 413', async () => {
    const names: string[] = []
    for await (const p of readParts(stream(100), boundaryOf(f.type)!)) names.push(p.name)
    expect(names).toEqual(['item', 'asset:data', 'asset:odd', 'asset:empty'])
    const it = readParts(stream(100), boundaryOf(f.type)!)
    await it.next()
    const big = (await it.next()).value!
    await expect(readAll(big, 100)).rejects.toMatchObject({ status: 413, code: 'too_large' })
  })
  it('a body cut short, or with no closing boundary, is refused as a bad request', async () => {
    const cut = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(f.body.slice(0, 3000)); c.close() } })
    const run = async () => { for await (const p of readParts(cut, boundaryOf(f.type)!)) await readAll(p, 1e6) }
    await expect(run()).rejects.toMatchObject({ status: 400 })
  })
})

describe('tokens and keys', () => {
  it('a bearer token is `omp_` and 43 url-safe characters; anything else is no token', () => {
    const t = newToken()
    expect(t).toMatch(/^omp_[A-Za-z0-9_-]{43}$/)
    expect(newToken()).not.toBe(t)
    expect(parseBearer(`Bearer ${t}`)).toBe(t)
    expect(parseBearer(`bearer   ${t} `)).toBe(t)
    for (const h of [null, '', t, `Basic ${t}`, 'Bearer', 'Bearer a b', `Bearer ${'x'.repeat(500)}`, 'Bearer x']) expect(parseBearer(h), String(h)).toBeNull()
  })
  it('sha256, the multihash of a file checksum, and a constant-time compare', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(multihash(Uint8Array.from([0xab, 0x01]))).toBe('1220ab01')
    expect(sameText('abc', 'abc')).toBe(true)
    expect(sameText('abc', 'abd')).toBe(false)
    expect(sameText('abc', 'abcd')).toBe(false)
  })
  it('an address is stored encrypted, bound to its account: another binding or key does not open it', async () => {
    const k = await keys(KEY)
    const enc = await encrypt(k, 'modeller@example.org', 'aad-1')
    expect(enc).toMatch(/^v1\./)
    expect(enc).not.toContain('example')
    expect(await encrypt(k, 'modeller@example.org', 'aad-1')).not.toBe(enc)
    expect(await decrypt(k, enc, 'aad-1')).toBe('modeller@example.org')
    await expect(decrypt(k, enc, 'aad-2')).rejects.toBeTruthy()
    await expect(decrypt(await keys(btoa('another key of thirty-two bytes!')), enc, 'aad-1')).rejects.toBeTruthy()
  })
})

describe('the structural checks of an Item', () => {
  const ref = { user: 'alice', collection: 'models', item: 'cod' }
  const pointers = (item: unknown) => checkItem(item, ref).map((x) => x.pointer)
  it('a good Item has no findings, with or without its collection', () => {
    expect(checkItem(sdmItem('cod'), ref)).toEqual([])
    expect(checkItem(sdmItem('cod', { collection: 'models' }), ref)).toEqual([])
  })
  it('one finding, one pointer, for each rule', () => {
    expect(pointers('nope')).toEqual([''])
    expect(pointers(sdmItem('other'))).toEqual(['/id'])
    expect(pointers(sdmItem('cod', { collection: 'elsewhere' }))).toEqual(['/collection'])
    expect(pointers(sdmItem('cod', { type: 'Collection' }))).toContain('/type')
    expect(pointers(sdmItem('cod', { stac_version: '2.0.0' }))).toEqual(['/stac_version'])
    expect(pointers(sdmItem('cod', { bbox: [1, 2, 3] }))).toEqual(['/bbox'])
    expect(pointers(sdmItem('cod', { bbox: undefined }))).toEqual(['/bbox'])
    expect(pointers(sdmItem('cod', { geometry: null, bbox: undefined }))).toEqual([])
    expect(pointers(sdmItem('cod', { links: [{ rel: 'self' }] }))).toEqual(['/links'])
    expect(pointers(sdmItem('cod', {}, { datetime: 'yesterday' }))).toEqual(['/properties/datetime'])
    expect(pointers(sdmItem('cod', {}, { datetime: null }))).toEqual(['/properties/start_datetime'])
    expect(pointers(sdmItem('cod', {}, { datetime: null, start_datetime: '2019-01-01T00:00:00Z', end_datetime: '2019-12-31T00:00:00Z' }))).toEqual([])
    expect(pointers(sdmItem('cod', { assets: {} }))).toEqual(['/assets'])
    expect(pointers(sdmItem('cod', { assets: { 'a/b': { type: 'image/png' } } }))).toEqual(['/assets/a~1b/href'])
    expect(pointers(sdmItem('cod', { stac_extensions: ['https://example.org/other/v1.0.0/schema.json'] }))).toEqual(['/stac_extensions'])
  })
  it('a finding prints as one line, the pointer first', () => {
    expect(findingLine({ pointer: '/id', message: 'must equal the item of the path (cod)', keyword: 'publish' })).toBe('/id: must equal the item of the path (cod)')
    expect(findingLine({ pointer: '', message: 'x', keyword: 'publish' })).toBe('(root): x')
  })
})

describe('the collection the Worker keeps', () => {
  const coll = () => newCollection({ id: 'models', user: 'alice', name: 'Alice', selfUrl: 'https://storage.example.org/c.json', atlasUrl: 'https://oceanmetrics.io/atlas/', stacVersion: '1.1.0' })
  const stored = (id: string, bbox: number[], datetime: string, method = 'gam') => sdmItem(id, { bbox }, { datetime, 'sdm:method': method })
  it('merging items widens the extent, unions the summaries and keeps one link an item; removing takes it back out', () => {
    let c = mergeItem(coll(), stored('a', [-10, 0, 0, 10], '2019-01-01T00:00:00Z'), '2026-12-02T09:00:00Z') as any
    c = mergeItem(c, stored('b', [5, -5, 20, 5], '2021-06-01T00:00:00Z', 'maxent'), '2026-12-02T09:01:00Z')
    c = mergeItem(c, stored('a', [-10, 0, 0, 10], '2019-01-01T00:00:00Z'), '2026-12-02T09:02:00Z')
    expect(c.links.filter((l: any) => l.rel === 'item').map((l: any) => l.href)).toEqual(['./items/a.json', './items/b.json'])
    expect(c['om:item_count']).toBe(2)
    expect(c.extent.spatial.bbox[0]).toEqual([-10, -5, 20, 10])
    expect(c.extent.temporal.interval[0]).toEqual(['2019-01-01T00:00:00Z', '2021-06-01T00:00:00Z'])
    expect([...c.summaries['sdm:method']].sort()).toEqual(['gam', 'maxent'])
    expect(c.stac_extensions).toContain(SDM_11)
    const d = removeItem(c, 'a', '2026-12-02T09:03:00Z') as any
    expect(d.links.filter((l: any) => l.rel === 'item').map((l: any) => l.href)).toEqual(['./items/b.json'])
    expect(d['om:item_count']).toBe(1)
  })
})

describe('wrangler.toml', () => {
  const live = wrangler.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')
  it('the default target is staging: its own name and bucket, signup by invitation, billing off, placeholders for the ids', () => {
    expect(live).toContain('[env.staging]')
    expect(live).toMatch(/name\s*=\s*"om-sdm-publish-staging"/)
    expect(live).toMatch(/bucket_name\s*=\s*"om-sdm-publish-staging"/)
    expect(live).toMatch(/SIGNUP\s*=\s*"invite"/)
    expect(live).toMatch(/BILLING\s*=\s*"off"/)
    // the KV id is the placeholder until the namespace exists; then its id (not a secret) replaces it
    expect(live).toMatch(/id\s*=\s*"(REPLACE_WITH_STAGING_KV_NAMESPACE_ID|[0-9a-f]{32})"/)
  })
  it('production is only a commented block; no account id and no secret is in the file', () => {
    expect(live).not.toContain('[env.production]')
    expect(wrangler).toMatch(/#\s*\[env\.production\]/)
    expect(wrangler).toContain('publish.oceanmetrics.io')
    expect(wrangler).not.toMatch(/^\s*account_id\s*=/m)
    for (const secret of ['PUBLISH_KEY', 'RESEND_KEY', 'TURNSTILE_SECRET', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'GITHUB_DISPATCH_TOKEN', 'HARVEST_KEY'])
      expect(live, secret).not.toMatch(new RegExp(`^\\s*${secret}\\s*=`, 'm'))
  })
})
