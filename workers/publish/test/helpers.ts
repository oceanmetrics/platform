// a Worker env over the real (miniflare) R2 bucket and KV namespace, with a fake network (Resend, Turnstile, Stripe,
// GitHub, the node registry), a clock the test moves, and a fake Analytics Engine ----
import { env } from 'cloudflare:test'
import { handle } from '../src/app'
import { STRIPE_API } from '../src/billing'
import { hmacSha256Hex, sha256Hex } from '../src/crypto'
import type { Account, Deps, Env } from '../src/env'
import { GITHUB_API } from '../src/harvest'
import { RESEND_URL } from '../src/providers/resend'
import { SITEVERIFY } from '../src/turnstile'
import { BINARIES } from './generated/fixtures.mjs'

/** a test key only (bytes 0..31): the real PUBLISH_KEY is a secret */
export const KEY = btoa(String.fromCharCode(...Array.from({ length: 32 }, (_, i) => i)))
export const API = 'https://publish.example.org'
export const STORAGE = 'https://storage.example.org'
export const NODES_URL = 'https://registry.example.org/nodes.json'
export const WHSEC = 'whsec_test_dummy'
export const SDM_11 = 'https://oceanmetrics.io/stac-sdm/v1.1.0/schema.json'
export const SDM_10 = 'https://marinesensitivity.github.io/stac-sdm/v1.0.0/schema.json'
export const COG_TYPE = 'image/tiff; application=geotiff; profile=cloud-optimized'
export const MIB = 1024 * 1024

export interface Point { indexes: string[]; blobs: string[]; doubles: number[] }
export interface SentMail { to: string; from: string; subject: string; text: string; html: string }
export interface StripeCall { path: string; form: Record<string, string>; auth: string | null; version: string | null }

export interface Net {
  mails: SentMail[]
  /** the status Resend answers, one per call (200 when empty) */
  resend: number[]
  stripe: StripeCall[]
  /** the status and body Stripe answers, one per call (a 200 with a url when empty) */
  stripeAnswers: { status: number; body: unknown }[]
  dispatches: { repo: string; body: unknown; auth: string | null }[]
  /** the registry document, or a status to fail with */
  nodes: unknown
  nodesStatus: number
  fetched: string[]
}

export interface Rig { env: Env; deps: Deps; points: Point[]; net: Net; clock: { now: Date } }

export function rig(over: Partial<Env> = {}): Rig {
  const points: Point[] = []
  const net: Net = {
    mails: [], resend: [], stripe: [], stripeAnswers: [], dispatches: [], fetched: [], nodesStatus: 200,
    nodes: [{ id: 'example-node', title: 'Example node', url: 'https://example.org/catalog.json', kind: 'static', contact: 'info@oceanmetrics.io', added: '2026-12-01' }],
  }
  const clock = { now: new Date('2026-12-02T09:00:00Z') }
  const e = {
    BUCKET: env.BUCKET, UPLOADS: env.UPLOADS, PUBLISH: env.PUBLISH,
    DEPLOY_ENV: 'staging', BUCKET_NAME: 'om-sdm-publish-staging', UPLOADS_NAME: 'om-sdm-publish-staging-uploads', PRODUCTION_BUCKET: 'om-public-example',
    EVENTS: { writeDataPoint: (p: Point) => { points.push(p) } },
    SIGNUP: 'open', BILLING: 'off', PROVIDER: 'resend', RESEND_KEY: 'test-resend-key', PUBLISH_KEY: KEY,
    API_BASE: API, OM_STORAGE: STORAGE, ATLAS_BASE: 'https://oceanmetrics.io/atlas/', NODES_URL,
    CONTACT_URL: 'https://oceanmetrics.io/contact/', UPGRADE_URL: 'https://oceanmetrics.io/publish/upgrade/',
    ...over,
  } as unknown as Env
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    net.fetched.push(url)
    const h = new Headers(init?.headers)
    if (url === RESEND_URL) {
      const b = JSON.parse(String(init?.body))
      const status = net.resend.shift() ?? 200
      if (status === 200) net.mails.push({ to: b.to[0], from: b.from, subject: b.subject, text: b.text, html: b.html })
      return Response.json(status === 200 ? { id: `re_${net.mails.length}` } : { name: 'error' }, { status })
    }
    if (url === SITEVERIFY) {
      const form = init?.body as FormData
      return Response.json({ success: form.get('response') === 'pass' && form.get('secret') === 'ts-secret' })
    }
    if (url.startsWith(STRIPE_API)) {
      const path = url.slice(STRIPE_API.length)
      net.stripe.push({ path, form: Object.fromEntries(new URLSearchParams(String(init?.body))), auth: h.get('authorization'), version: h.get('stripe-version') })
      const a = net.stripeAnswers.shift() ?? { status: 200, body: { id: 'cs_test_1', url: `https://checkout.stripe.example.org${path}` } }
      return Response.json(a.body, { status: a.status })
    }
    if (url.startsWith(GITHUB_API)) {
      net.dispatches.push({ repo: url.slice(GITHUB_API.length), body: JSON.parse(String(init?.body)), auth: h.get('authorization') })
      return new Response(null, { status: 204 })
    }
    if (url === NODES_URL) return net.nodesStatus === 200 ? Response.json(net.nodes) : new Response('no', { status: net.nodesStatus })
    return new Response('not found', { status: 404 })
  }) as typeof fetch
  return { env: e, deps: { fetch: fetcher, now: () => clock.now }, points, net, clock }
}

export interface CallOpts { token?: string; json?: unknown; body?: BodyInit; headers?: Record<string, string>; ip?: string }

export function call(r: Rig, method: string, path: string, o: CallOpts = {}): Promise<Response> {
  const headers: Record<string, string> = { 'cf-connecting-ip': o.ip ?? '203.0.113.7', ...o.headers }
  if (o.token) headers.authorization = `Bearer ${o.token}`
  const init: RequestInit = { method, headers }
  if (o.json !== undefined) { headers['content-type'] = 'application/json'; init.body = JSON.stringify(o.json) }
  else if (o.body !== undefined) init.body = o.body
  return handle(new Request(`${API}${path}`, init), r.env, r.deps)
}

export const body = async <T = Record<string, any>>(res: Response) => (await res.json()) as T

/** the code of the confirmation link in a mail */
export function codeIn(text: string): string {
  const m = /\/v1\/confirm\?c=([A-Za-z0-9_-]{43})/.exec(text)
  if (!m) throw new Error('no confirmation link in the mail')
  return m[1]
}

let seq = 0
/** sign up and confirm through the routes; the token as the API returns it, once */
export async function account(r: Rig, email: string, name: string, extra: Record<string, unknown> = {}): Promise<{ user: string; token: string }> {
  const s = await call(r, 'POST', '/v1/signup', { json: { email, name, accept_terms: true, ...extra }, ip: `198.51.100.${++seq % 250}` })
  if (s.status !== 202) throw new Error(`signup: ${s.status} ${await s.text()}`)
  const c = await call(r, 'GET', `/v1/confirm?c=${codeIn(r.net.mails.at(-1)!.text)}`, { ip: `198.51.100.${++seq % 250}` })
  if (c.status !== 200) throw new Error(`confirm: ${c.status} ${await c.text()}`)
  const out = await body(c)
  return { user: out.user, token: out.token }
}

/** an account written straight into KV, as scripts/mint.sh does */
export async function mint(r: Rig, user: string, extra: Partial<Account> = {}): Promise<{ user: string; token: string }> {
  const token = `omp_minted_${user.replace(/[^a-z0-9]/g, '')}_0123456789abcdef`
  const hash = await sha256Hex(token)
  const a: Account = { user, name: `${user} (minted)`, token_hash: hash, created: '2026-12-01T00:00:00Z', ...extra }
  await r.env.PUBLISH.put(`user:${user}`, JSON.stringify(a))
  await r.env.PUBLISH.put(`token:${hash}`, JSON.stringify({ user }))
  return { user, token }
}

export const bin = (name: string) => Uint8Array.from(atob(BINARIES[name]), (c) => c.charCodeAt(0))
export const utf8 = (s: string) => new TextEncoder().encode(s)

/** a valid stac-sdm 1.1.0 Item with one COG asset, as a client assembles it before the upload */
export function sdmItem(id: string, over: Record<string, unknown> = {}, props: Record<string, unknown> = {}): Record<string, any> {
  return {
    stac_version: '1.1.0',
    stac_extensions: [SDM_11],
    type: 'Feature',
    id,
    bbox: [-71, 40, -65, 45],
    geometry: { type: 'Polygon', coordinates: [[[-71, 40], [-65, 40], [-65, 45], [-71, 45], [-71, 40]]] },
    properties: {
      title: `Gadus morhua, ${id}`, datetime: '2019-01-01T00:00:00Z', license: 'CC-BY-4.0',
      'sdm:response_type': 'probability', 'sdm:method': 'gam', 'sdm:source_authority': 'Example Marine Institute', 'sdm:temporal_interval': 'static',
      'sdm:taxon': { scientific_name: 'Gadus morhua' },
      ...props,
    },
    links: [{ rel: 'license', href: 'https://creativecommons.org/licenses/by/4.0/' }],
    assets: { data: { href: './surface.tif', type: COG_TYPE, roles: ['data'] } },
    ...over,
  }
}

export interface FilePart { bytes: Uint8Array; filename?: string; type?: string }

/** a multipart/form-data body built by hand, so its Content-Length is exact and the test controls every byte */
export function form(parts: [name: string, value: string | FilePart][], boundary = '----omtest7MA4YWxkTrZu0gW'): { body: Uint8Array; type: string } {
  const chunks: Uint8Array[] = []
  for (const [name, v] of parts) {
    const file = typeof v === 'string' ? null : v
    let head = `--${boundary}\r\nContent-Disposition: form-data; name="${name}"`
    if (file) head += `; filename="${file.filename ?? 'file'}"`
    head += `\r\nContent-Type: ${file ? file.type ?? 'application/octet-stream' : 'application/geo+json'}\r\n\r\n`
    chunks.push(utf8(head), file ? file.bytes : utf8(v as string), utf8('\r\n'))
  }
  chunks.push(utf8(`--${boundary}--\r\n`))
  const n = chunks.reduce((a, c) => a + c.length, 0)
  const out = new Uint8Array(n)
  let o = 0
  for (const c of chunks) { out.set(c, o); o += c.length }
  return { body: out, type: `multipart/form-data; boundary=${boundary}` }
}

export interface PublishOpts {
  collection?: string; extra?: [string, string | FilePart][]; noLength?: boolean; user?: string
  /** send half of the body, then wait for this before sending the rest: a request that stays in flight for as long as a test needs */
  hold?: Promise<void>
}

/** PUT an Item with its files */
export function publish(r: Rig, who: { user: string; token: string }, item: Record<string, any>, files: Record<string, FilePart>, o: PublishOpts = {}): Promise<Response> {
  const f = form([['item', JSON.stringify(item)], ...(o.extra ?? []), ...Object.entries(files).map(([k, v]) => [`asset:${k}`, v] as [string, FilePart])])
  const headers: Record<string, string> = { 'content-type': f.type }
  if (!o.noLength && !o.hold) headers['content-length'] = String(f.body.length)
  const hold = o.hold
  const half = Math.floor(f.body.length / 2)
  const sent: BodyInit = !hold ? f.body : new ReadableStream<Uint8Array>({
    async start(c) { c.enqueue(f.body.slice(0, half)); await hold; c.enqueue(f.body.slice(half)); c.close() },
  })
  return call(r, 'PUT', `/v1/collections/${o.user ?? who.user}/${o.collection ?? 'models'}/items/${item.id}`, { token: who.token, body: sent, headers })
}

/** every key in the KV namespace and its raw value */
export async function dumpKV(): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  const list = await env.PUBLISH.list()
  for (const k of list.keys) out[k.name] = (await env.PUBLISH.get(k.name)) ?? ''
  return out
}

/** every key in the bucket and its size */
export const listUploads = (prefix = '') => listBucket(prefix, env.UPLOADS)

export async function listBucket(prefix = '', bucket: R2Bucket = env.BUCKET): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  let cursor: string | undefined
  do {
    const page = await bucket.list({ prefix, cursor })
    for (const o of page.objects) out[o.key] = o.size
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return out
}

export const stored = async <T = Record<string, any>>(key: string) => {
  const o = await env.BUCKET.get(key)
  if (!o) throw new Error(`no object ${key}`)
  return (await o.json()) as T
}

/** POST a Stripe event to the webhook, signed as Stripe signs it (`t=<unix>,v1=<hmac of "<t>.<body>">`) */
export async function stripeEvent(r: Rig, type: string, object: Record<string, unknown>, o: { id?: string; created?: number; secret?: string; t?: number; tamper?: boolean } = {}): Promise<Response> {
  const now = Math.floor(r.clock.now.getTime() / 1000)
  const payload = JSON.stringify({ id: o.id ?? `evt_${type.replace(/\W/g, '_')}_${++seq}`, object: 'event', type, created: o.created ?? now, data: { object } })
  const t = o.t ?? now
  const sig = await hmacSha256Hex(o.secret ?? WHSEC, `${t}.${payload}`)
  return call(r, 'POST', '/v1/billing/webhook', { body: o.tamper ? payload.replace('"object":"event"', '"object":"event" ') : payload, headers: { 'stripe-signature': `t=${t},v1=${sig}`, 'content-type': 'application/json' } })
}

export async function sha256Of(bytes: Uint8Array): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('')
}
