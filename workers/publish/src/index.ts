// om-sdm-publish: the module entry. only the default export lives here (workerd reads every named export of the main
// module as an entrypoint, so `handle` and the rest are in app.ts) ----
import { handle } from './app.js'
import { configProblems } from './config.js'
import { defaultDeps } from './env.js'
import type { Env } from './env.js'
import { meter } from './http.js'
import { runDaily } from './scheduled.js'

export default {
  fetch: (req: Request, env: Env) => handle(req, env),
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (!env.BUCKET || !env.UPLOADS || !env.PUBLISH) return
    if (configProblems(env).length) { console.error('om-sdm-publish cron: misconfigured, nothing run'); return }
    ctx.waitUntil(runDaily(env, defaultDeps()).then(
      (r) => console.log(`om-sdm-publish cron: ${JSON.stringify({ accounts_checked: r.accounts_checked, over_quota: r.over_quota, over_90_days: r.over_90_days.length, staging_swept: r.staging_swept })}`),
      (e) => { console.error('om-sdm-publish cron failed', (e as Error)?.name ?? 'unknown'); meter(env, { action: 'cron', outcome: 'failed' }) },
    ))
  },
} satisfies ExportedHandler<Env>
