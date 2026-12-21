// the place picker's rules: plain functions, no DOM, no map, no network. lifted from the Atlas (oceanmetrics/atlas
// `src/lib/placePicker/{rows,selection,chooser}.ts`, `src/places/{hitWords,overlays,pickerHost}.ts`,
// `src/lib/gazetteer/{resolve,alias}.ts` at 4d0ac057, atlas #9 and #16) with their tests; the element (element.ts) only
// renders them. the sanctuary alias is @oceanmetrics/places/alias (a module with no imports), never typed here; the
// client itself is reached only by the element, lazily, so this file stays free of the parquet reader.
import { LEGACY_SANCTUARIES_COLL, SANCTUARIES_COLL, canonicalColl, canonicalPlaceId } from '@oceanmetrics/places/alias'
import type { IndexPlace, Layer } from '@oceanmetrics/places'

const n = (v: number) => v.toLocaleString('en-US')

// ---- the look ----

/** `light`, `dark` or `auto` (follow the OS) from the `theme` attribute, else the page's <html data-theme> */
export function schemeOf(theme: string | null, page: string | null): 'light' | 'dark' | 'auto' {
  for (const v of [theme, page]) if (v === 'light' || v === 'dark') return v
  return 'auto'
}

/** the picker's width in px below which it takes the phone layout (one column, 40 px targets, the sheet while searching) */
export const NARROW_AT = 560

// ---- the collections on offer ----

/** what a place is drawn as: an area, a line or a point (a manifest's `Mixed` counts as areas, as in the Atlas) */
export type PlaceKind = 'polygon' | 'line' | 'point'

/** the kinds the picker offers when the host names none: areas, the places a statistic is computed over */
export const DEFAULT_KINDS: readonly PlaceKind[] = ['polygon']

/** a manifest or index `geom_type` as a kind: `MultiPolygon` is an area, `LineString` a line, `Point` a point */
export function kindOf(geomType: string | null | undefined): PlaceKind {
  const g = (geomType ?? '').toLowerCase()
  if (g.includes('polygon')) return 'polygon'
  if (g.includes('line')) return 'line'
  if (g.includes('point')) return 'point'
  return 'polygon'
}

/** the `kinds` attribute (`"polygon line"`) as kinds; an empty or unknown value is the default */
export function parseKinds(attr: string | null | undefined): PlaceKind[] {
  const got = [...new Set((attr ?? '').toLowerCase().split(/[\s,]+/).filter((k): k is PlaceKind => k === 'polygon' || k === 'line' || k === 'point'))]
  return got.length ? got : [...DEFAULT_KINDS]
}

/** the themes the chooser lists collections under, in this order (empty ones left out) */
export const THEMES = ['protection', 'habitat', 'energy', 'aquaculture', 'boundaries', 'regions', 'navigation', 'monitoring', 'features', 'other'] as const
export type Theme = (typeof THEMES)[number]

export const THEME_LABEL: Record<Theme, string> = {
  protection: 'Protection',
  habitat: 'Habitat',
  energy: 'Energy',
  aquaculture: 'Aquaculture',
  boundaries: 'Boundaries',
  regions: 'Ocean regions',
  navigation: 'Navigation and infrastructure',
  monitoring: 'Monitoring',
  features: 'Features',
  other: 'Other',
}

// the Atlas's place types, and those the gazetteer added since (the Marine Regions layers, ProtectedSeas, the Navy, EPA)
const THEME_OF_TYPE: Record<string, Theme> = {
  protected_area: 'protection', mpa: 'protection', sanctuary: 'protection', managed_area: 'protection', world_heritage: 'protection',
  habitat: 'habitat',
  lease: 'energy', planning_area: 'energy',
  aoa: 'aquaculture',
  jurisdiction: 'boundaries', maritime_limit: 'boundaries', eez: 'boundaries', territorial_sea: 'boundaries', contiguous_zone: 'boundaries',
  internal_waters: 'boundaries', archipelagic_waters: 'boundaries', ecs: 'boundaries', high_seas: 'boundaries', high_seas_area: 'boundaries',
  marine_region: 'regions', ocean_sea: 'regions', statistical_area: 'regions',
  navigation_measure: 'navigation', restricted_area: 'navigation', infrastructure: 'navigation', military_area: 'navigation', disposal_site: 'navigation',
  transect: 'monitoring', station: 'monitoring',
  undersea_feature: 'features',
}

/** the manifest's `place_type` as a theme; an unknown or missing type is "other" */
export function themeOf(placeType: string | null | undefined): Theme {
  return (placeType && THEME_OF_TYPE[placeType]) || 'other'
}

/** a manifest `place_type` as words: `protected_area` -> "protected area" */
export const placeTypeWords = (t: string | null | undefined): string | null => (t ? t.replace(/_/g, ' ') : null)

/** one gazetteer collection the picker offers: a layers.json row, trimmed to what the picker and a map need */
export interface PickerCollection {
  slug: string
  /** its title, with ` (status_label)` when the layer carries a status, as `layerLabel` of @oceanmetrics/places */
  label: string
  /** its number of places, null when the manifest has none */
  n: number | null
  kind: PlaceKind
  /** how its map is drawn: our PMTiles (`vector`), its publisher's tiles (`raster`), or another layer's (`derived`) */
  layerKind: 'vector' | 'raster' | 'derived'
  placeType: string | null
  theme: Theme
  /** the line under its title in the chooser: its kind of place ("protected area") */
  note: string | null
  authority: string | null
  sourceLink: { href: string; title: string | null } | null
  /** a vector layer's PMTiles and the vector layer inside it, for a map; null for a raster or derived layer */
  pmtiles: string | null
  sourceLayer: string | null
  /** the collection's own colours from its published paint, null when it names none */
  paint: { line: string; fill: string } | null
  /** its credit for a map source: the manifest's `attribution_html`, else its `attribution`; null when it has none */
  attribution: string | null
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const paintColor = (l: Partial<Pick<Layer, 'paint'>>, kind: 'fill' | 'line' | 'circle', key: string) =>
  str((l.paint?.[kind] as Record<string, unknown> | undefined)?.[key])

/** a layers.json row, or a host's own row (`fallback`), which may leave out what it does not know */
export type LayerLike = Pick<Layer, 'slug'> & Partial<Layer>

/** a layers.json row as the picker lists it */
export function collectionOf(l: LayerLike): PickerCollection {
  const line = paintColor(l, 'line', 'line-color') ?? paintColor(l, 'circle', 'circle-color') ?? paintColor(l, 'fill', 'fill-color')
  const fill = paintColor(l, 'fill', 'fill-color') ?? paintColor(l, 'circle', 'circle-color') ?? line
  const title = l.title || l.slug
  const href = str((l.source_link as { href?: unknown } | null | undefined)?.href)
  const layerKind = l.kind === 'raster' || l.kind === 'derived' ? l.kind : 'vector'
  return {
    slug: l.slug,
    label: l.status_label ? `${title} (${l.status_label})` : title,
    n: typeof l.n === 'number' ? l.n : null,
    kind: kindOf(l.geom_type),
    layerKind,
    placeType: l.place_type ?? null,
    theme: themeOf(l.place_type),
    note: placeTypeWords(l.place_type),
    authority: str(l.authority),
    sourceLink: href ? { href, title: str((l.source_link as { title?: unknown }).title) } : null,
    pmtiles: layerKind === 'vector' ? str(l.pmtiles) : null,
    sourceLayer: layerKind === 'vector' ? str(l.source_layer) ?? l.slug : null,
    paint: line && fill ? { line, fill } : null,
    attribution: str(l.attribution_html) ?? str(l.attribution),
  }
}

/**
 * a colour from a published paint, fit to write into a style attribute (the chooser's swatch): a hex colour, or rgb()/rgba()
 * /hsl()/hsla() of numbers; anything else (a MapLibre expression, a stray `;`) is null and the swatch takes the brand colour
 */
export function cssColor(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  return /^#[0-9a-f]{3,8}$/i.test(s) || /^(rgb|hsl)a?\(\s*[\d.%\s,/+-]+\)$/i.test(s) ? s : null
}

/** a list of slugs or ids from an attribute: commas or whitespace between them for slugs; empty items dropped */
export const parseSlugs = (attr: string | null | undefined): string[] =>
  [...new Set((attr ?? '').split(/[\s,]+/).filter(Boolean).map(canonicalColl))]

/**
 * The collections the picker offers, in manifest order: the listed ones (`listLayers()` already leaves out an unlisted row)
 * whose kind is one of `kinds`, restricted to `only` (slugs, the legacy `places` read as `noaa_sanctuaries`) when given.
 * The legacy sanctuary collection is never offered beside the canonical one: the same 18 places are offered once.
 */
export function offeredCollections(layers: readonly LayerLike[], opts: { kinds?: readonly PlaceKind[]; only?: readonly string[] } = {}): PickerCollection[] {
  const kinds = opts.kinds?.length ? opts.kinds : DEFAULT_KINDS
  const only = opts.only?.length ? new Set(opts.only.map(canonicalColl)) : null
  const hasNew = layers.some((l) => l.slug === SANCTUARIES_COLL && l.access !== 'unlisted')
  return layers
    .filter((l) => l.access !== 'unlisted' && !(hasNew && l.slug === LEGACY_SANCTUARIES_COLL))
    .filter((l) => !only || only.has(canonicalColl(l.slug)))
    .map(collectionOf)
    .filter((c) => kinds.includes(c.kind))
}

/**
 * The manifest with the host's `fallback` row: the manifest as it is when it lists the fallback's collection (an old slug
 * read as its new one), else the fallback after its rows; the fallback alone when the manifest could not be read (null).
 */
export function withFallback(layers: readonly LayerLike[] | null, fallback: LayerLike | null): LayerLike[] | null {
  if (!fallback) return layers ? [...layers] : null
  if (!layers) return [fallback]
  const s = canonicalColl(fallback.slug)
  return layers.some((l) => canonicalColl(l.slug) === s) ? [...layers] : [...layers, fallback]
}

/**
 * What the host's `drawn` names (collection slugs or place ids, as an attribute with commas or as a list): a set that
 * holds each as given and in its canonical form (`places` is also `noaa_sanctuaries`, `NMS:FKNMS` also `ONMS:FKNMS`).
 */
export function drawnSet(items: Iterable<string> | string | null | undefined): Set<string> {
  const out = new Set<string>()
  for (const raw of typeof items === 'string' ? items.split(',') : items ?? []) {
    const s = raw.trim()
    if (s) out.add(s).add(canonicalColl(s)).add(canonicalPlaceId(s))
  }
  return out
}

/** the mark beside a drawn collection or place when the host names no `drawn-label` */
export const DRAWN_LABEL = 'drawn'

/** the collections under one heading of the chooser */
export interface PickerGroup {
  label: string
  collections: PickerCollection[]
}

const byLabel = (a: PickerCollection, b: PickerCollection) => a.label.localeCompare(b.label, 'en', { sensitivity: 'base' })

/**
 * The chooser by theme (the default): themes in `THEMES` order, empty ones left out, by title inside each. When no
 * collection has a known place type, one group with no heading, by title.
 */
export function themeGroups(collections: readonly PickerCollection[]): PickerGroup[] {
  if (!collections.some((c) => c.theme !== 'other')) return collections.length ? [{ label: '', collections: [...collections].sort(byLabel) }] : []
  return THEMES.map((t) => ({ label: THEME_LABEL[t], collections: collections.filter((c) => c.theme === t).sort(byLabel) }))
    .filter((g) => g.collections.length > 0)
}

/** the heading of the collections that name no authority */
export const NO_AUTHORITY_LABEL = 'Other'

/**
 * The heading of one authority's collections: the title of their `source_link` when more than half of them share it
 * ("Bureau of Ocean Energy Management (BOEM)", "Marine Regions (VLIZ)"), else the authority code as the manifest gives it.
 */
export function authorityLabel(authority: string, collections: readonly Pick<PickerCollection, 'sourceLink'>[]): string {
  const counts = new Map<string, number>()
  for (const c of collections) { const t = c.sourceLink?.title; if (t) counts.set(t, (counts.get(t) ?? 0) + 1) }
  let best: string | null = null, most = 0
  for (const [t, k] of counts) if (k > most) { best = t; most = k }
  return best && most * 2 > collections.length ? best : authority
}

/**
 * The chooser by authority (`group-by="authority"`): groups in the order of their headings, the collections without an
 * authority last under "Other", by title inside each. When no collection names an authority, the themes.
 */
export function authorityGroups(collections: readonly PickerCollection[]): PickerGroup[] {
  if (!collections.some((c) => c.authority)) return themeGroups(collections)
  const by = new Map<string, PickerCollection[]>()
  for (const c of collections) by.set(c.authority ?? '', [...(by.get(c.authority ?? '') ?? []), c])
  return [...by]
    .map(([a, cs]) => ({ a, label: a ? authorityLabel(a, cs) : NO_AUTHORITY_LABEL, collections: [...cs].sort(byLabel) }))
    .sort((x, y) => (!x.a !== !y.a ? (x.a ? -1 : 1) : x.label.localeCompare(y.label, 'en', { sensitivity: 'base' })))
    .map(({ label, collections }) => ({ label, collections }))
}

// ---- the chooser: its search, its keys, its words ----

/** lower case, accents folded: what every filter compares */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

const words = (q: string) => fold(q).split(/\s+/).filter(Boolean)

/**
 * The search over the chooser: every word of `q` must occur in the collection's title, slug, note or the heading of its
 * group (case and accents ignored). Groups left empty are dropped; the order is kept. An empty box keeps everything.
 */
export function filterChooser(groups: readonly PickerGroup[], q: string): PickerGroup[] {
  const w = words(q)
  if (!w.length) return groups.map((g) => ({ ...g, collections: [...g.collections] }))
  return groups
    .map((g) => ({ ...g, collections: g.collections.filter((c) => { const hay = [c.label, c.slug, c.note ?? '', g.label].map(fold).join(' '); return w.every((x) => hay.includes(x)) }) }))
    .filter((g) => g.collections.length > 0)
}

/** the slugs of the chooser in the order a person reads them: group by group, top to bottom */
export const chooserOrder = (groups: readonly PickerGroup[]): string[] => groups.flatMap((g) => g.collections.map((c) => c.slug))

/**
 * Where a key moves the focus along a list (the chooser's entries, the search's hits): ArrowDown / ArrowUp one entry
 * (stopping at the ends), Home and End the first and the last. null for any other key or an empty list; a `current`
 * the list no longer holds moves to the first.
 */
export function stepIn(order: readonly string[], current: string | null, key: string): string | null {
  if (!order.length) return null
  const i = current === null ? -1 : order.indexOf(current)
  switch (key) {
    case 'ArrowDown': return i < 0 ? order[0] : order[Math.min(order.length - 1, i + 1)]
    case 'ArrowUp': return i < 0 ? order[0] : order[Math.max(0, i - 1)]
    case 'Home': return order[0]
    case 'End': return order[order.length - 1]
    default: return null
  }
}

/** the line under a collection's title: "18 places · protected area", "1 place", "" when nothing is known */
export function entryWords(c: Pick<PickerCollection, 'n' | 'note'>): string {
  const parts: string[] = []
  if (c.n !== null) parts.push(`${n(c.n)} ${c.n === 1 ? 'place' : 'places'}`)
  if (c.note) parts.push(c.note)
  return parts.join(' · ')
}

/** what the chooser says of its search: "41 collections", "3 of 41 collections match", "No collection matches the search." */
export function matchWords(shown: number, total: number): string {
  if (shown === total) return `${n(total)} ${total === 1 ? 'collection' : 'collections'}`
  if (shown === 0) return 'No collection matches the search.'
  return `${n(shown)} of ${n(total)} collections match`
}

// ---- the places of one collection: the table ----

/** one place of a collection as the table lists it */
export interface PickRow {
  id: string
  name: string
  /** km², null when the index has none (a point or a line) */
  areaKm2: number | null
  /** [west, south, east, north]; east may exceed 180 for a place cut at the antimeridian */
  bbox: readonly [number, number, number, number] | null
}

/** the rows in the table's order: by name (accents and case ignored), a nameless place by its id, then by id */
export function sortPickRows<T extends PickRow>(rows: readonly T[]): T[] {
  const key = (r: PickRow) => fold(r.name || r.id)
  return [...rows].sort((a, b) => { const ka = key(a), kb = key(b); return ka < kb ? -1 : ka > kb ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0 })
}

/**
 * The places of one collection from the index rows (`loadIndex()`): its rows of one of `kinds` (a row without a geometry
 * type counts as an area), one per place_id, sorted. The legacy sanctuary collection's rows are read as the canonical
 * collection's (an index from before the change).
 */
export function pickRowsOf(rows: readonly IndexPlace[], slug: string, kinds: readonly PlaceKind[] = DEFAULT_KINDS): PickRow[] {
  const want = canonicalColl(slug)
  const seen = new Set<string>()
  const out: PickRow[] = []
  for (const h of rows) {
    if (canonicalColl(h.collection) !== want) continue
    if (h.geom_type !== null && !kinds.includes(kindOf(h.geom_type))) continue
    const id = canonicalPlaceId(h.place_id)
    if (seen.has(id)) continue
    seen.add(id)
    out.push({ id, name: h.name, areaKm2: h.area_km2, bbox: h.bbox && h.bbox.every(Number.isFinite) ? h.bbox : null })
  }
  return sortPickRows(out)
}

/**
 * The table's filter: every word of `q` must occur in the place's name or id (case and accents ignored); an empty box
 * keeps every row. With `only` (the "Chosen only" switch) a row must also be one of those ids. The order is kept.
 */
export function filterPickRows<T extends PickRow>(rows: readonly T[], q: string, only?: ReadonlySet<string> | null): T[] {
  const w = words(q)
  const kept = only ? rows.filter((r) => only.has(r.id)) : [...rows]
  if (!w.length) return kept
  return kept.filter((r) => { const hay = `${fold(r.name)} ${fold(r.id)}`; return w.every((x) => hay.includes(x)) })
}

/** rows on one page of the table: a collection of 13,000 places is never drawn whole */
export const PICK_PAGE_SIZE = 100

export interface PickPage<T> {
  rows: T[]
  /** the page shown, 0-based, clamped into the pages there are */
  page: number
  /** at least 1, so "page 1 of 1" holds for an empty list */
  pages: number
  /** 1-based positions of the first and last row shown; both 0 for an empty list */
  from: number
  to: number
  total: number
}

/** one page of `rows`; a page beyond the end (the filter just shortened the list) is the last one */
export function pageOf<T>(rows: readonly T[], page: number, size = PICK_PAGE_SIZE): PickPage<T> {
  const total = rows.length
  const pages = Math.max(1, Math.ceil(total / size))
  const p = Math.min(Math.max(0, Math.trunc(Number.isFinite(page) ? page : 0)), pages - 1)
  const start = p * size
  const shown = rows.slice(start, start + size)
  return { rows: shown, page: p, pages, from: shown.length ? start + 1 : 0, to: start + shown.length, total }
}

/** the page that holds the row `id`, or -1 when the list does not hold it */
export function pageHolding(rows: readonly Pick<PickRow, 'id'>[], id: string, size = PICK_PAGE_SIZE): number {
  const i = rows.findIndex((r) => r.id === id)
  return i < 0 ? -1 : Math.floor(i / size)
}

/** "1 to 100 of 13,061", "18 places", "1 place", "No places match" */
export function pageWords(p: Pick<PickPage<unknown>, 'from' | 'to' | 'total' | 'pages'>): string {
  if (p.total === 0) return 'No places match'
  if (p.pages === 1) return `${n(p.total)} ${p.total === 1 ? 'place' : 'places'}`
  return `${n(p.from)} to ${n(p.to)} of ${n(p.total)}`
}

/** the two bulk buttons: of every place when the filter keeps them all, else of the rows it shows */
export function bulkWords(shown: number, total: number): { all: string; none: string } {
  if (shown >= total) return { all: 'Choose all', none: 'Choose none' }
  return { all: `Choose the ${n(shown)} shown`, none: `Drop the ${n(shown)} shown` }
}

/** an area as the table says it: "11,773 km²", "4.2 km²", "< 0.1 km²" (never "0 km²" for a place that has one), "" without */
export function areaWords(km2: number | null): string {
  if (km2 === null || !Number.isFinite(km2) || km2 < 0) return ''
  if (km2 > 0 && km2 < 0.05) return '< 0.1 km²'
  const v = km2 >= 100 ? Math.round(km2) : Math.round(km2 * 10) / 10
  return `${v.toLocaleString('en-US')} km²`
}

/** `[[west, south], [east, north]]`; east may exceed 180 (an unwrapped frame, never an inverted box) */
export type PickBounds = readonly [readonly [number, number], readonly [number, number]]

/**
 * The box that frames `rows` on a map, or null when none has a bbox. Longitudes are taken in whichever of two frames gives
 * the narrower box: as they are, or with every place wholly west of Greenwich moved by +360 (so Hawaii at -160 sits
 * beside a monument indexed 177..199). A box 360 degrees wide or more is the whole world.
 */
export function unionBounds(rows: readonly Pick<PickRow, 'bbox'>[]): PickBounds | null {
  let s = Infinity, nn = -Infinity, w0 = Infinity, e0 = -Infinity, w1 = Infinity, e1 = -Infinity
  for (const r of rows) {
    const b = r.bbox
    if (!b || !b.every(Number.isFinite)) continue
    const [w, south, e, north] = b
    s = Math.min(s, south); nn = Math.max(nn, north)
    w0 = Math.min(w0, w); e0 = Math.max(e0, e)
    const shift = e < 0 ? 360 : 0
    w1 = Math.min(w1, w + shift); e1 = Math.max(e1, e + shift)
  }
  if (!Number.isFinite(s)) return null
  // the plain frame unless the other is really narrower (one place west of Greenwich is as wide in both, give or take a float's last bit)
  const [west, east] = e1 - w1 < e0 - w0 - 1e-9 ? [w1, e1] : [w0, e0]
  if (east - west >= 360) return [[-180, Math.max(s, -85)], [180, Math.min(nn, 85)]]
  return [[west, s], [east, nn]]
}

/** the least a framed place spans, in degrees: a point-sized place is framed with its surroundings */
export const MIN_ROW_SPAN = 0.2

/** the box of one row ("Show on the map"); null without a bbox. A place smaller than `minSpan` is framed by that span about its centre */
export function rowBounds(row: Pick<PickRow, 'bbox'>, minSpan = MIN_ROW_SPAN): PickBounds | null {
  const b = unionBounds([row])
  if (!b) return null
  let [[w, s], [e, nn]] = b
  if (e - w < minSpan) { const c = (w + e) / 2; w = c - minSpan / 2; e = c + minSpan / 2 }
  if (nn - s < minSpan) { const c = Math.min(Math.max((s + nn) / 2, -85 + minSpan / 2), 85 - minSpan / 2); s = c - minSpan / 2; nn = c + minSpan / 2 }
  return [[w, s], [e, nn]]
}

// ---- the selection ----

/** the most places a selection holds when the host names no `max`: 50, the Atlas's list since 0.13.0 (the 18 sanctuaries with room to spare) */
export const DEFAULT_MAX = 50

/** the `max` attribute: a whole number of at least 1, else the default */
export function parseMax(attr: string | null | undefined): number {
  const v = Number(attr)
  return Number.isInteger(v) && v >= 1 ? v : DEFAULT_MAX
}

/**
 * The `value` attribute as place ids: separated by commas (an id may hold a space, `BOEM:OCS-P 0562`), each trimmed, each
 * canonical (`NMS:FKNMS` is `ONMS:FKNMS`, `coll:places` is `coll:noaa_sanctuaries`), each once, in order.
 */
export function parseIds(attr: string | null | undefined): string[] {
  return [...new Set((attr ?? '').split(',').map((s) => s.trim()).filter(Boolean).map(canonicalEntry))]
}

// ---- whole collections: one entry for every place of a collection ----

/** a selection entry that is a whole collection: `coll:<slug>`, the rule form of `@oceanmetrics/catalog/report` */
export const WHOLE_PREFIX = 'coll:'

/** the entry of a whole collection (an old slug read as its new one) */
export const wholeEntry = (slug: string): string => WHOLE_PREFIX + canonicalColl(slug)

/** the slug of a whole-collection entry, null for a place id */
export function wholeSlug(entry: string): string | null {
  return entry.startsWith(WHOLE_PREFIX) ? canonicalColl(entry.slice(WHOLE_PREFIX.length).trim()) || null : null
}

/** an entry in its canonical form: a place id through the alias, a whole collection by its canonical slug */
export function canonicalEntry(entry: string): string {
  const s = wholeSlug(entry)
  return s ? WHOLE_PREFIX + s : canonicalPlaceId(entry)
}

/** one collection's part of a selection: the whole collection (`all`), and its places chosen one by one */
export interface CollectionChoice { all: boolean; ids: string[] }

/**
 * The selection by collection: a whole-collection entry is `all` under its slug; a place id is listed under the collection
 * `collectionOf` gives it ('' when it is not known). Collections in the order they first appear, ids in selection order.
 */
export function byCollection(entries: readonly string[], collectionOf: (id: string) => string | null): Record<string, CollectionChoice> {
  const out: Record<string, CollectionChoice> = {}
  const at = (k: string) => (out[k] ??= { all: false, ids: [] })
  for (const e of entries) {
    const s = wholeSlug(e)
    if (s) at(s).all = true
    else at(collectionOf(e) ?? '').ids.push(e)
  }
  return out
}

/**
 * Choose a whole collection (Choose all with `choose-all="collection"`): its places chosen one by one (`rowIds`) leave and
 * the collection's one entry goes at the end. When that does not fit under `cap`, nothing changes and every place of the
 * collection not yet chosen is counted in `notFit`.
 */
export function chooseWhole(entries: readonly string[], slug: string, rowIds: readonly string[], cap = Infinity): { next: string[]; notFit: number } {
  const e = wholeEntry(slug), rows = new Set(rowIds)
  if (entries.includes(e)) return { next: [...entries], notFit: 0 }
  const kept = entries.filter((x) => !rows.has(x))
  if (kept.length >= cap) return { next: [...entries], notFit: rowIds.filter((id) => !entries.includes(id)).length }
  return { next: [...kept, e], notFit: 0 }
}

/**
 * A whole collection set place by place again (a row of it unticked, or some of it dropped): its entry gives way to its
 * places (`rowIds`, in order) but those in `drop`. When they do not fit under `cap`, nothing changes and `notFit` counts
 * the places left over.
 */
export function expandWhole(entries: readonly string[], slug: string, rowIds: readonly string[], drop: ReadonlySet<string>, cap = Infinity): { next: string[]; notFit: number } {
  const e = wholeEntry(slug)
  const kept = entries.filter((x) => x !== e && !drop.has(x))
  const add = rowIds.filter((id) => !drop.has(id) && !kept.includes(id))
  const over = kept.length + add.length - cap
  return over > 0 ? { next: [...entries], notFit: over } : { next: [...kept, ...add], notFit: 0 }
}

/** what the footer says when a whole collection could not be set place by place */
export const splitWords = (max: number): string => `The whole collection stays chosen: its places one by one would pass the ${n(max)} the list holds.`

/** a whole collection's chip: "All 285 of Exclusive Economic Zones", "All of X" when its count is not known */
export const wholeWords = (label: string, count: number | null): string => (count === null ? `All of ${label}` : `All ${n(count)} of ${label}`)

/** the footer with whole collections: "1 whole collection and 2 places chosen"; without one, `chosenWords` */
export function selectionWords(places: number, collections: number): string {
  if (!collections) return chosenWords(places, null)
  const c = `${n(collections)} whole ${collections === 1 ? 'collection' : 'collections'}`
  return `${c}${places ? ` and ${n(places)} ${places === 1 ? 'place' : 'places'}` : ''} chosen`
}

/** place ids as the `value` attribute writes them */
export const idsAttr = (ids: readonly string[]): string => ids.join(',')

/** the selection with `id` flipped; the input is not changed */
export function toggleId(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected)
  if (!next.delete(id)) next.add(id)
  return next
}

/** may `id` be chosen? always when it already is (so it can be dropped), else when there is room under `cap` */
export const canChoose = (selected: ReadonlySet<string>, id: string, cap = Infinity): boolean => selected.has(id) || selected.size < cap

/**
 * The selection with every one of `ids` chosen (`on`) or dropped. With a `cap`, places are added in the order given until
 * the selection holds `cap`; the rest are counted in `notFit`.
 */
export function setMany(selected: ReadonlySet<string>, ids: Iterable<string>, on: boolean, cap = Infinity): { next: Set<string>; notFit: number } {
  const next = new Set(selected)
  let notFit = 0
  for (const id of ids) {
    if (!on) next.delete(id)
    else if (next.has(id)) continue
    else if (next.size < cap) next.add(id)
    else notFit++
  }
  return { next, notFit }
}

/** the footer: "3 of 18 places chosen", "No place chosen", "All 18 places chosen"; without a collection shown, the count alone */
export function chosenWords(chosen: number, total: number | null): string {
  if (total === null) return chosen === 0 ? 'No place chosen' : `${n(chosen)} ${chosen === 1 ? 'place' : 'places'} chosen`
  if (chosen === 0) return `No place chosen of ${n(total)}`
  if (chosen === total) return total === 1 ? 'The 1 place chosen' : `All ${n(total)} places chosen`
  return `${n(chosen)} of ${n(total)} places chosen`
}

/** what the footer says when the selection is full */
export const capWords = (max: number): string => `The list holds at most ${n(max)} ${max === 1 ? 'place' : 'places'}.`

/** what the footer says after Choose all left some out */
export const notFitWords = (notFit: number, max: number): string =>
  `${n(notFit)} did not fit: the list holds at most ${n(max)} ${max === 1 ? 'place' : 'places'}.`

// ---- the search: one hit per place ----

/** one search hit: a place, in the copy the picker offers, and the other collections that hold it */
export interface PlaceHit {
  id: string
  name: string
  /** the collection slug of the copy shown */
  collection: string
  placeType: string
  authority: string
  areaKm2: number | null
  bbox: readonly [number, number, number, number] | null
  /** the other copies of the place (the index's `group_id`), in rank order; the legacy sanctuary copy is left out */
  also: { id: string; collection: string }[]
}

/** what the picker passes to `search(q, { group: true, prefer })`: the sanctuary collection's copy first, then any copy it offers */
export const preferFor = (offered: readonly string[]): string[] => [SANCTUARIES_COLL, ...offered.filter((s) => s !== SANCTUARIES_COLL)]

/** a legacy sanctuary row read as its canonical row (`NMS:FKNMS` in `places` is `ONMS:FKNMS` in `noaa_sanctuaries`) */
const canonicalRow = <T extends { place_id: string; collection: string }>(r: T): T =>
  r.collection === LEGACY_SANCTUARIES_COLL ? { ...r, place_id: canonicalPlaceId(r.place_id), collection: SANCTUARIES_COLL } : r

/**
 * whether the picker offers a hit (the copy the client shows): its collection is offered (a legacy sanctuary row read as its
 * canonical one) and its kind of place is one of `kinds` (a row of no geometry type passes). `foldHits` keeps these, and the
 * picker passes it to the client's `searchWithTotal` as `keep`, so the total counts the places the picker would show.
 */
export function offersHit(h: Pick<IndexPlace, 'collection' | 'geom_type'>, offered: ReadonlySet<string>, kinds?: readonly PlaceKind[]): boolean {
  const k = kinds?.length ? kinds : DEFAULT_KINDS
  return offered.has(canonicalColl(h.collection)) && (h.geom_type === null || k.includes(kindOf(h.geom_type)))
}

/**
 * Index hits (grouped by the client: `search(q, { group: true, prefer: preferFor(offered) })`, so a place's offered copy
 * leads its group and the others are in `also`) -> one hit per place: a legacy sanctuary row is read as its canonical row,
 * so the same sanctuary is never offered twice nor under its old id; a hit whose copy is not offered, or not of one of
 * `kinds`, is left out; one hit per place id; at most `limit`.
 */
export function foldHits(rows: readonly IndexPlace[], opts: { limit: number; offered: ReadonlySet<string>; kinds?: readonly PlaceKind[] }): PlaceHit[] {
  const seen = new Set<string>()
  const out: PlaceHit[] = []
  for (const raw of rows) {
    if (!offersHit(raw, opts.offered, opts.kinds)) continue
    const h = canonicalRow(raw)
    if (seen.has(h.place_id)) continue
    seen.add(h.place_id)
    const also = new Map<string, { id: string; collection: string }>()
    for (const a of (raw.also ?? []).map(canonicalRow)) {
      if (a.collection === h.collection && a.place_id === h.place_id) continue // the legacy twin of the hit
      const key = `${a.collection}\u0000${a.place_id}`
      if (!also.has(key)) also.set(key, { id: a.place_id, collection: a.collection })
    }
    out.push({
      id: h.place_id, name: h.name, collection: h.collection, placeType: h.place_type, authority: h.authority,
      areaKm2: h.area_km2, bbox: h.bbox && h.bbox.every(Number.isFinite) ? h.bbox : null, also: [...also.values()],
    })
    if (out.length >= opts.limit) break
  }
  return out
}

/** how many index rows a search asks for: points, lines and the other copies of a place fold away */
export const overFetch = (limit: number): number => limit * 8 + 40

export interface HitWords {
  /** "protected area · 11,764 km² · NOAA National Marine Sanctuaries" */
  meta: string
  /** "Also in 6 other collections", null when the place is in one */
  also: string | null
  /** the titles of those collections, in the hit's order, once each */
  alsoTitles: string[]
}

/**
 * The words of one hit: its kind of place, its area, then the TITLE of its collection (never the slug; the slug with
 * spaces until the manifest is read), and how many other collections hold the same place, counted by collection.
 */
export function hitWords(hit: Pick<PlaceHit, 'placeType' | 'collection' | 'areaKm2' | 'also'>, titleOf: (slug: string) => string | undefined): HitWords {
  const title = (slug: string) => titleOf(slug) ?? slug.replace(/_/g, ' ')
  const area = hit.areaKm2 !== null ? `${hit.areaKm2.toLocaleString('en-US', { maximumFractionDigits: 0 })} km²` : ''
  const colls = [...new Set(hit.also.map((a) => a.collection))]
  const k = colls.length
  return {
    // the area before the collection's title, which is long and is cut first in a narrow list
    meta: [hit.placeType.replace(/_/g, ' '), area, title(hit.collection)].filter(Boolean).join(' · '),
    also: k ? `Also in ${k} other collection${k === 1 ? '' : 's'}` : null,
    alsoTitles: [...new Set(colls.map(title))],
  }
}

/**
 * how many places a search found in all, for "8 of 250 places": the client's `total` (a client without `searchWithTotal`
 * gives null) when the hits shown fill `limit`; when they do not, every hit is shown and the shown are the total.
 */
export const searchTotal = (shown: number, limit: number, total: number | null | undefined): number | null =>
  total == null ? null : shown < limit ? shown : Math.max(shown, total)

/**
 * what the search says: "4 places · 2 collections", "8 of 250 places · 1 collection" when `total` (searchTotal) is more
 * than the places shown, "No place or collection matches."
 */
export function foundWords(places: number, collections: number, total: number | null = null): string {
  if (!places && !collections) return 'No place or collection matches.'
  const all = total !== null && total > places ? total : places
  const p = `${all > places ? `${n(places)} of ${n(all)}` : n(places)} ${all === 1 ? 'place' : 'places'}`
  const c = `${n(collections)} ${collections === 1 ? 'collection' : 'collections'}`
  return places && collections ? `${p} · ${c}` : places ? p : c
}
