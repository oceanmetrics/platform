// plans and the quota rule (README "Plans"). the client checks before sending; the Worker is the authority ----
import { billingOn, DEFAULTS, maxItemBytes } from './env.js'
import type { Account, Env, PlanRecord, PlanStatus } from './env.js'

export interface Plan {
  /** bytes an account may store; null = unlimited */
  quota_bytes: number | null
  /** a per-item ceiling below the deployment's MAX_ITEM_BYTES */
  max_item_bytes?: number
  /** the Stripe price id of the yearly subscription (BILLING=stripe) */
  price?: string
}

const MIB = 1024 * 1024
const GIB = 1024 * MIB

export const DEFAULT_PLANS: Record<string, Plan> = {
  free: { quota_bytes: 10 * MIB },
  small: { quota_bytes: 1 * GIB },
  large: { quota_bytes: 10 * GIB },
  internal: { quota_bytes: null },
}

/** how an unlimited quota is reported: a number, so a client's `quota_bytes - used_bytes` never meets a null */
export const UNLIMITED = Number.MAX_SAFE_INTEGER

function validPlan(p: unknown): p is Plan {
  if (!p || typeof p !== 'object') return false
  const q = (p as Plan).quota_bytes
  return q === null || (typeof q === 'number' && Number.isFinite(q) && q >= 0)
}

/** the plans of a deployment: the PLANS var (JSON) merged over the defaults; a malformed var or entry is ignored */
export function plansOf(env: Pick<Env, 'PLANS'>): Record<string, Plan> {
  const out: Record<string, Plan> = { ...DEFAULT_PLANS }
  if (!env.PLANS) return out
  try {
    const v = JSON.parse(env.PLANS) as Record<string, unknown>
    if (v && typeof v === 'object' && !Array.isArray(v))
      for (const [name, p] of Object.entries(v)) if (validPlan(p)) out[name] = { ...out[name], ...p }
  } catch { /* the defaults stand; GET /v1/health says plans_ok: false */ }
  return out
}

/** whether the PLANS var parses (or is unset) */
export function plansOk(env: Pick<Env, 'PLANS'>): boolean {
  if (!env.PLANS) return true
  try {
    const v = JSON.parse(env.PLANS)
    return !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(validPlan)
  } catch { return false }
}

/** the subscription statuses that keep a paid plan's room: a failed payment (past_due) is Stripe's to retry */
export const ACTIVE: PlanStatus[] = ['active', 'trialing', 'past_due']

export interface Effective {
  /** the plan in force (`tier` in GET /v1/me) */
  plan: string
  /** bytes; UNLIMITED when the plan has no limit */
  quota_bytes: number
  unlimited: boolean
  /** the most one item may hold whatever the room left: the deployment's MAX_ITEM_BYTES or the plan's own (413 `too_large` beyond) */
  item_cap: number
  /** what GET /v1/me reports: the smaller of item_cap and the quota */
  max_item_bytes: number
  /** why: an explicit quota on the account, a plan granted by hand, a paid subscription, or the free plan */
  source: 'override' | 'granted' | 'paid' | 'free'
}

/** the plan and quota in force for an account: its own quota_bytes, then a plan granted by hand, then an active paid plan, then free */
export function effectivePlan(account: Pick<Account, 'plan' | 'quota_bytes'>, record: PlanRecord | null, env: Pick<Env, 'PLANS' | 'MAX_ITEM_BYTES'>): Effective {
  const plans = plansOf(env)
  const free = plans.free ?? DEFAULT_PLANS.free
  let plan = 'free'
  let quota: number | null = free.quota_bytes
  let source: Effective['source'] = 'free'
  if (record && ACTIVE.includes(record.status) && plans[record.plan]) {
    plan = record.plan
    quota = record.quota_bytes !== undefined ? record.quota_bytes : plans[record.plan].quota_bytes
    source = 'paid'
  }
  if (account.plan && plans[account.plan] && account.plan !== 'free') {
    plan = account.plan
    quota = plans[account.plan].quota_bytes
    source = 'granted'
  }
  if (typeof account.quota_bytes === 'number' && account.quota_bytes >= 0) {
    quota = account.quota_bytes
    source = 'override'
  }
  const quotaBytes = quota === null ? UNLIMITED : Math.floor(quota)
  const cap = Math.min(maxItemBytes(env), plans[plan]?.max_item_bytes ?? Infinity)
  return { plan, quota_bytes: quotaBytes, unlimited: quota === null, item_cap: cap, max_item_bytes: Math.min(cap, quotaBytes), source }
}

export interface QuotaCheck {
  ok: boolean
  /** bytes stored once the replaced objects are released */
  used: number
  /** bytes left after this upload (negative when over) */
  remaining: number
}

/** may `bytes` be added when `used` are stored? `replacing` is the size of what this upload overwrites (an idempotent
 *  re-publish of the same item), released first */
export function checkQuota(bytes: number, used: number, quota: number, replacing = 0): QuotaCheck {
  const kept = Math.max(0, used - replacing)
  const remaining = quota - kept - bytes
  return { ok: remaining >= 0, used: kept, remaining }
}

/** where a 402 sends the user: the upgrade page with Stripe on, the contact page without */
export const upgradeUrl = (env: Env) => billingOn(env) ? (env.UPGRADE_URL || DEFAULTS.UPGRADE_URL) : (env.CONTACT_URL || DEFAULTS.CONTACT_URL)

/** the plan a Stripe price id belongs to */
export function planOfPrice(env: Pick<Env, 'PLANS'>, price: string | null | undefined): string | null {
  if (!price) return null
  for (const [name, p] of Object.entries(plansOf(env))) if (p.price === price) return name
  return null
}
