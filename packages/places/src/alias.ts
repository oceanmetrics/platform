// the gazetteer's one sanctuary collection, and the names it replaced. the 18 places of NOAA's Office of National Marine
// Sanctuaries (ONMS) are the collection `noaa_sanctuaries`, ids `ONMS:<CODE>` (ONMS:FKNMS). before it they were the legacy
// collection `places`, ids `NMS:<CODE>`: the same 18 codes, so an old id differs from its new one by the prefix alone and
// an old slug by its name alone. links, embeds, report specs and alert subscriptions written before the change still say
// `NMS:FKNMS` and `places`; these functions read them as the places they always meant. this is the one implementation:
// @oceanmetrics/catalog/report builds its rule alias (`canonicalRule`) on it and re-exports it.
// pure, no imports: `@oceanmetrics/places/alias` loads without the client (no parquet reader).

/** the one sanctuary collection of the gazetteer (NOAA Office of National Marine Sanctuaries) */
export const SANCTUARIES_COLL = 'noaa_sanctuaries'
/** the prefix of its place ids: `ONMS:<CODE>` */
export const SANCTUARIES_PREFIX = 'ONMS:'
/** the legacy collection it replaced: the same 18 places */
export const LEGACY_SANCTUARIES_COLL = 'places'
/** the prefix of the legacy ids: `NMS:<CODE>`, the same codes */
export const LEGACY_SANCTUARIES_PREFIX = 'NMS:'

/**
 * a place id as the gazetteer writes it now: `NMS:<CODE>` becomes `ONMS:<CODE>` (the prefix alone is rewritten, whatever
 * follows it); every other id is returned unchanged (`ONMS:FKNMS`, `MRGID:8371`, the long
 * `ONMS:florida-keys-national-marine-sanctuary` of the collection's first version). case sensitive, as ids are.
 */
export function canonicalPlaceId(id: string): string {
  return id.startsWith(LEGACY_SANCTUARIES_PREFIX) ? SANCTUARIES_PREFIX + id.slice(LEGACY_SANCTUARIES_PREFIX.length) : id
}

/** a collection slug as the gazetteer writes it now: `places` becomes `noaa_sanctuaries`; every other slug is unchanged */
export function canonicalColl(slug: string): string {
  return slug === LEGACY_SANCTUARIES_COLL ? SANCTUARIES_COLL : slug
}

/** whether two place ids name one place: equal once both are canonical (`NMS:FKNMS` and `ONMS:FKNMS`) */
export const samePlaceId = (a: string, b: string): boolean => canonicalPlaceId(a) === canonicalPlaceId(b)

/** whether two collection slugs name one collection: equal once both are canonical (`places` and `noaa_sanctuaries`) */
export const sameColl = (a: string, b: string): boolean => canonicalColl(a) === canonicalColl(b)

/**
 * the ids a place had before the gazetteer renamed it, latest first (places 0.9.0, moved from the places site): `ONMS:FKNMS`
 * was `NMS:FKNMS`; every other id had none. the inverse of `canonicalPlaceId`, for what was published under an old id (the
 * place statistics: `@oceanmetrics/map/scale/read` asks for the place's own id, then each of these)
 */
export function earlierPlaceIds(id: string): string[] {
  return id.startsWith(SANCTUARIES_PREFIX) ? [LEGACY_SANCTUARIES_PREFIX + id.slice(SANCTUARIES_PREFIX.length)] : []
}
