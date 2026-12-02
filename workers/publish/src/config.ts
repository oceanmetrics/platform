// the deployment's own description of itself, checked before anything is read or written: staging and production
// never share a bucket. a Worker cannot ask a binding for its bucket's name, so wrangler.toml says it twice (the
// binding, and the vars below) and a test of wrangler.toml holds the two together (test/units.test.ts) ----
import type { Env } from './env.js'

export type ConfigEnv = Pick<Env, 'DEPLOY_ENV' | 'BUCKET_NAME' | 'UPLOADS_NAME' | 'PRODUCTION_BUCKET'>

/** every reason this deployment must not serve; empty when it may */
export function configProblems(env: ConfigEnv): string[] {
  const out: string[] = []
  const where = env.DEPLOY_ENV
  if (where !== 'staging' && where !== 'production') out.push('DEPLOY_ENV must be "staging" or "production"')
  if (!env.BUCKET_NAME) out.push('BUCKET_NAME must name the bucket of the BUCKET binding')
  if (!env.UPLOADS_NAME) out.push('UPLOADS_NAME must name the bucket of the UPLOADS binding')
  if (!env.PRODUCTION_BUCKET) out.push('PRODUCTION_BUCKET must name the production public bucket, in every environment')
  if (env.BUCKET_NAME && env.BUCKET_NAME === env.UPLOADS_NAME) out.push('BUCKET and UPLOADS are the same bucket: uploads in flight must stay out of the public bucket')
  if (env.PRODUCTION_BUCKET) {
    if (env.UPLOADS_NAME === env.PRODUCTION_BUCKET) out.push('UPLOADS is the production public bucket')
    if (where === 'staging' && env.BUCKET_NAME === env.PRODUCTION_BUCKET) out.push('staging is bound to the production bucket: give staging a bucket of its own')
    if (where === 'production' && env.BUCKET_NAME && env.BUCKET_NAME !== env.PRODUCTION_BUCKET) out.push('production is not bound to PRODUCTION_BUCKET')
  }
  return out
}
