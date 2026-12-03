// the review queue: an owner submits a published Item, a curator approves it into the reviewed public collection
// (a copy, so it outlives its publisher's delete) or rejects it. rejecting an approved Item takes the copy down ----
import { authenticate, mustCurate, mustOwn } from './auth.js'
import { apiBase, DEFAULTS, publishPrefix, reviewedPrefix } from './env.js'
import type { Deps, Env, ReviewEntry } from './env.js'
import { HttpError, isoNow, json, meter, readBody } from './http.js'
import { atlasLink, publicUrl, reviewedId, reviewedKeys, rootCatalogKey, userKeys } from './paths.js'
import type { ItemRef } from './paths.js'
import { communityCatalog, ensureCatalogChild, GEOJSON_T, JSON_T, mergeItem, promoteItem, removeItem, REVIEW_STATUS, reviewedCollection } from './stac.js'
import type { Json } from './stac.js'
import { copyObject, getJson, listAll, putJson } from './storage.js'

const reviewKey = (r: ItemRef) => `review:${r.user}/${r.collection}/${r.item}`
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)

async function setStatus(env: Env, key: string, item: Json, status: string, now: string): Promise<void> {
  await putJson(env, key, { ...item, properties: { ...(item.properties as Json), [REVIEW_STATUS]: status, updated: now } }, GEOJSON_T)
}

/** POST /v1/review/<user>/<collection>/<item> { note? } -> 202: the owner asks for review */
export async function submitReview(req: Request, env: Env, deps: Deps, ref: ItemRef): Promise<Response> {
  const { account } = await authenticate(req, env, deps)
  mustOwn(account, ref.user)
  const keys = userKeys(publishPrefix(env), ref)
  const item = await getJson(env, keys.item)
  if (!item) throw new HttpError(404, 'not_found', 'publish the item first')
  const body = await readBody(req)
  const now = isoNow(deps)
  await setStatus(env, keys.item, item, 'submitted', now)
  const entry: ReviewEntry = { ...ref, status: 'submitted', submitted: now, note: text(body.note, 2000) }
  await env.PUBLISH.put(reviewKey(ref), JSON.stringify(entry))
  meter(env, { action: 'review_submit', outcome: 'submitted', status: 202, user: ref.user, collection: ref.collection, item: ref.item })
  return json({ status: 'submitted', item_id: ref.item, submitted: now, review_url: `${apiBase(env)}/v1/review` }, 202)
}

/** GET /v1/review?status=submitted|approved|rejected|all: the queue, for curators */
export async function listReview(req: Request, env: Env, deps: Deps, url: URL): Promise<Response> {
  const { account } = await authenticate(req, env, deps)
  mustCurate(account)
  const want = url.searchParams.get('status') ?? 'submitted'
  if (!['submitted', 'approved', 'rejected', 'all'].includes(want)) throw new HttpError(400, 'bad_request', 'status: submitted, approved, rejected or all')
  const entries: ReviewEntry[] = []
  let cursor: string | undefined
  do {
    const page = await env.PUBLISH.list({ prefix: 'review:', cursor })
    for (const k of page.keys) {
      const e = (await env.PUBLISH.get(k.name, 'json')) as ReviewEntry | null
      if (e && (want === 'all' || e.status === want)) entries.push(e)
    }
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  entries.sort((a, b) => a.submitted.localeCompare(b.submitted))
  const host = env.OM_STORAGE
  const prefix = publishPrefix(env)
  meter(env, { action: 'review_list', outcome: 'ok', status: 200, user: account.user, bytes: entries.length })
  return json({ status: want, count: entries.length, entries: entries.map((e) => ({ ...e, links: { item: publicUrl(userKeys(prefix, e).item, host) } })) })
}

/** POST /v1/review/<user>/<collection>/<item>/approve|reject { reason? }: a curator decides */
export async function decideReview(req: Request, env: Env, deps: Deps, ref: ItemRef, action: 'approve' | 'reject'): Promise<Response> {
  const { account } = await authenticate(req, env, deps)
  mustCurate(account)
  const entry = (await env.PUBLISH.get(reviewKey(ref), 'json')) as ReviewEntry | null
  if (!entry) throw new HttpError(404, 'not_in_queue', 'this item was not submitted for review')
  if (action === 'approve' && entry.status !== 'submitted') throw new HttpError(409, 'not_submitted', `this item is ${entry.status}; only a submitted item can be approved`)
  const body = await readBody(req)
  const now = isoNow(deps)
  const host = env.OM_STORAGE
  const keys = userKeys(publishPrefix(env), ref)
  const rp = reviewedPrefix(env)
  const rk = reviewedKeys(rp, ref)
  const rid = reviewedId(ref)
  const item = await getJson(env, keys.item)
  let links: { item: string; collection: string; atlas: string } | undefined

  if (action === 'approve') {
    if (!item) throw new HttpError(404, 'not_found', 'the item is gone from its publisher\'s collection')
    const collection = publicUrl(rk.collection, host)
    links = { item: publicUrl(rk.item, host), collection, atlas: atlasLink(env.ATLAS_BASE || DEFAULTS.ATLAS_BASE, collection) }
    // the files the Worker holds for the item are copied; an asset hosted elsewhere keeps its href
    const mine = publicUrl(keys.assets, host)
    const hrefs: Record<string, string> = {}
    const kept = new Set<string>()
    for (const [k, a] of Object.entries((item.assets ?? {}) as Record<string, Json>)) {
      const href = String(a.href ?? '')
      if (!href.startsWith(mine)) continue
      const file = href.slice(mine.length)
      // assets that share an href are one object: copied once
      if (!kept.has(rk.assets + file)) await copyObject(env, keys.assets + file, rk.assets + file)
      hrefs[k] = publicUrl(rk.assets + file, host)
      kept.add(rk.assets + file)
    }
    const stale = (await listAll(env, rk.assets)).filter((o) => !kept.has(o.key)).map((o) => o.key)
    if (stale.length) await env.BUCKET.delete(stale)
    const collectionId = rp.split('/').at(-1)!
    const promoted = promoteItem(item, { id: rid, collection: collectionId, selfUrl: links.item, sourceUrl: publicUrl(keys.item, host), hrefs, now })
    await putJson(env, rk.item, promoted, GEOJSON_T)
    const coll = (await getJson(env, rk.collection)) ?? reviewedCollection({ id: collectionId, selfUrl: links.collection, atlasUrl: links.atlas, stacVersion: String(item.stac_version ?? '1.1.0') })
    await putJson(env, rk.collection, mergeItem(coll, promoted, now), JSON_T)
    // the bucket's own catalog lists the reviewed collection (idempotent), and is made by the first approval. it is
    // the document the Atlas root catalog links as a child; this Worker never writes to the Atlas bucket
    const catKey = rootCatalogKey(rp)
    const cat = (await getJson(env, catKey)) ?? communityCatalog({ selfUrl: publicUrl(catKey, host), stacVersion: String(item.stac_version ?? '1.1.0') })
    await putJson(env, catKey, ensureCatalogChild(cat, `./${collectionId}/collection.json`, 'Community models (reviewed)'), JSON_T)
    await setStatus(env, keys.item, item, 'approved', now)
  } else {
    // a rejection of an approved item is a takedown of its reviewed copy
    if (entry.status === 'approved') {
      const copies = await listAll(env, rk.assets)
      await env.BUCKET.delete([...copies.map((o) => o.key), rk.item])
      const coll = await getJson(env, rk.collection)
      if (coll) await putJson(env, rk.collection, removeItem(coll, rid, now), JSON_T)
    }
    if (item) await setStatus(env, keys.item, item, 'rejected', now)
  }
  const status = action === 'approve' ? 'approved' : 'rejected'
  const decided: ReviewEntry = { ...entry, status, decided: now, decided_by: account.user, reason: text(body.reason, 2000) }
  await env.PUBLISH.put(reviewKey(ref), JSON.stringify(decided))
  meter(env, { action: `review_${action}`, outcome: status, status: 200, user: ref.user, collection: ref.collection, item: ref.item })
  return json({ status, item_id: ref.item, ...(links ? { reviewed_id: rid, links } : {}) })
}
