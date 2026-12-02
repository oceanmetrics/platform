// CORS, JSON answers and errors, the request body, metering and the rate limits ----
import type { Deps, Env } from './env.js'

/** CORS on every response. the API is called with a bearer token, never a cookie, so any origin may call it */
export const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, PUT, POST, DELETE, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-expose-headers': 'retry-after, x-om-turnstile',
  'access-control-max-age': '86400',
}

export function withCors(res: Response): Response {
  for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v)
  return res
}

export function json(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  const h = new Headers(headers)
  h.set('content-type', 'application/json; charset=utf-8')
  h.set('cache-control', 'no-store')
  return new Response(JSON.stringify(body), { status, headers: h })
}

/** a JSON error `{ error, message, ...extra }`: the shape the clients parse */
export const fail = (status: number, error: string, message?: string, extra: Record<string, unknown> = {}, headers: HeadersInit = {}) =>
  json({ error, message: message ?? error, ...extra }, status, headers)

export class HttpError extends Error {
  /** what the router adds to the one Analytics Engine point of a refused request (who, which item, how many bytes) */
  point: Partial<Point> = {}
  constructor(public status: number, public code: string, message?: string, public extra: Record<string, unknown> = {}, public headers: Record<string, string> = {}) {
    super(message ?? code)
  }
  with(point: Partial<Point>): this {
    this.point = { ...this.point, ...point }
    return this
  }
}

const MAX_BODY = 16_384

/** a small JSON (or form) body as an object, at most 16 kB; an empty body is `{}` */
export async function readBody(req: Request): Promise<Record<string, unknown>> {
  // (bytes, then decoded: workerd warns when .text() is called on a form body)
  const text = new TextDecoder().decode(await req.arrayBuffer())
  if (text.length > MAX_BODY) throw new HttpError(413, 'too_large', 'the body is over 16 kB')
  const type = req.headers.get('content-type') ?? ''
  if (type.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(text))
  if (!text.trim()) return {}
  try {
    const v = JSON.parse(text)
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>
  } catch { /* falls through */ }
  throw new HttpError(400, 'bad_json', 'the body must be a JSON object')
}

// metering: one Analytics Engine point per action ----
// index1 action; blob1 action, blob2 outcome, blob3 user, blob4 collection, blob5 item, blob6 plan;
// double1 http status (0 for the cron), double2 bytes or a count. never an address, a token or an ip.

export interface Point { action: string; outcome: string; status?: number; user?: string; collection?: string; item?: string; plan?: string; bytes?: number }

export function meter(env: Env, p: Point): void {
  try {
    env.EVENTS?.writeDataPoint({
      indexes: [p.action],
      blobs: [p.action, p.outcome, p.user ?? '', p.collection ?? '', p.item ?? '', p.plan ?? ''],
      doubles: [p.status ?? 0, p.bytes ?? 0],
    })
  } catch { /* metering never fails a request */ }
}

// rate limits: a KV counter per (route, who, window); approximate, as KV is eventually consistent ----

export interface Limit { max: number; window: number }

export const LIMITS = {
  /** signups per ip */
  signup: { max: 5, window: 600 },
  /** confirmation mails per address an hour, whatever the ip */
  address: { max: 3, window: 3600 },
  confirm: { max: 20, window: 600 },
  /** token rotations per account */
  rotate: { max: 5, window: 3600 },
  /** publishes and deletes per account a minute (the byte quota is the real budget) */
  publish: { max: 120, window: 60 },
  /** failed bearer tokens per ip */
  auth: { max: 30, window: 600 },
  /** harvest pings per node */
  harvest: { max: 1, window: 300 },
  /** harvest pings per ip, whatever the node */
  harvest_ip: { max: 20, window: 600 },
  billing: { max: 10, window: 600 },
} satisfies Record<string, Limit>

/** count one call; the seconds to wait when over the limit, else 0 */
export async function overLimit(env: Env, deps: Deps, route: keyof typeof LIMITS, who: string, limit: Limit = LIMITS[route]): Promise<number> {
  const now = Math.floor(deps.now().getTime() / 1000)
  const w = now - (now % limit.window)
  const key = `rl:${route}:${who}:${w}`
  const n = Number((await env.PUBLISH.get(key)) ?? 0)
  if (n >= limit.max) return w + limit.window - now
  await env.PUBLISH.put(key, String(n + 1), { expirationTtl: Math.max(60, w + limit.window + 60 - now) })
  return 0
}

/** the calls counted so far in the current window, without counting one */
export async function countOf(env: Env, deps: Deps, route: keyof typeof LIMITS, who: string): Promise<number> {
  const now = Math.floor(deps.now().getTime() / 1000)
  const limit = LIMITS[route]
  return Number((await env.PUBLISH.get(`rl:${route}:${who}:${now - (now % limit.window)}`)) ?? 0)
}

export const rateLimited = (wait: number) =>
  new HttpError(429, 'rate_limited', 'too many requests; try again later', { retry_after: wait }, { 'retry-after': String(wait) })

export const clientIp = (req: Request) => req.headers.get('cf-connecting-ip') ?? 'unknown'

export const isoNow = (deps: Deps) => deps.now().toISOString().replace(/\.\d+Z$/, 'Z')
