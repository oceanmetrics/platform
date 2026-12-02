// the bucket: JSON documents, the count of what an account stores, and uploads staged then moved into place.
// an upload never touches a public key until every part of the request has passed its checks: each file is streamed
// to `_staging/publish/<upload id>/<n>` (in parts of PART_BYTES, so memory stays bounded whatever the file's size),
// then copied to its final key and the staged object deleted (R2's binding has no server-side copy or rename) ----
import { publishPrefix } from './env.js'
import type { Env, Usage } from './env.js'
import { hex } from './crypto.js'
import { HttpError } from './http.js'
import { HEAD_BYTES } from './media.js'
import { STAGING_PREFIX, userPrefix } from './paths.js'
import type { Json } from './stac.js'

/** the size of a multipart part: R2 wants 5 MiB or more and every part but the last the same size */
export const PART_BYTES = 8 * 1024 * 1024
export const CACHE = { json: 'public, max-age=60', asset: 'public, max-age=300' } as const

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function getJson(env: Env, key: string): Promise<Json | null> {
  const obj = await env.BUCKET.get(key)
  if (!obj) return null
  try { return await obj.json<Json>() } catch { return null }
}

/** write a JSON document; R2 allows one write a second to a key (a loop of publishes meets it on collection.json), so a refused write is tried again */
export async function putJson(env: Env, key: string, body: Json, contentType: string): Promise<number> {
  const text = JSON.stringify(body, null, 2)
  for (let attempt = 0; ; attempt++) {
    try {
      await env.BUCKET.put(key, text, { httpMetadata: { contentType, cacheControl: CACHE.json } })
      return new TextEncoder().encode(text).length
    } catch (e) {
      if (attempt >= 3) throw e
      await wait(400 * (attempt + 1))
    }
  }
}

/** every object under a prefix (R2 lists 1000 at a time) */
export async function listAll(env: Env, prefix: string, bucket: R2Bucket = env.BUCKET): Promise<R2Object[]> {
  const out: R2Object[] = []
  let cursor: string | undefined
  do {
    const page = await bucket.list({ prefix, cursor, limit: 1000 })
    out.push(...page.objects)
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return out
}

/**
 * what an account stores, counted from the bucket: the Items and their files (every object under
 * `atlas/community/<user>/<collection>/items/`; the collection.json the Worker keeps is not charged). the listing is
 * the truth (a KV counter would lose updates when a client publishes in a loop); `usage:<user>` only keeps the last count.
 */
export async function usageOf(env: Env, user: string, now: string): Promise<Usage> {
  const objects = (await listAll(env, userPrefix(publishPrefix(env), user))).filter((o) => o.key.includes('/items/'))
  return {
    bytes: objects.reduce((n, o) => n + o.size, 0),
    items: objects.filter((o) => /\/items\/[^/]+\.json$/.test(o.key)).length,
    objects: objects.length,
    updated: now,
  }
}

export const saveUsage = (env: Env, user: string, u: Usage) => env.PUBLISH.put(`usage:${user}`, JSON.stringify(u))

// staging ----

export const stagingKey = (uploadId: string, n: number) => `${STAGING_PREFIX}/${uploadId}/${n}`

export interface Staged {
  key: string
  size: number
  /** sha256 of the bytes, hex */
  sha256: string
  /** the whole file, kept only when `keep` was asked (text kinds, at most PART_BYTES) */
  bytes?: Uint8Array
}

export interface StageOptions {
  /** the most bytes this file may have; one more is refused by `over()` before anything further is written */
  limit: number
  /** what to throw when the limit is passed */
  over: (size: number) => Error
  /** called once with the first bytes (HEAD_BYTES, or the whole of a shorter file) before any byte is written; throws to refuse */
  head: (first: Uint8Array) => void
  /** called once with the last bytes (up to 8) after the whole file is read; throws to refuse */
  tail?: (last: Uint8Array) => void
  /** keep the whole file in memory and return it (only for files known to be at most PART_BYTES) */
  keep?: boolean
}

function join(chunks: Uint8Array[], n: number): Uint8Array {
  const out = new Uint8Array(n)
  let o = 0
  for (const c of chunks) { out.set(c.subarray(0, Math.min(c.length, n - o)), o); o += c.length; if (o >= n) break }
  return out
}

/**
 * stream one file into its staging key, hashing as it goes. at most PART_BYTES and one chunk are held: a file up to
 * PART_BYTES is one put, a larger one a multipart upload. a refusal or an error leaves nothing behind.
 */
export async function stage(env: Env, key: string, chunks: AsyncIterable<Uint8Array>, o: StageOptions): Promise<Staged> {
  const digest = new crypto.DigestStream('SHA-256')
  // a refused upload aborts the hasher: its digest then rejects, and nobody waits for it
  digest.digest.catch(() => { /* aborted */ })
  const hasher = digest.getWriter()
  let pending: Uint8Array[] = []
  let pendingBytes = 0
  let size = 0
  let headSeen = false
  let last = new Uint8Array(0)
  let upload: R2MultipartUpload | null = null
  const parts: R2UploadedPart[] = []
  const sawHead = () => { if (!headSeen) { headSeen = true; o.head(join(pending, Math.min(pendingBytes, HEAD_BYTES))) } }
  try {
    for await (const chunk of chunks) {
      if (!chunk.length) continue
      size += chunk.length
      if (size > o.limit) throw o.over(size)
      // a copy: the chunk is a view of the reader's buffer, and a writer may keep what it is handed
      const c = chunk.slice()
      await hasher.write(c)
      pending.push(c)
      pendingBytes += c.length
      last = c.length >= 8 ? c.subarray(c.length - 8) : join([last, c], last.length + c.length).slice(-8)
      if (pendingBytes >= HEAD_BYTES) sawHead()
      while (pendingBytes > PART_BYTES) {
        if (o.keep) throw o.over(size)
        const all = join(pending, pendingBytes)
        const rest = all.subarray(PART_BYTES)
        upload ??= await env.UPLOADS.createMultipartUpload(key)
        parts.push(await upload.uploadPart(parts.length + 1, all.subarray(0, PART_BYTES)))
        pending = rest.length ? [rest] : []
        pendingBytes = rest.length
      }
    }
    sawHead()
    o.tail?.(last)
    const rest = join(pending, pendingBytes)
    if (upload) {
      if (rest.length) parts.push(await upload.uploadPart(parts.length + 1, rest))
      await upload.complete(parts)
    } else {
      await env.UPLOADS.put(key, rest)
    }
    await hasher.close()
    return { key, size, sha256: hex(await digest.digest), ...(o.keep ? { bytes: rest } : {}) }
  } catch (e) {
    try { await hasher.abort() } catch { /* already closed */ }
    if (upload) { try { await upload.abort() } catch { /* nothing to abort */ } }
    throw e
  }
}

/** the size and sha256 of a stream that is not kept; null as soon as it passes `limit` bytes */
export async function digestOnly(chunks: AsyncIterable<Uint8Array>, limit: number): Promise<{ size: number; sha256: string } | null> {
  const digest = new crypto.DigestStream('SHA-256')
  digest.digest.catch(() => { /* aborted */ })
  const hasher = digest.getWriter()
  let size = 0
  for await (const chunk of chunks) {
    size += chunk.length
    if (size > limit) { try { await hasher.abort() } catch { /* already closed */ } return null }
    if (chunk.length) await hasher.write(chunk.slice())
  }
  await hasher.close()
  return { size, sha256: hex(await digest.digest) }
}

/** copy a staged file from the private bucket to its public key (R2 checks the bytes against the hash) and delete the staged object */
export async function promote(env: Env, staged: Staged, finalKey: string, contentType: string): Promise<void> {
  const obj = await env.UPLOADS.get(staged.key)
  if (!obj) throw new HttpError(500, 'error', 'a staged file went missing')
  await env.BUCKET.put(finalKey, obj.body, {
    httpMetadata: { contentType, cacheControl: CACHE.asset },
    customMetadata: { sha256: staged.sha256 },
    sha256: staged.sha256,
  })
  await env.UPLOADS.delete(staged.key)
}

/** copy an object to another key, keeping its metadata */
export async function copyObject(env: Env, from: string, to: string): Promise<number> {
  const src = await env.BUCKET.get(from)
  if (!src) throw new HttpError(500, 'error', 'an object to copy went missing')
  await env.BUCKET.put(to, src.body, { httpMetadata: src.httpMetadata, customMetadata: src.customMetadata })
  return src.size
}

/** delete the staged objects of an upload (after a refusal) */
export async function discard(env: Env, uploadId: string): Promise<void> {
  const left = await listAll(env, `${STAGING_PREFIX}/${uploadId}/`, env.UPLOADS)
  if (left.length) await env.UPLOADS.delete(left.map((o) => o.key))
}

/** the scheduled sweep: staged objects older than a day belong to requests that died mid-way */
export async function sweepStaging(env: Env, now: Date, maxAgeMs = 86_400_000): Promise<number> {
  const old = (await listAll(env, `${STAGING_PREFIX}/`, env.UPLOADS)).filter((o) => now.getTime() - o.uploaded.getTime() > maxAgeMs)
  for (let i = 0; i < old.length; i += 1000) await env.UPLOADS.delete(old.slice(i, i + 1000).map((o) => o.key))
  return old.length
}
