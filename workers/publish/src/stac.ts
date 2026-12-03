// the STAC documents the Worker writes: the Item as stored, the collection it is merged into, the reviewed copy.
// pure functions; the review state lives under the platform's own prefix `om:` (the `sdm:` namespace is closed) ----
import { IDENTIFIERS } from './validate.js'

export type Json = Record<string, unknown>
export interface Link { rel: string; href: string; type?: string; title?: string; [k: string]: unknown }

export const JSON_T = 'application/json'
export const GEOJSON_T = 'application/geo+json'
/** the review state of a published Item: draft, submitted, approved or rejected (README "Review") */
export const REVIEW_STATUS = 'om:review_status'
/** the account that published an Item or owns a collection */
export const PUBLISHER = 'om:publisher'
export const ITEM_COUNT = 'om:item_count'
export const FILE_EXT = 'https://stac-extensions.github.io/file/v2.1.0/schema.json'
const STRUCTURAL = ['self', 'parent', 'collection', 'root']
const SUMMARISED = ['sdm:response_type', 'sdm:method', 'sdm:source_authority', 'sdm:temporal_interval']

const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)
const linksOf = (doc: Json): Link[] => (Array.isArray(doc.links) ? (doc.links as Link[]) : [])
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** the stac-sdm identifiers a document names, newest version last */
export function sdmIdentifiers(doc: Json): string[] {
  return strings(doc.stac_extensions).filter((e) => e in IDENTIFIERS).sort((a, b) => IDENTIFIERS[a].localeCompare(IDENTIFIERS[b], undefined, { numeric: true }))
}

/** a file as it was stored: where it is read, how big it is, its sha256 multihash */
export interface StoredFile { href: string; size: number; checksum: string }

export interface NormalizeOptions {
  id: string
  collection: string
  selfUrl: string
  /** asset key -> the stored file, for every asset the Worker holds (uploaded now or kept from before) */
  files: Record<string, StoredFile>
  status: string
  user: string
  now: string
  /** the `created` of the version this one replaces */
  created?: string
}

/**
 * the Item as stored: each held asset's href is its public url with `file:size` and `file:checksum` (sha256
 * multihash) set by the Worker; a link that pointed at an asset's old href follows it; self is absolute, parent,
 * collection and root point at the collection; the review state and the publisher are the Worker's to set.
 */
export function normalizeItem(item: Json, o: NormalizeOptions): Json {
  const assets: Record<string, Json> = {}
  const moved = new Map<string, string>()
  for (const [k, a] of Object.entries((item.assets ?? {}) as Record<string, Json>)) {
    const file = o.files[k]
    if (!file) { assets[k] = a; continue }
    if (typeof a.href === 'string' && a.href !== file.href) moved.set(a.href, file.href)
    assets[k] = { ...a, href: file.href, 'file:size': file.size, 'file:checksum': file.checksum }
  }
  const props: Json = { ...(item.properties as Json) }
  for (const k of Object.keys(props)) if (k.startsWith('om:')) delete props[k]
  props[REVIEW_STATUS] = o.status
  props[PUBLISHER] = o.user
  props.created = o.created ?? (typeof props.created === 'string' ? props.created : o.now)
  props.updated = o.now
  const links = linksOf(item).filter((l) => !STRUCTURAL.includes(l.rel)).map((l) => (moved.has(l.href) ? { ...l, href: moved.get(l.href)! } : l))
  links.unshift(
    { rel: 'self', href: o.selfUrl, type: GEOJSON_T },
    { rel: 'root', href: '../collection.json', type: JSON_T },
    { rel: 'parent', href: '../collection.json', type: JSON_T },
    { rel: 'collection', href: '../collection.json', type: JSON_T },
  )
  const ext = strings(item.stac_extensions)
  if (Object.keys(o.files).length && !ext.some((e) => e.startsWith('https://stac-extensions.github.io/file/'))) ext.push(FILE_EXT)
  return { ...item, stac_extensions: ext, id: o.id, collection: o.collection, properties: props, assets, links }
}

export interface CollectionOptions { id: string; user: string; name: string; selfUrl: string; atlasUrl: string; stacVersion: string; license?: string }

/** a fresh user collection: the minimum a STAC client and the Atlas need; its extent, summaries and item links grow with each publish */
export function newCollection(o: CollectionOptions): Json {
  return {
    type: 'Collection',
    stac_version: o.stacVersion,
    stac_extensions: [],
    id: o.id,
    title: `${o.id} (${o.name})`,
    description: `Species distribution models published by ${o.name} through the Ocean Metrics publish API. Not reviewed by Ocean Metrics; each Item says where it stands in \`${REVIEW_STATUS}\`.`,
    license: o.license ?? 'other',
    providers: [
      { name: o.name, roles: ['producer', 'licensor'] },
      { name: 'Ocean Metrics', roles: ['host'], url: 'https://oceanmetrics.io/' },
    ],
    extent: { spatial: { bbox: [[-180, -90, 180, 90]] }, temporal: { interval: [[null, null]] } },
    summaries: {},
    [PUBLISHER]: o.user,
    [ITEM_COUNT]: 0,
    links: [
      { rel: 'self', href: o.selfUrl, type: JSON_T },
      { rel: 'root', href: './collection.json', type: JSON_T },
      { rel: 'preview', href: o.atlasUrl, type: 'text/html', title: 'Open in the Ocean Metrics Atlas' },
    ],
  }
}

// what a client may set on its collection with the optional `collection` part; the rest is the Worker's
const CLIENT_FIELDS = ['title', 'description', 'license', 'keywords', 'providers', 'summaries', 'item_assets']

/** `coll` with the descriptive fields of a client's Collection document; id, extent, structural links and `om:` stay the Worker's */
export function applyCollectionPart(coll: Json, part: Json): Json {
  const out: Json = { ...coll }
  for (const k of CLIENT_FIELDS) if (part[k] !== undefined) out[k] = part[k]
  // namespaced fields of the client (sdm:..., sci:...), never om:
  for (const k of Object.keys(out)) if (k.includes(':') && !k.startsWith('om:')) delete out[k]
  for (const [k, v] of Object.entries(part)) if (k.includes(':') && !k.startsWith('om:')) out[k] = v
  out.stac_extensions = [...new Set(strings(part.stac_extensions))]
  const mine = linksOf(coll).filter((l) => [...STRUCTURAL, 'item', 'preview'].includes(l.rel))
  const theirs = linksOf(part).filter((l) => isObject(l) && typeof l.rel === 'string' && typeof l.href === 'string' && ![...STRUCTURAL, 'item', 'child', 'preview'].includes(l.rel))
  out.links = [...mine.filter((l) => l.rel !== 'item'), ...theirs, ...mine.filter((l) => l.rel === 'item')]
  return out
}

const box4 = (b: unknown): number[] | null => {
  if (!Array.isArray(b) || !b.every((n) => typeof n === 'number')) return null
  return b.length === 4 ? (b as number[]) : b.length === 6 ? [b[0], b[1], b[3], b[4]] : null
}

/** add or replace (by href) the item's link, widen the extent, add its values to the summaries of the four core fields */
export function mergeItem(coll: Json, item: Json, now: string): Json {
  const id = String(item.id)
  const href = `./items/${id}.json`
  const props = (item.properties ?? {}) as Json
  // a re-publish keeps its place in the list, so the file does not churn
  const link: Link = { rel: 'item', href, type: GEOJSON_T, ...(typeof props.title === 'string' ? { title: props.title } : {}) }
  const links = [...linksOf(coll)]
  const at = links.findIndex((l) => l.rel === 'item' && l.href === href)
  if (at < 0) links.push(link)
  else links.splice(at, 1, link)
  const count = links.filter((l) => l.rel === 'item').length

  const extent = (coll.extent ?? {}) as { spatial?: { bbox?: number[][] }; temporal?: { interval?: (string | null)[][] } }
  const old = extent.spatial?.bbox?.[0] ?? [-180, -90, 180, 90]
  const ib = box4(item.bbox)
  const isWorld = old[0] === -180 && old[1] === -90 && old[2] === 180 && old[3] === 90
  const bbox = !ib ? old : count === 1 || isWorld ? [...ib]
    : [Math.min(old[0], ib[0]), Math.min(old[1], ib[1]), Math.max(old[2], ib[2]), Math.max(old[3], ib[3])]
  const iv = extent.temporal?.interval?.[0] ?? [null, null]
  const start = (typeof props.datetime === 'string' ? props.datetime : typeof props.start_datetime === 'string' ? props.start_datetime : null)
  const end = (typeof props.datetime === 'string' ? props.datetime : typeof props.end_datetime === 'string' ? props.end_datetime : null)
  const interval: (string | null)[] = [
    start === null ? iv[0] ?? null : iv[0] == null || start < iv[0] ? start : iv[0],
    end === null ? iv[1] ?? null : iv[1] == null || end > iv[1] ? end : iv[1],
  ]

  const summaries: Json = { ...(isObject(coll.summaries) ? coll.summaries : {}) }
  for (const k of SUMMARISED) {
    const v = props[k]
    if (typeof v !== 'string') continue
    const have = Array.isArray(summaries[k]) ? strings(summaries[k]) : []
    summaries[k] = [...new Set([...have, v])].sort()
  }
  // one stac-sdm identifier, the newest seen: 1.1.0 is additive, so a collection of 1.0.0 and 1.1.0 items is a 1.1.0 collection
  const ext = strings(coll.stac_extensions)
  const sdm = [...new Set([...ext.filter((e) => e in IDENTIFIERS), ...sdmIdentifiers(item)])]
    .sort((a, b) => IDENTIFIERS[a].localeCompare(IDENTIFIERS[b], undefined, { numeric: true })).slice(-1)
  return {
    ...coll,
    stac_extensions: [...ext.filter((e) => !(e in IDENTIFIERS)), ...sdm],
    updated: now,
    extent: { spatial: { bbox: [bbox] }, temporal: { interval: [interval] } },
    summaries,
    [ITEM_COUNT]: count,
    links,
  }
}

/** remove an item's link (the extent and the summaries are not narrowed: a superset stays true) */
export function removeItem(coll: Json, id: string, now: string): Json {
  const href = `./items/${id}.json`
  const links = linksOf(coll).filter((l) => !(l.rel === 'item' && l.href === href))
  return { ...coll, updated: now, links, [ITEM_COUNT]: links.filter((l) => l.rel === 'item').length }
}

/** the catalog of the community bucket, when the first approval creates it: the one document the Atlas root links
 *  (a `child` link to its public address). its own child is the reviewed collection; unlisted collections are in none */
export function communityCatalog(o: { selfUrl: string; stacVersion: string }): Json {
  return {
    type: 'Catalog',
    stac_version: o.stacVersion,
    id: 'oceanmetrics-community',
    title: 'Ocean Metrics community models',
    description: 'Species distribution models published through the Ocean Metrics publish API. This catalog lists the models an Ocean Metrics curator has reviewed; a model that is not reviewed is unlisted and reached by its own address.',
    links: [
      { rel: 'self', href: o.selfUrl, type: JSON_T },
      { rel: 'root', href: './catalog.json', type: JSON_T },
    ],
  }
}

/** a catalog with a collection linked as a child exactly once (idempotent), placed last */
export function ensureCatalogChild(catalog: Json, href: string, title: string): Json {
  const links = linksOf(catalog).filter((l) => !(l.rel === 'child' && l.href === href))
  links.push({ rel: 'child', href, type: JSON_T, title })
  return { ...catalog, links }
}

export interface PromoteOptions {
  id: string
  collection: string
  selfUrl: string
  /** the submitted Item in its publisher's collection */
  sourceUrl: string
  /** asset key -> the href of the reviewed copy */
  hrefs: Record<string, string>
  now: string
}

/**
 * an approved Item as it enters the reviewed collection: a new id (unique across publishers), the copies' hrefs,
 * status approved, and a `canonical` link back to the publisher's Item (stac-sdm README "Publishing and federation").
 */
export function promoteItem(item: Json, o: PromoteOptions): Json {
  const assets: Record<string, Json> = {}
  const moved = new Map<string, string>()
  for (const [k, a] of Object.entries((item.assets ?? {}) as Record<string, Json>)) {
    if (o.hrefs[k] && typeof a.href === 'string') moved.set(a.href, o.hrefs[k])
    assets[k] = o.hrefs[k] ? { ...a, href: o.hrefs[k] } : a
  }
  const props = { ...(item.properties as Json), [REVIEW_STATUS]: 'approved', updated: o.now }
  const links = linksOf(item).filter((l) => ![...STRUCTURAL, 'canonical'].includes(l.rel)).map((l) => (moved.has(l.href) ? { ...l, href: moved.get(l.href)! } : l))
  links.unshift(
    { rel: 'self', href: o.selfUrl, type: GEOJSON_T },
    { rel: 'root', href: '../../catalog.json', type: JSON_T },
    { rel: 'parent', href: '../collection.json', type: JSON_T },
    { rel: 'collection', href: '../collection.json', type: JSON_T },
    { rel: 'canonical', href: o.sourceUrl, type: GEOJSON_T, title: 'The Item in its publisher\'s collection' },
  )
  return { ...item, id: o.id, collection: o.collection, properties: props, assets, links }
}

/** the reviewed public collection, when the first approval creates it */
export function reviewedCollection(o: { id: string; selfUrl: string; atlasUrl: string; stacVersion: string }): Json {
  const c = newCollection({ id: o.id, user: 'oceanmetrics', name: 'Ocean Metrics', selfUrl: o.selfUrl, atlasUrl: o.atlasUrl, stacVersion: o.stacVersion, license: 'various' })
  return {
    ...c,
    title: 'Community models (reviewed)',
    description: 'Species distribution models published through the Ocean Metrics publish API and approved by an Ocean Metrics curator. Each Item keeps its publisher and licence, and a `canonical` link to the Item in its publisher\'s collection.',
    providers: [{ name: 'Ocean Metrics', roles: ['host'], url: 'https://oceanmetrics.io/' }],
    links: [
      { rel: 'self', href: o.selfUrl, type: JSON_T },
      { rel: 'root', href: '../catalog.json', type: JSON_T },
      { rel: 'parent', href: '../catalog.json', type: JSON_T },
      { rel: 'preview', href: o.atlasUrl, type: 'text/html', title: 'Open in the Ocean Metrics Atlas' },
    ],
  }
}
