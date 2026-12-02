// accounts: GET /v1/me, the self-service token (POST /v1/signup -> mail -> /v1/confirm) and POST /v1/token/rotate.
// one active account per address; the address is kept AES-GCM encrypted and found by its HMAC; only the sha256 of a
// token or of a confirmation code is ever stored ----
import { authenticate, newToken } from './auth.js'
import { encrypt, hmacHex, keys, normalise, randomToken, sha256Hex } from './crypto.js'
import { apiBase, signupMode, TTL } from './env.js'
import type { Account, Deps, Env, Invite, Pending, PlanRecord, TokenRecord } from './env.js'
import { clientIp, HttpError, isoNow, json, meter, overLimit, rateLimited, readBody } from './http.js'
import { confirmMail, confirmPage, messagePage, tokenPage } from './mail.js'
import { isSlug, RESERVED_USERS, slugify } from './paths.js'
import { effectivePlan, upgradeUrl } from './plans.js'
import { provider } from './providers/index.js'
import { saveUsage, usageOf } from './storage.js'
import { turnstile } from './turnstile.js'

const CODE = /^[A-Za-z0-9_-]{43}$/
const EMAIL = /^[^\s@<>()"',;:\\]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}[A-Za-z0-9])?)+$/

export const validEmail = (v: unknown): v is string => typeof v === 'string' && v.trim().length <= 254 && EMAIL.test(v.trim())

export const planRecord = async (env: Env, user: string) => (await env.PUBLISH.get(`plan:${user}`, 'json')) as PlanRecord | null

/** GET /v1/me: who the token is, its plan and how much room is left */
export async function me(req: Request, env: Env, deps: Deps): Promise<Response> {
  const { account } = await authenticate(req, env, deps)
  const record = await planRecord(env, account.user)
  const eff = effectivePlan(account, record, env)
  const usage = await usageOf(env, account.user, isoNow(deps))
  meter(env, { action: 'me', outcome: 'ok', status: 200, user: account.user, plan: eff.plan })
  return json({
    user: account.user,
    name: account.name,
    tier: eff.plan,
    quota_bytes: eff.quota_bytes,
    used_bytes: usage.bytes,
    items: usage.items,
    max_item_bytes: eff.max_item_bytes,
    unlimited: eff.unlimited,
    curator: account.curator === true,
    plan_status: eff.source === 'paid' ? record!.status : null,
    current_period_end: eff.source === 'paid' ? record!.current_period_end : null,
    upgrade_url: upgradeUrl(env),
  })
}

const userTaken = async (env: Env, user: string) => (await env.PUBLISH.get(`user:${user}`)) !== null
const usable = (user: string) => user.length >= 2 && isSlug(user) && !RESERVED_USERS.has(user)

/** a free user slug from a wish: the wish itself, else `<wish>-2`, `-3`, ... */
async function freeSlug(env: Env, wish: string): Promise<string> {
  const base = usable(wish) ? wish : 'user'
  if (base === wish && !(await userTaken(env, base))) return base
  for (let i = 2; i < 30; i++) if (!(await userTaken(env, `${base}-${i}`))) return `${base}-${i}`
  return `${base}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, '0')}`
}

/**
 * POST /v1/signup { email, name, turnstile_token, accept_terms: true, user?, invite? } -> 202 and a confirmation mail.
 * the answer is the same for a new address and for one that already has an account (no enumeration); for the latter
 * the mail's link issues a new token for that account, which is also how a lost token is recovered.
 */
export async function signup(req: Request, env: Env, deps: Deps): Promise<Response> {
  const mode = signupMode(env)
  if (mode === 'off') throw new HttpError(403, 'signup_closed', 'signup is closed; write to info@oceanmetrics.io')
  if (!env.PUBLISH_KEY) throw new HttpError(503, 'not_configured', 'PUBLISH_KEY is not set')
  const k = await keys(env.PUBLISH_KEY)
  const ip = clientIp(req)
  const wait = await overLimit(env, deps, 'signup', (await hmacHex(k.ip, ip)).slice(0, 16))
  if (wait) { meter(env, { action: 'signup', outcome: 'rate_limited', status: 429 }); throw rateLimited(wait) }

  const body = await readBody(req)
  if (!validEmail(body.email)) throw new HttpError(400, 'bad_email', 'email: one address')
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : ''
  if (!name || name.length > 100 || /[\u0000-\u001f<>@]/.test(name)) throw new HttpError(400, 'bad_name', 'name: 1 to 100 characters, the person or organisation that publishes')
  if (body.accept_terms !== true) throw new HttpError(400, 'terms_required', 'accept_terms must be true: read the terms first')
  const wish = body.user === undefined || body.user === null || body.user === '' ? null : String(body.user)
  if (wish !== null && !usable(wish)) throw new HttpError(400, 'bad_user', 'user: 2 to 64 of a-z 0-9 _ . -, starting and ending with a letter or digit, no `--`')

  const ts = await turnstile(env, deps, body.turnstile_token, ip)
  const headers: Record<string, string> = ts === 'skipped' ? { 'x-om-turnstile': 'skipped' } : {}
  if (ts === 'failed') {
    meter(env, { action: 'signup', outcome: 'turnstile_failed', status: 403 })
    throw new HttpError(403, 'turnstile_failed', 'the anti-robot check did not pass; reload the page and try again')
  }
  const accepted = () => json({ ok: true, status: 'pending', expires_in: TTL.pending }, 202, headers)

  const email = normalise(body.email)
  const hmac = await hmacHex(k.addr, email)
  const known = (await env.PUBLISH.get(`email:${hmac}`, 'json')) as TokenRecord | null

  // an invite opens the door for a new address; an address that already has an account needs none to recover its token
  let inviteHash: string | undefined
  if (!known && mode === 'invite') {
    const code = typeof body.invite === 'string' ? body.invite.trim() : ''
    inviteHash = code ? await sha256Hex(code) : undefined
    const invite = inviteHash ? ((await env.PUBLISH.get(`invite:${inviteHash}`, 'json')) as Invite | null) : null
    if (!invite || !(invite.uses_left > 0)) {
      meter(env, { action: 'signup', outcome: 'invite_required', status: 403 })
      throw new HttpError(403, 'invite_required', 'signup is by invitation for now: send a valid `invite` code, or write to info@oceanmetrics.io')
    }
  }
  if (!known && wish !== null && (await userTaken(env, wish))) throw new HttpError(409, 'user_taken', `the name ${wish} is taken; choose another`)

  if (await overLimit(env, deps, 'address', hmac.slice(0, 16))) {
    // more than three mails an hour to one address: the same answer, no mail
    meter(env, { action: 'signup', outcome: 'address_limited', status: 202 })
    return accepted()
  }
  const user = known ? known.user : await freeSlug(env, wish ?? slugify(name))
  const now = deps.now()
  const code = randomToken(32)
  const pending: Pending = {
    user, name, hmac, enc: await encrypt(k, email, hmac), exp: Math.floor(now.getTime() / 1000) + TTL.pending,
    ...(inviteHash ? { invite: inviteHash } : {}), ...(known ? { existing: true } : {}), terms_accepted: isoNow(deps),
  }
  await env.PUBLISH.put(`pending:${await sha256Hex(code)}`, JSON.stringify(pending), { expirationTtl: TTL.pending })
  const sent = await provider(env, deps)({ to: email, ...confirmMail(env, code, user, !!known), idempotencyKey: `confirm:${(await sha256Hex(code)).slice(0, 32)}` })
  meter(env, { action: 'mail', outcome: sent.ok ? 'confirm_mail' : 'confirm_mail_failed', status: sent.status })
  if (!sent.ok) throw new HttpError(502, 'send_failed', 'the confirmation mail could not be sent; try again later')
  meter(env, { action: 'signup', outcome: known ? 'pending_existing' : 'pending', status: 202 })
  return accepted()
}

const wantsHtml = (req: Request) => (req.headers.get('accept') ?? '').toLowerCase().includes('text/html')

/**
 * GET /v1/confirm?c=<code>: for a program (no `Accept: text/html`) it spends the code and answers the token as JSON,
 * once. in a browser it shows a page with one button, which POSTs the code: opening the link alone spends nothing.
 * POST /v1/confirm { c } spends the code.
 */
export async function confirm(req: Request, env: Env, deps: Deps, url: URL): Promise<Response> {
  const asHtml = wantsHtml(req)
  try {
    if (!env.PUBLISH_KEY) throw new HttpError(503, 'not_configured', 'PUBLISH_KEY is not set')
    const code = req.method === 'GET' ? url.searchParams.get('c') : (await readBody(req)).c
    if (typeof code !== 'string' || !CODE.test(code)) throw new HttpError(400, 'bad_code', 'c: the code of the confirmation link')
    if (req.method === 'GET' && asHtml) return confirmPage(code)
    const out = await spend(req, env, deps, code)
    return asHtml ? tokenPage(out) : json({ ok: true, ...out })
  } catch (e) {
    if (asHtml && e instanceof HttpError) return messagePage('This link cannot be used', e.message, e.status)
    throw e
  }
}

interface Issued { user: string; name: string; token: string; tier: string; quota_bytes: number; api: string; recovered: boolean }

async function spend(req: Request, env: Env, deps: Deps, code: string): Promise<Issued> {
  const k = await keys(env.PUBLISH_KEY)
  const wait = await overLimit(env, deps, 'confirm', (await hmacHex(k.ip, clientIp(req))).slice(0, 16))
  if (wait) throw rateLimited(wait)
  const key = `pending:${await sha256Hex(code)}`
  const pending = (await env.PUBLISH.get(key, 'json')) as Pending | null
  const now = deps.now()
  if (!pending || pending.exp * 1000 < now.getTime()) {
    meter(env, { action: 'confirm', outcome: 'expired', status: 404 })
    throw new HttpError(404, 'invalid_or_expired', 'this confirmation link is unknown, already used, or older than 48 hours; sign up again')
  }
  const token = newToken()
  const hash = await sha256Hex(token)
  // the address may have gained an account since the signup (two signups, one confirmed first): then this one recovers it
  const owner = (await env.PUBLISH.get(`email:${pending.hmac}`, 'json')) as TokenRecord | null
  const existing = owner ? ((await env.PUBLISH.get(`user:${owner.user}`, 'json')) as Account | null) : null
  let account: Account
  if (existing) {
    await env.PUBLISH.delete(`token:${existing.token_hash}`)
    account = { ...existing, token_hash: hash }
  } else {
    const invite = pending.invite ? ((await env.PUBLISH.get(`invite:${pending.invite}`, 'json')) as Invite | null) : null
    if (pending.invite && !(invite && invite.uses_left > 0)) {
      await env.PUBLISH.delete(key)
      throw new HttpError(403, 'invite_required', 'the invitation of this signup has been used up; ask for another')
    }
    const user = (await userTaken(env, pending.user)) ? await freeSlug(env, pending.user) : pending.user
    account = {
      user, name: pending.name, token_hash: hash, enc: pending.enc, hmac: pending.hmac, created: isoNow(deps),
      terms_accepted: pending.terms_accepted, ...(invite?.plan ? { plan: invite.plan } : {}),
    }
    if (invite && pending.invite) await env.PUBLISH.put(`invite:${pending.invite}`, JSON.stringify({ ...invite, uses_left: invite.uses_left - 1 } satisfies Invite))
    await env.PUBLISH.put(`email:${pending.hmac}`, JSON.stringify({ user } satisfies TokenRecord))
  }
  await env.PUBLISH.put(`user:${account.user}`, JSON.stringify(account))
  await env.PUBLISH.put(`token:${hash}`, JSON.stringify({ user: account.user } satisfies TokenRecord))
  await env.PUBLISH.delete(key)
  const eff = effectivePlan(account, await planRecord(env, account.user), env)
  meter(env, { action: 'confirm', outcome: existing ? 'recovered' : 'created', status: 200, user: account.user, plan: eff.plan })
  return { user: account.user, name: account.name, token, tier: eff.plan, quota_bytes: eff.quota_bytes, api: apiBase(env), recovered: !!existing }
}

/** POST /v1/token/rotate: a new token for the bearer's account, shown once; the old one stops working */
export async function rotate(req: Request, env: Env, deps: Deps): Promise<Response> {
  const { account, hash: old } = await authenticate(req, env, deps)
  const wait = await overLimit(env, deps, 'rotate', account.user)
  if (wait) throw rateLimited(wait)
  const token = newToken()
  const hash = await sha256Hex(token)
  await env.PUBLISH.put(`token:${hash}`, JSON.stringify({ user: account.user } satisfies TokenRecord))
  await env.PUBLISH.put(`user:${account.user}`, JSON.stringify({ ...account, token_hash: hash } satisfies Account))
  await env.PUBLISH.delete(`token:${old}`)
  meter(env, { action: 'rotate', outcome: 'ok', status: 200, user: account.user })
  return json({ ok: true, user: account.user, token })
}

/** refresh `usage:<user>` from the bucket (after a publish or a delete, and by the scheduled report) */
export async function recount(env: Env, deps: Deps, user: string) {
  const usage = await usageOf(env, user, isoNow(deps))
  await saveUsage(env, user, usage)
  return usage
}
