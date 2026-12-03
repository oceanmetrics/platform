// plans and the quota rule (README "Plans"). the client checks before sending; the Worker is the authority ----
import { billingOn, DEFAULTS, maxItemBytes } from './env.js'
import type { Account, Env, PlanRecord, PlanStatus } from './env.js'

export interface Plan {
  /** bytes an account may store; null = unlimited */
  quota_bytes: number | null
  /** a per-item ceiling below the deployment's MAX_ITEM_BYTES (a plan may lower it, never raise it) */
  max_item_bytes?: number
  /** the Stripe price id of the prepaid yearly plan (BILLING=stripe); the owner fills it in through the PLANS var */
  price?: string
  /** the name shown to people (GET /v1/plans) */
  label?: string
  /** the list price, whole US dollars a year. what is charged is the Stripe price: the two are kept equal by hand */
  usd_per_year?: number
  /** true: the quota is set per account by hand (the account's own `quota_bytes`); until it is, the free plan's */
  per_account?: boolean
}

const MIB = 1024 * 1024
const GIB = 1024 * MIB

// decision D11 (2026-12-03): prepaid yearly plans, rounded dollars. one item is 90 MiB at most on every plan
// (MAX_ITEM_BYTES, README "Upload size"), so a larger plan holds more items, not a larger one
export const DEFAULT_PLANS: Record<string, Plan> = {
  free: { quota_bytes: 10 * MIB, label: 'Free', usd_per_year: 0 },
  starter: { quota_bytes: 100 * MIB, label: 'Starter', usd_per_year: 5 },
  small: { quota_bytes: 1 * GIB, label: 'Small', usd_per_year: 30 },
  large: { quota_bytes: 10 * GIB, label: 'Large', usd_per_year: 100 },
  xlarge: { quota_bytes: 100 * GIB, label: 'Extra large', usd_per_year: 500 },
  institution: { quota_bytes: 10 * MIB, per_account: true, label: 'Institution' },
  internal: { quota_bytes: null, label: 'Internal' },
}

/** by invoice: listed with `contact: true`, never sold through checkout */
export const CONTACT_PLAN = 'institution'
/** granted by hand only: not listed, not for sale */
export const HIDDEN_PLAN = 'internal'
/** the plans checkout never sells, whatever the PLANS var says: free costs nothing, institution is by invoice, internal is not for sale */
export const NO_CHECKOUT: readonly string[] = ['free', CONTACT_PLAN, HIDDEN_PLAN]

/** whether a plan can be bought through checkout: it has a Stripe price id, not a placeholder the owner has yet to
 *  fill in (`price_REPLACE_...` in wrangler.toml), and is not one of NO_CHECKOUT */
export const sellable = (name: string, plan: Plan | undefined): plan is Plan & { price: string } =>
  !!plan && typeof plan.price === 'string' && plan.price !== '' && !plan.price.includes('REPLACE') && !NO_CHECKOUT.includes(name)

/** how an unlimited quota is reported: a number, so a client's `quota_bytes - used_bytes` never meets a null */
export const UNLIMITED = Number.MAX_SAFE_INTEGER

const validQuota = (q: unknown) => q === null || (typeof q === 'number' && Number.isFinite(q) && q >= 0)

/** an entry of the PLANS var: an object; `quota_bytes` is needed for a new plan and optional for one of the defaults
 *  (`{"small": {"price": "price_..."}}` sets a price and keeps the room) */
function validEntry(name: string, p: unknown): p is Partial<Plan> {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return false
  const q = (p as Plan).quota_bytes
  return q === undefined ? Object.hasOwn(DEFAULT_PLANS, name) : validQuota(q)
}

/** the plans of a deployment: the PLANS var (JSON) merged over the defaults; a malformed var or entry is ignored */
export function plansOf(env: Pick<Env, 'PLANS'>): Record<string, Plan> {
  const out: Record<string, Plan> = { ...DEFAULT_PLANS }
  if (!env.PLANS) return out
  try {
    const v = JSON.parse(env.PLANS) as Record<string, unknown>
    if (v && typeof v === 'object' && !Array.isArray(v))
      for (const [name, p] of Object.entries(v)) if (validEntry(name, p)) out[name] = { ...out[name], ...p } as Plan
  } catch { /* the defaults stand; GET /v1/health says plans_ok: false */ }
  return out
}

/** whether the PLANS var parses (or is unset) */
export function plansOk(env: Pick<Env, 'PLANS'>): boolean {
  if (!env.PLANS) return true
  try {
    const v = JSON.parse(env.PLANS)
    return !!v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([name, p]) => validEntry(name, p))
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
    // a plan whose quota is set per account (institution) holds the free plan's room until the account has its own
    quota = plans[account.plan].per_account ? free.quota_bytes : plans[account.plan].quota_bytes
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

export const contactUrl = (env: Pick<Env, 'CONTACT_URL'>) => env.CONTACT_URL || DEFAULTS.CONTACT_URL

/** where a 402 sends the user: the upgrade page with Stripe on, the contact page without */
export const upgradeUrl = (env: Env) => billingOn(env) ? (env.UPGRADE_URL || DEFAULTS.UPGRADE_URL) : contactUrl(env)

/** the plan a Stripe price id belongs to; never one of NO_CHECKOUT, so no Stripe event puts an account on `internal` */
export function planOfPrice(env: Pick<Env, 'PLANS'>, price: string | null | undefined): string | null {
  if (!price) return null
  for (const [name, p] of Object.entries(plansOf(env))) if (sellable(name, p) && p.price === price) return name
  return null
}

/** a plan as GET /v1/plans lists it */
export interface ListedPlan {
  plan: string
  /** the name shown to people */
  label: string
  /** bytes; UNLIMITED for an unlimited plan; null when the quota is set per account */
  quota_bytes: number | null
  unlimited: boolean
  /** the most one item may hold on this plan: the deployment's ceiling, or the plan's room when that is smaller */
  max_item_bytes: number
  /** the list price in whole US dollars a year (0 for the free plan); absent for a plan by invoice */
  usd_per_year?: number
  /** the same as text: `free`, `$30 a year` */
  price_display?: string
  /** true when POST /v1/billing/checkout sells it now: billing is on and the plan has a Stripe price id */
  for_sale: boolean
  /** by invoice: no checkout; write to `contact_url` */
  contact?: true
  contact_url?: string
}

/** what GET /v1/plans lists, in the order of the plans: every plan but the hidden one */
export function listPlans(env: Env): ListedPlan[] {
  const cap = maxItemBytes(env)
  return Object.entries(plansOf(env)).filter(([name]) => name !== HIDDEN_PLAN).map(([name, p]) => {
    const byHand = p.per_account === true
    const usd = name !== CONTACT_PLAN && typeof p.usd_per_year === 'number' && p.usd_per_year >= 0 ? p.usd_per_year : undefined
    return {
      plan: name,
      label: p.label ?? name,
      quota_bytes: byHand ? null : p.quota_bytes ?? UNLIMITED,
      unlimited: !byHand && p.quota_bytes === null,
      max_item_bytes: Math.min(cap, p.max_item_bytes ?? Infinity, byHand ? Infinity : p.quota_bytes ?? Infinity),
      ...(usd !== undefined ? { usd_per_year: usd, price_display: usd === 0 ? 'free' : `$${usd} a year` } : {}),
      for_sale: billingOn(env) && sellable(name, p),
      ...(name === CONTACT_PLAN ? { contact: true as const, contact_url: contactUrl(env) } : {}),
    }
  })
}
