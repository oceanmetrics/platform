// slugs, routes and the key layout of the community bucket (README "Key layout"). the bucket holds community content
// and nothing else, behind an address of its own (decision D18), so the keys start at its root ----
//
//   catalog.json                                              the community catalog: what the Atlas root links as a child
//   community/<user>/<collection>/collection.json             unlisted; opened with ?collection=<url>
//   community/<user>/<collection>/items/<item>.json
//   community/<user>/<collection>/items/<item>/<asset file>
//   community_reviewed/collection.json                        public; the child of catalog.json
//   community_reviewed/items/<user>--<collection>--<item>.json
//   community_reviewed/items/<user>--<collection>--<item>/<asset file>
// (uploads in flight and the leases are in the private uploads bucket: `_staging/publish/<upload id>/<n>`)
import { storageUrl } from '@oceanmetrics/catalog/storage'

// a user or a collection: lower case, starts and ends with a letter or digit, no `..` and no `--` (the separator of
// a reviewed item id, so `<user>--<collection>--<item>` splits one way only)
const SLUG = /^[a-z0-9](?:[a-z0-9_.-]{0,62}[a-z0-9])?$/
// an item id is the client's: letters of either case, digits, `_ . -`
const ITEM = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,159}$/
const FILE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/
const ASSET_KEY = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/

export const STAGING_PREFIX = '_staging/publish'
/** names an account may not take: they would read as part of the layout or of the API */
export const RESERVED_USERS = new Set(['admin', 'api', 'atlas', 'catalog', 'catalog.json', 'community', 'community-reviewed', 'community_reviewed', 'reviewed', 'oceanmetrics', 'om', 'staging', 'v1', 'me', 'review', 'harvest', 'billing', 'signup', 'confirm', 'token'])

// a path segment `v<digits>` marks a versioned folder, whose data files the Ocean Metrics storage Worker keeps in the
// edge cache for a year (isImmutable in oceanmetrics/places worker/src/paths.ts, mirrored in scripts/om-publish.sh).
// the community bucket has an address of its own and is not served by that Worker, but the rule stays: the clients
// check the same names, and a file must stay replaceable should the address ever be served that way
const VERSION_FOLDER = /^v\d+$/i

export function isSlug(s: string): boolean {
  return SLUG.test(s) && !s.includes('..') && !s.includes('--') && !VERSION_FOLDER.test(s)
}

export function isItemId(s: string): boolean {
  return ITEM.test(s) && !s.includes('..') && !VERSION_FOLDER.test(s)
}

/** a file name inside `items/<item>/`: no path, no leading dot */
export function isFileName(s: string): boolean {
  return FILE.test(s) && !s.includes('..')
}

export const isAssetKey = (s: string) => ASSET_KEY.test(s)

/** a display name as a user slug: `Example Marine Institute` -> `example-marine-institute` (may be '' or reserved) */
export function slugify(name: string): string {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '')
}

export interface ItemRef { user: string; collection: string; item: string }

function decode(s: string | undefined): string | null {
  if (s === undefined) return null
  try { return decodeURIComponent(s) } catch { return null }
}

function ref(user: string | null, collection: string | null, item: string | null): ItemRef | null {
  if (!user || !collection || !item) return null
  if (!isSlug(user) || !isSlug(collection) || !isItemId(item)) return null
  return { user, collection, item }
}

/** `/v1/collections/<user>/<collection>/items/<item>` -> its parts; null when it is another route or a segment is unsafe */
export function parseItemPath(pathname: string): ItemRef | null {
  const m = /^\/v1\/collections\/([^/]+)\/([^/]+)\/items\/([^/]+)$/.exec(pathname)
  return m ? ref(decode(m[1]), decode(m[2]), decode(m[3])) : null
}

/** `/v1/review/<user>/<collection>/<item>[/approve|/reject]` */
export function parseReviewPath(pathname: string): (ItemRef & { action: 'submit' | 'approve' | 'reject' }) | null {
  const m = /^\/v1\/review\/([^/]+)\/([^/]+)\/([^/]+)(?:\/(approve|reject))?$/.exec(pathname)
  if (!m) return null
  const r = ref(decode(m[1]), decode(m[2]), decode(m[3]))
  return r ? { ...r, action: (m[4] as 'approve' | 'reject' | undefined) ?? 'submit' } : null
}

export interface Keys {
  /** the folder of the collection */
  dir: string
  collection: string
  item: string
  /** the folder of the item's files, with its trailing slash */
  assets: string
}

/** the object keys of one item of a user collection */
export function userKeys(prefix: string, r: ItemRef): Keys {
  const dir = `${prefix}/${r.user}/${r.collection}`
  return { dir, collection: `${dir}/collection.json`, item: `${dir}/items/${r.item}.json`, assets: `${dir}/items/${r.item}/` }
}

/** everything an account stores */
export const userPrefix = (prefix: string, user: string) => `${prefix}/${user}/`

/** the id of an item in the reviewed collection: unique across users and collections */
export const reviewedId = (r: ItemRef) => `${r.user}--${r.collection}--${r.item}`

/** the object keys of the same item once approved into the reviewed collection */
export function reviewedKeys(reviewedPrefix: string, r: ItemRef): Keys {
  const id = reviewedId(r)
  return { dir: reviewedPrefix, collection: `${reviewedPrefix}/collection.json`, item: `${reviewedPrefix}/items/${id}.json`, assets: `${reviewedPrefix}/items/${id}/` }
}

/** the catalog a reviewed collection hangs under, beside its folder: `catalog.json` for `community_reviewed` */
export const rootCatalogKey = (reviewedPrefix: string) => `${reviewedPrefix.split('/').slice(0, -1).join('/')}/catalog.json`.replace(/^\//, '')

export interface Links { item: string; collection: string; atlas: string; assets: Record<string, string> }

/** the public url of an object key, by the one storage rule (@oceanmetrics/catalog/storage) */
export const publicUrl = (key: string, host?: string | null) => storageUrl(key, { host })

export const atlasLink = (atlasBase: string, collectionUrl: string) => `${atlasBase}?collection=${encodeURIComponent(collectionUrl)}`

/** the links a publish answers with; `files` maps each asset key to its file name */
export function publicLinks(keys: Keys, files: Record<string, string>, atlasBase: string, host?: string | null): Links {
  const collection = publicUrl(keys.collection, host)
  return {
    item: publicUrl(keys.item, host),
    collection,
    atlas: atlasLink(atlasBase, collection),
    assets: Object.fromEntries(Object.entries(files).map(([k, f]) => [k, publicUrl(keys.assets + f, host)])),
  }
}
