// bearer tokens. a token is an opaque random string shown to its owner once (GET /v1/confirm, POST /v1/token/rotate,
// or scripts/mint.sh); KV holds only `token:<sha256 hex>` -> { user }, so a KV dump reveals no usable token ----
import { hmacHex, keys, randomToken, sha256Hex } from './crypto.js'
import type { Account, Deps, Env, TokenRecord } from './env.js'
import { clientIp, countOf, HttpError, LIMITS, overLimit, rateLimited } from './http.js'

const TOKEN = /^[A-Za-z0-9_-]{16,128}$/

/** the raw token of an Authorization header, or null when absent or malformed */
export function parseBearer(header: string | null): string | null {
  if (!header) return null
  const m = /^Bearer\s+(\S+)\s*$/i.exec(header)
  return m && TOKEN.test(m[1]) ? m[1] : null
}

/** a new token: `omp_` and 32 random bytes, base64url */
export const newToken = () => `omp_${randomToken(32)}`

export interface Auth { account: Account; hash: string }

/** who is counted for a failed token: an hmac of the ip when the key is set, never the ip itself */
async function ipKey(req: Request, env: Env): Promise<string> {
  const ip = clientIp(req)
  if (!env.PUBLISH_KEY) return (await sha256Hex(`om-sdm-publish ip ${ip}`)).slice(0, 16)
  return (await hmacHex((await keys(env.PUBLISH_KEY)).ip, ip)).slice(0, 16)
}

/** the account of the request's token; throws 401 `missing_token` | `invalid_token`, 403 `token_disabled`, 429 after many bad tokens from one ip */
export async function authenticate(req: Request, env: Env, deps: Deps): Promise<Auth> {
  const header = req.headers.get('authorization')
  const raw = parseBearer(header)
  if (!raw) {
    if (!header) throw new HttpError(401, 'missing_token', 'send the publish token as `Authorization: Bearer <token>`')
    await badToken(req, env, deps)
  }
  const hash = await sha256Hex(raw!)
  const tok = (await env.PUBLISH.get(`token:${hash}`, 'json')) as TokenRecord | null
  const account = tok?.user ? ((await env.PUBLISH.get(`user:${tok.user}`, 'json')) as Account | null) : null
  // a rotated token's record may outlive its deletion for a moment in KV: the account names the one token in force
  if (!account || account.token_hash !== hash) await badToken(req, env, deps)
  if (account!.disabled) throw new HttpError(403, 'token_disabled', 'this account is disabled; write to info@oceanmetrics.io')
  return { account: account!, hash }
}

async function badToken(req: Request, env: Env, deps: Deps): Promise<never> {
  const who = await ipKey(req, env)
  if ((await countOf(env, deps, 'auth', who)) >= LIMITS.auth.max) throw rateLimited(LIMITS.auth.window)
  await overLimit(env, deps, 'auth', who)
  throw new HttpError(401, 'invalid_token', 'the publish token is not known; rotate or sign up again to get a new one')
}

/** only an account writes under its own name (a curator is not the owner of another account's space) */
export function mustOwn(account: Account, user: string): void {
  if (account.user !== user) throw new HttpError(403, 'not_owner', `this token publishes as ${account.user}, not ${user}`)
}

export function mustCurate(account: Account): void {
  if (account.curator !== true) throw new HttpError(403, 'not_curator', 'the review queue is for curators')
}
