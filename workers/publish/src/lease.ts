// one publish or delete at a time per account. the quota is checked against a count of the bucket taken at the start
// of a request; were two requests of one account to run side by side, each would count before the other wrote, and
// both would merge collection.json from the same copy. the lease is an object in the private UPLOADS bucket, made
// with a conditional put (If-None-Match: *): R2 is strongly consistent, so exactly one request gets it. KV, being
// eventually consistent, could not hold a lock ----
import type { Deps, Env } from './env.js'
import { HttpError } from './http.js'

export const LEASE_PREFIX = '_leases/publish'
/** a lease older than this belonged to a request that died without releasing it, and is taken over */
export const LEASE_MS = 10 * 60_000
export const RETRY_AFTER = 2

export interface Lease { key: string; id: string }

const leaseKey = (user: string) => `${LEASE_PREFIX}/${user}`

/** the account's lease, or null while another request holds it */
export async function acquire(env: Env, deps: Deps, user: string): Promise<Lease | null> {
  const key = leaseKey(user)
  const id = crypto.randomUUID()
  const now = deps.now().getTime()
  const meta = { customMetadata: { id, at: String(now) } }
  for (let attempt = 0; attempt < 2; attempt++) {
    if (await env.UPLOADS.put(key, id, { ...meta, onlyIf: new Headers({ 'if-none-match': '*' }) })) return { key, id }
    const held = await env.UPLOADS.head(key)
    if (!held) continue   // released between the two calls: once more
    const at = Number(held.customMetadata?.at)
    if (now - (Number.isFinite(at) ? at : held.uploaded.getTime()) < LEASE_MS) return null
    // stale: taken over only if it is still that same object (compare and swap on its etag)
    return (await env.UPLOADS.put(key, id, { ...meta, onlyIf: { etagMatches: held.etag } })) ? { key, id } : null
  }
  return null
}

/** give the lease back, if it is still ours (it is not when it went stale and was taken over) */
export async function release(env: Env, lease: Lease): Promise<void> {
  const held = await env.UPLOADS.head(lease.key)
  if (held?.customMetadata?.id === lease.id) await env.UPLOADS.delete(lease.key)
}

/** run `fn` holding the account's lease; 409 `publish_in_progress` with Retry-After when another request holds it */
export async function withLease<T>(env: Env, deps: Deps, user: string, fn: () => Promise<T>): Promise<T> {
  const lease = await acquire(env, deps, user)
  if (!lease) {
    throw new HttpError(409, 'publish_in_progress', 'another publish or delete of this account is running; send them one at a time, or try again in a moment',
      { retry_after: RETRY_AFTER }, { 'retry-after': String(RETRY_AFTER) })
  }
  try {
    return await fn()
  } finally {
    await release(env, lease).catch(() => { /* a lease left behind ends by itself after LEASE_MS */ })
  }
}
