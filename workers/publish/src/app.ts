// om-sdm-publish: the routes (README "API"). the module entry (index.ts) exports only the handlers: workerd reads every
// named export of the main module as an entrypoint ----
import { parseStorageHost } from '@oceanmetrics/catalog/storage'
import { confirm, me, rotate, signup } from './account.js'
import { authenticate, mustCurate } from './auth.js'
import { checkout, portal, webhook } from './billing.js'
import { apiBase, billingOn, defaultDeps, maxItemBytes, signupMode } from './env.js'
import type { Deps, Env } from './env.js'
import { SPEC_SOURCE } from './generated/spec.js'
import { configProblems, signupProblems } from './config.js'
import { harvestPending, harvestPing } from './harvest.js'
import { fail, HttpError, json, meter, withCors } from './http.js'
import { parseItemPath, parseReviewPath } from './paths.js'
import { contactUrl, listPlans, plansOk, upgradeUrl } from './plans.js'
import { deleteItem, putItem } from './publish.js'
import { decideReview, listReview, submitReview } from './review.js'
import { IDENTIFIERS, schemaKeys } from './validate.js'

export const VERSION = '0.2.0'

/** the fetch handler, with the network and the clock passed in; CORS on every response */
export async function handle(req: Request, env: Env, deps: Deps = defaultDeps()): Promise<Response> {
  return withCors(await route(req, env, deps))
}

const allow = (methods: string) => fail(405, 'method_not_allowed', `allowed: ${methods}`, {}, { allow: `${methods}, OPTIONS` })

async function route(req: Request, env: Env, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 })
  const url = new URL(req.url)
  const path = url.pathname.replace(/\/+$/, '') || '/'
  const method = req.method
  try {
    if (path === '/v1/health') return method === 'GET' || method === 'HEAD' ? health(env) : allow('GET')
    if (!env.BUCKET || !env.UPLOADS || !env.PUBLISH) return fail(503, 'not_configured', 'the Worker has no bucket or KV binding: deploy it with --env')
    // staging never touches production's bucket: a deployment that cannot show it is refused before it reads or writes
    const problems = configProblems(env)
    if (problems.length) return fail(503, 'misconfigured', `this deployment refuses to serve: ${problems.join('; ')} (wrangler.toml, README "Environments")`, { problems })
    if (env.LOCAL_STORAGE === '1' && url.pathname.startsWith('/_storage/') && LOCAL_HOSTS.includes(url.hostname)) return method === 'GET' || method === 'HEAD' ? await localStorage(env, url, method) : allow('GET')
    if (path === '/v1/plans') return method === 'GET' ? plans(env) : allow('GET')
    if (path === '/v1/me') return method === 'GET' ? await me(req, env, deps) : allow('GET')
    if (path === '/v1/signup') return method === 'POST' ? await signup(req, env, deps) : allow('POST')
    if (path === '/v1/confirm') return method === 'GET' || method === 'POST' ? await confirm(req, env, deps, url) : allow('GET, POST')
    if (path === '/v1/token/rotate') return method === 'POST' ? await rotate(req, env, deps) : allow('POST')
    if (path === '/v1/billing/checkout') return method === 'POST' ? await checkout(req, env, deps) : allow('POST')
    if (path === '/v1/billing/portal') return method === 'POST' ? await portal(req, env, deps) : allow('POST')
    if (path === '/v1/billing/webhook') return method === 'POST' ? await webhook(req, env, deps) : allow('POST')
    if (path === '/v1/harvest/pending') return method === 'GET' ? await harvestPending(req, env, deps) : allow('GET')
    if (path === '/v1/admin/over-quota') return method === 'GET' ? await overQuota(req, env, deps) : allow('GET')
    const node = /^\/v1\/harvest\/([^/]+)$/.exec(path)
    if (node) return method === 'POST' ? await harvestPing(req, env, deps, safeDecode(node[1])) : allow('POST')
    if (path === '/v1/review') return method === 'GET' ? await listReview(req, env, deps, url) : allow('GET')
    const item = parseItemPath(path)
    if (item) {
      if (method === 'PUT') return await putItem(req, env, deps, item)
      if (method === 'DELETE') return await deleteItem(req, env, deps, item)
      return allow('PUT, DELETE')
    }
    const review = parseReviewPath(path)
    if (review) {
      if (method !== 'POST') return allow('POST')
      return review.action === 'submit' ? await submitReview(req, env, deps, review) : await decideReview(req, env, deps, review, review.action)
    }
    if (/^\/v1\/(collections|review)\//.test(path))
      return fail(400, 'bad_path', 'user and collection: a-z 0-9 _ . - (start and end with a letter or digit, no `--`); item: A-Z a-z 0-9 _ . -; none may be `v<digits>` alone')
    return fail(404, 'not_found', 'no such route; see GET /v1/health and the README')
  } catch (e) {
    if (e instanceof HttpError) {
      // one point per action, refusals included; never the message (it may quote what was sent)
      meter(env, { action: actionOf(method, path), outcome: e.code, status: e.status, ...e.point })
      return fail(e.status, e.code, e.message, e.extra, e.headers)
    }
    // the name only: a message could carry what a log must not hold
    console.error('om-sdm-publish error', (e as Error)?.name ?? 'unknown')
    meter(env, { action: 'error', outcome: (e as Error)?.name ?? 'unknown', status: 500 })
    return fail(500, 'error', 'something went wrong; try again later')
  }
}

const LOCAL_HOSTS = ['127.0.0.1', 'localhost']

/** GET /_storage/<key>, under `wrangler dev` only (LOCAL_STORAGE=1 and a request to 127.0.0.1): the public bucket, read back as a storage host would serve it */
async function localStorage(env: Env, url: URL, method: string): Promise<Response> {
  const key = safeDecode(url.pathname.slice('/_storage/'.length))
  const obj = method === 'HEAD' ? await env.BUCKET.head(key) : await env.BUCKET.get(key)
  if (!obj) return fail(404, 'not_found', 'no such object in the local bucket')
  const headers = new Headers({ 'content-length': String(obj.size), etag: obj.httpEtag })
  if (obj.httpMetadata?.contentType) headers.set('content-type', obj.httpMetadata.contentType)
  if (obj.httpMetadata?.cacheControl) headers.set('cache-control', obj.httpMetadata.cacheControl)
  return new Response('body' in obj ? (obj as R2ObjectBody).body : null, { headers })
}

/** the action name of a route, as the handlers meter it */
function actionOf(method: string, path: string): string {
  const fixed: Record<string, string> = {
    '/v1/me': 'me', '/v1/signup': 'signup', '/v1/confirm': 'confirm', '/v1/token/rotate': 'rotate', '/v1/plans': 'plans',
    '/v1/billing/checkout': 'billing_checkout', '/v1/billing/portal': 'billing_portal', '/v1/billing/webhook': 'billing_webhook',
    '/v1/harvest/pending': 'harvest_pending', '/v1/review': 'review_list', '/v1/admin/over-quota': 'admin',
  }
  if (fixed[path]) return fixed[path]
  if (path.startsWith('/v1/harvest/')) return 'harvest'
  if (path.startsWith('/v1/collections/')) return method === 'DELETE' ? 'delete' : 'publish'
  if (path.startsWith('/v1/review/')) return path.endsWith('/approve') ? 'review_approve' : path.endsWith('/reject') ? 'review_reject' : 'review_submit'
  return 'other'
}

function safeDecode(s: string): string {
  try { return decodeURIComponent(s) } catch { return '' }
}

function health(env: Env): Response {
  return json({
    ok: true, service: 'om-sdm-publish', version: VERSION,
    signup: signupMode(env), billing: billingOn(env) ? 'stripe' : 'off',
    provider: env.PROVIDER === 'resend' ? 'resend' : 'log',
    turnstile: env.TURNSTILE_SECRET ? 'on' : 'skipped',
    keyed: !!env.PUBLISH_KEY, bound: !!env.BUCKET && !!env.UPLOADS && !!env.PUBLISH, plans_ok: plansOk(env),
    deploy_env: env.DEPLOY_ENV ?? null, config_ok: !configProblems(env).length, config_problems: configProblems(env),
    // whether POST /v1/signup may run here, and where the Worker says it and its public bucket are read
    signup_ok: !signupProblems(env).length, signup_problems: signupProblems(env),
    api_base: apiBase(env), storage: parseStorageHost(env.OM_STORAGE),
    spec: SPEC_SOURCE, schemas: schemaKeys(), identifiers: Object.keys(IDENTIFIERS),
  })
}

/** GET /v1/plans: the plans, their room and their list price, for the upgrade page and the clients */
function plans(env: Env): Response {
  return json({
    billing: billingOn(env) ? 'stripe' : 'off', upgrade_url: upgradeUrl(env), contact_url: contactUrl(env),
    currency: 'usd', period: 'year', max_item_bytes: maxItemBytes(env),
    plans: listPlans(env),
  })
}

/** GET /v1/admin/over-quota: the scheduled report (accounts over their quota for more than 90 days), for curators */
async function overQuota(req: Request, env: Env, deps: Deps): Promise<Response> {
  const { account } = await authenticate(req, env, deps)
  mustCurate(account)
  return json((await env.PUBLISH.get('report:over_quota', 'json')) ?? { at: null, over_90_days: [] })
}
