// the daily run: count what each account stores, note the accounts over their quota, and write a report of those
// over it for more than 90 days. it deletes nothing an account published: a plan that ended only stops new uploads.
// (the one thing swept is `_staging/`: files of uploads that died mid-request, a day old) ----
import { planRecord } from './account.js'
import type { Account, Deps, Env } from './env.js'
import { isoNow, meter } from './http.js'
import { effectivePlan } from './plans.js'
import { saveUsage, sweepStaging, usageOf } from './storage.js'

export const OVER_DAYS = 90
/** accounts counted in one run (each is a bucket listing and a few KV calls, under the subrequest limit); the rest wait for the next run */
export const ACCOUNTS_PER_RUN = 400

export interface OverRecord { since: string; used_bytes: number; quota_bytes: number; plan: string }
export interface OverRow extends OverRecord { user: string; days: number }
export interface Report { at: string; accounts_checked: number; over_quota: number; over_90_days: OverRow[]; staging_swept: number; complete: boolean }

export async function runDaily(env: Env, deps: Deps): Promise<Report> {
  const now = deps.now()
  const at = isoNow(deps)
  const swept = await sweepStaging(env, now)
  const start = (await env.PUBLISH.get('cron:cursor')) ?? undefined
  const page = await env.PUBLISH.list({ prefix: 'user:', cursor: start, limit: ACCOUNTS_PER_RUN })
  for (const k of page.keys) {
    const account = (await env.PUBLISH.get(k.name, 'json')) as Account | null
    if (!account) continue
    const eff = effectivePlan(account, await planRecord(env, account.user), env)
    const usage = await usageOf(env, account.user, at)
    await saveUsage(env, account.user, usage)
    const key = `over:${account.user}`
    const prev = (await env.PUBLISH.get(key, 'json')) as OverRecord | null
    if (usage.bytes > eff.quota_bytes)
      await env.PUBLISH.put(key, JSON.stringify({ since: prev?.since ?? at, used_bytes: usage.bytes, quota_bytes: eff.quota_bytes, plan: eff.plan } satisfies OverRecord))
    else if (prev) await env.PUBLISH.delete(key)
  }
  if (page.list_complete) await env.PUBLISH.delete('cron:cursor')
  else await env.PUBLISH.put('cron:cursor', page.cursor)

  // the report reads every `over:` record, so it is whole even when the accounts are counted over several runs
  const rows: OverRow[] = []
  let cursor: string | undefined
  do {
    const overs = await env.PUBLISH.list({ prefix: 'over:', cursor })
    for (const k of overs.keys) {
      const r = (await env.PUBLISH.get(k.name, 'json')) as OverRecord | null
      if (r) rows.push({ user: k.name.slice('over:'.length), ...r, days: Math.floor((now.getTime() - Date.parse(r.since)) / 86_400_000) })
    }
    cursor = overs.list_complete ? undefined : overs.cursor
  } while (cursor)
  const report: Report = {
    at, accounts_checked: page.keys.length, over_quota: rows.length,
    over_90_days: rows.filter((r) => r.days > OVER_DAYS).sort((a, b) => b.days - a.days),
    staging_swept: swept, complete: page.list_complete,
  }
  await env.PUBLISH.put('report:over_quota', JSON.stringify(report))
  meter(env, { action: 'cron', outcome: 'report', bytes: report.over_90_days.length })
  return report
}
