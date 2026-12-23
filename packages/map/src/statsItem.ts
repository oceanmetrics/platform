// the published statistics of a place (map 0.9.0, moved from the places site's `statsItem.ts` with its tests, rules
// unchanged): om-extract writes one STAC Item a unit (dataset, variable, place) under the gazetteer's statistics root,
// `items/<dataset>_<variable>_<place id, ':' as '-'>.json`, with the unit's daily parquet as its data asset. here: the Item's
// id, where to ask for it (the place's id, then each id it had before: the host hands them in, `@oceanmetrics/places/alias`
// `earlierPlaceIds`), the Item read, where its parquet is, and the place's name its title gives. no imports: the places
// page's time bar takes these alone, the colour scale's reader (scaleRead.ts) the rest.

/** the statistics Item id of a unit (om-extract `item_id()`): never a colon */
export const statsItemId = (dataset: string, variable: string, placeId: string): string => `${dataset}_${variable}_${placeId.replace(/:/g, '-')}`

/**
 * where the record of a unit may be, in the order to ask: the Item of each of `ids` (the place's own id first, then each
 * earlier one). the carry rule of the indicators adapter, decided by what the store holds: a unit computed under the place's
 * id has its own Item; one still pending under it has none, and the Item of its earlier id is read
 */
export const statsItemUrls = (root: string, dataset: string, variable: string, ids: readonly string[]): { url: string; placeId: string }[] =>
  ids.map((p) => ({ url: `${root}items/${statsItemId(dataset, variable, p)}.json`, placeId: p }))

/** a statistics Item: the parts read here */
export interface StatsItem {
  properties?: Record<string, unknown>
  assets?: { data?: { href?: string; 'file:size'?: number } }
}

/**
 * an Item's parquet: its data asset where that stays inside the statistics root, else the documented path
 * `<dataset>/<variable>/<place id>.parquet` of the Item's own names (as the adapter's `data_location()`)
 */
export function statsRecordUrl(root: string, itemUrl: string, item: StatsItem): string {
  const p = item.properties ?? {}
  const href = item.assets?.data?.href
  if (href) { try { const u = new URL(href, itemUrl).href; if (u.startsWith(root)) return u } catch { /* the documented path */ } }
  return `${root}${p['erddap-places:dataset_id']}/${p['erddap-places:variable']}/${p['erddap-places:place_id']}.parquet`
}

/** an Item found, where, and under which of the ids asked */
export interface FoundStatsItem { item: StatsItem; url: string; placeId: string }

/**
 * the statistics Item of a unit: the first of `ids` that has one; null when the store holds none (404; a bucket host answers
 * 403). any other failure is thrown: an Item that is there and cannot be read is never taken for one that is not
 */
export async function findStatsItem(root: string, dataset: string, variable: string, ids: readonly string[], fetchFn: typeof fetch = fetch): Promise<FoundStatsItem | null> {
  for (const c of statsItemUrls(root, dataset, variable, ids)) {
    const r = await fetchFn(c.url)
    if (r.status === 404 || r.status === 403) continue
    if (!r.ok) throw new Error(`the statistics item did not answer (HTTP ${r.status})`)
    return { item: (await r.json()) as StatsItem, url: c.url, placeId: c.placeId }
  }
  return null
}

/**
 * the place's name as its statistics Item states it: om-extract titles an Item "<place name> — <variable> (<dataset>)", so
 * the name is the title without that ending; null for any other title
 */
export function itemPlaceName(title: unknown, dataset: string, variable: string): string | null {
  const end = ` \u2014 ${variable} (${dataset})`
  return typeof title === 'string' && title.endsWith(end) && title.length > end.length ? title.slice(0, -end.length).trim() || null : null
}
