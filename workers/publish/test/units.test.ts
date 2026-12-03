// the pure rules, one small fixture each: names and keys, plans and quota, media types and magic bytes, the multipart
// reader, tokens, and the structural checks of an Item. plus what wrangler.toml may and may not hold
import { describe, expect, it } from 'vitest'
import { parseBearer, newToken } from '../src/auth'
import { decrypt, encrypt, keys, multihash, sameText, sha256Hex } from '../src/crypto'
import { ALLOWED_TYPES, KINDS, baseType, contentType, fileNameFor, kindOf, textProblem } from '../src/media'
import { boundaryOf, find, readAll, readParts } from '../src/multipart'
import { DEFAULTS } from '../src/env'
import type { Env } from '../src/env'
import { RESERVED_USERS, isAssetKey, isFileName, isItemId, isSlug, parseItemPath, parseReviewPath, publicLinks, reviewedId, reviewedKeys, rootCatalogKey, slugify, userKeys } from '../src/paths'
import { DEFAULT_PLANS, NO_CHECKOUT, UNLIMITED, checkQuota, effectivePlan, listPlans, planOfPrice, plansOf, plansOk, sellable } from '../src/plans'
import { communityCatalog, ensureCatalogChild, mergeItem, newCollection, removeItem } from '../src/stac'
import { checkItem, findingLine } from '../src/validate'
import wrangler from '../wrangler.toml?raw'
import corsRule from '../scripts/r2-cors.json?raw'
import stagingDown from '../scripts/staging-down.sh?raw'
import stagingUp from '../scripts/staging-up.sh?raw'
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
  it('the key layout: community/<user>/<collection>/..., and the reviewed copy under one id', () => {
    const ref = { user: 'alice', collection: 'models', item: 'cod' }
    const k = userKeys('community', ref)
    expect(k).toEqual({ dir: 'community/alice/models', collection: 'community/alice/models/collection.json', item: 'community/alice/models/items/cod.json', assets: 'community/alice/models/items/cod/' })
    expect(reviewedId(ref)).toBe('alice--models--cod')
    expect(reviewedKeys('community_reviewed', ref)).toMatchObject({ collection: 'community_reviewed/collection.json', item: 'community_reviewed/items/alice--models--cod.json', assets: 'community_reviewed/items/alice--models--cod/' })
    const links = publicLinks(k, { data: 'surface.tif' }, 'https://oceanmetrics.io/atlas/', 'https://storage.example.org')
    expect(links.assets.data).toBe('https://storage.example.org/community/alice/models/items/cod/surface.tif')
    expect(links.atlas).toBe(`https://oceanmetrics.io/atlas/?collection=${encodeURIComponent(links.collection)}`)
  })
  it('the bucket is the community\'s own (D18): the keys start at its root, with no `atlas/` prefix, and its catalog is `catalog.json`', () => {
    expect(DEFAULTS.PUBLISH_PREFIX).toBe('community')
    expect(DEFAULTS.REVIEWED_PREFIX).toBe('community_reviewed')
    expect(rootCatalogKey(DEFAULTS.REVIEWED_PREFIX)).toBe('catalog.json')
    // a reviewed prefix one folder down keeps its catalog beside that folder
    expect(rootCatalogKey('sdm/community_reviewed')).toBe('sdm/catalog.json')
    // no account may be named as a top-level key of the bucket
    for (const name of ['catalog', 'catalog.json', 'community', 'community_reviewed', 'community-reviewed']) expect(RESERVED_USERS.has(name), name).toBe(true)
  })
  it('the community catalog: a STAC Catalog whose one child, added once, is the reviewed collection', () => {
    const cat = communityCatalog({ selfUrl: 'https://community.example.org/catalog.json', stacVersion: '1.1.0' })
    expect(cat).toMatchObject({ type: 'Catalog', stac_version: '1.1.0', id: 'oceanmetrics-community' })
    expect(typeof cat.description).toBe('string')
    expect(cat.links).toEqual([
      { rel: 'self', href: 'https://community.example.org/catalog.json', type: 'application/json' },
      { rel: 'root', href: './catalog.json', type: 'application/json' },
    ])
    const child = { rel: 'child', href: './community_reviewed/collection.json', type: 'application/json', title: 'Community models (reviewed)' }
    const once = ensureCatalogChild(cat, child.href, child.title)
    expect((once.links as unknown[]).at(-1)).toEqual(child)
    expect(ensureCatalogChild(once, child.href, child.title)).toEqual(once)
  })
})

describe('plans and quota', () => {
  it('the defaults (D11): free 10 MiB $0, starter 100 MiB $5, small 1 GiB $30, large 10 GiB $100, xlarge 100 GiB $500 a year; institution per account; internal unlimited', () => {
    expect(Object.keys(DEFAULT_PLANS)).toEqual(['free', 'starter', 'small', 'large', 'xlarge', 'institution', 'internal'])
    expect(DEFAULT_PLANS).toMatchObject({
      free: { quota_bytes: 10 * MIB, usd_per_year: 0 },
      starter: { quota_bytes: 100 * MIB, usd_per_year: 5 },
      small: { quota_bytes: GIB, usd_per_year: 30 },
      large: { quota_bytes: 10 * GIB, usd_per_year: 100 },
      xlarge: { quota_bytes: 100 * GIB, usd_per_year: 500 },
      institution: { per_account: true },
      internal: { quota_bytes: null },
    })
    // by invoice and not for sale: no list price, and no plan ships with a Stripe price id
    expect(DEFAULT_PLANS.institution.usd_per_year).toBeUndefined()
    expect(DEFAULT_PLANS.internal.usd_per_year).toBeUndefined()
    for (const [name, p] of Object.entries(DEFAULT_PLANS)) {
      expect(p.price, name).toBeUndefined()
      expect(typeof p.label, name).toBe('string')
      // no plan raises the per-item ceiling: 90 MiB an item on every plan
      expect(p.max_item_bytes, name).toBeUndefined()
    }
    expect(DEFAULTS.MAX_ITEM_BYTES).toBe(90 * MIB)
  })
  it('the PLANS var merges over the defaults; a malformed var or entry is ignored and reported', () => {
    const env = { PLANS: JSON.stringify({ small: { quota_bytes: 5 * GIB, price: 'price_small_dummy' }, team: { quota_bytes: 50 * GIB } }) }
    expect(plansOf(env)).toMatchObject({ free: { quota_bytes: 10 * MIB }, small: { quota_bytes: 5 * GIB, price: 'price_small_dummy' }, team: { quota_bytes: 50 * GIB } })
    expect(plansOk(env)).toBe(true)
    expect(planOfPrice(env, 'price_small_dummy')).toBe('small')
    expect(planOfPrice(env, 'price_other_dummy')).toBeNull()
    expect(planOfPrice(env, undefined)).toBeNull()
    for (const PLANS of ['{not json', '[]', '{"small":{"quota_bytes":"big"}}', '{"small":{"quota_bytes":-1}}', '{"small":"price_small_dummy"}', '{"team":{"price":"price_team_dummy"}}']) {
      expect(plansOk({ PLANS }), PLANS).toBe(false)
      expect(plansOf({ PLANS }).small.quota_bytes, PLANS).toBe(GIB)
      expect(plansOf({ PLANS }).team, PLANS).toBeUndefined()
    }
  })
  it('a PLANS entry for one of the defaults may hold the price alone: the room, the label and the list price stay', () => {
    const env = { PLANS: JSON.stringify({ starter: { price: 'price_starter_dummy' }, xlarge: { price: 'price_xlarge_dummy' } }) }
    expect(plansOk(env)).toBe(true)
    expect(plansOf(env).starter).toEqual({ quota_bytes: 100 * MIB, label: 'Starter', usd_per_year: 5, price: 'price_starter_dummy' })
    expect(plansOf(env).xlarge).toMatchObject({ quota_bytes: 100 * GIB, usd_per_year: 500, price: 'price_xlarge_dummy' })
    expect(planOfPrice(env, 'price_starter_dummy')).toBe('starter')
  })
  it('what checkout sells: a plan with a price id, never a placeholder, never free, institution or internal whatever PLANS says', () => {
    expect(NO_CHECKOUT).toEqual(['free', 'institution', 'internal'])
    expect(sellable('small', { quota_bytes: GIB, price: 'price_small_dummy' })).toBe(true)
    expect(sellable('small', { quota_bytes: GIB })).toBe(false)
    expect(sellable('small', { quota_bytes: GIB, price: '' })).toBe(false)
    expect(sellable('small', undefined)).toBe(false)
    // the placeholders of wrangler.toml's production block are not prices
    expect(sellable('small', { quota_bytes: GIB, price: 'price_REPLACE_SMALL_YEARLY' })).toBe(false)
    const env = { PLANS: JSON.stringify(Object.fromEntries(NO_CHECKOUT.map((n) => [n, { price: `price_${n}_dummy` }]))) }
    for (const name of NO_CHECKOUT) {
      expect(sellable(name, plansOf(env)[name]), name).toBe(false)
      // so no Stripe event that carries such a price puts an account on the plan
      expect(planOfPrice(env, `price_${name}_dummy`), name).toBeNull()
    }
  })
  it('GET /v1/plans lists each plan with its label, room and list price; institution by contact; internal not at all', () => {
    const env = { BILLING: 'stripe', CONTACT_URL: 'https://example.org/contact/', PLANS: JSON.stringify({ small: { price: 'price_small_dummy' }, large: { price: 'price_REPLACE_LARGE_YEARLY' } }) } as Env
    const cap = 90 * MIB
    expect(listPlans(env)).toEqual([
      { plan: 'free', label: 'Free', quota_bytes: 10 * MIB, unlimited: false, max_item_bytes: 10 * MIB, usd_per_year: 0, price_display: 'free', for_sale: false },
      { plan: 'starter', label: 'Starter', quota_bytes: 100 * MIB, unlimited: false, max_item_bytes: cap, usd_per_year: 5, price_display: '$5 a year', for_sale: false },
      { plan: 'small', label: 'Small', quota_bytes: GIB, unlimited: false, max_item_bytes: cap, usd_per_year: 30, price_display: '$30 a year', for_sale: true },
      { plan: 'large', label: 'Large', quota_bytes: 10 * GIB, unlimited: false, max_item_bytes: cap, usd_per_year: 100, price_display: '$100 a year', for_sale: false },
      { plan: 'xlarge', label: 'Extra large', quota_bytes: 100 * GIB, unlimited: false, max_item_bytes: cap, usd_per_year: 500, price_display: '$500 a year', for_sale: false },
      { plan: 'institution', label: 'Institution', quota_bytes: null, unlimited: false, max_item_bytes: cap, for_sale: false, contact: true, contact_url: 'https://example.org/contact/' },
    ])
    // with billing off nothing is for sale, and the list prices are shown all the same
    const off = listPlans({ ...env, BILLING: 'off' } as Env)
    expect(off.every((p) => !p.for_sale)).toBe(true)
    expect(off.map((p) => p.usd_per_year)).toEqual([0, 5, 30, 100, 500, undefined])
    // a plan added by PLANS is listed under its own name
    expect(listPlans({ PLANS: JSON.stringify({ team: { quota_bytes: 50 * GIB } }) } as Env).at(-1)).toEqual({ plan: 'team', label: 'team', quota_bytes: 50 * GIB, unlimited: false, max_item_bytes: cap, for_sale: false })
  })
  it('an institution account has the room set for it by hand, and the free plan\'s until then: never unlimited by omission', () => {
    const env = { PLANS: undefined, MAX_ITEM_BYTES: undefined }
    expect(effectivePlan({ plan: 'institution' }, null, env)).toMatchObject({ plan: 'institution', quota_bytes: 10 * MIB, unlimited: false, source: 'granted' })
    expect(effectivePlan({ plan: 'institution', quota_bytes: 500 * GIB }, null, env)).toMatchObject({ plan: 'institution', quota_bytes: 500 * GIB, unlimited: false, source: 'override', max_item_bytes: 90 * MIB })
    // the free plan's room as the deployment sets it
    expect(effectivePlan({ plan: 'institution' }, null, { PLANS: JSON.stringify({ free: { quota_bytes: 1000 } }), MAX_ITEM_BYTES: undefined }).quota_bytes).toBe(1000)
  })
  it('one item is 90 MiB at most on every plan, the largest included', () => {
    const env = { PLANS: undefined, MAX_ITEM_BYTES: undefined }
    for (const plan of ['starter', 'small', 'large', 'xlarge', 'internal']) expect(effectivePlan({ plan }, null, env), plan).toMatchObject({ plan, item_cap: 90 * MIB, max_item_bytes: 90 * MIB })
    expect(effectivePlan({ plan: 'starter' }, null, env).quota_bytes).toBe(100 * MIB)
    expect(effectivePlan({ plan: 'xlarge' }, null, env).quota_bytes).toBe(100 * GIB)
    // a plan cannot raise the ceiling, only lower it
    expect(effectivePlan({ plan: 'xlarge' }, null, { PLANS: JSON.stringify({ xlarge: { max_item_bytes: 500 * MIB } }), MAX_ITEM_BYTES: undefined }).item_cap).toBe(90 * MIB)
    expect(effectivePlan({ plan: 'xlarge' }, null, { PLANS: JSON.stringify({ xlarge: { max_item_bytes: 50 * MIB } }), MAX_ITEM_BYTES: undefined }).item_cap).toBe(50 * MIB)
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
  it('a PUBLISH_KEY made by `openssl rand -hex 32` (64 hex characters and a newline, as scripts/staging-up.sh pipes it) is a key; a short one is not', async () => {
    const hexKey = `${'0123456789abcdef'.repeat(4)}\n`
    const k = await keys(hexKey)
    const enc = await encrypt(k, 'modeller@example.org', 'aad-1')
    expect(await decrypt(k, enc, 'aad-1')).toBe('modeller@example.org')
    await expect(decrypt(await keys(KEY), enc, 'aad-1')).rejects.toBeTruthy()
    await expect(keys('0123456789abcdef')).rejects.toThrow(/at least 32 bytes/)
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
      expect(wrangler, secret).not.toMatch(new RegExp(`^#?\\s*${secret}\\s*=`, 'm'))
  })
  it('staging keeps signup by invitation and its mail in the log; the three values filled in by hand are marked', () => {
    expect(live).toMatch(/PROVIDER\s*=\s*"log"/)
    expect(live.match(/FILL IN/g)).toHaveLength(3)
    for (const key of ['API_BASE', 'OM_STORAGE', 'id']) expect(live, key).toMatch(new RegExp(`^${key}\\s*=\\s*"[^"]+"\\s*# FILL IN (before|after) the first deploy`, 'm'))
  })
  it('the production block is ready for open signup by confirmed email (D12), and its price ids are placeholders the owner fills in', () => {
    const block = wrangler.slice(wrangler.indexOf('# [env.production]'))
    expect(block).toMatch(/^# SIGNUP\s*=\s*"open"/m)
    expect(block).toMatch(/^# PROVIDER\s*=\s*"resend"/m)
    const plans = JSON.parse(/^# PLANS\s*=\s*'([^']+)'/m.exec(block)![1]) as Record<string, { price: string }>
    expect(Object.keys(plans)).toEqual(['starter', 'small', 'large', 'xlarge'])
    for (const [name, p] of Object.entries(plans)) expect(p, name).toEqual({ price: `price_REPLACE_${name.toUpperCase()}_YEARLY` })
    const PLANS = JSON.stringify(plans)
    expect(plansOk({ PLANS })).toBe(true)
    // as written nothing is for sale, even with billing switched on
    expect(listPlans({ BILLING: 'stripe', PLANS } as Env).filter((p) => p.for_sale)).toEqual([])
  })
  it('the two names the owner has yet to confirm are each marked, and written no more often than a binding needs', () => {
    expect(wrangler.match(/sdm\.oceanmetrics\.io/g)).toHaveLength(1)
    expect(wrangler).toMatch(/^# OM_STORAGE\s*=\s*"https:\/\/sdm\.oceanmetrics\.io"\s*# CONFIRM: owner picks the name/m)
    // the bucket: its binding, and the var that repeats it for the Worker
    expect(wrangler.match(/om-sdm-community/g)).toHaveLength(2)
    expect(wrangler).toMatch(/^# bucket_name\s*=\s*"om-sdm-community"\s*# CONFIRM: owner picks the name/m)
    // the Atlas public bucket is not named in the file at all: the guard holds its name (src/config.ts)
    expect(wrangler).not.toContain('oceanmetrics-io-public')
  })
})

// the two owner-run scripts are not run by the tests (they call a Cloudflare account); what they may never do is read here ----
describe('scripts/staging-up.sh and scripts/staging-down.sh', () => {
  const code = (text: string) => text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')
  const scripts: [string, string][] = [['staging-up.sh', stagingUp], ['staging-down.sh', stagingDown]]

  it('act on the staging environment only: no other --env, and every name is held to `staging` before anything runs', () => {
    for (const [name, text] of scripts) {
      const live = code(text)
      expect(live, name).toMatch(/^ENV_NAME=staging$/m)
      expect(live, name).toMatch(/^MARK=staging$/m)
      expect(text, name).not.toMatch(/production"?\s*$|--env production|ENV_NAME=production/m)
      // every --env of a wrangler call is the variable, never a literal
      for (const env of live.match(/--env\s+\S+/g) ?? []) expect(env, name).toMatch(/^--env\s+("?\$ENV_NAME|%s)/)
      // the Worker, both buckets and every bound bucket are checked, above the first wrangler call
      const first = live.search(/^\s*(run )?npx wrangler|^phase_|^case "\$cmd"|^if \[ "\$REALLY" = 1 \]; then$/m)
      const head = live.slice(0, first)
      for (const what of ['must_be_staging "the Worker" "$WORKER"', 'must_be_staging "the public bucket (BUCKET_NAME)" "$BUCKET"', 'must_be_staging "the uploads bucket (UPLOADS_NAME)" "$UPLOADS"', 'must_be_staging "a bucket bound in', '[ "$DEPLOY_ENV" = "$MARK" ] || die'])
        expect(head, `${name}: ${what}`).toContain(what)
    }
  })

  it('run nothing without --really: the default prints the plan, and a wrangler call that changes the account goes through run()', () => {
    for (const [name, text] of scripts) {
      const live = code(text)
      expect(live, name).toMatch(/^REALLY=0/m)
      expect(live, name).toContain('[ "$REALLY" = 1 ] || return 0')
      const calls = live.split('\n').filter((l) => /npx wrangler/.test(l) && !/^\s*(printf|echo)\b/.test(l))
      expect(calls.length, name).toBeGreaterThan(0)
      // outside run(): only the read-only listings, and the piped secret, each behind its own REALLY check
      const direct = calls.filter((l) => !/^\s*(if ! )?run npx wrangler/.test(l))
      for (const l of direct) expect(l, name).toMatch(/npx wrangler (secret list|kv namespace list)|openssl rand -hex 32 \| npx wrangler secret put "\$1" --env "\$ENV_NAME"$/)
    }
  })

  it('the one secret is random, piped straight into wrangler, and never printed, kept in a variable or written to a file', () => {
    const live = code(stagingUp)
    expect(live.match(/openssl rand/g)).toHaveLength(2) // the line that is printed, and the pipe itself
    expect(live).toContain('openssl rand -hex 32 | npx wrangler secret put "$1" --env "$ENV_NAME"')
    expect(live).not.toMatch(/\$\(\s*openssl|=\s*`openssl|openssl[^\n]*>\s*\S|set -[a-z]*x/)
    // a key that is set is not replaced: a new one would orphan the addresses stored under the old
    expect(live).toContain('PUBLISH_KEY is already set: left as it is')
    for (const [name, text] of scripts) for (const secret of ['RESEND_KEY', 'TURNSTILE_SECRET', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'GITHUB_DISPATCH_TOKEN']) expect(text, `${name}: ${secret}`).not.toContain(secret)
    expect(stagingDown).not.toContain('openssl')
  })

  it('staging-down asks for the Worker\'s name before it deletes, and deletes a KV namespace only when Cloudflare lists it as staging\'s', () => {
    const live = code(stagingDown)
    expect(live).toContain('[ "$typed" = "$WORKER" ] || die "not confirmed; nothing was done"')
    expect(live.indexOf('must_be_staging "the KV namespace with the id in wrangler.toml" "$title"')).toBeLessThan(live.indexOf('kv namespace delete --namespace-id "$KV_ID" || true'))
    expect(live.indexOf('must_be_staging "the KV namespace with the id in wrangler.toml" "$title"')).toBeGreaterThan(0)
    expect(live).toContain('must_be_staging "a bucket to delete" "$b"')
  })

  it('scripts/r2-cors.json is the shape `wrangler r2 bucket cors set` reads: any origin may GET and HEAD by range, and nothing may write', () => {
    const { rules } = JSON.parse(corsRule) as { rules: { allowed: { origins: string[]; methods: string[]; headers: string[] }; exposeHeaders: string[]; maxAgeSeconds: number }[] }
    expect(rules).toHaveLength(1)
    expect(rules[0].allowed).toEqual({ origins: ['*'], methods: ['GET', 'HEAD'], headers: ['range', 'if-match', 'if-none-match', 'if-modified-since'] })
    expect(rules[0].exposeHeaders).toEqual(['ETag', 'Content-Range', 'Content-Length', 'Accept-Ranges'])
    // wrangler refuses the S3 spelling of the same rule
    expect(corsRule).not.toMatch(/CORSRules|AllowedOrigins|AllowedMethods|AllowedHeaders/)
  })
})
