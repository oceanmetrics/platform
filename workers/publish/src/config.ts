// the deployment's own description of itself, checked before anything is read or written: staging and production
// never share a bucket, and community content never lives in the Atlas public bucket (decision D18, 2026-12-03). a
// Worker cannot ask a binding for its bucket's name, so wrangler.toml says it twice (the binding, and the vars
// BUCKET_NAME and UPLOADS_NAME) and a test of wrangler.toml holds the two together (test/isolation.test.ts) ----
import { parseStorageHost, STORAGE_HOSTS } from '@oceanmetrics/catalog/storage'
import { signupMode } from './env.js'
import type { Env } from './env.js'

/** production's bucket of community content, public behind an address of its own (OM_STORAGE of the production block
 *  of wrangler.toml). CONFIRM: owner picks the name. this is the one place the code names it; the production block
 *  repeats it for the binding and a test holds the two equal */
export const COMMUNITY_BUCKET = 'om-sdm-community'
/** the Atlas public bucket behind storage.oceanmetrics.io (scripts/om-publish/README.md): its one publisher is
 *  scripts/om-publish.sh. never this Worker's, in any environment */
export const ATLAS_BUCKET = 'oceanmetrics-io-public-enam'
/** what marks a staging bucket: its name holds this word, and no production bucket's does */
export const STAGING_MARK = 'staging'

/** the production bucket a name is, in words, or null */
const productionBucket = (name: string | undefined): string | null =>
  name === COMMUNITY_BUCKET ? 'the production community bucket' : name === ATLAS_BUCKET ? 'the Atlas public bucket' : null

/** every address the Atlas public bucket is read at: OM_STORAGE may be none of them */
const ATLAS_HOSTS: readonly string[] = Object.values(STORAGE_HOSTS)

export type ConfigEnv = Pick<Env, 'DEPLOY_ENV' | 'BUCKET_NAME' | 'UPLOADS_NAME' | 'OM_STORAGE'>

/** every reason this deployment must not serve; empty when it may */
export function configProblems(env: ConfigEnv): string[] {
  const out: string[] = []
  const where = env.DEPLOY_ENV
  if (where !== 'staging' && where !== 'production') out.push('DEPLOY_ENV must be "staging" or "production"')
  if (!env.BUCKET_NAME) out.push('BUCKET_NAME must name the bucket of the BUCKET binding')
  if (!env.UPLOADS_NAME) out.push('UPLOADS_NAME must name the bucket of the UPLOADS binding')
  if (env.BUCKET_NAME && env.BUCKET_NAME === env.UPLOADS_NAME) out.push('BUCKET and UPLOADS are the same bucket: uploads in flight must stay out of the public bucket')

  const bindings = [['BUCKET', env.BUCKET_NAME], ['UPLOADS', env.UPLOADS_NAME]] as const
  if (where === 'staging') {
    for (const [binding, name] of bindings) {
      if (!name) continue
      const prod = productionBucket(name)
      if (prod) out.push(`staging is bound to ${prod} (${binding}): give staging a bucket of its own`)
      else if (!name.includes(STAGING_MARK)) out.push(`a staging bucket has "${STAGING_MARK}" in its name: ${binding} is ${name}`)
    }
  } else {
    // production, and a deployment that does not say which it is: the Atlas bucket is nobody's here
    if (env.BUCKET_NAME === ATLAS_BUCKET) out.push('BUCKET is the Atlas public bucket: community content has a bucket of its own (COMMUNITY_BUCKET in src/config.ts)')
    else if (where === 'production' && env.BUCKET_NAME && env.BUCKET_NAME !== COMMUNITY_BUCKET) out.push(`production is not bound to the community bucket (${COMMUNITY_BUCKET}, COMMUNITY_BUCKET in src/config.ts)`)
    const prod = productionBucket(env.UPLOADS_NAME)
    if (prod) out.push(`UPLOADS is ${prod}: uploads in flight stay in a private bucket`)
    if (where === 'production') for (const [binding, name] of bindings) if (name?.includes(STAGING_MARK)) out.push(`production is bound to a staging bucket (${binding} is ${name})`)
  }

  // where the public bucket is read: an address of its own, never one of the Atlas public bucket's
  const host = parseStorageHost(env.OM_STORAGE)
  if (!host) out.push('OM_STORAGE must be the public address of the BUCKET: an https:// URL')
  else if (ATLAS_HOSTS.some((h) => host === h || host.startsWith(`${h}/`))) out.push('OM_STORAGE is an address of the Atlas public bucket: community content is read at an address of its own')
  return out
}

export type SignupEnv = Pick<Env, 'DEPLOY_ENV' | 'SIGNUP' | 'PROVIDER' | 'RESEND_KEY' | 'TURNSTILE_SECRET' | 'PUBLISH_KEY'>

/**
 * every reason POST /v1/signup must not run here; empty when it may (decision D12: self-service tokens by confirmed
 * email). the rest of the API serves on: a token that exists keeps working. production sends real mail to anyone who
 * asks, so it needs Resend (the log provider prints the confirmation link) and, with SIGNUP=open, Turnstile.
 */
export function signupProblems(env: SignupEnv): string[] {
  const out: string[] = []
  if (signupMode(env) === 'off') return out
  if (!env.PUBLISH_KEY) out.push('PUBLISH_KEY is not set')
  if (env.DEPLOY_ENV !== 'production') return out
  if (env.PROVIDER !== 'resend') out.push('production sends the confirmation mail through Resend: PROVIDER must be "resend"')
  else if (!env.RESEND_KEY) out.push('RESEND_KEY is not set')
  if (signupMode(env) === 'open' && !env.TURNSTILE_SECRET) out.push('TURNSTILE_SECRET is not set: open signup in production needs the anti-robot check')
  return out
}
