// assets that share an href are one file: a table holding a mean and its uncertainty is two assets told apart by
// `sdm:value_column`. it is sent once, stored once, counted once, and every asset that named it gets the stored url
import { afterEach, describe, expect, it } from 'vitest'
import { env, reset } from 'cloudflare:test'
import { validateWith } from '../src/validate'
import { STORAGE, bin, body, call, listBucket, listUploads, mint, publish, rig, sdmItem, sha256Of, stored } from './helpers'

afterEach(async () => { await reset() })

const PARQUET = 'application/vnd.apache.parquet'
const table = () => ({ bytes: bin('tiny.parquet'), filename: 'cells.parquet', type: PARQUET })
const key = { column: 'cell_id', scheme: 'h3', resolution: 5 }
/** the Item of the spec's `sdm:value_column` example: two assets, one file */
const shared = (id: string, href = './cells.parquet', over: Record<string, unknown> = {}) => sdmItem(id, {
  assets: {
    data: { href, type: PARQUET, roles: ['data'], 'sdm:spatial_key': key, 'sdm:value_column': 'mean' },
    uncertainty: { href, type: PARQUET, roles: ['uncertainty'], 'sdm:spatial_key': key, 'sdm:value_column': 'se', 'sdm:uncertainty_type': 'se', 'sdm:of': 'data', ...over },
  },
})
const DIR = 'atlas/community/alice/models/items'
const charged = async () => Object.entries(await listBucket()).filter(([k]) => k.includes('/items/')).reduce((n, [, size]) => n + size, 0)

describe('assets that share an href', () => {
  it('one part, named for the first key: stored once, and every asset that shared the href gets the stored url, size and checksum', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const res = await publish(r, who, shared('cod'), { data: table() })
    expect(res.status).toBe(200)
    const out = await body(res)
    const url = `${STORAGE}/${DIR}/cod/cells.parquet`
    expect(out.links.assets).toEqual({ data: url, uncertainty: url })
    // one object for the two assets
    expect(Object.keys(await listBucket(`${DIR}/cod/`))).toEqual([`${DIR}/cod/cells.parquet`])
    const doc = await stored(`${DIR}/cod.json`)
    const file = { href: url, 'file:size': table().bytes.length, 'file:checksum': `1220${await sha256Of(table().bytes)}` }
    expect(doc.assets.data).toMatchObject({ ...file, 'sdm:value_column': 'mean' })
    expect(doc.assets.uncertainty).toMatchObject({ ...file, 'sdm:value_column': 'se', 'sdm:of': 'data' })
    expect(validateWith('sdm-1.1.0', doc).findings).toEqual([])
    // counted once: the Item and one file
    const sizes = await listBucket(`${DIR}/`)
    expect(out.bytes).toBe(sizes[`${DIR}/cod.json`] + table().bytes.length)
    expect(out.used_bytes).toBe(await charged())
    expect((await body(await call(r, 'GET', '/v1/me', { token: who.token }))).used_bytes).toBe(out.bytes)
    expect(await listUploads()).toEqual({})
  })

  it('the part may come under any one of the sharing keys', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const res = await publish(r, who, shared('cod'), { uncertainty: table() })
    expect(res.status).toBe(200)
    const out = await body(res)
    expect(out.links.assets.data).toBe(out.links.assets.uncertainty)
    expect(Object.keys(await listBucket(`${DIR}/cod/`))).toHaveLength(1)
  })

  it('a second part for a later key is accepted and ignored when it is the same bytes: still one object, counted once', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const once = await body(await publish(r, who, shared('one'), { data: table() }))
    const res = await publish(r, who, shared('two'), { data: table(), uncertainty: { ...table(), filename: 'copy.parquet' } })
    expect(res.status).toBe(200)
    const out = await body(res)
    expect(Object.keys(await listBucket(`${DIR}/two/`))).toEqual([`${DIR}/two/cells.parquet`])
    expect(out.links.assets.uncertainty).toBe(`${STORAGE}/${DIR}/two/cells.parquet`)
    expect(out.bytes).toBe(once.bytes)
    expect(out.used_bytes).toBe(await charged())
    expect(await listUploads()).toEqual({})
  })

  it('422 with a pointer to the later asset when its part is not the same bytes (longer, shorter, or one byte changed); nothing is written', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const changed = bin('tiny.parquet'); changed[10] ^= 0xff
    const longer = new Uint8Array(table().bytes.length + 1); longer.set(table().bytes)
    for (const bytes of [changed, longer, table().bytes.slice(0, 50)]) {
      const res = await publish(r, who, shared('cod'), { data: table(), uncertainty: { bytes, filename: 'other.parquet' } })
      expect(res.status).toBe(422)
      const out = await body(res)
      expect(out.error).toBe('invalid_item')
      expect(out.details).toHaveLength(1)
      expect(out.details[0].pointer).toBe('/assets/uncertainty')
      expect(out.errors[0]).toMatch(/^\/assets\/uncertainty: shares its href with asset data, but the file sent for it is not the same bytes/)
    }
    // the same key twice is still refused
    const f = await publish(r, who, shared('cod'), { data: table() }, { extra: [['asset:data', table()]] })
    expect(f.status).toBe(422)
    expect(await listBucket()).toEqual({})
    expect(await listUploads()).toEqual({})
  })

  it('quota: a file two assets share fits where it fits once; it is not charged twice, with one part or with two', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const size = (await body(await publish(r, who, shared('probe'), { data: table() }))).bytes
    expect((await call(r, 'DELETE', '/v1/collections/alice/models/items/probe', { token: who.token })).status).toBe(200)
    // room for the Item and the file once, not for the file twice
    expect(table().bytes.length).toBeGreaterThan(100)
    r.env.PLANS = JSON.stringify({ free: { quota_bytes: size + 100 } })
    const sends: Record<string, ReturnType<typeof table>>[] = [{ data: table() }, { data: table(), uncertainty: table() }]
    for (const files of sends) {
      const res = await publish(r, who, shared('probe'), files, { noLength: true })
      expect(res.status).toBe(200)
      expect(await body(res)).toMatchObject({ bytes: size, used_bytes: size, quota_bytes: size + 100 })
    }
    // two assets with two files are charged for two
    const two = sdmItem('probe', { assets: { ...shared('probe').assets, uncertainty: { ...shared('probe').assets.uncertainty, href: './se.parquet' } } })
    const res = await publish(r, who, two, { data: table(), uncertainty: { ...table(), filename: 'se.parquet' } }, { noLength: true })
    expect(res.status).toBe(402)
    expect(await charged()).toBe(size)
  })

  it('declared file:size and file:checksum on a sharing asset must be the stored file\'s; a sharing asset of another media type is refused', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const right = { 'file:size': table().bytes.length, 'file:checksum': `1220${await sha256Of(table().bytes)}` }
    expect((await publish(r, who, shared('cod', './cells.parquet', right), { data: table() })).status).toBe(200)
    const size = await publish(r, who, shared('cod', './cells.parquet', { 'file:size': 7 }), { data: table() })
    expect((await body(size)).details.map((d: any) => d.pointer)).toEqual(['/assets/uncertainty/file:size'])
    const sum = await publish(r, who, shared('cod', './cells.parquet', { 'file:checksum': `1220${'0'.repeat(64)}` }), { data: table() })
    expect((await body(sum)).details.map((d: any) => d.pointer)).toEqual(['/assets/uncertainty/file:checksum'])
    const type = await publish(r, who, shared('cod', './cells.parquet', { type: 'text/csv' }), { data: table() })
    expect(type.status).toBe(422)
    expect((await body(type)).details.map((d: any) => d.pointer)).toEqual(['/assets/uncertainty/type'])
  })

  it('re-publish: the same again is idempotent; without sending the file both assets keep it; with fewer assets or another file the old object goes once', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const first = await body(await publish(r, who, shared('cod'), { data: table() }))
    const again = await body(await publish(r, who, shared('cod'), { data: table() }))
    expect(again).toMatchObject({ bytes: first.bytes, used_bytes: first.used_bytes })
    // metadata only: both assets name the stored url
    const kept = await publish(r, who, shared('cod', first.links.assets.data), {})
    expect(kept.status).toBe(200)
    expect(await body(kept)).toMatchObject({ bytes: first.bytes, used_bytes: first.used_bytes, links: { assets: first.links.assets } })
    const doc = await stored(`${DIR}/cod.json`)
    expect(doc.assets.uncertainty).toMatchObject({ href: first.links.assets.data, 'file:size': table().bytes.length, 'file:checksum': `1220${await sha256Of(table().bytes)}` })
    expect(Object.keys(await listBucket(`${DIR}/cod/`))).toEqual([`${DIR}/cod/cells.parquet`])
    // a new file under another name for both: the old object is removed, once
    const renamed = await publish(r, who, shared('cod', './v2-cells.parquet'), { data: { ...table(), filename: 'v2-cells.parquet' } })
    expect(renamed.status).toBe(200)
    expect(Object.keys(await listBucket(`${DIR}/cod/`))).toEqual([`${DIR}/cod/v2-cells.parquet`])
    expect((await body(renamed)).used_bytes).toBe(await charged())
  })

  it('delete removes the one object and releases its bytes once; a second delete is 404', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const first = await body(await publish(r, who, shared('cod'), { data: table() }))
    const d = await call(r, 'DELETE', '/v1/collections/alice/models/items/cod', { token: who.token })
    expect(d.status).toBe(200)
    expect(await body(d)).toMatchObject({ deleted: 'cod', released_bytes: first.bytes, used_bytes: 0 })
    expect(Object.keys(await listBucket())).toEqual(['atlas/community/alice/models/collection.json'])
    expect((await call(r, 'DELETE', '/v1/collections/alice/models/items/cod', { token: who.token })).status).toBe(404)
  })

  it('approval copies the shared file once, and both assets of the reviewed Item name the copy', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const curator = await mint(r, 'curator', { curator: true })
    await publish(r, who, shared('cod'), { data: table() })
    expect((await call(r, 'POST', '/v1/review/alice/models/cod', { token: who.token })).status).toBe(202)
    expect((await call(r, 'POST', '/v1/review/alice/models/cod/approve', { token: curator.token })).status).toBe(200)
    const rid = 'alice--models--cod'
    expect(Object.keys(await listBucket(`atlas/community_reviewed/items/${rid}/`))).toEqual([`atlas/community_reviewed/items/${rid}/cells.parquet`])
    const doc = await stored(`atlas/community_reviewed/items/${rid}.json`)
    const url = `${STORAGE}/atlas/community_reviewed/items/${rid}/cells.parquet`
    expect([doc.assets.data.href, doc.assets.uncertainty.href]).toEqual([url, url])
    expect((await env.BUCKET.head(`atlas/community_reviewed/items/${rid}/cells.parquet`))!.size).toBe(table().bytes.length)
  })
})
