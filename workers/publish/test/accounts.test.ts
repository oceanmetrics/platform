// self-service tokens: signup -> the confirmation mail -> the token once; one account per address; rotation; the
// SIGNUP switch; the rate limits. and what is kept: no address, no token and no code in KV, in the logs or the metrics
import { afterEach, describe, expect, it, vi } from 'vitest'
import { reset } from 'cloudflare:test'
import { COMMUNITY_BUCKET } from '../src/config'
import { decrypt, hmacHex, keys, sha256Hex } from '../src/crypto'
import type { Account } from '../src/env'
import { API, KEY, MIB, account, bin, body, call, codeIn, dumpKV, listBucket, mint, publish, rig, sdmItem } from './helpers'

afterEach(async () => {
  vi.restoreAllMocks()
  await reset()
})

const EMAIL = 'modeller@example.org'
const signup = (r: ReturnType<typeof rig>, json: Record<string, unknown>, ip = '203.0.113.7') => call(r, 'POST', '/v1/signup', { json, ip })
const ok = { email: EMAIL, name: 'Example Marine Institute', accept_terms: true }

describe('POST /v1/signup', () => {
  it('answers 202, stores a pending record by the hash of its code, and sends the confirmation through the provider', async () => {
    const r = rig()
    const res = await signup(r, { ...ok, email: '  Modeller@Example.org ' })
    expect(res.status).toBe(202)
    expect(await body(res)).toEqual({ ok: true, status: 'pending', expires_in: 172800 })
    expect(res.headers.get('x-om-turnstile')).toBe('skipped')
    expect(r.net.mails).toHaveLength(1)
    const m = r.net.mails[0]
    expect(m.to).toBe(EMAIL)
    expect(m.from).toBe('Ocean Metrics <info@oceanmetrics.io>')
    expect(m.subject).toBe('Confirm your Ocean Metrics publish account')
    expect(m.text).toMatch(new RegExp(`^${API.replace(/\./g, '\\.')}/v1/confirm\\?c=[A-Za-z0-9_-]{43}$`, 'm'))
    const code = codeIn(m.text)
    const kv = await dumpKV()
    expect(Object.keys(kv).filter((k) => k.startsWith('pending:'))).toEqual([`pending:${await sha256Hex(code)}`])
    // nothing readable: no address and no code in KV; no account yet
    const raw = JSON.stringify(kv)
    expect(raw.toLowerCase()).not.toContain('example.org')
    expect(raw).not.toContain(code)
    expect(Object.keys(kv).some((k) => k.startsWith('user:') || k.startsWith('token:') || k.startsWith('email:'))).toBe(false)
  })

  it('400 for a bad address, a missing name, terms not accepted, or an unusable user name; nothing is stored or sent', async () => {
    const r = rig()
    const cases: [Record<string, unknown>, string][] = [
      [{ ...ok, email: 'not an address' }, 'bad_email'],
      [{ ...ok, name: '' }, 'bad_name'],
      [{ ...ok, name: 'x'.repeat(101) }, 'bad_name'],
      [{ ...ok, accept_terms: 'yes' }, 'terms_required'],
      [{ email: EMAIL, name: 'A' }, 'terms_required'],
      [{ ...ok, user: 'Bad Name' }, 'bad_user'],
      [{ ...ok, user: 'admin' }, 'bad_user'],
      [{ ...ok, user: 'a--b' }, 'bad_user'],
    ]
    for (const [json, error] of cases) {
      const res = await signup(r, json, `198.51.100.${cases.findIndex((c) => c[0] === json)}`)
      expect(res.status, error).toBe(400)
      expect((await body(res)).error).toBe(error)
    }
    expect(r.net.mails).toHaveLength(0)
    expect(Object.keys(await dumpKV()).filter((k) => !k.startsWith('rl:'))).toEqual([])
  })

  it('with TURNSTILE_SECRET: a missing or failing token is 403 and stores nothing; a passing one signs up', async () => {
    const r = rig({ TURNSTILE_SECRET: 'ts-secret' })
    expect((await signup(r, ok)).status).toBe(403)
    const bad = await signup(r, { ...ok, turnstile_token: 'fail' })
    expect(bad.status).toBe(403)
    expect((await body(bad)).error).toBe('turnstile_failed')
    expect(r.net.mails).toHaveLength(0)
    const good = await signup(r, { ...ok, turnstile_token: 'pass' })
    expect(good.status).toBe(202)
    expect(good.headers.get('x-om-turnstile')).toBeNull()
    expect(r.net.mails).toHaveLength(1)
  })

  it('SIGNUP=off refuses; without PUBLISH_KEY signup is 503 while a minted token still works', async () => {
    const off = await signup(rig({ SIGNUP: 'off' }), ok)
    expect(off.status).toBe(403)
    expect((await body(off)).error).toBe('signup_closed')
    const r = rig({ PUBLISH_KEY: undefined })
    const res = await signup(r, ok)
    expect(res.status).toBe(503)
    expect((await body(res)).error).toBe('not_configured')
    const who = await mint(r, 'alice')
    expect((await call(r, 'GET', '/v1/me', { token: who.token })).status).toBe(200)
  })

  it('SIGNUP=invite (the default) needs a code from KV; the code is spent when the account is confirmed and may grant a plan', async () => {
    const r = rig({ SIGNUP: undefined })
    const none = await signup(r, ok)
    expect(none.status).toBe(403)
    expect((await body(none)).error).toBe('invite_required')
    expect((await signup(r, { ...ok, invite: 'wrong-code' })).status).toBe(403)
    // an invite as scripts/mint.sh writes it: by the sha256 of the code
    await r.env.PUBLISH.put(`invite:${await sha256Hex('inv_test_code')}`, JSON.stringify({ uses_left: 1, plan: 'small', note: 'pilot' }))
    expect((await signup(r, { ...ok, invite: 'inv_test_code' })).status).toBe(202)
    const c = await body(await call(r, 'GET', `/v1/confirm?c=${codeIn(r.net.mails[0].text)}`))
    expect(c).toMatchObject({ user: 'example-marine-institute', tier: 'small', quota_bytes: 1024 * MIB })
    expect(JSON.parse((await dumpKV())[`invite:${await sha256Hex('inv_test_code')}`]).uses_left).toBe(0)
    // spent: the next address is refused
    const next = await signup(r, { ...ok, email: 'second@example.org', invite: 'inv_test_code' }, '198.51.100.9')
    expect(next.status).toBe(403)
  })

  it('rate limits: 5 signups per ip in ten minutes, then 429 with Retry-After; 3 mails an hour per address whatever the ip', async () => {
    const r = rig()
    for (let i = 0; i < 5; i++) expect((await signup(r, { ...ok, email: `u${i}@example.org` })).status).toBe(202)
    const over = await signup(r, { ...ok, email: 'u6@example.org' })
    expect(over.status).toBe(429)
    expect((await body(over)).error).toBe('rate_limited')
    expect(Number(over.headers.get('retry-after'))).toBeGreaterThan(0)
    // the same address from many ips: the same 202, but only three mails
    const r2 = rig()
    for (let i = 0; i < 5; i++) expect((await signup(r2, ok, `192.0.2.${i}`)).status).toBe(202)
    expect(r2.net.mails).toHaveLength(3)
  })

  it('502 send_failed when the provider refuses the mail', async () => {
    const r = rig()
    r.net.resend.push(500)
    const res = await signup(r, ok)
    expect(res.status).toBe(502)
    expect((await body(res)).error).toBe('send_failed')
  })

  it('PROVIDER=log sends nothing and logs the mail with the address redacted', async () => {
    const lines: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { lines.push(a.join(' ')) })
    const r = rig({ PROVIDER: 'log' })
    expect((await signup(r, ok)).status).toBe(202)
    expect(r.net.fetched).toEqual([])
    expect(lines.join('\n')).toContain('/v1/confirm?c=')
    expect(lines.join('\n')).not.toContain('@')
  })
})

describe('GET /v1/confirm', () => {
  it('returns the token once as JSON; only its sha256 is stored, the address only encrypted', async () => {
    const r = rig()
    await signup(r, ok)
    const code = codeIn(r.net.mails[0].text)
    const res = await call(r, 'GET', `/v1/confirm?c=${code}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const out = await body(res)
    expect(out).toMatchObject({ ok: true, user: 'example-marine-institute', name: 'Example Marine Institute', tier: 'free', quota_bytes: 10 * MIB, api: API, recovered: false })
    expect(out.token).toMatch(/^omp_[A-Za-z0-9_-]{43}$/)
    // once
    const again = await call(r, 'GET', `/v1/confirm?c=${code}`)
    expect(again.status).toBe(404)
    expect((await body(again)).error).toBe('invalid_or_expired')
    // what KV holds
    const kv = await dumpKV()
    const raw = JSON.stringify(kv)
    expect(raw).not.toContain(out.token)
    expect(raw.toLowerCase()).not.toContain('example.org')
    const hash = await sha256Hex(out.token)
    expect(JSON.parse(kv[`token:${hash}`])).toEqual({ user: out.user })
    const acct = JSON.parse(kv[`user:${out.user}`]) as Account
    expect(acct).toMatchObject({ user: out.user, token_hash: hash, created: '2026-12-02T09:00:00Z', terms_accepted: '2026-12-02T09:00:00Z' })
    const k = await keys(KEY)
    expect(await decrypt(k, acct.enc!, acct.hmac!)).toBe(EMAIL)
    expect(acct.hmac).toBe(await hmacHex(k.addr, EMAIL))
    expect(JSON.parse(kv[`email:${acct.hmac}`])).toEqual({ user: out.user })
    expect(Object.keys(kv).some((key) => key.startsWith('pending:'))).toBe(false)
    // the token works
    expect((await body(await call(r, 'GET', '/v1/me', { token: out.token }))).user).toBe(out.user)
  })

  it('in a browser the link shows a page with a button and spends nothing; the button POSTs and shows the token once', async () => {
    const r = rig()
    await signup(r, ok)
    const code = codeIn(r.net.mails[0].text)
    const page = await call(r, 'GET', `/v1/confirm?c=${code}`, { headers: { accept: 'text/html,application/xhtml+xml' } })
    expect(page.status).toBe(200)
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'")
    const html = await page.text()
    expect(html).toContain('<form method="post" action="/v1/confirm">')
    expect(html).toContain(`value="${code}"`)
    expect(html).not.toContain('omp_')
    expect(Object.keys(await dumpKV()).some((k) => k.startsWith('user:'))).toBe(false)
    // a mail scanner opening the link twice changes nothing; the button does
    const post = await call(r, 'POST', '/v1/confirm', { body: `c=${code}`, headers: { accept: 'text/html', 'content-type': 'application/x-www-form-urlencoded' } })
    expect(post.status).toBe(200)
    const shown = await post.text()
    const token = /omp_[A-Za-z0-9_-]{43}/.exec(shown)![0]
    expect(shown).toContain('shown <strong>once</strong>')
    expect((await call(r, 'GET', '/v1/me', { token })).status).toBe(200)
    const spent = await call(r, 'POST', '/v1/confirm', { body: `c=${code}`, headers: { accept: 'text/html', 'content-type': 'application/x-www-form-urlencoded' } })
    expect(spent.status).toBe(404)
    expect(await spent.text()).toContain('This link cannot be used')
  })

  it('400 for a malformed code, 404 for an unknown one and for one older than 48 hours', async () => {
    const r = rig()
    expect((await call(r, 'GET', '/v1/confirm?c=short')).status).toBe(400)
    expect((await call(r, 'GET', `/v1/confirm?c=${'a'.repeat(43)}`)).status).toBe(404)
    await signup(r, ok)
    r.clock.now = new Date('2026-12-04T09:00:01Z')
    expect((await call(r, 'GET', `/v1/confirm?c=${codeIn(r.net.mails[0].text)}`)).status).toBe(404)
  })

  it('user names: the wished one, else one made from the name; a taken wish is 409, a taken made one gets a suffix', async () => {
    const r = rig()
    const a = await account(r, 'a@example.org', 'Example Marine Institute', { user: 'emi' })
    expect(a.user).toBe('emi')
    const taken = await signup(r, { ...ok, email: 'b@example.org', user: 'emi' }, '198.51.100.77')
    expect(taken.status).toBe(409)
    expect((await body(taken)).error).toBe('user_taken')
    const c = await account(r, 'c@example.org', 'Example Marine Institute')
    expect(c.user).toBe('example-marine-institute')
    const d = await account(r, 'd@example.org', 'Example Marine Institute')
    expect(d.user).toBe('example-marine-institute-2')
    const e = await account(r, 'e@example.org', 'Ærøskøbing Lab (日本)')
    expect(e.user).toMatch(/^[a-z0-9][a-z0-9-]*[a-z0-9]$/)
  })
})

describe('one account per address, and recovery', () => {
  it('a second signup with the same address answers the same 202 and its link issues a new token for the same account', async () => {
    const r = rig()
    const first = await account(r, EMAIL, 'Example Marine Institute')
    const res = await signup(r, { ...ok, name: 'Another Name', user: 'another' }, '198.51.100.201')
    expect(res.status).toBe(202)
    expect(await body(res)).toEqual({ ok: true, status: 'pending', expires_in: 172800 })
    expect(r.net.mails.at(-1)!.subject).toBe('Your Ocean Metrics publish token')
    const out = await body(await call(r, 'GET', `/v1/confirm?c=${codeIn(r.net.mails.at(-1)!.text)}`))
    expect(out).toMatchObject({ user: first.user, recovered: true })
    expect(out.token).not.toBe(first.token)
    // the old token is dead, the new one is the account's; still one account
    expect((await call(r, 'GET', '/v1/me', { token: first.token })).status).toBe(401)
    expect((await call(r, 'GET', '/v1/me', { token: out.token })).status).toBe(200)
    const kv = await dumpKV()
    expect(Object.keys(kv).filter((k) => k.startsWith('user:'))).toEqual([`user:${first.user}`])
    expect(Object.keys(kv).filter((k) => k.startsWith('token:'))).toHaveLength(1)
  })

  it('recovery needs no invite while SIGNUP=invite', async () => {
    const r = rig()
    const first = await account(r, EMAIL, 'Example Marine Institute')
    r.env.SIGNUP = 'invite'
    expect((await signup(r, ok, '198.51.100.202')).status).toBe(202)
    const out = await body(await call(r, 'GET', `/v1/confirm?c=${codeIn(r.net.mails.at(-1)!.text)}`))
    expect(out).toMatchObject({ user: first.user, recovered: true })
  })
})

describe('POST /v1/token/rotate', () => {
  it('returns a new token once and ends the old one; 401 without a token; 5 an hour', async () => {
    const r = rig()
    const who = await account(r, EMAIL, 'Example Marine Institute')
    expect((await call(r, 'POST', '/v1/token/rotate')).status).toBe(401)
    const res = await call(r, 'POST', '/v1/token/rotate', { token: who.token })
    expect(res.status).toBe(200)
    const out = await body(res)
    expect(out.user).toBe(who.user)
    expect(out.token).toMatch(/^omp_/)
    expect(out.token).not.toBe(who.token)
    expect((await call(r, 'GET', '/v1/me', { token: who.token })).status).toBe(401)
    expect((await call(r, 'GET', '/v1/me', { token: out.token })).status).toBe(200)
    const kv = await dumpKV()
    expect(Object.keys(kv).filter((k) => k.startsWith('token:'))).toEqual([`token:${await sha256Hex(out.token)}`])
    expect(JSON.stringify(kv)).not.toContain(out.token)
    let token = out.token
    for (let i = 0; i < 4; i++) token = (await body(await call(r, 'POST', '/v1/token/rotate', { token }))).token
    expect((await call(r, 'POST', '/v1/token/rotate', { token })).status).toBe(429)
  })
})

// decision D12: tokens are self-service by confirmed email. the three rules of the flow, each on its own ----
describe('sign-up -> confirm -> token (D12)', () => {
  const cog = () => ({ bytes: bin('tiny-cog.tif'), filename: 'surface.tif', type: 'image/tiff' })
  const tokens = async () => Object.keys(await dumpKV()).filter((k) => k.startsWith('token:'))

  it('an unconfirmed address gets no token: the 202 holds none, no route issues one without the code, nothing can be published, and after 48 hours nothing is left', async () => {
    const r = rig()
    const res = await signup(r, ok)
    expect(res.status).toBe(202)
    const answer = await res.text()
    expect(answer).not.toContain('omp_')
    expect(Object.keys(JSON.parse(answer)).sort()).toEqual(['expires_in', 'ok', 'status'])
    expect([...res.headers.keys()].some((h) => h.includes('token'))).toBe(false)
    // the mail holds the link, never a token
    expect(`${r.net.mails[0].text}\n${r.net.mails[0].html}`).not.toContain('omp_')
    // no token exists for the address, and no account under the name it will get
    expect(await tokens()).toEqual([])
    expect(Object.keys(await dumpKV()).some((k) => k.startsWith('user:') || k.startsWith('email:'))).toBe(false)
    // the routes that issue a token want the code or a token: without either, nothing
    expect((await call(r, 'GET', '/v1/confirm')).status).toBe(400)
    expect((await call(r, 'GET', `/v1/confirm?c=${'x'.repeat(43)}`)).status).toBe(404)
    expect((await call(r, 'POST', '/v1/token/rotate')).status).toBe(401)
    expect((await call(r, 'GET', '/v1/me')).status).toBe(401)
    // the name the account will have cannot be published to: there is no token for it yet
    const refused = await publish(r, { user: 'example-marine-institute', token: 'omp_' + 'x'.repeat(43) }, sdmItem('a'), { data: cog() })
    expect(refused.status).toBe(401)
    expect(await listBucket()).toEqual({})
    // signing up again changes nothing of that: still no account, still no token
    expect((await signup(r, ok, '198.51.100.31')).status).toBe(202)
    expect(await tokens()).toEqual([])
    // and a link that is never opened issues nothing, ever: after 48 hours it is refused
    r.clock.now = new Date(r.clock.now.getTime() + 48 * 3600 * 1000 + 1000)
    for (const m of r.net.mails) expect((await call(r, 'GET', `/v1/confirm?c=${codeIn(m.text)}`)).status).toBe(404)
    expect(await tokens()).toEqual([])
    expect(Object.keys(await dumpKV()).some((k) => k.startsWith('user:'))).toBe(false)
  })

  it('a confirmation link works once: the second use, as JSON or by the button, is 404 and issues nothing; the first token keeps working', async () => {
    const r = rig()
    await signup(r, ok)
    const code = codeIn(r.net.mails[0].text)
    const first = await body(await call(r, 'GET', `/v1/confirm?c=${code}`))
    expect(first.token).toMatch(/^omp_[A-Za-z0-9_-]{43}$/)
    expect(await tokens()).toHaveLength(1)
    for (const again of [
      await call(r, 'GET', `/v1/confirm?c=${code}`),
      await call(r, 'POST', '/v1/confirm', { json: { c: code } }),
      await call(r, 'POST', '/v1/confirm', { body: `c=${code}`, headers: { accept: 'text/html', 'content-type': 'application/x-www-form-urlencoded' } }),
    ]) {
      expect(again.status).toBe(404)
      expect(await again.text()).not.toContain('omp_')
    }
    // one account, one token, and it is the first one
    expect(await tokens()).toEqual([`token:${await sha256Hex(first.token)}`])
    expect((await call(r, 'GET', '/v1/me', { token: first.token })).status).toBe(200)
  })

  it('two links sent to one address each work once, and the later one ends the token of the earlier: an address never holds two tokens', async () => {
    const r = rig()
    await signup(r, ok)
    await signup(r, ok, '198.51.100.32')
    const [a, b] = r.net.mails.map((m) => codeIn(m.text))
    expect(a).not.toBe(b)
    const one = await body(await call(r, 'GET', `/v1/confirm?c=${a}`))
    const two = await body(await call(r, 'GET', `/v1/confirm?c=${b}`))
    expect(two).toMatchObject({ user: one.user, recovered: true })
    expect((await call(r, 'GET', '/v1/me', { token: one.token })).status).toBe(401)
    expect((await call(r, 'GET', '/v1/me', { token: two.token })).status).toBe(200)
    expect(await tokens()).toHaveLength(1)
    expect((await call(r, 'GET', `/v1/confirm?c=${a}`)).status).toBe(404)
    expect((await call(r, 'GET', `/v1/confirm?c=${b}`)).status).toBe(404)
  })

  it('rotate invalidates the old token on every route: me, a publish, a delete, a review request and a second rotate; what it published stays the account\'s', async () => {
    const r = rig()
    const who = await account(r, EMAIL, 'Example Marine Institute')
    expect((await publish(r, who, sdmItem('a'), { data: cog() })).status).toBe(200)
    const fresh = { user: who.user, token: (await body(await call(r, 'POST', '/v1/token/rotate', { token: who.token }))).token as string }
    const path = `/v1/collections/${who.user}/models/items/a`
    for (const res of [
      await call(r, 'GET', '/v1/me', { token: who.token }),
      await publish(r, who, sdmItem('b'), { data: cog() }),
      await call(r, 'DELETE', path, { token: who.token }),
      await call(r, 'POST', `/v1/review/${who.user}/models/a`, { token: who.token }),
      await call(r, 'POST', '/v1/token/rotate', { token: who.token }),
    ]) {
      expect(res.status).toBe(401)
      expect((await body(res)).error).toBe('invalid_token')
    }
    // nothing the old token tried went through, and the new one owns what was published
    expect(await tokens()).toEqual([`token:${await sha256Hex(fresh.token)}`])
    expect(Object.keys(await listBucket()).filter((k) => k.endsWith('/items/b.json'))).toEqual([])
    expect((await body(await call(r, 'GET', '/v1/me', { token: fresh.token }))).items).toBe(1)
    expect((await call(r, 'DELETE', path, { token: fresh.token })).status).toBe(200)
  })
})

describe('signup in production (D12: open, with Turnstile and Resend)', () => {
  const prod = { DEPLOY_ENV: 'production', BUCKET_NAME: COMMUNITY_BUCKET, UPLOADS_NAME: 'om-sdm-publish-uploads', OM_STORAGE: 'https://community.example.org', SIGNUP: 'open', TURNSTILE_SECRET: 'ts-secret' }

  it('with Resend and Turnstile set, an address that passes the check signs up and confirms; one that does not is refused', async () => {
    const r = rig(prod)
    expect((await signup(r, ok)).status).toBe(403)
    expect((await signup(r, { ...ok, turnstile_token: 'pass' })).status).toBe(202)
    const out = await body(await call(r, 'GET', `/v1/confirm?c=${codeIn(r.net.mails[0].text)}`))
    expect(out.token).toMatch(/^omp_/)
    expect((await body(await call(r, 'GET', '/v1/health')))).toMatchObject({ deploy_env: 'production', signup: 'open', signup_ok: true, config_ok: true, turnstile: 'on', provider: 'resend' })
  })

  it('503 not_configured, and no mail, when production lacks the Turnstile secret, the Resend key, or would log its mail; a token that exists still works', async () => {
    const lines: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { lines.push(a.join(' ')) })
    const cases: [Record<string, unknown>, string][] = [
      [{ TURNSTILE_SECRET: undefined }, 'TURNSTILE_SECRET is not set: open signup in production needs the anti-robot check'],
      [{ RESEND_KEY: undefined }, 'RESEND_KEY is not set'],
      [{ PROVIDER: 'log' }, 'production sends the confirmation mail through Resend: PROVIDER must be "resend"'],
    ]
    for (const [over, reason] of cases) {
      const r = rig({ ...prod, ...over })
      const res = await signup(r, { ...ok, turnstile_token: 'pass' })
      expect(res.status, reason).toBe(503)
      expect(await body(res)).toMatchObject({ error: 'not_configured', message: reason, problems: [reason] })
      expect(r.net.mails).toEqual([])
      expect(Object.keys(await dumpKV()).filter((k) => k.startsWith('pending:'))).toEqual([])
      expect(await body(await call(r, 'GET', '/v1/health'))).toMatchObject({ signup_ok: false, signup_problems: [reason], config_ok: true })
      const who = await mint(r, 'alice')
      expect((await call(r, 'GET', '/v1/me', { token: who.token })).status).toBe(200)
      await reset()
    }
    // the confirmation link was never printed to a log
    expect(lines.join('\n')).not.toContain('/v1/confirm?c=')
  })

  it('staging keeps its mail in the log and needs no Turnstile: the same request on staging is accepted', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const r = rig({ SIGNUP: 'open', PROVIDER: 'log', RESEND_KEY: undefined })
    expect((await signup(r, ok)).status).toBe(202)
    expect(r.net.mails).toEqual([])
  })
})

describe('bad tokens', () => {
  it('thirty unknown tokens from one ip in ten minutes, then 429: the token space is not searched from one address', async () => {
    const r = rig()
    for (let i = 0; i < 30; i++) expect((await call(r, 'GET', '/v1/me', { token: `omp_guess_${String(i).padStart(20, '0')}` })).status).toBe(401)
    const over = await call(r, 'GET', '/v1/me', { token: 'omp_guess_one_more_000000000' })
    expect(over.status).toBe(429)
    // another ip is not held back, and no ip is in KV
    expect((await call(r, 'GET', '/v1/me', { token: 'omp_guess_one_more_000000000', ip: '192.0.2.50' })).status).toBe(401)
    expect(JSON.stringify(await dumpKV())).not.toContain('203.0.113.7')
  })
})

describe('what is logged', () => {
  it('no address, token, code or ip in any Analytics Engine point or console line of a signup, confirm, rotate and me', async () => {
    const lines: string[] = []
    for (const m of ['log', 'error', 'warn'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { lines.push(a.join(' ')) })
    const r = rig()
    const who = await account(r, EMAIL, 'Example Marine Institute')
    const code = codeIn(r.net.mails[0].text)
    const rotated = (await body(await call(r, 'POST', '/v1/token/rotate', { token: who.token }))).token
    await call(r, 'GET', '/v1/me', { token: rotated })
    await call(r, 'GET', '/v1/me', { token: 'omp_wrong_token_0000000000000' })
    const all = `${JSON.stringify(r.points)}\n${lines.join('\n')}`
    for (const secret of ['@', 'example.org', who.token, rotated, code, '203.0.113.', '198.51.100.']) expect(all, secret).not.toContain(secret)
    expect(r.points.map((p) => `${p.blobs[0]}:${p.blobs[1]}`)).toEqual(expect.arrayContaining(['signup:pending', 'mail:confirm_mail', 'confirm:created', 'rotate:ok', 'me:ok']))
  })
})
