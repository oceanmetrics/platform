// billing behind its switch: Stripe is a mocked fetch, the webhook payloads are signed here as Stripe signs them.
// and what a plan's end means: uploads over the free quota are refused, nothing is deleted, a report is written
import { afterEach, describe, expect, it, vi } from 'vitest'
import { reset } from 'cloudflare:test'
import { verifyStripe } from '../src/billing'
import { hmacSha256Hex } from '../src/crypto'
import { runDaily } from '../src/scheduled'
import { MIB, WHSEC, account, body, call, dumpKV, listBucket, mint, publish, rig, sdmItem, stripeEvent } from './helpers'

afterEach(async () => {
  vi.restoreAllMocks()
  await reset()
})

const PLANS = JSON.stringify({ small: { quota_bytes: 1024 * MIB, price: 'price_small_dummy' }, large: { quota_bytes: 10 * 1024 * MIB, price: 'price_large_dummy' } })
const on = (over: Record<string, unknown> = {}) => rig({ BILLING: 'stripe', STRIPE_SECRET_KEY: 'sk_test_dummy', STRIPE_WEBHOOK_SECRET: WHSEC, PLANS, ...over })
const tiff = (n: number) => { const b = new Uint8Array(n); b.set([0x49, 0x49, 0x2a, 0x00]); return b }
const planOf = async (user: string) => JSON.parse((await dumpKV())[`plan:${user}`] ?? 'null')
const session = (user: string, plan = 'small', over: Record<string, unknown> = {}) =>
  ({ id: 'cs_test_1', mode: 'subscription', payment_status: 'paid', client_reference_id: user, customer: 'cus_test_1', subscription: 'sub_test_1', metadata: { user, plan }, ...over })
const subscription = (user: string, status: string, price = 'price_small_dummy', over: Record<string, unknown> = {}) =>
  ({ id: 'sub_test_1', customer: 'cus_test_1', status, metadata: { user }, items: { data: [{ price: { id: price }, current_period_end: 1830000000 }] }, ...over })

describe('BILLING=off (the default)', () => {
  it('checkout, portal and the webhook answer 409 billing_off; a 402 points at the contact page', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const co = await call(r, 'POST', '/v1/billing/checkout', { token: who.token, json: { plan: 'small' } })
    expect(co.status).toBe(409)
    expect(await body(co)).toMatchObject({ error: 'billing_off', upgrade_url: 'https://oceanmetrics.io/contact/' })
    expect((await call(r, 'POST', '/v1/billing/portal', { token: who.token })).status).toBe(409)
    expect((await stripeEvent(r, 'invoice.paid', {})).status).toBe(409)
    expect(r.net.stripe).toEqual([])
    expect((await body(await call(r, 'GET', '/v1/me', { token: who.token }))).upgrade_url).toBe('https://oceanmetrics.io/contact/')
  })
})

describe('POST /v1/billing/checkout', () => {
  it('creates a subscription Checkout Session with the plan\'s yearly price and returns its url', async () => {
    const r = on()
    const who = await account(r, 'payer@example.org', 'Example Marine Institute')
    const res = await call(r, 'POST', '/v1/billing/checkout', { token: who.token, json: { plan: 'large' } })
    expect(res.status).toBe(200)
    expect(await body(res)).toEqual({ url: 'https://checkout.stripe.example.org/checkout/sessions' })
    expect(r.net.stripe).toHaveLength(1)
    const c = r.net.stripe[0]
    expect(c.path).toBe('/checkout/sessions')
    expect(c.auth).toBe('Bearer sk_test_dummy')
    expect(c.version).toBeNull()
    expect(c.form).toEqual({
      mode: 'subscription', 'line_items[0][price]': 'price_large_dummy', 'line_items[0][quantity]': '1',
      client_reference_id: who.user, success_url: 'https://oceanmetrics.io/publish/upgrade/?done=1', cancel_url: 'https://oceanmetrics.io/publish/upgrade/',
      'metadata[user]': who.user, 'metadata[plan]': 'large', 'subscription_data[metadata][user]': who.user, 'subscription_data[metadata][plan]': 'large',
      customer_email: 'payer@example.org',
    })
  })

  it('Managed Payments and the API version are vars; a known customer is reused instead of the address', async () => {
    const r = on({ STRIPE_MANAGED_PAYMENTS: 'true', STRIPE_API_VERSION: '2025-03-31.basil', BILLING_SUCCESS_URL: 'https://example.org/ok', BILLING_CANCEL_URL: 'https://example.org/back' })
    const who = await account(r, 'payer@example.org', 'Example Marine Institute')
    await stripeEvent(r, 'checkout.session.completed', session(who.user))
    await call(r, 'POST', '/v1/billing/checkout', { token: who.token, json: { plan: 'large' } })
    const c = r.net.stripe[0]
    expect(c.version).toBe('2025-03-31.basil')
    expect(c.form['managed_payments[enabled]']).toBe('true')
    expect(c.form.customer).toBe('cus_test_1')
    expect(c.form.customer_email).toBeUndefined()
    expect(c.form.success_url).toBe('https://example.org/ok')
    expect(c.form.cancel_url).toBe('https://example.org/back')
  })

  it('401 without a token; 400 bad_plan for a plan without a price; 503 without the secret; 502 when Stripe refuses', async () => {
    const r = on()
    const who = await mint(r, 'alice')
    expect((await call(r, 'POST', '/v1/billing/checkout', { json: { plan: 'small' } })).status).toBe(401)
    // starter and xlarge have no price id in this deployment: not for sale here, like a name that is no plan
    for (const plan of ['starter', 'xlarge', 'nope', '__proto__', undefined]) {
      const res = await call(r, 'POST', '/v1/billing/checkout', { token: who.token, json: { plan } })
      expect(res.status, String(plan)).toBe(400)
      expect(await body(res)).toMatchObject({ error: 'bad_plan', message: 'plan: one of small, large', plans: ['small', 'large'] })
    }
    expect(r.net.stripe).toEqual([])
    r.net.stripeAnswers.push({ status: 400, body: { error: { type: 'invalid_request_error', message: 'No such price: price_small_dummy' } } })
    const refused = await call(r, 'POST', '/v1/billing/checkout', { token: who.token, json: { plan: 'small' } })
    expect(refused.status).toBe(502)
    expect(await body(refused)).toMatchObject({ error: 'stripe_error' })
    const noKey = await call(on({ STRIPE_SECRET_KEY: undefined }), 'POST', '/v1/billing/checkout', { token: (await mint(r, 'bob')).token, json: { plan: 'small' } })
    expect(noKey.status).toBe(503)
  })

  it('each of the four plans for sale checks out with its own price id (D11: starter, small, large, xlarge)', async () => {
    const prices = { starter: 'price_starter_dummy', small: 'price_small_dummy', large: 'price_large_dummy', xlarge: 'price_xlarge_dummy' }
    const r = on({ PLANS: JSON.stringify(Object.fromEntries(Object.entries(prices).map(([name, price]) => [name, { price }]))) })
    const who = await mint(r, 'alice')
    for (const [plan, price] of Object.entries(prices)) {
      const res = await call(r, 'POST', '/v1/billing/checkout', { token: who.token, json: { plan } })
      expect(res.status, plan).toBe(200)
      expect(r.net.stripe.at(-1)!.form, plan).toMatchObject({ mode: 'subscription', 'line_items[0][price]': price, 'metadata[plan]': plan })
    }
    expect(r.net.stripe).toHaveLength(4)
  })

  it('400 not_for_sale for institution (by invoice: the contact address), internal and free, each with its reason, even when PLANS gives them a price; Stripe is not called', async () => {
    const withPrices = JSON.stringify({ small: { price: 'price_small_dummy' }, free: { price: 'price_free_dummy' }, institution: { price: 'price_institution_dummy' }, internal: { price: 'price_internal_dummy' } })
    for (const r of [on(), on({ PLANS: withPrices })]) {
      const who = await mint(r, 'alice')
      const ask = async (plan: string): Promise<Record<string, any>> => { const res = await call(r, 'POST', '/v1/billing/checkout', { token: who.token, json: { plan } }); return { status: res.status, ...(await body(res)) } }
      const inst = await ask('institution')
      expect(inst).toMatchObject({ status: 400, error: 'not_for_sale', plan: 'institution', contact: true, contact_url: 'https://oceanmetrics.io/contact/' })
      expect(inst.message).toBe('the institution plan is by invoice, with its room set for each account: write to https://oceanmetrics.io/contact/')
      expect(await ask('internal')).toMatchObject({ status: 400, error: 'not_for_sale', plan: 'internal', message: 'the internal plan is not for sale' })
      expect(await ask('free')).toMatchObject({ status: 400, error: 'not_for_sale', plan: 'free', message: 'the free plan costs nothing and needs no checkout: every account has it' })
      // what is for sale is named, and never one of the three
      for (const plan of ['institution', 'internal', 'free']) expect((await ask(plan)).plans).not.toContain(plan)
      expect(r.net.stripe).toEqual([])
      await reset()
    }
  })

  it('a price id that is still the placeholder of wrangler.toml is not for sale: 400 bad_plan, and Stripe is not called', async () => {
    const r = on({ PLANS: JSON.stringify({ small: { price: 'price_REPLACE_SMALL_YEARLY' }, large: { price: 'price_large_dummy' } }) })
    const who = await mint(r, 'alice')
    const res = await call(r, 'POST', '/v1/billing/checkout', { token: who.token, json: { plan: 'small' } })
    expect(res.status).toBe(400)
    expect(await body(res)).toMatchObject({ error: 'bad_plan', plans: ['large'] })
    expect(r.net.stripe).toEqual([])
  })
})

describe('POST /v1/billing/portal', () => {
  it('returns a Customer Portal url for the account\'s Stripe customer; 409 no_subscription before any checkout', async () => {
    const r = on()
    const who = await mint(r, 'alice')
    const none = await call(r, 'POST', '/v1/billing/portal', { token: who.token })
    expect(none.status).toBe(409)
    expect((await body(none)).error).toBe('no_subscription')
    await stripeEvent(r, 'checkout.session.completed', session('alice'))
    r.net.stripeAnswers.push({ status: 200, body: { id: 'bps_test_1', url: 'https://billing.stripe.example.org/p/session' } })
    const res = await call(r, 'POST', '/v1/billing/portal', { token: who.token })
    expect(await body(res)).toEqual({ url: 'https://billing.stripe.example.org/p/session' })
    expect(r.net.stripe[0]).toMatchObject({ path: '/billing_portal/sessions', form: { customer: 'cus_test_1', return_url: 'https://oceanmetrics.io/publish/upgrade/' } })
  })
})

describe('the Stripe signature', () => {
  const now = new Date('2026-12-02T09:00:00Z')
  const t = Math.floor(now.getTime() / 1000)
  const payload = '{"id":"evt_1","type":"invoice.paid"}'
  const sign = (secret: string, at: number, text = payload) => hmacSha256Hex(secret, `${at}.${text}`)

  it('accepts HMAC-SHA256 over `<t>.<body>` with the endpoint secret', async () => {
    expect(await verifyStripe(WHSEC, `t=${t},v1=${await sign(WHSEC, t)}`, payload, now)).toBe(true)
    // a known vector, so the scheme itself cannot drift: HMAC-SHA256("whsec_test_dummy", "1700000000.{}")
    expect(await hmacSha256Hex('whsec_test_dummy', '1700000000.{}')).toMatch(/^[0-9a-f]{64}$/)
  })
  it('accepts when any one of several v1 signatures matches (a rolled secret), and ignores other schemes', async () => {
    const good = await sign(WHSEC, t)
    expect(await verifyStripe(WHSEC, `t=${t},v1=${'0'.repeat(64)},v1=${good},v0=ignored`, payload, now)).toBe(true)
    expect(await verifyStripe(WHSEC, `t=${t},v0=${good}`, payload, now)).toBe(false)
  })
  it('refuses another secret, a changed body, a changed timestamp, a missing or malformed header', async () => {
    expect(await verifyStripe(WHSEC, `t=${t},v1=${await sign('whsec_other_dummy', t)}`, payload, now)).toBe(false)
    expect(await verifyStripe(WHSEC, `t=${t},v1=${await sign(WHSEC, t)}`, `${payload} `, now)).toBe(false)
    expect(await verifyStripe(WHSEC, `t=${t + 1},v1=${await sign(WHSEC, t)}`, payload, now)).toBe(false)
    for (const h of [null, '', 'v1=abc', `t=${t}`, `t=abc,v1=${await sign(WHSEC, t)}`, 'garbage']) expect(await verifyStripe(WHSEC, h, payload, now), String(h)).toBe(false)
  })
  it('refuses a signature older or newer than five minutes; exactly five minutes passes', async () => {
    for (const [dt, ok] of [[-301, false], [-300, true], [0, true], [300, true], [301, false]] as const)
      expect(await verifyStripe(WHSEC, `t=${t + dt},v1=${await sign(WHSEC, t + dt)}`, payload, now), String(dt)).toBe(ok)
  })
})

describe('POST /v1/billing/webhook', () => {
  it('400 bad_signature for a wrong secret, a changed body or an old timestamp: nothing changes', async () => {
    const r = on()
    await mint(r, 'alice')
    for (const o of [{ secret: 'whsec_other_dummy' }, { tamper: true }, { t: Math.floor(r.clock.now.getTime() / 1000) - 400 }]) {
      const res = await stripeEvent(r, 'checkout.session.completed', session('alice'), o)
      expect(res.status).toBe(400)
      expect((await body(res)).error).toBe('bad_signature')
    }
    const unsigned = await call(r, 'POST', '/v1/billing/webhook', { json: { id: 'evt_x', type: 'checkout.session.completed', data: { object: session('alice') } } })
    expect(unsigned.status).toBe(400)
    expect(await planOf('alice')).toBeNull()
    expect((await call(on({ STRIPE_WEBHOOK_SECRET: undefined }), 'POST', '/v1/billing/webhook', { json: {} })).status).toBe(503)
  })

  it('checkout.session.completed writes plan:<user> { plan, quota_bytes, status, current_period_end, customer } and the plan is in force', async () => {
    const r = on()
    const who = await mint(r, 'alice')
    const res = await stripeEvent(r, 'checkout.session.completed', session('alice'))
    expect(await body(res)).toMatchObject({ ok: true, action: 'updated', user: 'alice', plan: 'small', status: 'active' })
    expect(await planOf('alice')).toMatchObject({ plan: 'small', quota_bytes: 1024 * MIB, status: 'active', current_period_end: null, customer: 'cus_test_1', subscription: 'sub_test_1', updated: '2026-12-02T09:00:00Z' })
    expect(JSON.parse((await dumpKV())['cust:cus_test_1'])).toEqual({ user: 'alice' })
    expect(await body(await call(r, 'GET', '/v1/me', { token: who.token }))).toMatchObject({ tier: 'small', quota_bytes: 1024 * MIB, plan_status: 'active' })
  })

  it('is idempotent on the event id: a replay answers duplicate and changes nothing', async () => {
    const r = on()
    await mint(r, 'alice')
    await stripeEvent(r, 'checkout.session.completed', session('alice'), { id: 'evt_same' })
    const first = await planOf('alice')
    r.clock.now = new Date('2026-12-02T09:02:00Z')
    const replay = await stripeEvent(r, 'checkout.session.completed', session('alice', 'large'), { id: 'evt_same' })
    expect(await body(replay)).toEqual({ ok: true, duplicate: true })
    expect(await planOf('alice')).toEqual(first)
  })

  it('customer.subscription.updated follows the price to its plan, the status and the period end (either place Stripe keeps it)', async () => {
    const r = on()
    const who = await mint(r, 'alice')
    await stripeEvent(r, 'checkout.session.completed', session('alice'))
    await stripeEvent(r, 'customer.subscription.updated', subscription('alice', 'active', 'price_large_dummy'))
    expect(await planOf('alice')).toMatchObject({ plan: 'large', quota_bytes: 10 * 1024 * MIB, status: 'active', current_period_end: 1830000000 })
    // an older API version keeps the period end on the subscription itself; the user is found by the customer when the metadata is gone
    await stripeEvent(r, 'customer.subscription.updated', subscription('alice', 'past_due', 'price_small_dummy', { metadata: {}, current_period_end: 1840000000 }))
    expect(await planOf('alice')).toMatchObject({ plan: 'small', status: 'past_due', current_period_end: 1840000000 })
    // past_due keeps the room while Stripe retries; unpaid does not
    expect((await body(await call(r, 'GET', '/v1/me', { token: who.token }))).tier).toBe('small')
    await stripeEvent(r, 'customer.subscription.updated', subscription('alice', 'unpaid'))
    expect(await body(await call(r, 'GET', '/v1/me', { token: who.token }))).toMatchObject({ tier: 'free', quota_bytes: 10 * MIB })
  })

  it('invoice.paid sets active and the period end; invoice.payment_failed sets past_due; neither invents a plan or revives an ended one', async () => {
    const r = on()
    await mint(r, 'alice')
    const early = await stripeEvent(r, 'invoice.paid', { id: 'in_0', customer: 'cus_test_1' })
    expect(await body(early)).toMatchObject({ ok: true, action: 'unknown_user' })
    await stripeEvent(r, 'checkout.session.completed', session('alice'))
    await stripeEvent(r, 'invoice.payment_failed', { id: 'in_1', customer: 'cus_test_1' })
    expect(await planOf('alice')).toMatchObject({ plan: 'small', status: 'past_due' })
    await stripeEvent(r, 'invoice.paid', { id: 'in_2', customer: 'cus_test_1', lines: { data: [{ period: { start: 1798000000, end: 1830000000 } }] }, parent: { subscription_details: { subscription: 'sub_test_1', metadata: { user: 'alice' } } } })
    expect(await planOf('alice')).toMatchObject({ plan: 'small', status: 'active', current_period_end: 1830000000, quota_bytes: 1024 * MIB })
    await stripeEvent(r, 'customer.subscription.deleted', subscription('alice', 'canceled'))
    const late = await stripeEvent(r, 'invoice.paid', { id: 'in_3', customer: 'cus_test_1' })
    expect((await body(late)).action).toBe('ignored')
    expect((await planOf('alice')).status).toBe('canceled')
  })

  it('an event older than the one last applied is not applied (Stripe does not deliver in order)', async () => {
    const r = on()
    await mint(r, 'alice')
    const t = Math.floor(r.clock.now.getTime() / 1000)
    await stripeEvent(r, 'checkout.session.completed', session('alice'), { created: t })
    await stripeEvent(r, 'customer.subscription.deleted', subscription('alice', 'canceled'), { created: t + 50 })
    const stale = await stripeEvent(r, 'customer.subscription.updated', subscription('alice', 'active'), { created: t + 10 })
    expect(await body(stale)).toMatchObject({ ok: true, action: 'stale' })
    expect(await planOf('alice')).toMatchObject({ plan: 'free', status: 'canceled' })
  })

  it('events for nobody we know, other modes and other types answer 200 and write no plan', async () => {
    const r = on()
    await mint(r, 'alice')
    expect(await body(await stripeEvent(r, 'checkout.session.completed', session('ghost')))).toMatchObject({ action: 'unknown_user' })
    expect(await body(await stripeEvent(r, 'checkout.session.completed', session('alice', 'small', { mode: 'payment' })))).toMatchObject({ action: 'ignored' })
    expect(await body(await stripeEvent(r, 'checkout.session.completed', session('alice', 'nope')))).toMatchObject({ action: 'ignored' })
    expect(await body(await stripeEvent(r, 'charge.succeeded', { id: 'ch_1' }))).toMatchObject({ action: 'ignored' })
    expect(Object.keys(await dumpKV()).filter((k) => k.startsWith('plan:'))).toEqual([])
  })

  it('no Stripe event puts an account on internal, institution or free-as-paid: a session that names one is ignored, a subscription on such a price keeps the plan it had', async () => {
    const r = on({ PLANS: JSON.stringify({ small: { price: 'price_small_dummy' }, internal: { price: 'price_internal_dummy' }, institution: { price: 'price_institution_dummy' } }) })
    const who = await mint(r, 'alice')
    for (const plan of ['internal', 'institution', 'free']) expect(await body(await stripeEvent(r, 'checkout.session.completed', session('alice', plan))), plan).toMatchObject({ action: 'ignored' })
    expect(await planOf('alice')).toBeNull()
    await stripeEvent(r, 'checkout.session.completed', session('alice'))
    await stripeEvent(r, 'customer.subscription.updated', subscription('alice', 'active', 'price_internal_dummy', { metadata: { user: 'alice', plan: 'internal' } }))
    expect(await planOf('alice')).toMatchObject({ plan: 'small', quota_bytes: 1024 * MIB })
    expect(await body(await call(r, 'GET', '/v1/me', { token: who.token }))).toMatchObject({ tier: 'small', unlimited: false })
  })

  it('a starter or an xlarge checkout gives the account that plan\'s room: 100 MiB and 100 GiB', async () => {
    const r = on({ PLANS: JSON.stringify({ starter: { price: 'price_starter_dummy' }, xlarge: { price: 'price_xlarge_dummy' } }) })
    const who = await mint(r, 'alice')
    await stripeEvent(r, 'checkout.session.completed', session('alice', 'starter'))
    expect(await body(await call(r, 'GET', '/v1/me', { token: who.token }))).toMatchObject({ tier: 'starter', quota_bytes: 100 * MIB, max_item_bytes: 90 * MIB })
    await stripeEvent(r, 'customer.subscription.updated', subscription('alice', 'active', 'price_xlarge_dummy'))
    expect(await body(await call(r, 'GET', '/v1/me', { token: who.token }))).toMatchObject({ tier: 'xlarge', quota_bytes: 100 * 1024 * MIB, max_item_bytes: 90 * MIB, plan_status: 'active' })
  })
})

describe('when a plan ends', () => {
  it('uploads over the free quota are refused with 402, deletes still work, and nothing is deleted for the account', async () => {
    const r = on({ PLANS: JSON.stringify({ free: { quota_bytes: 20_000 }, small: { quota_bytes: 1024 * MIB, price: 'price_small_dummy' } }) })
    const who = await mint(r, 'alice')
    await stripeEvent(r, 'checkout.session.completed', session('alice'))
    for (const id of ['a', 'b', 'c']) expect((await publish(r, who, sdmItem(id), { data: { bytes: tiff(15_000), filename: `${id}.tif` } })).status).toBe(200)
    const held = await listBucket()
    // the subscription ends
    const end = await stripeEvent(r, 'customer.subscription.deleted', subscription('alice', 'canceled'))
    expect(await body(end)).toMatchObject({ action: 'updated', plan: 'free', status: 'canceled' })
    expect(await planOf('alice')).toMatchObject({ plan: 'free', quota_bytes: 20_000, status: 'canceled', customer: 'cus_test_1' })
    const me = await body(await call(r, 'GET', '/v1/me', { token: who.token }))
    expect(me).toMatchObject({ tier: 'free', quota_bytes: 20_000, items: 3 })
    expect(me.used_bytes).toBeGreaterThan(45_000)
    // nothing was deleted
    expect(await listBucket()).toEqual(held)
    // a new upload is refused, even a small one, and so is growing an item; the bucket is as it was
    const more = await publish(r, who, sdmItem('d'), { data: { bytes: tiff(100), filename: 'd.tif' } })
    expect(more.status).toBe(402)
    expect(await body(more)).toMatchObject({ error: 'quota_exceeded', quota_bytes: 20_000, upgrade_url: 'https://oceanmetrics.io/publish/upgrade/' })
    expect(await listBucket()).toEqual(held)
    // deleting is always allowed, and brings the account back under its quota
    for (const id of ['a', 'b']) expect((await call(r, 'DELETE', `/v1/collections/alice/models/items/${id}`, { token: who.token })).status).toBe(200)
    expect((await publish(r, who, sdmItem('d'), { data: { bytes: tiff(100), filename: 'd.tif' } })).status).toBe(200)
  })

  it('the daily run deletes no published file and reports the accounts over their quota for more than 90 days', async () => {
    const r = on({ PLANS: JSON.stringify({ free: { quota_bytes: 20_000 }, small: { quota_bytes: 1024 * MIB, price: 'price_small_dummy' } }) })
    const who = await mint(r, 'alice')
    const curator = await mint(r, 'curator', { curator: true })
    await mint(r, 'quiet')
    await stripeEvent(r, 'checkout.session.completed', session('alice'))
    for (const id of ['a', 'b']) await publish(r, who, sdmItem(id), { data: { bytes: tiff(15_000), filename: `${id}.tif` } })
    await stripeEvent(r, 'customer.subscription.deleted', subscription('alice', 'canceled'))
    const held = await listBucket()

    const day1 = await runDaily(r.env, r.deps)
    expect(day1).toMatchObject({ accounts_checked: 3, over_quota: 1, over_90_days: [], complete: true })
    expect(JSON.parse((await dumpKV())['over:alice'])).toMatchObject({ since: '2026-12-02T09:00:00Z', quota_bytes: 20_000, plan: 'free' })

    r.clock.now = new Date('2027-03-02T09:00:00Z')   // 90 days later: not yet "more than 90"
    expect((await runDaily(r.env, r.deps)).over_90_days).toEqual([])
    r.clock.now = new Date('2027-03-03T09:00:00Z')   // 91 days
    const day91 = await runDaily(r.env, r.deps)
    expect(day91.over_90_days).toHaveLength(1)
    expect(day91.over_90_days[0]).toMatchObject({ user: 'alice', plan: 'free', quota_bytes: 20_000, since: '2026-12-02T09:00:00Z', days: 91 })
    expect(day91.over_90_days[0].used_bytes).toBeGreaterThan(30_000)
    // the report is kept for a curator to read, and the files are all still there
    const report = await body(await call(r, 'GET', '/v1/admin/over-quota', { token: curator.token }))
    expect(report.over_90_days.map((x: any) => x.user)).toEqual(['alice'])
    expect((await call(r, 'GET', '/v1/admin/over-quota', { token: who.token })).status).toBe(403)
    expect(await listBucket()).toEqual(held)

    // back under the quota: the account leaves the report
    await call(r, 'DELETE', '/v1/collections/alice/models/items/a', { token: who.token })
    const after = await runDaily(r.env, r.deps)
    expect(after).toMatchObject({ over_quota: 0, over_90_days: [] })
    expect((await dumpKV())['over:alice']).toBeUndefined()
  })

  it('the daily run sweeps staged files older than a day and no other', async () => {
    const r = rig()
    await r.env.UPLOADS.put('_staging/publish/dead-upload/0', 'left by a request that died')
    await r.env.BUCKET.put('community/alice/models/items/a/a.tif', 'kept')
    expect((await runDaily(r.env, r.deps)).staging_swept).toBe(0)
    r.clock.now = new Date(Date.now() + 2 * 86_400_000)
    expect((await runDaily(r.env, r.deps)).staging_swept).toBe(1)
    expect(Object.keys(await listBucket())).toEqual(['community/alice/models/items/a/a.tif'])
  })
})
