// bindings, vars, secrets and the KV records (README "KV layout") ----

/** the Worker's bindings and vars (wrangler.toml) and its secrets (`wrangler secret put`, never in a file) */
export interface Env {
  /** R2: the bucket of community content, public behind an address of its own (`community/...`), README "Key layout" */
  BUCKET: R2Bucket
  /** R2, private (never given a public url): uploads in flight (`_staging/publish/<upload id>/<n>`) and the per-account leases */
  UPLOADS: R2Bucket
  /** KV: accounts, tokens (by hash), plans, the review queue, pings and counters */
  PUBLISH: KVNamespace
  /** Analytics Engine `om_sdm_publish`: one point per action; never an address, a token or an ip */
  EVENTS?: AnalyticsEngineDataset

  // vars ----
  /** `staging` or `production`; with the two names below and OM_STORAGE, checked before any request is served (src/config.ts) */
  DEPLOY_ENV?: string
  /** the bucket_name of the BUCKET binding, repeated (a Worker cannot read it from the binding) */
  BUCKET_NAME?: string
  /** the bucket_name of the UPLOADS binding, repeated */
  UPLOADS_NAME?: string
  /** `1` only under `wrangler dev` (docs/local-e2e.md): GET /_storage/<key> reads the public bucket back on 127.0.0.1, where no storage host exists. never set in wrangler.toml */
  LOCAL_STORAGE?: string
  /** `open` (anyone), `invite` (a code from KV, scripts/mint.sh) or `off` (default `invite`) */
  SIGNUP?: string
  /** `off` (default: upgrade_url is CONTACT_URL) or `stripe` */
  BILLING?: string
  /** JSON: `{ "<plan>": { "quota_bytes": number|null, "max_item_bytes"?: number, "price"?: "price_..." } }`, merged over DEFAULT_PLANS */
  PLANS?: string
  /** `log` (nothing leaves the Worker; default) or `resend` (needs RESEND_KEY) */
  PROVIDER?: string
  /** the From of the confirmation mail */
  FROM?: string
  REPLY_TO?: string
  /** this Worker's public url, no path (https://publish.oceanmetrics.io): the confirm link and the review url */
  API_BASE?: string
  /** the public address of the BUCKET, an https:// url: where published files are read. required, and never an address of the Atlas public bucket (src/config.ts) */
  OM_STORAGE?: string
  /** the Atlas app, for the deep link `?collection=<collection.json url>` */
  ATLAS_BASE?: string
  /** key prefix of the user collections (`community`) */
  PUBLISH_PREFIX?: string
  /** key prefix of the reviewed public collection (`community_reviewed`); the catalog that links it is `catalog.json` beside it */
  REVIEWED_PREFIX?: string
  /** the per-item ceiling in bytes (assets plus the Item), below the plan quota; see README "Upload size" */
  MAX_ITEM_BYTES?: string
  /** where a free account is sent to ask for more room while BILLING is off, and the terms and privacy pages */
  CONTACT_URL?: string
  TERMS_URL?: string
  PRIVACY_URL?: string
  /** Stripe Checkout's return pages and the page that starts an upgrade (the 402 `upgrade_url` when BILLING=stripe) */
  BILLING_SUCCESS_URL?: string
  BILLING_CANCEL_URL?: string
  UPGRADE_URL?: string
  /** `true` adds `managed_payments[enabled]=true` to the Checkout Session (Stripe as merchant of record) */
  STRIPE_MANAGED_PAYMENTS?: string
  /** optional `Stripe-Version` header (Managed Payments needs 2025-03-31.basil or later; unset = the account's default) */
  STRIPE_API_VERSION?: string
  /** the node registry (`nodes.json`) of the community harvester */
  NODES_URL?: string
  /** `owner/repo` that receives the `repository_dispatch` of a harvest ping (needs GITHUB_DISPATCH_TOKEN) */
  HARVEST_REPO?: string
  /** extra allowed browser Origins for credentialed pages, comma separated; the API itself answers `*` */
  ALLOWED_ORIGINS?: string

  // secrets ----
  /** base64 of at least 32 random bytes: the AES-GCM, HMAC and ip keys are derived from it (HKDF). signup needs it */
  PUBLISH_KEY?: string
  RESEND_KEY?: string
  /** when unset the Turnstile check is skipped and the response says so (`x-om-turnstile: skipped`); production refuses open signup without it */
  TURNSTILE_SECRET?: string
  STRIPE_SECRET_KEY?: string
  STRIPE_WEBHOOK_SECRET?: string
  /** a fine-grained GitHub token with `contents: write` on HARVEST_REPO (repository_dispatch) */
  GITHUB_DISPATCH_TOKEN?: string
  /** the bearer of GET /v1/harvest/pending (the scheduled GitHub Action that polls) */
  HARVEST_KEY?: string
}

/** what the handlers take besides the env, so the tests pass a fake network and a fixed clock */
export interface Deps {
  fetch: typeof fetch
  now: () => Date
}

export const defaultDeps = (): Deps => ({ fetch: (input, init) => fetch(input, init), now: () => new Date() })

export const DEFAULTS = {
  API_BASE: 'https://publish.oceanmetrics.io',
  ATLAS_BASE: 'https://oceanmetrics.io/atlas/',
  PUBLISH_PREFIX: 'community',
  REVIEWED_PREFIX: 'community_reviewed',
  CONTACT_URL: 'https://oceanmetrics.io/contact/',
  TERMS_URL: 'https://oceanmetrics.io/publish/terms/',
  PRIVACY_URL: 'https://oceanmetrics.io/publish/privacy/',
  UPGRADE_URL: 'https://oceanmetrics.io/publish/upgrade/',
  BILLING_SUCCESS_URL: 'https://oceanmetrics.io/publish/upgrade/?done=1',
  BILLING_CANCEL_URL: 'https://oceanmetrics.io/publish/upgrade/',
  FROM: 'Ocean Metrics <info@oceanmetrics.io>',
  NODES_URL: 'https://storage.oceanmetrics.io/atlas/nodes.json',
  /** 90 MiB: under the 100 MB request body limit of a Cloudflare Free or Pro zone (README "Upload size") */
  MAX_ITEM_BYTES: 90 * 1024 * 1024,
} as const

const trim = (s: string) => s.replace(/\/+$/, '')
export const apiBase = (env: Env) => trim(env.API_BASE || DEFAULTS.API_BASE)
export const publishPrefix = (env: Env) => (env.PUBLISH_PREFIX || DEFAULTS.PUBLISH_PREFIX).replace(/^\/+|\/+$/g, '')
export const reviewedPrefix = (env: Env) => (env.REVIEWED_PREFIX || DEFAULTS.REVIEWED_PREFIX).replace(/^\/+|\/+$/g, '')
export const signupMode = (env: Pick<Env, 'SIGNUP'>): 'open' | 'invite' | 'off' =>
  env.SIGNUP === 'open' || env.SIGNUP === 'off' ? env.SIGNUP : 'invite'
export const billingOn = (env: Env) => env.BILLING === 'stripe'

/** the per-item ceiling of the deployment (the plan may lower it, never raise it) */
export function maxItemBytes(env: Pick<Env, 'MAX_ITEM_BYTES'>): number {
  const n = Number(env.MAX_ITEM_BYTES)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULTS.MAX_ITEM_BYTES
}

// the KV layout (binding PUBLISH) ----
// token:<sha256(token)>        { user }: a bearer token, by its hash only
// user:<user>                  Account: the entity that owns community/<user>/
// email:<hmac(address)>        { user }: one active account per address (the address itself is AES-GCM in the Account)
// pending:<sha256(code)>       Pending: a signup waiting for its confirmation, 48 h
// invite:<sha256(code)>        Invite: a code that opens signup while SIGNUP=invite
// plan:<user>                  PlanRecord: what the Stripe webhook last said
// cust:<stripe customer>       { user }
// evt:<stripe event id>        '1': the webhook's idempotency, 30 days
// usage:<user>                 Usage: the last count of the bucket (a snapshot; the bucket listing is the truth)
// review:<user>/<coll>/<item>  ReviewEntry
// ping:<node>                  Ping: a harvest request waiting for the harvester
// nodes                        { at, nodes }: the registry, cached 10 minutes
// over:<user>                  { since, used_bytes, quota_bytes }: first seen over its quota
// report:over_quota            the scheduled report (accounts over their quota for more than 90 days)
// rl:<route>:<who>:<window>    a request counter (who = an hmac of the ip or of the address, or a user or node id)

export const TTL = {
  pending: 48 * 3600,
  event: 30 * 86400,
  nodes: 600,
} as const

/** `user:<user>` */
export interface Account {
  user: string
  name: string
  /** the sha256 of the active token (so a rotation can delete `token:<old>`) */
  token_hash: string
  /** the address, `v1.<iv>.<ciphertext>` (AES-GCM, the hmac as additional data); absent on a manually minted account */
  enc?: string
  /** the address's hmac, the key of `email:<hmac>` */
  hmac?: string
  created: string
  /** a plan granted by hand (scripts/mint.sh), e.g. `internal` or `institution`; wins over the Stripe plan */
  plan?: string
  /** an explicit quota in bytes; wins over every plan, and is how an `institution` account gets its room */
  quota_bytes?: number
  /** curators list and decide the review queue */
  curator?: boolean
  /** true: the token is refused (403) without deleting the account */
  disabled?: boolean
  terms_accepted?: string
}

export interface TokenRecord { user: string }

export interface Pending {
  user: string
  name: string
  hmac: string
  enc: string
  exp: number
  /** the invite's hash, spent when the confirmation creates the account */
  invite?: string
  /** true when the address already has an account: the confirmation issues a new token for it (recovery) */
  existing?: boolean
  terms_accepted: string
}

export interface Invite { uses_left: number; note?: string; plan?: string }

export type PlanStatus = 'active' | 'trialing' | 'past_due' | 'canceled' | 'unpaid' | 'incomplete' | 'incomplete_expired' | 'paused'

/** `plan:<user>`: written by the Stripe webhook only */
export interface PlanRecord {
  plan: string
  quota_bytes: number | null
  status: PlanStatus
  current_period_end: number | null
  customer: string | null
  subscription?: string | null
  updated: string
}

export interface Usage { bytes: number; items: number; objects: number; updated: string }

export type ReviewStatus = 'draft' | 'submitted' | 'approved' | 'rejected'

export interface ReviewEntry {
  user: string
  collection: string
  item: string
  status: ReviewStatus
  submitted: string
  note?: string
  decided?: string
  decided_by?: string
  reason?: string
}

export interface Ping { node: string; at: string; count: number }
