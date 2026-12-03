// the handlers end to end, in workerd, over the local R2 bucket and KV namespace: the life of an account from signup
// to a reviewed public Item, then each refusal on its own
import { afterEach, describe, expect, it, vi } from 'vitest'
import { env, reset } from 'cloudflare:test'
import { handle } from '../src/app'
import { PART_BYTES } from '../src/storage'
import { validateWith } from '../src/validate'
import {
  API, COG_TYPE, MIB, SDM_10, SDM_11, STORAGE, WHSEC, account, bin, body, call, form, listBucket, listUploads, mint, publish, rig, sdmItem, sha256Of, stored, stripeEvent, utf8,
} from './helpers'

afterEach(async () => {
  vi.restoreAllMocks()
  await reset()
})

const cog = () => ({ bytes: bin('tiny-cog.tif'), filename: 'surface.tif', type: 'image/tiff' })
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])
/** `n` bytes that begin as a TIFF does (the Worker checks the magic bytes, not the raster) */
const tiffOf = (n: number) => { const b = new Uint8Array(n); b.set([0x49, 0x49, 0x2a, 0x00]); for (let i = 4; i < n; i += 4093) b[i] = i % 251; return b }

describe('the life of an account', () => {
  it('signup -> confirm -> me -> publish -> re-publish -> quota -> upgrade -> publish -> delete -> review -> the public collection', async () => {
    const r = rig({ BILLING: 'stripe', STRIPE_SECRET_KEY: 'sk_test_dummy', STRIPE_WEBHOOK_SECRET: WHSEC, PLANS: JSON.stringify({ small: { quota_bytes: 1024 * MIB, price: 'price_small_dummy' } }) })

    // signup and confirm: the token is shown once
    const who = await account(r, 'modeller@example.org', 'Example Marine Institute')
    expect(who.user).toBe('example-marine-institute')
    expect(who.token).toMatch(/^omp_[A-Za-z0-9_-]{43}$/)

    // me: the free plan, nothing stored
    const me0 = await body(await call(r, 'GET', '/v1/me', { token: who.token }))
    expect(me0).toMatchObject({ user: who.user, name: 'Example Marine Institute', tier: 'free', quota_bytes: 10 * MIB, used_bytes: 0, items: 0, max_item_bytes: 10 * MIB })

    // publish a tiny real COG with its Item
    const tif = bin('tiny-cog.tif')
    const p1 = await publish(r, who, sdmItem('gadus-morhua-gam'), { data: cog() })
    expect(p1.status).toBe(200)
    expect(p1.headers.get('access-control-allow-origin')).toBe('*')
    const out1 = await body(p1)
    const dir = `community/${who.user}/models`
    expect(out1.item_id).toBe('gadus-morhua-gam')
    expect(out1.links).toEqual({
      item: `${STORAGE}/${dir}/items/gadus-morhua-gam.json`,
      collection: `${STORAGE}/${dir}/collection.json`,
      atlas: `https://oceanmetrics.io/atlas/?collection=${encodeURIComponent(`${STORAGE}/${dir}/collection.json`)}`,
      assets: { data: `${STORAGE}/${dir}/items/gadus-morhua-gam/surface.tif` },
    })
    expect(out1.quota_bytes).toBe(10 * MIB)

    // the bucket: the file byte for byte, the Item rewritten, the collection made
    const keys1 = await listBucket()
    expect(Object.keys(keys1).sort()).toEqual([`${dir}/collection.json`, `${dir}/items/gadus-morhua-gam.json`, `${dir}/items/gadus-morhua-gam/surface.tif`])
    const obj = await env.BUCKET.get(`${dir}/items/gadus-morhua-gam/surface.tif`)
    expect(new Uint8Array(await obj!.arrayBuffer())).toEqual(tif)
    expect(obj!.httpMetadata?.contentType).toBe(COG_TYPE)
    const item1 = await stored(`${dir}/items/gadus-morhua-gam.json`)
    expect(item1.assets.data).toMatchObject({
      href: out1.links.assets.data, type: COG_TYPE, 'file:size': tif.length, 'file:checksum': `1220${await sha256Of(tif)}`,
    })
    expect(item1.properties['om:review_status']).toBe('draft')
    expect(item1.properties['om:publisher']).toBe(who.user)
    expect(item1.collection).toBe('models')
    expect(item1.links.find((l: any) => l.rel === 'self').href).toBe(out1.links.item)
    expect(item1.links.find((l: any) => l.rel === 'license')).toBeTruthy()
    // what is stored is still a valid stac-sdm document
    expect(validateWith('sdm-1.1.0', item1).findings).toEqual([])
    const coll1 = await stored(`${dir}/collection.json`)
    expect(validateWith('sdm-1.1.0', coll1).findings).toEqual([])
    expect(coll1).toMatchObject({ type: 'Collection', id: 'models', license: 'CC-BY-4.0', 'om:item_count': 1, 'om:publisher': who.user })
    expect(coll1.extent).toEqual({ spatial: { bbox: [[-71, 40, -65, 45]] }, temporal: { interval: [['2019-01-01T00:00:00Z', '2019-01-01T00:00:00Z']] } })
    expect(coll1.summaries['sdm:method']).toEqual(['gam'])
    expect(coll1.links.filter((l: any) => l.rel === 'item')).toEqual([{ rel: 'item', href: './items/gadus-morhua-gam.json', type: 'application/geo+json', title: 'Gadus morhua, gadus-morhua-gam' }])

    // the bytes counted are the bytes stored
    // (the Items and their files; the collection.json the Worker keeps is not charged)
    const total = (k: Record<string, number>) => Object.entries(k).filter(([key]) => key.includes('/items/')).reduce((a, [, b]) => a + b, 0)
    expect(out1.used_bytes).toBe(total(keys1))
    expect(out1.bytes).toBe(keys1[`${dir}/items/gadus-morhua-gam.json`] + tif.length)
    const me1 = await body(await call(r, 'GET', '/v1/me', { token: who.token }))
    expect(me1).toMatchObject({ used_bytes: out1.used_bytes, items: 1 })

    // re-publish the same item: idempotent bytes, one item, one link
    r.clock.now = new Date('2026-12-02T09:05:00Z')
    const p2 = await publish(r, who, sdmItem('gadus-morhua-gam'), { data: cog() })
    expect(p2.status).toBe(200)
    const out2 = await body(p2)
    expect(out2.bytes).toBe(out1.bytes)
    expect(out2.used_bytes).toBe(out1.used_bytes)
    const item2 = await stored(`${dir}/items/gadus-morhua-gam.json`)
    expect(item2.properties.created).toBe('2026-12-02T09:00:00Z')
    expect(item2.properties.updated).toBe('2026-12-02T09:05:00Z')
    expect((await stored(`${dir}/collection.json`))['om:item_count']).toBe(1)
    expect(total(await listBucket())).toBe(out2.used_bytes)

    // a metadata-only re-publish keeps the stored file without sending it again
    const kept = sdmItem('gadus-morhua-gam', { assets: { data: { href: out1.links.assets.data, type: COG_TYPE, roles: ['data'] } } }, { 'sdm:method': 'gam' })
    const p2b = await publish(r, who, kept, {})
    expect(p2b.status).toBe(200)
    expect((await stored(`${dir}/items/gadus-morhua-gam.json`)).assets.data).toMatchObject({ 'file:size': tif.length, 'file:checksum': `1220${await sha256Of(tif)}` })
    expect((await body(p2b)).bytes).toBe(out1.bytes)

    // over the free quota: 402 with the upgrade url, and nothing written
    const big = tiffOf(10 * MIB)
    const before = await listBucket()
    const p3 = await publish(r, who, sdmItem('too-big'), { data: { bytes: big, filename: 'big.tif' } })
    expect(p3.status).toBe(402)
    expect(await body(p3)).toMatchObject({ error: 'quota_exceeded', quota_bytes: 10 * MIB, used_bytes: out2.used_bytes, upgrade_url: 'https://oceanmetrics.io/publish/upgrade/', tier: 'free' })
    expect(await listBucket()).toEqual(before)

    // the upgrade: a Checkout Session, then Stripe's webhook moves the plan
    const co = await call(r, 'POST', '/v1/billing/checkout', { token: who.token, json: { plan: 'small' } })
    expect(co.status).toBe(200)
    expect((await body(co)).url).toMatch(/^https:\/\/checkout\.stripe\.example\.org/)
    expect(r.net.stripe[0].form).toMatchObject({ mode: 'subscription', 'line_items[0][price]': 'price_small_dummy', client_reference_id: who.user, customer_email: 'modeller@example.org' })
    const wh = await stripeEvent(r, 'checkout.session.completed', { id: 'cs_test_1', mode: 'subscription', payment_status: 'paid', client_reference_id: who.user, customer: 'cus_test_1', subscription: 'sub_test_1', metadata: { user: who.user, plan: 'small' } })
    expect(wh.status).toBe(200)
    expect(await body(await call(r, 'GET', '/v1/me', { token: who.token }))).toMatchObject({ tier: 'small', quota_bytes: 1024 * MIB, plan_status: 'active', max_item_bytes: 90 * MIB })

    // now the same upload succeeds; it is larger than one part, so it went through R2's multipart upload
    expect(big.length).toBeGreaterThan(PART_BYTES)
    const p4 = await publish(r, who, sdmItem('too-big'), { data: { bytes: big, filename: 'big.tif' } })
    expect(p4.status).toBe(200)
    const bigObj = await env.BUCKET.get(`${dir}/items/too-big/big.tif`)
    expect(bigObj!.size).toBe(big.length)
    expect(bigObj!.customMetadata?.sha256).toBe(await sha256Of(big))
    expect((await stored(`${dir}/items/too-big.json`)).assets.data['file:checksum']).toBe(`1220${await sha256Of(big)}`)
    // nothing in flight is left, and no upload in flight was ever in the public bucket
    expect(await listUploads()).toEqual({})
    expect(Object.keys(await listBucket('_staging/'))).toEqual([])

    // delete it: the bytes come back
    const d = await call(r, 'DELETE', `/v1/collections/${who.user}/models/items/too-big`, { token: who.token })
    expect(d.status).toBe(200)
    const dOut = await body(d)
    expect(dOut.deleted).toBe('too-big')
    expect(dOut.released_bytes).toBeGreaterThan(big.length)
    const afterDelete = await listBucket()
    expect(Object.keys(afterDelete).filter((k) => k.includes('too-big'))).toEqual([])
    expect(dOut.used_bytes).toBe(total(afterDelete))
    expect((await stored(`${dir}/collection.json`)).links.filter((l: any) => l.rel === 'item')).toHaveLength(1)
    expect((await call(r, 'DELETE', `/v1/collections/${who.user}/models/items/too-big`, { token: who.token })).status).toBe(404)

    // review: the owner submits, a curator approves, the reviewed public collection holds a copy
    const s = await call(r, 'POST', `/v1/review/${who.user}/models/gadus-morhua-gam`, { token: who.token, json: { note: 'first model' } })
    expect(s.status).toBe(202)
    expect(await body(s)).toMatchObject({ status: 'submitted', item_id: 'gadus-morhua-gam' })
    expect((await stored(`${dir}/items/gadus-morhua-gam.json`)).properties['om:review_status']).toBe('submitted')
    const curator = await mint(r, 'curator', { curator: true, plan: 'internal' })
    expect((await call(r, 'GET', '/v1/review', { token: who.token })).status).toBe(403)
    const queue = await body(await call(r, 'GET', '/v1/review', { token: curator.token }))
    expect(queue.count).toBe(1)
    expect(queue.entries[0]).toMatchObject({ user: who.user, collection: 'models', item: 'gadus-morhua-gam', status: 'submitted', note: 'first model' })
    // the bucket is the community's own: nothing but the publisher's keys before the first approval, no catalog yet
    expect(Object.keys(await listBucket()).every((k) => k.startsWith(`${dir}/`))).toBe(true)
    const a = await call(r, 'POST', `/v1/review/${who.user}/models/gadus-morhua-gam/approve`, { token: curator.token, json: {} })
    expect(a.status).toBe(200)
    const rid = `${who.user}--models--gadus-morhua-gam`
    expect(await body(a)).toMatchObject({ status: 'approved', reviewed_id: rid, links: { collection: `${STORAGE}/community_reviewed/collection.json` } })
    const rItem = await stored(`community_reviewed/items/${rid}.json`)
    expect(rItem).toMatchObject({ id: rid, collection: 'community_reviewed' })
    expect(rItem.properties['om:review_status']).toBe('approved')
    expect(rItem.assets.data.href).toBe(`${STORAGE}/community_reviewed/items/${rid}/surface.tif`)
    expect(rItem.links.find((l: any) => l.rel === 'canonical').href).toBe(out1.links.item)
    expect(validateWith('sdm-1.1.0', rItem).findings).toEqual([])
    const copy = await env.BUCKET.get(`community_reviewed/items/${rid}/surface.tif`)
    expect(new Uint8Array(await copy!.arrayBuffer())).toEqual(tif)
    const rColl = await stored('community_reviewed/collection.json')
    expect(rColl).toMatchObject({ type: 'Collection', id: 'community_reviewed', 'om:item_count': 1 })
    expect(rColl.links.filter((l: any) => l.rel === 'item').map((l: any) => l.href)).toEqual([`./items/${rid}.json`])
    expect(validateWith('sdm-1.1.0', rColl).findings).toEqual([])
    // the first approval makes the bucket's catalog, the document the Atlas root links as a child: its one child is
    // the reviewed collection, and the collection points back at it
    const cat = await stored('catalog.json')
    expect(cat).toMatchObject({ type: 'Catalog', id: 'oceanmetrics-community', stac_version: '1.1.0' })
    expect(cat.links).toEqual([
      { rel: 'self', href: `${STORAGE}/catalog.json`, type: 'application/json' },
      { rel: 'root', href: './catalog.json', type: 'application/json' },
      { rel: 'child', href: './community_reviewed/collection.json', type: 'application/json', title: 'Community models (reviewed)' },
    ])
    expect(rColl.links.filter((l: any) => l.rel === 'root' || l.rel === 'parent').map((l: any) => l.href)).toEqual(['../catalog.json', '../catalog.json'])
    expect(rItem.links.find((l: any) => l.rel === 'root').href).toBe('../../catalog.json')
    // every key of the bucket is under one of its three roots; none starts with `atlas/`
    expect(Object.keys(await listBucket()).every((k) => k === 'catalog.json' || k.startsWith('community/') || k.startsWith('community_reviewed/'))).toBe(true)
    // the user's own collection was merged, not replaced: still one item, now approved
    expect((await stored(`${dir}/items/gadus-morhua-gam.json`)).properties['om:review_status']).toBe('approved')
    expect((await stored(`${dir}/collection.json`))['om:item_count']).toBe(1)
    // the reviewed copy is charged to nobody
    expect((await body(await call(r, 'GET', '/v1/me', { token: who.token }))).used_bytes).toBe(total(await listBucket(`${dir}/`)))

    // one Analytics Engine point per action, and none holds an address, a token or an ip
    const actions = r.points.map((p) => p.blobs[0])
    for (const a of ['signup', 'mail', 'confirm', 'me', 'publish', 'billing_checkout', 'billing_webhook', 'delete', 'review_submit', 'review_list', 'review_approve']) expect(actions, a).toContain(a)
    const logged = JSON.stringify(r.points)
    expect(logged).not.toContain('@')
    expect(logged).not.toContain(who.token)
    expect(logged).not.toContain('203.0.113.')
  })
})

describe('PUT refusals', () => {
  it('401 missing_token without a token, 401 invalid_token for an unknown or malformed one, 403 not_owner for another account', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const none = await publish(r, { user: 'alice', token: '' }, sdmItem('a'), { data: cog() })
    expect(none.status).toBe(401)
    expect(await body(none)).toMatchObject({ error: 'missing_token' })
    expect(none.headers.get('access-control-allow-origin')).toBe('*')
    const bad = await publish(r, { user: 'alice', token: 'omp_not_a_real_token_0123456789' }, sdmItem('a'), { data: cog() })
    expect(bad.status).toBe(401)
    expect(await body(bad)).toMatchObject({ error: 'invalid_token' })
    const malformed = await call(r, 'GET', '/v1/me', { headers: { authorization: 'Bearer x' } })
    expect(malformed.status).toBe(401)
    expect((await body(malformed)).error).toBe('invalid_token')
    const other = await publish(r, who, sdmItem('a'), { data: cog() }, { user: 'bob' })
    expect(other.status).toBe(403)
    expect((await body(other)).error).toBe('not_owner')
    expect(await listBucket()).toEqual({})
  })

  it('a disabled account is refused with 403 token_disabled', async () => {
    const r = rig()
    const who = await mint(r, 'alice', { disabled: true })
    const res = await call(r, 'GET', '/v1/me', { token: who.token })
    expect(res.status).toBe(403)
    expect((await body(res)).error).toBe('token_disabled')
  })

  it('422 invalid_item with a JSON Pointer for each problem; nothing is written', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const item = sdmItem('bad', {}, { 'sdm:method': undefined, 'sdm:response_type': 'likelihood', 'sdm:review_status': 'draft' })
    delete item.properties['sdm:method']
    const res = await publish(r, who, item, { data: cog() })
    expect(res.status).toBe(422)
    const out = await body(res)
    expect(out.error).toBe('invalid_item')
    const pointers = out.details.map((d: any) => d.pointer)
    expect(pointers).toContain('/properties/sdm:method')
    expect(pointers).toContain('/properties/sdm:response_type')
    expect(pointers).toContain('/properties/sdm:review_status')
    // errors[] is one line per problem, the pointer first
    expect(out.errors).toHaveLength(out.details.length)
    expect(out.errors).toContain("/properties/sdm:method: must have required property 'sdm:method'")
    // a closed vocabulary names its values, as the clients' own validation does; `message` is a headline that
    // repeats none of the list (both clients print it above the list: local end-to-end run, docs/local-e2e.md)
    expect(out.errors).toContain('/properties/sdm:response_type: must be one of: occurrence, range, suitability, probability, density, biomass, mixed, richness, uncertainty')
    expect(out.message).toBe(`the Item is not valid: ${out.details.length} problems, listed in errors`)
    for (const line of out.errors) expect(out.message).not.toContain(line)
    // only the Item's branch of the schema is reported: no Collection noise
    expect(pointers).not.toContain('/type')
    expect(await listBucket()).toEqual({})
  })

  it('422 when the id is not the path, the identifier is missing, or the item part is not JSON', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const f = form([['item', JSON.stringify(sdmItem('other-id'))], ['asset:data', cog()]])
    const res = await call(r, 'PUT', '/v1/collections/alice/models/items/this-id', { token: who.token, body: f.body, headers: { 'content-type': f.type } })
    expect(res.status).toBe(422)
    const one = await body(res)
    expect(one.details).toEqual([{ pointer: '/id', message: 'must equal the item of the path (this-id)', keyword: 'publish' }])
    expect(one.message).toBe('the Item is not valid: 1 problem, listed in errors')
    const noExt = await publish(r, who, sdmItem('a', { stac_extensions: [] }), { data: cog() })
    expect((await body(noExt)).details[0].pointer).toBe('/stac_extensions')
    const g = form([['item', '{not json'], ['asset:data', cog()]])
    const notJson = await call(r, 'PUT', '/v1/collections/alice/models/items/a', { token: who.token, body: g.body, headers: { 'content-type': g.type } })
    expect(notJson.status).toBe(422)
    expect((await body(notJson)).errors).toEqual(['(root): the item part is not JSON'])
  })

  it('a 1.0.0 Item is validated against the 1.0.0 schema: a 1.1.0 value is refused under the 1.0.0 identifier, accepted under 1.1.0', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const old = await publish(r, who, sdmItem('rich', { stac_extensions: [SDM_10] }, { 'sdm:response_type': 'richness', 'sdm:taxon': undefined }), { data: cog() })
    expect(old.status).toBe(422)
    expect((await body(old)).details.map((d: any) => d.pointer)).toContain('/properties/sdm:response_type')
    const ok10 = await publish(r, who, sdmItem('plain', { stac_extensions: [SDM_10] }), { data: cog() })
    expect(ok10.status).toBe(200)
    const ok11 = await publish(r, who, sdmItem('rich', {}, { 'sdm:response_type': 'richness' }), { data: cog() })
    expect(ok11.status).toBe(200)
    // a collection of 1.0.0 and 1.1.0 items names the newer identifier only, and validates
    const coll = await stored('community/alice/models/collection.json')
    expect(coll.stac_extensions).toEqual([SDM_11])
    expect(validateWith('sdm-1.1.0', coll).findings).toEqual([])
  })

  it('the released 1.1.0: an Item with valid sdm:areas and sdm:reviews publishes, and is stored with both as sent', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const areas = [
      { roles: ['background', 'mask'], title: 'Marine realms that hold at least one record', scheme: 'marine_realms', gazetteer: 'https://example.org/places', ids: ['marine_realms:3', 11], citation: 'Costello et al. (2017). https://doi.org/10.1038/s41467-017-01121-2' },
      { roles: ['mask'], scheme: 'iucn_range', asset: 'range' },
    ]
    const reviews = [
      { reviewer: { name: 'Josiah Carberry', id: 'https://orcid.org/0000-0002-1825-0097', affiliation: 'Example Marine Institute' }, date: '2026-11-20', rating: 4, comment: 'Core range is right.', version: '2' },
      { reviewer: { id: 'https://example.org/reviewers/r-0042' }, date: '2026-11-21T09:30:00Z' },
    ]
    const item = sdmItem('reviewed-cod', {}, { 'sdm:areas': areas, 'sdm:reviews': reviews })
    expect(validateWith('sdm-1.1.0', item).findings).toEqual([])
    const res = await publish(r, who, item, { data: cog() })
    expect(res.status).toBe(200)
    const doc = await stored('community/alice/models/items/reviewed-cod.json')
    expect(doc.properties['sdm:areas']).toEqual(areas)
    expect(doc.properties['sdm:reviews']).toEqual(reviews)
    expect(doc.stac_extensions).toContain(SDM_11)
    expect(validateWith('sdm-1.1.0', doc).findings).toEqual([])
    // the two fields are 1.1.0's: under the 1.0.0 identifier the closed namespace refuses them
    const old = await publish(r, who, sdmItem('old-cod', { stac_extensions: [SDM_10] }, { 'sdm:areas': areas, 'sdm:reviews': reviews }), { data: cog() })
    expect(old.status).toBe(422)
    expect((await body(old)).details.map((d: any) => d.pointer).sort()).toEqual(['/properties/sdm:areas', '/properties/sdm:reviews'])
  })

  it('422 for a review that holds a contact detail: an email address in reviewer.name is refused with a pointer to that field; nothing is written', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const withName = (name: string) => sdmItem('emailed', {}, { 'sdm:reviews': [{ reviewer: { name: 'Josiah Carberry' }, date: '2026-11-20' }, { reviewer: { name }, date: '2026-11-20' }] })
    const res = await publish(r, who, withName('reviewer@example.org'), { data: cog() })
    expect(res.status).toBe(422)
    const out = await body(res)
    expect(out.error).toBe('invalid_item')
    expect(out.details.map((d: any) => d.pointer)).toEqual(['/properties/sdm:reviews/1/reviewer/name'])
    expect(out.errors).toHaveLength(1)
    expect(out.errors[0]).toMatch(/^\/properties\/sdm:reviews\/1\/reviewer\/name: /)
    expect(out.message).toBe('the Item is not valid: 1 problem, listed in errors')
    expect(await listBucket()).toEqual({})
    expect(await listUploads()).toEqual({})
    // the same in the other two fields of a reviewer, and for an area that is not an Area Object
    const inId = await publish(r, who, sdmItem('emailed', {}, { 'sdm:reviews': [{ reviewer: { id: 'mailto:reviewer@example.org' }, date: '2026-11-20' }] }), { data: cog() })
    expect((await body(inId)).details.map((d: any) => d.pointer)).toContain('/properties/sdm:reviews/0/reviewer/id')
    const inAff = await publish(r, who, sdmItem('emailed', {}, { 'sdm:reviews': [{ reviewer: { affiliation: 'lab@example.org' }, date: '2026-11-20' }] }), { data: cog() })
    expect((await body(inAff)).details.map((d: any) => d.pointer)).toContain('/properties/sdm:reviews/0/reviewer/affiliation')
    const noRoles = await publish(r, who, sdmItem('emailed', {}, { 'sdm:areas': [{ scheme: 'marine_realms' }] }), { data: cog() })
    expect(noRoles.status).toBe(422)
    expect((await body(noRoles)).details.map((d: any) => d.pointer)).toEqual(['/properties/sdm:areas/0/roles'])
    // the same name without the address is fine
    expect((await publish(r, who, withName('R. Viewer'), { data: cog() })).status).toBe(200)
  })

  it('422 when the bytes are not what the asset type says (wrong magic bytes); nothing is written and staging is empty', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const res = await publish(r, who, sdmItem('fake'), { data: { bytes: PNG, filename: 'surface.tif' } })
    expect(res.status).toBe(422)
    const out = await body(res)
    expect(out.error).toBe('invalid_item')
    expect(out.details[0]).toMatchObject({ pointer: '/assets/data', keyword: 'magic' })
    expect(out.errors[0]).toMatch(/^\/assets\/data: the file does not start as image\/tiff should/)
    expect(await listBucket()).toEqual({})
  })

  it('422 for a media type that is not hosted, an asset part the item does not have, and an asset with neither a file nor an https href', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const rds = sdmItem('m', { assets: { data: { href: './s.tif', type: COG_TYPE }, model: { href: './model.rds', type: 'application/octet-stream' } } })
    const a = await publish(r, who, rds, { data: cog(), model: { bytes: utf8('X\n'), filename: 'model.rds' } })
    expect(a.status).toBe(422)
    expect((await body(a)).details[0]).toMatchObject({ pointer: '/assets/model/type', keyword: 'enum' })
    const b = await publish(r, who, sdmItem('m'), { data: cog(), extra: cog() })
    expect((await body(b)).details[0].pointer).toBe('/assets/extra')
    const c = await publish(r, who, sdmItem('m'), {})
    expect(c.status).toBe(422)
    expect((await body(c)).details[0].pointer).toBe('/assets/data/href')
    // an asset hosted elsewhere stays where it is and costs nothing
    const ext = sdmItem('m', { assets: { data: { href: './s.tif', type: COG_TYPE }, model: { href: 'https://example.org/models/model.rds', type: 'application/octet-stream', roles: ['model'] } } })
    const d = await publish(r, who, ext, { data: cog() })
    expect(d.status).toBe(200)
    expect((await stored('community/alice/models/items/m.json')).assets.model.href).toBe('https://example.org/models/model.rds')
    expect(await listUploads()).toEqual({})
  })

  it('a second asset that fails leaves the first unwritten: a publish is all or nothing', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    expect((await publish(r, who, sdmItem('two'), { data: cog() })).status).toBe(200)
    const before = await listBucket()
    const item = sdmItem('two', { assets: { data: { href: './new.tif', type: COG_TYPE }, fig: { href: './fig.png', type: 'image/png', roles: ['diagnostic'] } } })
    const res = await publish(r, who, item, { data: { bytes: tiffOf(5000), filename: 'new.tif' }, fig: { bytes: utf8('not a png'), filename: 'fig.png' } })
    expect(res.status).toBe(422)
    expect((await body(res)).details[0].pointer).toBe('/assets/fig')
    expect(await listBucket()).toEqual(before)
  })

  it('413 too_large over the per-item ceiling, refused from Content-Length before the body is read', async () => {
    const r = rig({ MAX_ITEM_BYTES: String(2 * MIB) })
    const who = await mint(r, 'alice', { plan: 'internal' })
    const f = form([['item', JSON.stringify(sdmItem('huge'))], ['asset:data', { bytes: tiffOf(16), filename: 'x.tif' }]])
    const res = await call(r, 'PUT', '/v1/collections/alice/models/items/huge', { token: who.token, body: f.body, headers: { 'content-type': f.type, 'content-length': String(50 * MIB) } })
    expect(res.status).toBe(413)
    expect(await body(res)).toMatchObject({ error: 'too_large', max_item_bytes: 2 * MIB })
    // and while streaming, when the form does not say its length
    const res2 = await publish(r, who, sdmItem('huge'), { data: { bytes: tiffOf(2 * MIB + 5), filename: 'x.tif' } }, { noLength: true })
    expect(res2.status).toBe(413)
    expect((await body(res2)).error).toBe('too_large')
    expect(await listBucket()).toEqual({})
    expect((await body(await call(r, 'GET', '/v1/me', { token: who.token }))).max_item_bytes).toBe(2 * MIB)
  })

  it('402 while streaming, without Content-Length: the quota is enforced before any public key is written', async () => {
    const r = rig({ PLANS: JSON.stringify({ free: { quota_bytes: 4000 } }) })
    const who = await mint(r, 'alice')
    expect((await publish(r, who, sdmItem('a'), { data: cog() }, { noLength: true })).status).toBe(200)
    const before = await listBucket()
    const res = await publish(r, who, sdmItem('b'), { data: { bytes: tiffOf(3000), filename: 'b.tif' } }, { noLength: true })
    expect(res.status).toBe(402)
    expect(await body(res)).toMatchObject({ error: 'quota_exceeded', quota_bytes: 4000, upgrade_url: 'https://oceanmetrics.io/contact/' })
    expect(await listBucket()).toEqual(before)
    // re-publishing item a itself still fits: its own bytes are released first
    expect((await publish(r, who, sdmItem('a'), { data: cog() }, { noLength: true })).status).toBe(200)
  })

  it('402 from the exact count at the end: a metadata-only re-publish whose Item grew past the quota; the stored Item stays as it was', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const first = await body(await publish(r, who, sdmItem('a'), { data: cog() }))
    // the quota is now what is stored, plus 100 bytes
    r.env.PLANS = JSON.stringify({ free: { quota_bytes: first.used_bytes + 100 } })
    const kept = (props: Record<string, unknown>) => sdmItem('a', { assets: { data: { href: first.links.assets.data, type: COG_TYPE, roles: ['data'] } } }, props)
    const before = await stored('community/alice/models/items/a.json')
    const grown = await publish(r, who, kept({ description: 'x'.repeat(600) }), {})
    expect(grown.status).toBe(402)
    expect(await body(grown)).toMatchObject({ error: 'quota_exceeded', quota_bytes: first.used_bytes + 100, used_bytes: first.used_bytes })
    expect(await stored('community/alice/models/items/a.json')).toEqual(before)
    // fifty bytes more still fit
    expect((await publish(r, who, kept({ description: 'x'.repeat(30) }), {})).status).toBe(200)
  })

  it('400 for a body that is not multipart, a form without an item part first, or an unknown part; 400 bad_path for unsafe names', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const plain = await call(r, 'PUT', '/v1/collections/alice/models/items/a', { token: who.token, json: sdmItem('a') })
    expect(plain.status).toBe(400)
    const f = form([['asset:data', cog()], ['item', JSON.stringify(sdmItem('a'))]])
    const order = await call(r, 'PUT', '/v1/collections/alice/models/items/a', { token: who.token, body: f.body, headers: { 'content-type': f.type } })
    expect(order.status).toBe(400)
    expect((await body(order)).error).toBe('bad_request')
    const g = form([['item', JSON.stringify(sdmItem('a'))], ['cog', cog()]])
    expect((await call(r, 'PUT', '/v1/collections/alice/models/items/a', { token: who.token, body: g.body, headers: { 'content-type': g.type } })).status).toBe(400)
    for (const p of ['/v1/collections/Alice/models/items/a', '/v1/collections/alice/a--b/items/a', '/v1/collections/alice/models/items/a%2Fb', '/v1/collections/alice/models/items/..'])
      expect((await call(r, 'PUT', p, { token: who.token })).status, p).toBe(400)
    expect(await listBucket()).toEqual({})
  })
})

describe('assets', () => {
  it('several assets in one publish: COG, Parquet, a figure, a report and a diagnostics bundle, each with size and checksum', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const bundle = { response_curves: [{ predictor: 'depth', x: [0, 100], y: [0.1, 0.9] }] }
    const svg = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>'
    const item = sdmItem('full', {
      links: [{ rel: 'describedby', href: './odmap.csv' }],
      assets: {
        data: { href: './surface.tif', type: COG_TYPE, roles: ['data'] },
        cells: { href: './cells.parquet', type: 'application/vnd.apache.parquet', roles: ['data'], 'sdm:spatial_key': { column: 'cell_id', scheme: 'h3', resolution: 5 }, 'sdm:of': 'data' },
        roc: { href: './roc.png', type: 'image/png', roles: ['diagnostic'], 'sdm:diagnostic': 'roc' },
        curve: { href: './curve.svg', type: 'image/svg+xml', roles: ['diagnostic'], 'sdm:diagnostic': 'response_curve', 'sdm:predictor': 'depth' },
        diagnostics: { href: './diagnostics.json', type: 'application/json', roles: ['diagnostic'], 'sdm:diagnostic': 'bundle' },
        odmap: { href: './odmap.csv', type: 'text/csv', roles: ['report'], 'sdm:report_standard': 'odmap' },
      },
    })
    const files = {
      data: cog(),
      cells: { bytes: bin('tiny.parquet'), filename: 'cells.parquet' },
      roc: { bytes: PNG, filename: 'roc.png' },
      curve: { bytes: utf8(svg), filename: 'curve.svg' },
      diagnostics: { bytes: utf8(JSON.stringify(bundle)), filename: 'diagnostics.json' },
      odmap: { bytes: utf8('section,element,value\nOverview,Authorship,Ocean Metrics\n'), filename: 'odmap.csv' },
    }
    const res = await publish(r, who, item, files)
    expect(res.status).toBe(200)
    const out = await body(res)
    const dir = 'community/alice/models/items/full'
    expect(Object.keys(out.links.assets).sort()).toEqual(['cells', 'curve', 'data', 'diagnostics', 'odmap', 'roc'])
    const doc = await stored(`${dir}.json`)
    for (const [k, f] of Object.entries(files)) {
      expect(doc.assets[k].href, k).toBe(`${STORAGE}/${dir}/${f.filename}`)
      expect(doc.assets[k]['file:size'], k).toBe(f.bytes.length)
      expect(doc.assets[k]['file:checksum'], k).toBe(`1220${await sha256Of(f.bytes)}`)
      expect((await env.BUCKET.head(`${dir}/${f.filename}`))!.size, k).toBe(f.bytes.length)
    }
    expect((await env.BUCKET.head(`${dir}/odmap.csv`))!.httpMetadata?.contentType).toBe('text/csv; charset=utf-8')
    // a link that pointed at an asset's file follows it to its public url
    expect(doc.links.find((l: any) => l.rel === 'describedby').href).toBe(`${STORAGE}/${dir}/odmap.csv`)
    expect(doc.stac_extensions).toContain('https://stac-extensions.github.io/file/v2.1.0/schema.json')
    expect(validateWith('sdm-1.1.0', doc).findings).toEqual([])
    expect(out.bytes).toBe(Object.values(await listBucket(`${dir}`)).reduce((a, b) => a + b, 0))
  })

  it('a re-publish with fewer assets removes the files it no longer names', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const two = sdmItem('x', { assets: { data: { href: './s.tif', type: COG_TYPE }, roc: { href: './roc.png', type: 'image/png', roles: ['diagnostic'] } } })
    expect((await publish(r, who, two, { data: cog(), roc: { bytes: PNG, filename: 'roc.png' } })).status).toBe(200)
    expect(Object.keys(await listBucket('community/alice/models/items/x/')).sort()).toEqual(['community/alice/models/items/x/roc.png', 'community/alice/models/items/x/surface.tif'])
    expect((await publish(r, who, sdmItem('x'), { data: { ...cog(), filename: 'renamed.tif' } })).status).toBe(200)
    expect(Object.keys(await listBucket('community/alice/models/items/x/'))).toEqual(['community/alice/models/items/x/renamed.tif'])
  })

  it('422 for a diagnostics bundle that fails its schema or the equal-length checks, an SVG with a script, JSON that does not parse, a truncated Parquet', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const withAsset = (key: string, asset: Record<string, unknown>) => sdmItem('d', { assets: { data: { href: 'https://example.org/s.tif', type: COG_TYPE }, [key]: asset } })
    const bundleAsset = { href: './d.json', type: 'application/json', roles: ['diagnostic'], 'sdm:diagnostic': 'bundle' }
    const unequal = await publish(r, who, withAsset('diag', bundleAsset), { diag: { bytes: utf8(JSON.stringify({ response_curves: [{ predictor: 'depth', x: [0, 1, 2], y: [0.1, 0.9] }] })), filename: 'd.json' } })
    expect(unequal.status).toBe(422)
    expect((await body(unequal)).errors[0]).toBe('/assets/diag: diagnostics bundle /response_curves/0/y: length 2, expected 3 (as x)')
    const empty = await publish(r, who, withAsset('diag', bundleAsset), { diag: { bytes: utf8('{"title":"nothing"}'), filename: 'd.json' } })
    expect(empty.status).toBe(422)
    const script = await publish(r, who, withAsset('fig', { href: './f.svg', type: 'image/svg+xml' }), { fig: { bytes: utf8('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), filename: 'f.svg' } })
    expect(script.status).toBe(422)
    expect((await body(script)).errors[0]).toMatch(/active content/)
    const notJson = await publish(r, who, withAsset('j', { href: './j.json', type: 'application/json' }), { j: { bytes: utf8('{"a":'), filename: 'j.json' } })
    expect(notJson.status).toBe(422)
    const cut = bin('tiny.parquet').slice(0, 100)
    const parquet = await publish(r, who, withAsset('t', { href: './t.parquet', type: 'application/vnd.apache.parquet' }), { t: { bytes: cut, filename: 't.parquet' } })
    expect(parquet.status).toBe(422)
    expect((await body(parquet)).errors[0]).toMatch(/does not end as application\/vnd\.apache\.parquet should/)
    expect(await listBucket()).toEqual({})
  })

  it('422 when file:size or file:checksum in the Item is not what arrived', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const size = await publish(r, who, sdmItem('c', { assets: { data: { href: './s.tif', type: COG_TYPE, 'file:size': 7 } } }), { data: cog() })
    expect((await body(size)).details[0].pointer).toBe('/assets/data/file:size')
    const sum = await publish(r, who, sdmItem('c', { assets: { data: { href: './s.tif', type: COG_TYPE, 'file:checksum': `1220${'0'.repeat(64)}` } } }), { data: cog() })
    expect(sum.status).toBe(422)
    expect((await body(sum)).details[0].pointer).toBe('/assets/data/file:checksum')
    const right = await publish(r, who, sdmItem('c', { assets: { data: { href: './s.tif', type: COG_TYPE, 'file:size': bin('tiny-cog.tif').length, 'file:checksum': `1220${await sha256Of(bin('tiny-cog.tif'))}` } } }), { data: cog() })
    expect(right.status).toBe(200)
  })

  it('the optional collection part sets the descriptive fields; the Worker keeps the id, the extent and the item links', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const coll = { type: 'Collection', id: 'models', stac_extensions: [SDM_11], title: 'Cod models', description: 'Gadus morhua, 2019', license: 'CC0-1.0', keywords: ['cod'],
      'sdm:response_type': 'probability', 'sdm:method': 'gam', 'sdm:source_authority': 'Example Marine Institute', 'sdm:temporal_interval': 'static',
      extent: { spatial: { bbox: [[0, 0, 1, 1]] }, temporal: { interval: [[null, null]] } }, links: [{ rel: 'item', href: './elsewhere.json' }, { rel: 'license', href: 'https://creativecommons.org/publicdomain/zero/1.0/' }] }
    const res = await publish(r, who, sdmItem('a'), { data: cog() }, { extra: [['collection', JSON.stringify(coll)]] })
    expect(res.status).toBe(200)
    const doc = await stored('community/alice/models/collection.json')
    expect(doc).toMatchObject({ id: 'models', title: 'Cod models', license: 'CC0-1.0', keywords: ['cod'], 'sdm:method': 'gam', 'om:publisher': 'alice', 'om:item_count': 1 })
    expect(doc.extent.spatial.bbox).toEqual([[-71, 40, -65, 45]])
    expect(doc.links.filter((l: any) => l.rel === 'item').map((l: any) => l.href)).toEqual(['./items/a.json'])
    expect(doc.links.some((l: any) => l.rel === 'license')).toBe(true)
    expect(validateWith('sdm-1.1.0', doc).findings).toEqual([])
    // a collection part that breaks the schema is refused with the item
    const bad = await publish(r, who, sdmItem('b'), { data: cog() }, { extra: [['collection', JSON.stringify({ ...coll, 'sdm:method': undefined })]] })
    expect(bad.status).toBe(422)
    expect((await body(bad)).details.map((d: any) => d.pointer)).toContain('/sdm:method')
    expect(Object.keys(await listBucket()).some((k) => k.includes('/b'))).toBe(false)
  })
})

describe('review', () => {
  it('a re-publish puts a submitted item back to draft and out of the queue; reject after approve takes the reviewed copy down', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const curator = await mint(r, 'curator', { curator: true })
    await publish(r, who, sdmItem('a'), { data: cog() })
    expect((await call(r, 'POST', '/v1/review/alice/models/a', { token: who.token })).status).toBe(202)
    await publish(r, who, sdmItem('a'), { data: cog() })
    expect((await body(await call(r, 'GET', '/v1/review', { token: curator.token }))).count).toBe(0)
    expect((await call(r, 'POST', '/v1/review/alice/models/a/approve', { token: curator.token })).status).toBe(404)
    // submit again, approve, then take it down
    await call(r, 'POST', '/v1/review/alice/models/a', { token: who.token })
    expect((await call(r, 'POST', '/v1/review/alice/models/a/approve', { token: who.token })).status).toBe(403)
    expect((await call(r, 'POST', '/v1/review/alice/models/a/approve', { token: curator.token })).status).toBe(200)
    expect((await call(r, 'POST', '/v1/review/alice/models/a/approve', { token: curator.token })).status).toBe(409)
    expect(Object.keys(await listBucket('community_reviewed/')).sort()).toEqual(['community_reviewed/collection.json', 'community_reviewed/items/alice--models--a.json', 'community_reviewed/items/alice--models--a/surface.tif'])
    // the owner deleting the original does not remove the reviewed copy
    expect((await call(r, 'DELETE', '/v1/collections/alice/models/items/a', { token: who.token })).status).toBe(200)
    expect(Object.keys(await listBucket('community_reviewed/'))).toHaveLength(3)
    const rej = await call(r, 'POST', '/v1/review/alice/models/a/reject', { token: curator.token, json: { reason: 'takedown request' } })
    expect(rej.status).toBe(200)
    expect(Object.keys(await listBucket('community_reviewed/'))).toEqual(['community_reviewed/collection.json'])
    expect((await stored('community_reviewed/collection.json'))['om:item_count']).toBe(0)
    // the catalog a second approval finds is kept, with its one child link: a link another hand added stays
    const catalog = await stored('catalog.json')
    expect(catalog.links.filter((l: any) => l.rel === 'child')).toHaveLength(1)
    await env.BUCKET.put('catalog.json', JSON.stringify({ ...catalog, links: [...catalog.links, { rel: 'related', href: 'https://example.org/about' }] }))
    await publish(r, who, sdmItem('b'), { data: cog() })
    await call(r, 'POST', '/v1/review/alice/models/b', { token: who.token })
    expect((await call(r, 'POST', '/v1/review/alice/models/b/approve', { token: curator.token })).status).toBe(200)
    const after = (await stored('catalog.json')).links
    expect(after.filter((l: any) => l.rel === 'child')).toEqual([{ rel: 'child', href: './community_reviewed/collection.json', type: 'application/json', title: 'Community models (reviewed)' }])
    expect(after.some((l: any) => l.rel === 'related')).toBe(true)
    const all = await body(await call(r, 'GET', '/v1/review?status=all', { token: curator.token }))
    expect(all.entries[0]).toMatchObject({ status: 'rejected', decided_by: 'curator', reason: 'takedown request' })
    expect((await call(r, 'POST', '/v1/review/alice/models/missing', { token: who.token })).status).toBe(404)
  })
})

describe('the API surface', () => {
  it('CORS on every response, preflight included; unknown routes are 404 and wrong methods 405, as JSON errors', async () => {
    const r = rig()
    const pre = await call(r, 'OPTIONS', '/v1/collections/a/b/items/c', { headers: { origin: 'https://example.org', 'access-control-request-method': 'PUT' } })
    expect(pre.status).toBe(204)
    expect(pre.headers.get('access-control-allow-origin')).toBe('*')
    expect(pre.headers.get('access-control-allow-methods')).toContain('PUT')
    expect(pre.headers.get('access-control-allow-headers')).toContain('authorization')
    const nf = await call(r, 'GET', '/v1/nope')
    expect(nf.status).toBe(404)
    expect(await body(nf)).toMatchObject({ error: 'not_found' })
    expect(nf.headers.get('access-control-allow-origin')).toBe('*')
    const wrong = await call(r, 'POST', '/v1/me')
    expect(wrong.status).toBe(405)
    expect(wrong.headers.get('allow')).toBe('GET, OPTIONS')
    expect((await body(wrong)).error).toBe('method_not_allowed')
  })

  it('GET /v1/health says how the Worker is set up and which spec it validates with; GET /v1/plans lists the plans', async () => {
    const r = rig()
    const h = await body(await call(r, 'GET', '/v1/health'))
    expect(h).toMatchObject({ ok: true, service: 'om-sdm-publish', signup: 'open', billing: 'off', provider: 'resend', turnstile: 'skipped', keyed: true, bound: true, plans_ok: true })
    expect(h.identifiers).toContain(SDM_10)
    expect(h.schemas).toContain('sdm-1.0.0')
    // where the Worker says it is reached and its public bucket is read, and that signup may run here
    expect(h).toMatchObject({ version: '0.2.0', api_base: API, storage: STORAGE, signup_ok: true, signup_problems: [], config_ok: true })
    // the released 1.1.0 is what it validates with
    expect(h.spec).toMatchObject({ version: '1.1.0', branch: 'main', dirty: false })
    expect(h.identifiers).toContain(SDM_11)
    const p = await body(await call(r, 'GET', '/v1/plans'))
    expect(p).toMatchObject({ billing: 'off', upgrade_url: 'https://oceanmetrics.io/contact/', contact_url: 'https://oceanmetrics.io/contact/', currency: 'usd', period: 'year', max_item_bytes: 90 * MIB })
    expect(p.plans.map((x: any) => [x.plan, x.label, x.quota_bytes, x.usd_per_year, x.for_sale])).toEqual([
      ['free', 'Free', 10 * MIB, 0, false],
      ['starter', 'Starter', 100 * MIB, 5, false],
      ['small', 'Small', 1024 * MIB, 30, false],
      ['large', 'Large', 10 * 1024 * MIB, 100, false],
      ['xlarge', 'Extra large', 100 * 1024 * MIB, 500, false],
      ['institution', 'Institution', null, undefined, false],
    ])
    // institution is by invoice: a contact address, no price and no checkout; internal is not listed
    expect(p.plans.at(-1)).toEqual({ plan: 'institution', label: 'Institution', quota_bytes: null, unlimited: false, max_item_bytes: 90 * MIB, for_sale: false, contact: true, contact_url: 'https://oceanmetrics.io/contact/' })
    expect(p.plans.filter((x: any) => x.contact)).toHaveLength(1)
    expect(p.plans.every((x: any) => x.max_item_bytes <= 90 * MIB)).toBe(true)
    // with billing on, the plans that have a price id are for sale and no other
    const sold = await body(await call(rig({ BILLING: 'stripe', PLANS: JSON.stringify({ starter: { price: 'price_starter_dummy' }, institution: { price: 'price_institution_dummy' } }) }), 'GET', '/v1/plans'))
    expect(sold.plans.filter((x: any) => x.for_sale).map((x: any) => x.plan)).toEqual(['starter'])
    expect(sold.upgrade_url).toBe('https://oceanmetrics.io/publish/upgrade/')
    expect(API).toBe('https://publish.example.org')
  })

  it('a Worker deployed without its bindings answers 503 not_configured', async () => {
    const r = rig()
    const res = await call({ ...r, env: { ...r.env, BUCKET: undefined, PUBLISH: undefined } as any }, 'GET', '/v1/me')
    expect(res.status).toBe(503)
    expect((await body(res)).error).toBe('not_configured')
  })

  it('an unlimited plan reports its quota as a number, so a client can subtract', async () => {
    const r = rig()
    const who = await mint(r, 'staff', { plan: 'internal' })
    const m = await body(await call(r, 'GET', '/v1/me', { token: who.token }))
    expect(m).toMatchObject({ tier: 'internal', unlimited: true, quota_bytes: Number.MAX_SAFE_INTEGER, max_item_bytes: 90 * MIB })
    expect(m.quota_bytes - m.used_bytes).toBeGreaterThan(0)
  })
})

describe('the local storage route (wrangler dev only)', () => {
  const at = (r: ReturnType<typeof rig>, url: string, method = 'GET') => handle(new Request(url, { method }), r.env, r.deps)

  it('serves the bucket under /_storage/ on 127.0.0.1 or localhost when LOCAL_STORAGE is 1, with the stored type', async () => {
    const r = rig({ LOCAL_STORAGE: '1', OM_STORAGE: 'http://127.0.0.1:8799/_storage' })
    const who = await mint(r, 'alice')
    const out = await body(await publish(r, who, sdmItem('cod'), { data: cog() }))
    expect(out.links.assets.data).toBe('http://127.0.0.1:8799/_storage/community/alice/models/items/cod/surface.tif')
    const file = await at(r, out.links.assets.data)
    expect(file.status).toBe(200)
    expect(file.headers.get('content-type')).toBe(COG_TYPE)
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bin('tiny-cog.tif'))
    const item = await at(r, out.links.item)
    expect(item.headers.get('content-type')).toBe('application/geo+json')
    expect((await item.json() as any).id).toBe('cod')
    const head = await at(r, out.links.assets.data.replace('127.0.0.1', 'localhost'), 'HEAD')
    expect([head.status, head.headers.get('content-length'), await head.text()]).toEqual([200, String(bin('tiny-cog.tif').length), ''])
    expect((await at(r, 'http://127.0.0.1:8799/_storage/community/alice/models/items/none.tif')).status).toBe(404)
    const put = await at(r, out.links.assets.data, 'PUT')
    expect([put.status, put.headers.get('allow')]).toEqual([405, 'GET, OPTIONS'])
    // the private bucket (uploads in flight, leases) is not behind it
    await env.UPLOADS.put('_leases/publish/alice', 'x')
    expect((await at(r, 'http://127.0.0.1:8799/_storage/_leases/publish/alice')).status).toBe(404)
  })

  it('is not there without the variable, nor on any other host with it', async () => {
    const off = rig()
    const who = await mint(off, 'alice')
    await publish(off, who, sdmItem('cod'), { data: cog() })
    const path = '/_storage/community/alice/models/items/cod/surface.tif'
    const closed = await at(off, `http://127.0.0.1:8799${path}`)
    expect([closed.status, (await body(closed)).error]).toEqual([404, 'not_found'])
    const on = rig({ LOCAL_STORAGE: '1' })
    for (const host of ['https://publish.example.org', 'https://publish.oceanmetrics.io', 'http://127.0.0.1.example.org']) {
      const res = await at(on, `${host}${path}`)
      expect([host, res.status, (await body(res)).error]).toEqual([host, 404, 'not_found'])
    }
    expect((await at(rig({ LOCAL_STORAGE: 'true' }), `http://127.0.0.1:8799${path}`)).status).toBe(404)
  })
})
