// billing, behind the switch BILLING=off|stripe. Stripe's REST API is called with fetch and form encoding; a webhook
// is verified by hand (HMAC-SHA256 over `<t>.<raw body>`, five minutes, constant time) and applied once per event id.
// the webhook is the only writer of `plan:<user>`. when a plan ends the quota falls back to the free plan's: uploads
// over it are refused with 402, and nothing is deleted ----
import { planRecord } from './account.js'
import { authenticate } from './auth.js'
import { decrypt, hmacSha256Hex, keys, sameText } from './crypto.js'
import { billingOn, DEFAULTS, TTL } from './env.js'
import type { Account, Deps, Env, PlanRecord, PlanStatus, TokenRecord } from './env.js'
import { HttpError, isoNow, json, meter, overLimit, rateLimited, readBody } from './http.js'
import { CONTACT_PLAN, contactUrl, HIDDEN_PLAN, NO_CHECKOUT, planOfPrice, plansOf, sellable, upgradeUrl } from './plans.js'

export const STRIPE_API = 'https://api.stripe.com/v1'
export const TOLERANCE = 300
const STATUSES: PlanStatus[] = ['active', 'trialing', 'past_due', 'canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused']

function mustBill(env: Env): string {
  if (!billingOn(env)) throw new HttpError(409, 'billing_off', 'paid plans are not sold here yet; write to ask for more room', { upgrade_url: upgradeUrl(env) })
  if (!env.STRIPE_SECRET_KEY) throw new HttpError(503, 'not_configured', 'STRIPE_SECRET_KEY is not set')
  return env.STRIPE_SECRET_KEY
}

/** POST a form to Stripe; the JSON answer, or 502 `stripe_error` carrying Stripe's own message */
async function stripe(env: Env, deps: Deps, key: string, path: string, form: URLSearchParams): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { authorization: `Bearer ${key}`, 'content-type': 'application/x-www-form-urlencoded' }
  if (env.STRIPE_API_VERSION) headers['stripe-version'] = env.STRIPE_API_VERSION
  let res: Response
  try {
    res = await deps.fetch(`${STRIPE_API}${path}`, { method: 'POST', headers, body: form.toString() })
  } catch {
    throw new HttpError(502, 'stripe_error', 'the payment provider could not be reached; try again later')
  }
  const out = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    const err = (out.error ?? {}) as { message?: string; type?: string }
    throw new HttpError(502, 'stripe_error', `the payment provider refused the request${err.type ? ` (${err.type})` : ''}`)
  }
  return out
}

/** POST /v1/billing/checkout { plan } -> { url }: a Stripe Checkout Session for the plan's yearly subscription */
export async function checkout(req: Request, env: Env, deps: Deps): Promise<Response> {
  const { account } = await authenticate(req, env, deps)
  const key = mustBill(env)
  const wait = await overLimit(env, deps, 'billing', account.user)
  if (wait) throw rateLimited(wait)
  const body = await readBody(req)
  const plans = plansOf(env)
  const name = typeof body.plan === 'string' ? body.plan : ''
  const plan = Object.hasOwn(plans, name) ? plans[name] : undefined
  const sold = Object.entries(plans).filter(([n, p]) => sellable(n, p)).map(([n]) => n)
  // the three plans checkout never sells, each with its own reason (whatever PLANS says of them)
  if (name === CONTACT_PLAN)
    throw new HttpError(400, 'not_for_sale', `the ${name} plan is by invoice, with its room set for each account: write to ${contactUrl(env)}`, { plan: name, contact: true, contact_url: contactUrl(env), plans: sold })
  if (name === HIDDEN_PLAN) throw new HttpError(400, 'not_for_sale', `the ${name} plan is not for sale`, { plan: name, plans: sold })
  if (name === 'free') throw new HttpError(400, 'not_for_sale', 'the free plan costs nothing and needs no checkout: every account has it', { plan: name, plans: sold })
  if (!sellable(name, plan)) throw new HttpError(400, 'bad_plan', `plan: one of ${sold.join(', ') || '(none is for sale yet)'}`, { plans: sold })
  const record = await planRecord(env, account.user)
  const form = new URLSearchParams()
  form.set('mode', 'subscription')
  form.set('line_items[0][price]', plan.price)
  form.set('line_items[0][quantity]', '1')
  form.set('client_reference_id', account.user)
  form.set('success_url', env.BILLING_SUCCESS_URL || DEFAULTS.BILLING_SUCCESS_URL)
  form.set('cancel_url', env.BILLING_CANCEL_URL || DEFAULTS.BILLING_CANCEL_URL)
  form.set('metadata[user]', account.user)
  form.set('metadata[plan]', name)
  form.set('subscription_data[metadata][user]', account.user)
  form.set('subscription_data[metadata][plan]', name)
  if (env.STRIPE_MANAGED_PAYMENTS === 'true') form.set('managed_payments[enabled]', 'true')
  if (record?.customer) form.set('customer', record.customer)
  else {
    const email = await addressOf(env, account)
    if (email) form.set('customer_email', email)
  }
  const session = await stripe(env, deps, key, '/checkout/sessions', form)
  if (typeof session.url !== 'string') throw new HttpError(502, 'stripe_error', 'the payment provider answered without a checkout url')
  meter(env, { action: 'billing_checkout', outcome: 'created', status: 200, user: account.user, plan: name })
  return json({ url: session.url })
}

/** the account's address, to prefill Checkout; null for a manually minted account or without the key */
async function addressOf(env: Env, account: Account): Promise<string | null> {
  if (!account.enc || !account.hmac || !env.PUBLISH_KEY) return null
  try { return await decrypt(await keys(env.PUBLISH_KEY), account.enc, account.hmac) } catch { return null }
}

/** POST /v1/billing/portal -> { url }: Stripe's Customer Portal, where a subscription is changed or ended */
export async function portal(req: Request, env: Env, deps: Deps): Promise<Response> {
  const { account } = await authenticate(req, env, deps)
  const key = mustBill(env)
  const wait = await overLimit(env, deps, 'billing', account.user)
  if (wait) throw rateLimited(wait)
  const record = await planRecord(env, account.user)
  if (!record?.customer) throw new HttpError(409, 'no_subscription', 'this account has no subscription to manage', { upgrade_url: upgradeUrl(env) })
  const form = new URLSearchParams()
  form.set('customer', record.customer)
  form.set('return_url', env.UPGRADE_URL || DEFAULTS.UPGRADE_URL)
  const session = await stripe(env, deps, key, '/billing_portal/sessions', form)
  if (typeof session.url !== 'string') throw new HttpError(502, 'stripe_error', 'the payment provider answered without a portal url')
  meter(env, { action: 'billing_portal', outcome: 'created', status: 200, user: account.user })
  return json({ url: session.url })
}

// the webhook ----

/** whether `Stripe-Signature` (`t=<unix>,v1=<hex>[,v1=<hex>]`) signs `<t>.<body>` with the endpoint secret, within the tolerance */
export async function verifyStripe(secret: string, header: string | null, body: string, now: Date, tolerance = TOLERANCE): Promise<boolean> {
  if (!header) return false
  let t = ''
  const v1: string[] = []
  for (const part of header.split(',')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim()
    if (k === 't') t = v
    if (k === 'v1') v1.push(v)
  }
  if (!/^\d{1,12}$/.test(t) || !v1.length) return false
  if (Math.abs(now.getTime() / 1000 - Number(t)) > tolerance) return false
  const want = await hmacSha256Hex(secret, `${t}.${body}`)
  // every candidate is compared, so the time does not say which one matched
  let ok = false
  for (const sig of v1) ok = sameText(sig.toLowerCase(), want) || ok
  return ok
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : v && typeof v === 'object' && typeof (v as Obj).id === 'string' ? ((v as Obj).id as string) : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const first = (v: unknown): Obj => obj((obj(v).data as unknown[] | undefined)?.[0])

interface StoredPlan extends PlanRecord { event_created?: number }

async function userOfCustomer(env: Env, customer: string | null): Promise<string | null> {
  if (!customer) return null
  return ((await env.PUBLISH.get(`cust:${customer}`, 'json')) as TokenRecord | null)?.user ?? null
}

/**
 * POST /v1/billing/webhook: checkout.session.completed, customer.subscription.updated|deleted, invoice.paid,
 * invoice.payment_failed. idempotent on the event id; an event older than the one last applied is not applied.
 */
export async function webhook(req: Request, env: Env, deps: Deps): Promise<Response> {
  if (!billingOn(env)) throw new HttpError(409, 'billing_off', 'billing is off')
  if (!env.STRIPE_WEBHOOK_SECRET) throw new HttpError(503, 'not_configured', 'STRIPE_WEBHOOK_SECRET is not set')
  const body = await req.text()
  if (body.length > 1_000_000) throw new HttpError(413, 'too_large', 'the event is over 1 MB')
  if (!(await verifyStripe(env.STRIPE_WEBHOOK_SECRET, req.headers.get('stripe-signature'), body, deps.now())))
    throw new HttpError(400, 'bad_signature', 'the Stripe-Signature header does not sign this body, or is older than five minutes')
  let ev: Obj
  try { ev = obj(JSON.parse(body)) } catch { throw new HttpError(400, 'bad_json', 'the event is not JSON') }
  const id = str(ev.id), type = str(ev.type) ?? ''
  if (!id || !/^[A-Za-z0-9_]{1,255}$/.test(id)) throw new HttpError(400, 'bad_event', 'the event has no id')
  if (await env.PUBLISH.get(`evt:${id}`)) {
    meter(env, { action: 'billing_webhook', outcome: 'duplicate', status: 200 })
    return json({ ok: true, duplicate: true })
  }
  const outcome = await apply(env, deps, type, obj(obj(ev.data).object), num(ev.created) ?? 0)
  await env.PUBLISH.put(`evt:${id}`, '1', { expirationTtl: TTL.event })
  meter(env, { action: 'billing_webhook', outcome: `${type}:${outcome.action}`, status: 200, user: outcome.user ?? '', plan: outcome.plan ?? '' })
  return json({ ok: true, ...outcome })
}

interface Outcome { action: 'updated' | 'ignored' | 'stale' | 'unknown_user'; user?: string; plan?: string; status?: string }

async function apply(env: Env, deps: Deps, type: string, o: Obj, created: number): Promise<Outcome> {
  const plans = plansOf(env)
  const free = plans.free?.quota_bytes ?? null
  const save = async (user: string, prev: StoredPlan | null, next: Partial<StoredPlan> & { plan: string; status: PlanStatus }): Promise<Outcome> => {
    if (prev?.event_created && created < prev.event_created) return { action: 'stale', user, plan: prev.plan, status: prev.status }
    const record: StoredPlan = {
      quota_bytes: Object.hasOwn(plans, next.plan) ? plans[next.plan].quota_bytes : free,
      current_period_end: prev?.current_period_end ?? null,
      customer: prev?.customer ?? null,
      subscription: prev?.subscription ?? null,
      ...next,
      updated: isoNow(deps),
      event_created: created,
    }
    await env.PUBLISH.put(`plan:${user}`, JSON.stringify(record))
    if (record.customer) await env.PUBLISH.put(`cust:${record.customer}`, JSON.stringify({ user } satisfies TokenRecord))
    return { action: 'updated', user, plan: record.plan, status: record.status }
  }
  // a plan an event may name: one of the deployment's, and never one checkout does not sell (no event grants `internal`)
  const bought = (plan: string) => Object.hasOwn(plans, plan) && !NO_CHECKOUT.includes(plan)
  const existing = async (user: string) => (await env.PUBLISH.get(`plan:${user}`, 'json')) as StoredPlan | null
  const known = async (user: string | null) => (user && (await env.PUBLISH.get(`user:${user}`)) !== null ? user : null)

  if (type === 'checkout.session.completed') {
    if (o.mode !== 'subscription') return { action: 'ignored' }
    const meta = obj(o.metadata)
    const user = await known(str(o.client_reference_id) ?? str(meta.user))
    const plan = str(meta.plan)
    if (!user) return { action: 'unknown_user' }
    if (!plan || !bought(plan)) return { action: 'ignored', user }
    const paid = o.payment_status === 'paid' || o.payment_status === 'no_payment_required'
    return save(user, await existing(user), { plan, status: paid ? 'active' : 'incomplete', customer: str(o.customer), subscription: str(o.subscription) })
  }

  if (type === 'customer.subscription.updated' || type === 'customer.subscription.deleted') {
    const customer = str(o.customer)
    const meta = obj(o.metadata)
    const user = await known(str(meta.user) ?? (await userOfCustomer(env, customer)))
    if (!user) return { action: 'unknown_user' }
    const prev = await existing(user)
    const item = first(o.items)
    const end = num(o.current_period_end) ?? num(item.current_period_end) ?? prev?.current_period_end ?? null
    if (type === 'customer.subscription.deleted')
      return save(user, prev, { plan: 'free', quota_bytes: free, status: 'canceled', current_period_end: end, customer, subscription: str(o.id) })
    const plan = planOfPrice(env, str(obj(item.price).id)) ?? (bought(str(meta.plan) ?? '') ? str(meta.plan)! : prev?.plan)
    const status = STATUSES.includes(o.status as PlanStatus) ? (o.status as PlanStatus) : 'incomplete'
    if (!plan) return { action: 'ignored', user }
    return save(user, prev, { plan, status, current_period_end: end, customer, subscription: str(o.id) })
  }

  if (type === 'invoice.paid' || type === 'invoice.payment_failed') {
    const customer = str(o.customer)
    const details = obj(obj(o.parent).subscription_details ?? o.subscription_details)
    const user = await known(str(obj(details.metadata).user) ?? (await userOfCustomer(env, customer)))
    if (!user) return { action: 'unknown_user' }
    const prev = await existing(user)
    // an invoice says nothing of a plan the account does not hold, and does not revive an ended subscription
    if (!prev || prev.status === 'canceled') return { action: 'ignored', user }
    const line = first(o.lines)
    const end = type === 'invoice.paid' ? num(obj(line.period).end) ?? prev.current_period_end : prev.current_period_end
    return save(user, prev, { plan: prev.plan, quota_bytes: prev.quota_bytes, status: type === 'invoice.paid' ? 'active' : 'past_due', current_period_end: end, customer: customer ?? prev.customer })
  }
  return { action: 'ignored' }
}
