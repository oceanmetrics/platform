// two kinds of keeping apart. staging and production: buckets, KV and metrics of their own, and a Worker that refuses
// to serve when its config says staging is bound to production's bucket. and one account's requests from each other:
// a lease per account, so the quota count taken at the start of a publish is still true at its end
import { afterEach, describe, expect, it } from 'vitest'
import { env, reset } from 'cloudflare:test'
import { handle } from '../src/app'
import { ATLAS_BUCKET, COMMUNITY_BUCKET, configProblems, signupProblems } from '../src/config'
import { LEASE_MS, LEASE_PREFIX, acquire, release } from '../src/lease'
import wrangler from '../wrangler.toml?raw'
import { COG_TYPE, bin, body, call, listBucket, listUploads, mint, publish, rig, sdmItem, stored } from './helpers'

afterEach(async () => { await reset() })

const cog = () => ({ bytes: bin('tiny-cog.tif'), filename: 'surface.tif', type: 'image/tiff' })
const tiff = (n: number) => { const b = new Uint8Array(n); b.set([0x49, 0x49, 0x2a, 0x00]); return b }

// ---- wrangler.toml, read as the two environments it describes (production is a commented block until it is live) ----

interface Section { name: string; pairs: Record<string, string> }
function sections(text: string): Section[] {
  const out: Section[] = []
  for (const line of text.split('\n')) {
    const head = /^\s*\[+([A-Za-z0-9_.]+)\]+\s*(#.*)?$/.exec(line)
    if (head) { out.push({ name: head[1], pairs: {} }); continue }
    const pair = /^\s*([A-Za-z_]+)\s*=\s*"([^"]*)"/.exec(line)
    if (pair && out.length) out.at(-1)!.pairs[pair[1]] = pair[2]
  }
  return out
}
function environment(name: string) {
  // the production block is commented out: read it as it will be
  const text = wrangler.split('\n').map((l) => l.replace(/^# ?/, '')).join('\n')
  const all = sections(text)
  const of = (kind: string) => all.filter((s) => s.name === `env.${name}.${kind}`).map((s) => s.pairs)
  const bucket = (binding: string) => of('r2_buckets').find((b) => b.binding === binding)?.bucket_name
  return { vars: of('vars')[0] ?? {}, bucket: bucket('BUCKET'), uploads: bucket('UPLOADS'), kv: of('kv_namespaces')[0]?.id, dataset: of('analytics_engine_datasets')[0]?.dataset, worker: all.find((s) => s.name === `env.${name}`)?.pairs.name }
}

describe('staging and production share nothing', () => {
  const staging = environment('staging')
  const production = environment('production')

  it('each has a public bucket, a private uploads bucket, a KV namespace and a dataset, and no two are the same', () => {
    for (const e of [staging, production]) for (const v of [e.bucket, e.uploads, e.kv, e.dataset, e.worker]) expect(v).toBeTruthy()
    const names = [staging.bucket, staging.uploads, production.bucket, production.uploads]
    expect(new Set(names).size).toBe(4)
    expect(staging.kv).not.toBe(production.kv)
    expect(staging.dataset).not.toBe(production.dataset)
    expect(staging.worker).not.toBe(production.worker)
    // what does not exist yet is a placeholder, marked for the owner
    expect(staging.kv).toMatch(/^(REPLACE_WITH_STAGING_KV_NAMESPACE_ID|[0-9a-f]{32})$/)
    expect(production.kv).toMatch(/^(REPLACE_WITH_PRODUCTION_KV_NAMESPACE_ID|[0-9a-f]{32})$/)
    expect(wrangler.match(/TO BE CREATED BY THE OWNER/g)!.length).toBeGreaterThanOrEqual(5)
  })

  it('the names the Worker checks are the names of its bindings, in both environments', () => {
    for (const e of [staging, production]) {
      expect(e.vars.BUCKET_NAME).toBe(e.bucket)
      expect(e.vars.UPLOADS_NAME).toBe(e.uploads)
    }
    expect(staging.vars.DEPLOY_ENV).toBe('staging')
    expect(production.vars.DEPLOY_ENV).toBe('production')
    expect(configProblems(staging.vars)).toEqual([])
    expect(configProblems(production.vars)).toEqual([])
    // the seeded faults: staging's vars with either of production's buckets are refused
    expect(configProblems({ ...staging.vars, BUCKET_NAME: production.bucket })).toHaveLength(1)
    expect(configProblems({ ...staging.vars, UPLOADS_NAME: production.uploads })).toHaveLength(1)
  })

  it('production is bound to a bucket of its own for community content (D18), behind an address of its own: not the Atlas public bucket', () => {
    // the one name in the code and the two in the production block are the same bucket
    expect(production.bucket).toBe(COMMUNITY_BUCKET)
    expect(production.bucket).not.toBe(ATLAS_BUCKET)
    expect(ATLAS_BUCKET).toBe('oceanmetrics-io-public-enam')
    for (const name of [staging.bucket, staging.uploads, production.bucket, production.uploads]) expect(name).not.toBe(ATLAS_BUCKET)
    // every staging bucket says so in its name, and no production bucket does
    for (const name of [staging.bucket, staging.uploads]) expect(name).toContain('staging')
    for (const name of [production.bucket, production.uploads]) expect(name).not.toContain('staging')
    // the public address is the community bucket's own
    expect(production.vars.OM_STORAGE).toMatch(/^https:\/\/[a-z0-9.-]+$/)
    expect(production.vars.OM_STORAGE).not.toContain('storage.oceanmetrics.io')
    expect(staging.vars.OM_STORAGE).not.toBe(production.vars.OM_STORAGE)
    expect(staging.vars.API_BASE).not.toBe(production.vars.API_BASE)
  })

  it('configProblems: one reason for each way a deployment may be wrong', () => {
    const ok = { DEPLOY_ENV: 'staging', BUCKET_NAME: 'pub-staging', UPLOADS_NAME: 'pub-staging-uploads', OM_STORAGE: 'https://pub-staging.example.org' }
    const prod = { DEPLOY_ENV: 'production', BUCKET_NAME: COMMUNITY_BUCKET, UPLOADS_NAME: 'pub-uploads', OM_STORAGE: 'https://community.example.org' }
    expect(configProblems(ok)).toEqual([])
    expect(configProblems(prod)).toEqual([])
    // staging: never a production bucket, the community one or the Atlas one, under either binding
    expect(configProblems({ ...ok, BUCKET_NAME: COMMUNITY_BUCKET })).toEqual(['staging is bound to the production community bucket (BUCKET): give staging a bucket of its own'])
    expect(configProblems({ ...ok, BUCKET_NAME: ATLAS_BUCKET })).toEqual(['staging is bound to the Atlas public bucket (BUCKET): give staging a bucket of its own'])
    expect(configProblems({ ...ok, UPLOADS_NAME: COMMUNITY_BUCKET })).toEqual(['staging is bound to the production community bucket (UPLOADS): give staging a bucket of its own'])
    expect(configProblems({ ...ok, UPLOADS_NAME: ATLAS_BUCKET })).toEqual(['staging is bound to the Atlas public bucket (UPLOADS): give staging a bucket of its own'])
    // staging: a bucket under another name is not known to be staging's
    expect(configProblems({ ...ok, BUCKET_NAME: 'pub' })).toEqual(['a staging bucket has "staging" in its name: BUCKET is pub'])
    expect(configProblems({ ...ok, UPLOADS_NAME: 'pub-uploads' })).toEqual(['a staging bucket has "staging" in its name: UPLOADS is pub-uploads'])
    expect(configProblems({ ...ok, UPLOADS_NAME: 'pub-staging' })).toEqual(['BUCKET and UPLOADS are the same bucket: uploads in flight must stay out of the public bucket'])
    // production: the community bucket and no other; never the Atlas bucket, never a staging bucket
    expect(configProblems({ ...prod, BUCKET_NAME: 'another' })).toEqual([`production is not bound to the community bucket (${COMMUNITY_BUCKET}, COMMUNITY_BUCKET in src/config.ts)`])
    expect(configProblems({ ...prod, BUCKET_NAME: ATLAS_BUCKET })).toEqual(['BUCKET is the Atlas public bucket: community content has a bucket of its own (COMMUNITY_BUCKET in src/config.ts)'])
    expect(configProblems({ ...prod, UPLOADS_NAME: ATLAS_BUCKET })).toEqual(['UPLOADS is the Atlas public bucket: uploads in flight stay in a private bucket'])
    expect(configProblems({ ...prod, UPLOADS_NAME: 'pub-staging-uploads' })).toEqual(['production is bound to a staging bucket (UPLOADS is pub-staging-uploads)'])
    expect(configProblems({ ...prod, UPLOADS_NAME: COMMUNITY_BUCKET })).toHaveLength(2)
    // the public address: an https url of its own, never an address of the Atlas public bucket, by url or by name
    for (const OM_STORAGE of [undefined, '', 'http://community.example.org', 'community.example.org']) expect(configProblems({ ...prod, OM_STORAGE }), String(OM_STORAGE)).toEqual(['OM_STORAGE must be the public address of the BUCKET: an https:// URL'])
    for (const OM_STORAGE of ['storage', 's3', 'https://storage.oceanmetrics.io', 'https://storage.oceanmetrics.io/atlas', 'https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public'])
      for (const e of [ok, prod]) expect(configProblems({ ...e, OM_STORAGE }), OM_STORAGE).toEqual(['OM_STORAGE is an address of the Atlas public bucket: community content is read at an address of its own'])
    expect(configProblems({ ...ok, OM_STORAGE: 'http://127.0.0.1:8799/_storage' })).toEqual([])
    expect(configProblems({ ...ok, DEPLOY_ENV: 'dev' })).toEqual(['DEPLOY_ENV must be "staging" or "production"'])
    // a deployment that says nothing about itself is refused on every count
    expect(configProblems({})).toHaveLength(4)
  })

  it('signupProblems: production does not sign anyone up without Resend, nor open without Turnstile; staging may log its mail', () => {
    const prod = { DEPLOY_ENV: 'production', SIGNUP: 'open', PROVIDER: 'resend', RESEND_KEY: 'test-resend-key', TURNSTILE_SECRET: 'ts-secret', PUBLISH_KEY: 'k' }
    expect(signupProblems(prod)).toEqual([])
    expect(signupProblems({ ...prod, TURNSTILE_SECRET: undefined })).toEqual(['TURNSTILE_SECRET is not set: open signup in production needs the anti-robot check'])
    expect(signupProblems({ ...prod, RESEND_KEY: undefined })).toEqual(['RESEND_KEY is not set'])
    expect(signupProblems({ ...prod, PROVIDER: 'log' })).toEqual(['production sends the confirmation mail through Resend: PROVIDER must be "resend"'])
    expect(signupProblems({ ...prod, PUBLISH_KEY: undefined })).toEqual(['PUBLISH_KEY is not set'])
    // by invitation the code is the gate: Turnstile is not required, Resend still is
    expect(signupProblems({ ...prod, SIGNUP: 'invite', TURNSTILE_SECRET: undefined })).toEqual([])
    expect(signupProblems({ ...prod, SIGNUP: 'invite', PROVIDER: undefined })).toHaveLength(1)
    // closed: nothing to be ready for
    expect(signupProblems({ DEPLOY_ENV: 'production', SIGNUP: 'off' })).toEqual([])
    // staging as wrangler.toml has it: by invitation, mail to the log, the one secret
    expect(signupProblems({ DEPLOY_ENV: 'staging', SIGNUP: staging.vars.SIGNUP, PROVIDER: staging.vars.PROVIDER, PUBLISH_KEY: 'k' })).toEqual([])
    expect(staging.vars.SIGNUP).toBe('invite')
    expect(staging.vars.PROVIDER).toBe('log')
    // production as wrangler.toml has it, once its three secrets are set
    expect(production.vars.SIGNUP).toBe('open')
    expect(signupProblems({ DEPLOY_ENV: 'production', SIGNUP: production.vars.SIGNUP, PROVIDER: production.vars.PROVIDER, RESEND_KEY: 'k', TURNSTILE_SECRET: 'k', PUBLISH_KEY: 'k' })).toEqual([])
    expect(signupProblems({ DEPLOY_ENV: 'production', SIGNUP: production.vars.SIGNUP, PROVIDER: production.vars.PROVIDER })).toHaveLength(3)
  })

  it('a staging Worker bound to a production bucket, the community one or the Atlas one, refuses every request with 503 misconfigured, and reads and writes nothing', async () => {
    for (const [bucket, which] of [[COMMUNITY_BUCKET, 'the production community bucket'], [ATLAS_BUCKET, 'the Atlas public bucket']]) {
      const r = rig({ BUCKET_NAME: bucket })
      const who = await mint(r, 'alice')
      const reason = `staging is bound to ${which} (BUCKET): give staging a bucket of its own`
      for (const res of [await call(r, 'GET', '/v1/me', { token: who.token }), await publish(r, who, sdmItem('a'), { data: cog() }), await call(r, 'POST', '/v1/signup', { json: {} }), await call(r, 'POST', '/v1/harvest/example-node')]) {
        expect(res.status).toBe(503)
        const out = await body(res)
        expect(out.error).toBe('misconfigured')
        expect(out.message).toContain(reason)
        expect(out.problems).toEqual([reason])
      }
      expect(await listBucket()).toEqual({})
      expect(await listUploads()).toEqual({})
      // the health route still answers, and says why
      const h = await body(await call(r, 'GET', '/v1/health'))
      expect(h).toMatchObject({ deploy_env: 'staging', config_ok: false })
      expect(h.config_problems).toEqual([reason])
      await reset()
    }
    // without the names at all (an old config) it is refused too
    const r = rig({ DEPLOY_ENV: undefined, BUCKET_NAME: undefined })
    const who = await mint(r, 'alice')
    expect((await call(r, 'GET', '/v1/me', { token: who.token })).status).toBe(503)
  })

  it('a Worker whose public address is the Atlas storage host refuses to serve: no link it returns may point into the Atlas bucket', async () => {
    const r = rig({ OM_STORAGE: 'storage' })
    const who = await mint(r, 'alice')
    const res = await publish(r, who, sdmItem('a'), { data: cog() })
    expect(res.status).toBe(503)
    expect((await body(res)).problems).toEqual(['OM_STORAGE is an address of the Atlas public bucket: community content is read at an address of its own'])
    expect((await call(rig({ OM_STORAGE: undefined }), 'GET', '/v1/me', { token: who.token })).status).toBe(503)
    expect(await listBucket()).toEqual({})
  })

  it('the staging environment of wrangler.toml itself (the env the tests run in) passes the check', async () => {
    const res = await handle(new Request('https://publish.example.org/v1/health'), env)
    expect(await res.json()).toMatchObject({ deploy_env: 'staging', config_ok: true, config_problems: [], bound: true })
    expect((await handle(new Request('https://publish.example.org/v1/me'), env)).status).toBe(401)
  })

  it('an upload in flight is never in the public bucket: a refused file leaves both buckets empty, an accepted one only its public keys', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    expect((await publish(r, who, sdmItem('a'), { data: { bytes: new TextEncoder().encode('not a tiff'), filename: 'a.tif' } })).status).toBe(422)
    expect(await listBucket()).toEqual({})
    expect(await listUploads()).toEqual({})
    expect((await publish(r, who, sdmItem('a'), { data: cog() })).status).toBe(200)
    expect(Object.keys(await listBucket()).every((k) => k.startsWith('community/alice/'))).toBe(true)
    expect(await listUploads()).toEqual({})
  })
})

/** a publish kept in flight (half its body sent) until `finish()`; resolves once the request holds the account's lease */
async function inFlight(r: ReturnType<typeof rig>, who: { user: string; token: string }, item: Record<string, any>, files: Parameters<typeof publish>[3]) {
  let open!: () => void
  const hold = new Promise<void>((res) => { open = res })
  const running = publish(r, who, item, files, { hold })
  const leases = async () => Object.keys(await listUploads(`${LEASE_PREFIX}/`))
  for (let i = 0; i < 400 && !(await leases()).length; i++) await new Promise((res) => setTimeout(res, 5))
  expect(await leases()).toEqual([`${LEASE_PREFIX}/${who.user}`])
  return { finish: () => { open(); return running } }
}

describe('one publish at a time per account', () => {
  it('a publish sent while another of the account runs is 409 publish_in_progress; the quota cannot be passed by racing', async () => {
    // room for one of the two items, not both
    const r = rig({ PLANS: JSON.stringify({ free: { quota_bytes: 9000 } }) })
    const who = await mint(r, 'alice')
    const files = (id: string) => ({ data: { bytes: tiff(5000), filename: `${id}.tif` } })
    const first = await inFlight(r, who, sdmItem('a'), files('a'))
    // the second counts the bucket before the first has written: without the lease both would fit
    const refused = await publish(r, who, sdmItem('b'), files('b'))
    expect(refused.status).toBe(409)
    expect(refused.headers.get('retry-after')).toBe('2')
    expect(await body(refused)).toMatchObject({ error: 'publish_in_progress', retry_after: 2 })
    expect((await first.finish()).status).toBe(200)
    // the refused one, sent again, meets the true count
    const again = await publish(r, who, sdmItem('b'), files('b'))
    expect(again.status).toBe(402)
    const me = await body(await call(r, 'GET', '/v1/me', { token: who.token }))
    expect(me.items).toBe(1)
    expect(me.used_bytes).toBeLessThanOrEqual(9000)
    expect(await listUploads()).toEqual({})
  })

  it('four more while one runs, into one collection: all four are refused, and sent again one by one the collection links all five', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const ids = ['a', 'b', 'c', 'd', 'e']
    const first = await inFlight(r, who, sdmItem('a'), { data: cog() })
    const others = await Promise.all(ids.slice(1).map((id) => publish(r, who, sdmItem(id), { data: cog() })))
    expect(others.map((x) => x.status)).toEqual([409, 409, 409, 409])
    expect((await first.finish()).status).toBe(200)
    for (const id of ids.slice(1)) expect((await publish(r, who, sdmItem(id), { data: cog() })).status).toBe(200)
    const coll = await stored('community/alice/models/collection.json')
    expect(coll.links.filter((l: any) => l.rel === 'item').map((l: any) => l.href).sort()).toEqual(ids.map((id) => `./items/${id}.json`))
    expect(coll['om:item_count']).toBe(5)
  })

  it('another account is not held back, and neither is a read', async () => {
    const r = rig()
    const alice = await mint(r, 'alice')
    const bob = await mint(r, 'bob')
    const held = await acquire(r.env, r.deps, 'alice')
    expect(held).toBeTruthy()
    expect((await publish(r, alice, sdmItem('a'), { data: cog() })).status).toBe(409)
    expect((await call(r, 'DELETE', '/v1/collections/alice/models/items/a', { token: alice.token })).status).toBe(409)
    expect((await call(r, 'GET', '/v1/me', { token: alice.token })).status).toBe(200)
    expect((await publish(r, bob, sdmItem('a'), { data: cog() })).status).toBe(200)
    await release(r.env, held!)
    expect((await publish(r, alice, sdmItem('a'), { data: cog() })).status).toBe(200)
  })

  it('the lease is given back after a success, a refusal and a delete', async () => {
    const r = rig({ PLANS: JSON.stringify({ free: { quota_bytes: 6000 } }) })
    const who = await mint(r, 'alice')
    const leases = () => listUploads(`${LEASE_PREFIX}/`)
    expect((await publish(r, who, sdmItem('a'), { data: cog() })).status).toBe(200)
    expect(await leases()).toEqual({})
    expect((await publish(r, who, sdmItem('bad', {}, { 'sdm:response_type': 'likelihood' }), { data: cog() })).status).toBe(422)
    expect(await leases()).toEqual({})
    expect((await publish(r, who, sdmItem('big'), { data: { bytes: tiff(7000), filename: 'big.tif' } }, { noLength: true })).status).toBe(402)
    expect(await leases()).toEqual({})
    expect((await call(r, 'DELETE', '/v1/collections/alice/models/items/a', { token: who.token })).status).toBe(200)
    expect(await leases()).toEqual({})
  })

  it('a lease left by a request that died is taken over after ten minutes, not before; the first holder cannot then release the second\'s', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const dead = await acquire(r.env, r.deps, 'alice')
    expect(await acquire(r.env, r.deps, 'alice')).toBeNull()
    r.clock.now = new Date(r.clock.now.getTime() + LEASE_MS - 1000)
    expect((await publish(r, who, sdmItem('a'), { data: cog() })).status).toBe(409)
    r.clock.now = new Date(r.clock.now.getTime() + 2000)
    const next = await acquire(r.env, r.deps, 'alice')
    expect(next).toBeTruthy()
    expect(next!.id).not.toBe(dead!.id)
    await release(r.env, dead!)                       // too late: it is no longer its lease
    expect(await acquire(r.env, r.deps, 'alice')).toBeNull()
    await release(r.env, next!)
    expect((await publish(r, who, sdmItem('a'), { data: cog() })).status).toBe(200)
    expect(await listUploads()).toEqual({})
  })

  it('a metadata-only re-publish and its kept asset still work under the lease', async () => {
    const r = rig()
    const who = await mint(r, 'alice')
    const first = await body(await publish(r, who, sdmItem('a'), { data: cog() }))
    const kept = sdmItem('a', { assets: { data: { href: first.links.assets.data, type: COG_TYPE, roles: ['data'] } } })
    expect((await publish(r, who, kept, {})).status).toBe(200)
  })
})
