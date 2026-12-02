// PUT and DELETE /v1/collections/<user>/<collection>/items/<item>: the publish itself.
//
// the order of a PUT: token and owner -> the plan -> a first refusal from Content-Length alone -> the `item` part,
// validated whole -> each `asset:<key>` part streamed to staging with its magic bytes, size and checksum checked ->
// the exact per-item and quota checks -> only then the public keys: files, the Item, collection.json.
// nothing public changes when any check fails ----
import { planRecord } from './account.js'
import { authenticate, mustOwn } from './auth.js'
import { multihash, randomToken } from './crypto.js'
import { DEFAULTS, publishPrefix } from './env.js'
import type { Account, Deps, Env, Usage } from './env.js'
import { HttpError, isoNow, json, meter, overLimit, rateLimited } from './http.js'
import { withLease } from './lease.js'
import { ALLOWED_TYPES, contentType, fileNameFor, kindOf, TEXT_MAX_BYTES, textProblem } from './media.js'
import type { Kind } from './media.js'
import { boundaryOf, readAll, readParts } from './multipart.js'
import { isAssetKey, publicLinks, publicUrl, userKeys } from './paths.js'
import type { ItemRef } from './paths.js'
import { checkQuota, effectivePlan, upgradeUrl } from './plans.js'
import type { Effective } from './plans.js'
import { applyCollectionPart, GEOJSON_T, JSON_T, mergeItem, newCollection, normalizeItem, removeItem } from './stac.js'
import type { Json, StoredFile } from './stac.js'
import { digestOnly, discard, getJson, listAll, promote, putJson, saveUsage, stage, stagingKey, usageOf } from './storage.js'
import type { Staged } from './storage.js'
import { checkItem, findingLine, validateDiagnostics, validateWith, IDENTIFIERS } from './validate.js'
import type { Finding } from './validate.js'

/** the Item document itself, and the optional collection document */
export const ITEM_MAX_BYTES = 1024 * 1024
export const COLLECTION_MAX_BYTES = 256 * 1024
export const MAX_ASSETS = 50
/** what a multipart form adds around its files (boundaries and part headers), allowed for when judging Content-Length */
const FORM_SLACK = 64 * 1024

const escape = (key: string) => key.replace(/~/g, '~0').replace(/\//g, '~1')

/** 422 `invalid_item`: `message` is a headline (the clients print it above the list, so it repeats none of it);
 * `errors[]` is one line per problem, the JSON Pointer first; `details[]` holds the same as objects */
export const invalid = (findings: Finding[]) => new HttpError(422, 'invalid_item',
  `the Item is not valid: ${findings.length} problem${findings.length === 1 ? '' : 's'}, listed in errors`,
  { errors: findings.map(findingLine), details: findings })

const invalidAt = (pointer: string, message: string, keyword = 'publish') => invalid([{ pointer, message, keyword }])

const tooLarge = (bytes: number, cap: number) => new HttpError(413, 'too_large',
  `the item is ${bytes} bytes or more; one item may hold ${cap} bytes at most`, { max_item_bytes: cap, bytes }).with({ bytes })

function quotaExceeded(env: Env, eff: Effective, used: number, bytes: number): HttpError {
  return new HttpError(402, 'quota_exceeded',
    `publishing ${bytes} bytes would pass the ${eff.plan} plan's quota of ${eff.quota_bytes} bytes (${used} in use)`,
    { quota_bytes: eff.quota_bytes, used_bytes: used, bytes, tier: eff.plan, upgrade_url: upgradeUrl(env) }).with({ bytes })
}

interface Upload { key: string; kind: Kind; file: string; type: string; staged: Staged }

export async function putItem(req: Request, env: Env, deps: Deps, ref: ItemRef): Promise<Response> {
  const { account } = await authenticate(req, env, deps)
  mustOwn(account, ref.user)
  const wait = await overLimit(env, deps, 'publish', account.user)
  if (wait) throw rateLimited(wait)
  const boundary = boundaryOf(req.headers.get('content-type'))
  if (!boundary || !req.body) throw new HttpError(400, 'bad_request', 'expected multipart/form-data: the part `item` (application/geo+json) first, then one part `asset:<asset key>` per file')
  // one at a time per account: the count below is then still true when the files are written
  return withLease(env, deps, account.user, () => putLocked(req, env, deps, ref, account, boundary))
}

async function putLocked(req: Request, env: Env, deps: Deps, ref: ItemRef, account: Account, boundary: string): Promise<Response> {
  const eff = effectivePlan(account, await planRecord(env, account.user), env)
  const prefix = publishPrefix(env)
  const keys = userKeys(prefix, ref)
  const now = isoNow(deps)
  const m = { action: 'publish', user: ref.user, collection: ref.collection, item: ref.item, plan: eff.plan }

  // what the account stores now, and what this item already holds (released by an idempotent re-publish)
  const usage = await usageOf(env, account.user, now)
  const before = await listAll(env, keys.assets)
  const oldItem = await env.BUCKET.head(keys.item)
  const replacing = before.reduce((n, o) => n + o.size, 0) + (oldItem?.size ?? 0)
  const room = checkQuota(0, usage.bytes, eff.quota_bytes, replacing).remaining

  // a first refusal before a byte of the body is read: the form cannot be smaller than its files
  const declared = Number(req.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > 0) {
    if (declared - FORM_SLACK - ITEM_MAX_BYTES > eff.item_cap) throw tooLarge(declared, eff.item_cap)
    if (declared - FORM_SLACK - ITEM_MAX_BYTES > room) throw quotaExceeded(env, eff, usage.bytes, declared)
  }

  const uploadId = randomToken(16)
  const uploads: Upload[] = []
  /** keys whose part repeated the file of an asset with the same href */
  const repeated = new Set<string>()
  let staging = false
  try {
    let item: Json | null = null
    let collectionPart: Json | null = null
    let stagedBytes = 0
    for await (const part of readParts(req.body!, boundary)) {
      if (!item) {
        if (part.name !== 'item') throw new HttpError(400, 'bad_request', 'the first part must be `item` (the STAC Item as application/geo+json)')
        const text = new TextDecoder().decode(await readAll(part, ITEM_MAX_BYTES, 'the item part'))
        let parsed: unknown
        try { parsed = JSON.parse(text) } catch { throw invalidAt('', 'the item part is not JSON') }
        const findings = checkItem(parsed, ref)
        if (findings.length) throw invalid(findings)
        item = parsed as Json
        if (Object.keys(item.assets as Json).length > MAX_ASSETS) throw invalidAt('/assets', `at most ${MAX_ASSETS} assets an item`)
        continue
      }
      if (part.name === 'collection') {
        collectionPart = readCollectionPart(new TextDecoder().decode(await readAll(part, COLLECTION_MAX_BYTES, 'the collection part')), ref)
        continue
      }
      if (!part.name.startsWith('asset:')) throw new HttpError(400, 'bad_request', `unknown part ${JSON.stringify(part.name.slice(0, 80))}: expected item, collection or asset:<asset key>`)
      const key = part.name.slice('asset:'.length)
      const at = `/assets/${escape(key)}`
      const asset = (item.assets as Record<string, Json>)[key]
      if (!isAssetKey(key) || !asset) throw invalidAt(at, `a file was sent as asset:${key.slice(0, 80)} but the item has no such asset`)
      if (uploads.some((u) => u.key === key) || repeated.has(key)) throw invalidAt(at, 'two files were sent for this asset')
      const kind = kindOf(asset.type)
      if (!kind) throw invalidAt(`${at}/type`, `the media type ${JSON.stringify(asset.type ?? null)} is not hosted; accepted: ${ALLOWED_TYPES.join(', ')}`, 'enum')
      // assets that share an href are one file (a table's mean and its uncertainty, told apart by sdm:value_column):
      // it is sent once. a second copy for another of those keys is read, not kept, and must be the same bytes
      const twin = uploads.find((u) => sameHref(item!, u.key, key))
      if (twin) {
        const again = await digestOnly(part.chunks(), twin.staged.size)
        if (!again || again.size !== twin.staged.size || again.sha256 !== twin.staged.sha256)
          throw invalidAt(at, `shares its href with asset ${twin.key}, but the file sent for it is not the same bytes; send one file for the assets that share an href`)
        repeated.add(key)
        continue
      }
      const file = fileNameFor(key, kind, part.filename, asset.href)
      if (uploads.some((u) => u.file === file)) throw invalidAt(at, `two assets would be stored as ${file}; give them different file names`)

      const sofar = stagedBytes
      const limit = Math.min(kind.text ? TEXT_MAX_BYTES : Infinity, eff.item_cap - sofar, room - sofar)
      staging = true
      const staged = await stage(env, stagingKey(uploadId, uploads.length), part.chunks(), {
        limit,
        over: (size) => sofar + size > eff.item_cap ? tooLarge(sofar + size, eff.item_cap)
          : sofar + size > room ? quotaExceeded(env, eff, usage.bytes, sofar + size)
          : new HttpError(413, 'too_large', `asset ${key}: a ${kind.types[0]} file may hold ${TEXT_MAX_BYTES} bytes at most`, { bytes: size }),
        head: (first) => {
          if (!first.length) throw invalidAt(at, 'the uploaded file is empty')
          if (!kind.head(first)) throw invalidAt(at, `the file does not start as ${kind.types[0]} should (${kind.magic}): its bytes do not match the asset's type`, 'magic')
        },
        tail: kind.tail ? (last) => { if (!kind.tail!(last)) throw invalidAt(at, `the file does not end as ${kind.types[0]} should (${kind.magic}): it is truncated or not that format`, 'magic') } : undefined,
        keep: kind.text,
      })
      stagedBytes += staged.size
      if (kind.text) {
        const problem = textProblem(kind, staged.bytes!)
        if (problem) throw invalidAt(at, `the file ${problem}`, 'magic')
        if (kind.id === 'json' && asset['sdm:diagnostic'] === 'bundle') {
          const v = validateDiagnostics(JSON.parse(new TextDecoder().decode(staged.bytes!)))
          if (!v.valid) throw invalid(v.findings.map((x) => ({ ...x, pointer: at, message: `diagnostics bundle ${x.pointer || '(root)'}: ${x.message}` })))
        }
      }
      // what the client said about the file must be what arrived
      if (typeof asset['file:size'] === 'number' && asset['file:size'] !== staged.size)
        throw invalidAt(`${at}/file:size`, `says ${asset['file:size']} bytes, ${staged.size} arrived`)
      if (typeof asset['file:checksum'] === 'string' && asset['file:checksum'].toLowerCase().startsWith('1220') && asset['file:checksum'].toLowerCase() !== `1220${staged.sha256}`)
        throw invalidAt(`${at}/file:checksum`, 'does not match the sha256 of the bytes that arrived')
      uploads.push({ key, kind, file, type: String(asset.type), staged: { ...staged, bytes: undefined } })
    }
    if (!item) throw new HttpError(400, 'bad_request', 'the form has no `item` part')

    // assets that came without a file: kept from the version being replaced, or hosted elsewhere
    const host = env.OM_STORAGE
    const files: Record<string, StoredFile> = {}
    const names: Record<string, string> = {}
    const keep = new Set<string>()
    for (const u of uploads) {
      files[u.key] = { href: publicUrl(keys.assets + u.file, host), size: u.staged.size, checksum: multihash(hexToBytes(u.staged.sha256)) }
      names[u.key] = u.file
    }
    const findings: Finding[] = []
    for (const [key, asset] of Object.entries(item.assets as Record<string, Json>)) {
      if (files[key]) continue
      // the file of an asset with the same href was uploaded: this asset is that one stored object too
      const twin = uploads.find((u) => sameHref(item!, u.key, key))
      if (twin) {
        const at = `/assets/${escape(key)}`
        if (kindOf(asset.type)?.id !== twin.kind.id)
          findings.push({ pointer: `${at}/type`, keyword: 'publish', message: `shares its href with asset ${twin.key} (${twin.kind.types[0]}): one file has one media type` })
        if (typeof asset['file:size'] === 'number' && asset['file:size'] !== twin.staged.size)
          findings.push({ pointer: `${at}/file:size`, keyword: 'publish', message: `says ${asset['file:size']} bytes, ${twin.staged.size} arrived (the file of asset ${twin.key})` })
        if (typeof asset['file:checksum'] === 'string' && asset['file:checksum'].toLowerCase().startsWith('1220') && asset['file:checksum'].toLowerCase() !== `1220${twin.staged.sha256}`)
          findings.push({ pointer: `${at}/file:checksum`, keyword: 'publish', message: `does not match the sha256 of the bytes that arrived (the file of asset ${twin.key})` })
        files[key] = files[twin.key]
        names[key] = twin.file
        continue
      }
      const href = String(asset.href)
      const mine = publicUrl(keys.assets, host)
      const old = href.startsWith(mine) ? before.find((o) => o.key === keys.assets + href.slice(mine.length)) : undefined
      if (old && !uploads.some((u) => keys.assets + u.file === old.key)) {
        const head = await env.BUCKET.head(old.key)
        const sha = head?.customMetadata?.sha256
        files[key] = { href, size: old.size, checksum: sha ? `1220${sha}` : String(asset['file:checksum'] ?? '') }
        names[key] = old.key.slice(keys.assets.length)
        keep.add(old.key)
      } else if (!/^https:\/\/[^\s/?#]+\/\S*$/.test(href)) {
        findings.push({ pointer: `/assets/${escape(key)}/href`, keyword: 'publish', message: `no file was sent for this asset (a part named asset:${key}) and its href is not an https url` })
      }
    }
    if (findings.length) throw invalid(findings)

    // the Item as it will be stored, and the exact checks, before any public key is written
    const links = publicLinks(keys, names, env.ATLAS_BASE || DEFAULTS.ATLAS_BASE, host)
    const created = oldItem ? (((await getJson(env, keys.item))?.properties as Json | undefined)?.created as string | undefined) : undefined
    const stored = normalizeItem(item, { id: ref.item, collection: ref.collection, selfUrl: links.item, files, status: 'draft', user: account.user, now, created })
    const itemBytes = new TextEncoder().encode(JSON.stringify(stored, null, 2)).length
    // each stored object once, however many assets name it
    const bytes = [...new Map(Object.values(files).map((f) => [f.href, f.size])).values()].reduce((n, size) => n + size, 0) + itemBytes
    if (bytes > eff.item_cap) throw tooLarge(bytes, eff.item_cap)
    if (!checkQuota(bytes, usage.bytes, eff.quota_bytes, replacing).ok) throw quotaExceeded(env, eff, usage.bytes, bytes)

    // the public keys: files first, then the Item, then the collection (a reader never meets an Item whose file is missing)
    for (const u of uploads) await promote(env, u.staged, keys.assets + u.file, contentType(u.type, u.kind))
    const current = new Set([...uploads.map((u) => keys.assets + u.file), ...keep])
    const stale = before.filter((o) => !current.has(o.key)).map((o) => o.key)
    if (stale.length) await env.BUCKET.delete(stale)
    await putJson(env, keys.item, stored, GEOJSON_T)
    let coll = (await getJson(env, keys.collection)) ?? newCollection({
      id: ref.collection, user: account.user, name: account.name, selfUrl: links.collection, atlasUrl: links.atlas,
      stacVersion: String(item.stac_version), license: typeof (item.properties as Json).license === 'string' ? String((item.properties as Json).license) : undefined,
    })
    if (collectionPart) coll = applyCollectionPart(coll, collectionPart)
    await putJson(env, keys.collection, mergeItem(coll, stored, now), JSON_T)
    // a new version is a draft again: a submission of the old one leaves the queue
    const review = await env.PUBLISH.get(`review:${ref.user}/${ref.collection}/${ref.item}`, 'json') as { status?: string } | null
    if (review?.status === 'submitted') await env.PUBLISH.delete(`review:${ref.user}/${ref.collection}/${ref.item}`)

    const after: Usage = {
      bytes: usage.bytes - replacing + bytes,
      items: usage.items + (oldItem ? 0 : 1),
      objects: usage.objects - before.length - (oldItem ? 1 : 0) + current.size + 1,
      updated: now,
    }
    await saveUsage(env, account.user, after)
    meter(env, { ...m, outcome: oldItem ? 'replaced' : 'created', status: 200, bytes })
    return json({ item_id: ref.item, review_status: 'draft', bytes, used_bytes: after.bytes, quota_bytes: eff.quota_bytes, links })
  } catch (e) {
    // the router writes the one point of a refusal; it should say whose and which item
    throw e instanceof HttpError ? e.with({ user: m.user, collection: m.collection, item: m.item, plan: m.plan, ...e.point }) : e
  } finally {
    if (staging) await discard(env, uploadId).catch(() => { /* the daily sweep takes what is left */ })
  }
}

/** two asset keys of the submitted Item name one file: the same href, as written */
function sameHref(item: Json, a: string, b: string): boolean {
  const assets = item.assets as Record<string, Json>
  return a !== b && typeof assets[a]?.href === 'string' && assets[a].href === assets[b]?.href
}

function hexToBytes(h: string): Uint8Array {
  return Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16))
}

/** the optional `collection` part: a STAC Collection whose descriptive fields the client sets (title, licence, providers, sdm fields) */
function readCollectionPart(text: string, ref: ItemRef): Json {
  let doc: unknown
  try { doc = JSON.parse(text) } catch { throw invalidAt('', 'the collection part is not JSON', 'collection') }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw invalidAt('', 'the collection part must be a JSON object', 'collection')
  const c = doc as Json
  const findings: Finding[] = []
  if (c.type !== 'Collection') findings.push({ pointer: '/type', keyword: 'collection', message: 'collection part: must be "Collection"' })
  if (c.id !== undefined && c.id !== ref.collection) findings.push({ pointer: '/id', keyword: 'collection', message: `collection part: must equal the collection of the path (${ref.collection}) or be absent` })
  const ext = Array.isArray(c.stac_extensions) ? c.stac_extensions.filter((e): e is string => typeof e === 'string') : []
  if (!findings.length) for (const id of ext.filter((e) => e in IDENTIFIERS))
    findings.push(...validateWith(IDENTIFIERS[id], c).findings.map((x) => ({ ...x, keyword: 'collection', message: `collection part: ${x.message}` })))
  if (findings.length) throw invalid(findings)
  return c
}

/** DELETE: the Item, its files and its link in the collection go; the bytes are released. a reviewed copy stays (README "Review") */
export async function deleteItem(req: Request, env: Env, deps: Deps, ref: ItemRef): Promise<Response> {
  const { account } = await authenticate(req, env, deps)
  mustOwn(account, ref.user)
  const wait = await overLimit(env, deps, 'publish', account.user)
  if (wait) throw rateLimited(wait)
  return withLease(env, deps, account.user, () => deleteLocked(env, deps, ref, account))
}

async function deleteLocked(env: Env, deps: Deps, ref: ItemRef, account: Account): Promise<Response> {
  const keys = userKeys(publishPrefix(env), ref)
  const now = isoNow(deps)
  const objects = await listAll(env, keys.assets)
  const item = await env.BUCKET.head(keys.item)
  if (!item && !objects.length) throw new HttpError(404, 'not_found', `no item ${ref.item} in ${ref.user}/${ref.collection}`)
  const released = objects.reduce((n, o) => n + o.size, 0) + (item?.size ?? 0)
  await env.BUCKET.delete([...objects.map((o) => o.key), keys.item])
  const coll = await getJson(env, keys.collection)
  if (coll) await putJson(env, keys.collection, removeItem(coll, ref.item, now), JSON_T)
  const review = await env.PUBLISH.get(`review:${ref.user}/${ref.collection}/${ref.item}`, 'json') as { status?: string } | null
  if (review && review.status !== 'approved') await env.PUBLISH.delete(`review:${ref.user}/${ref.collection}/${ref.item}`)
  const usage = await usageOf(env, account.user, now)
  await saveUsage(env, account.user, usage)
  const eff = effectivePlan(account, await planRecord(env, account.user), env)
  meter(env, { action: 'delete', outcome: 'ok', status: 200, user: ref.user, collection: ref.collection, item: ref.item, plan: eff.plan, bytes: released })
  return json({ deleted: ref.item, released_bytes: released, used_bytes: usage.bytes, quota_bytes: eff.quota_bytes })
}
