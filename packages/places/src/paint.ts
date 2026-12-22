// each place of a layer in a colour of its own (0.8.0): one MapLibre `match` on the feature's `place_id`. `layerSpec` paints
// addLayer's `placeColours` with it, and `@oceanmetrics/places/style` hands it to an app that composes its own style (the
// Atlas folds its layers into one style and never calls addLayer). plain functions, no imports at run time.
import type { DerivedPiece } from './types.js'

/** the tile property a place's colour is matched on: every gazetteer collection's own column. */
export const PLACE_ID_PROPERTY = 'place_id'

/** place id -> colour (`#rrggbb`), as a plain object or a Map. */
export type PlaceColours = Readonly<Record<string, string>> | ReadonlyMap<string, string>

/** the entries of `colours` in their order, empty for none. */
export function colourEntries(colours: PlaceColours | null | undefined): [string, string][] {
  if (!colours) return []
  return colours instanceof Map ? [...(colours as ReadonlyMap<string, string>)] : Object.entries(colours)
}

/**
 * the colour paint of a part: `fallback` as it is when no place has a colour of its own, else
 * `['match', ['get', 'place_id'], id, colour, ..., fallback]`. One entry per id, as `match` requires: an id named twice
 * keeps the colour it was given last (a place's own colour set over its ramp colour wins).
 */
export function placeColourPaint(colours: PlaceColours | null | undefined, fallback: unknown): unknown {
  const merged = new Map(colourEntries(colours))
  if (merged.size === 0) return fallback
  const pairs: string[] = []
  for (const [id, c] of merged) pairs.push(id, c)
  return ['match', ['get', PLACE_ID_PROPERTY], ...pairs, fallback]
}

/**
 * a derived layer's place colours keyed by the feature that draws each place (`FAOHS:21` -> `FAO:21`, its `source_id`):
 * the tiles are the `via` layer's and carry its ids. A feature that draws several places takes the colour of the first
 * of them by place id (the order of `derivedDisplay`'s pieces); a colour of an id that is not a piece is dropped.
 */
export function derivedColours(colours: PlaceColours | null | undefined, pieces: readonly Pick<DerivedPiece, 'place_id' | 'source_id'>[]): Map<string, string> {
  const own = new Map(colourEntries(colours))
  const out = new Map<string, string>()
  for (const p of pieces) {
    const c = own.get(p.place_id)
    if (c !== undefined && !out.has(p.source_id)) out.set(p.source_id, c)
  }
  return out
}
