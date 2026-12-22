// what each gesture of a places layer's style control does to the layer's style (0.8.0; moved from the Atlas's
// `src/places/overlayStyleEdit.ts`, Atlas 0.11.0, with its tests). Plain functions: an app's control only wires them.
// Each returns the new style, or `null` for the default (the link then says nothing of the layer).
import { matchScore, searchQuery } from './search.js'
import { MAX_PLACE_COLORS, cleanStyle, type FillStep, type PlaceStyle, type StyleRamp, type WidthStep } from './styleLink.js'
import { PLACE_PALETTE, byName } from './styleRules.js'

/** `#rrggbb` lowercase for a `#rgb`/`#rrggbb` colour (what `<input type="color">` gives), else `null`. */
export function normalizeHex(v: string | null | undefined): string | null {
  const m = /^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.exec((v ?? '').trim())
  if (!m) return null
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
  return `#${h.toLowerCase()}`
}

/** the ramp "From a ramp" starts on: distinct colours, the one that tells neighbouring places apart. */
export const FIRST_RAMP: StyleRamp = 'okabe'

/** one colour for every place (`null`: back to the layer's default colour); a ramp is dropped. */
export function withColor(style: PlaceStyle | undefined, color: string | null): PlaceStyle | null {
  const rest: PlaceStyle = { ...(style ?? {}), ramp: undefined, color: undefined }
  const c = normalizeHex(color)
  return cleanStyle(c ? { ...rest, color: c } : rest)
}

/** each place from `ramp`; its one colour is dropped. */
export function withRamp(style: PlaceStyle | undefined, ramp: StyleRamp): PlaceStyle | null {
  return cleanStyle({ ...(style ?? {}), color: undefined, ramp })
}

/** the mode radio: "one" keeps nothing of the ramp (the default colour), "ramp" starts on `FIRST_RAMP` unless the style
 * has a ramp already. */
export function withMode(style: PlaceStyle | undefined, mode: 'one' | 'ramp'): PlaceStyle | null {
  if (mode === 'one') return style?.ramp ? withColor(style, null) : cleanStyle(style)
  return withRamp(style, style?.ramp ?? FIRST_RAMP)
}

export function withWidth(style: PlaceStyle | undefined, width: WidthStep): PlaceStyle | null {
  return cleanStyle({ ...(style ?? {}), width })
}

export function withFill(style: PlaceStyle | undefined, fill: FillStep): PlaceStyle | null {
  return cleanStyle({ ...(style ?? {}), fill })
}

/**
 * one place in its own colour (`null`: back to the layer's colours). A new place past `MAX_PLACE_COLORS` is refused: the
 * style comes back unchanged with `refused` saying why; a place that has a colour may always change it.
 */
export function withPlaceColor(style: PlaceStyle | undefined, id: string, color: string | null, max = MAX_PLACE_COLORS): { style: PlaceStyle | null; refused: string | null } {
  const places: Record<string, string> = { ...(style?.places ?? {}) }
  const c = normalizeHex(color)
  if (!c) delete places[id]
  else if (!Object.hasOwn(places, id) && Object.keys(places).length >= max)
    return { style: cleanStyle(style), refused: `At most ${max} places can have their own colour. Remove one to colour another.` }
  else places[id] = c
  return { style: cleanStyle({ ...(style ?? {}), places }), refused: null }
}

/** the colour a newly coloured place starts in: the palette's next colour after those the style's places use. */
export function nextPlaceColor(style: PlaceStyle | undefined): string {
  const used = new Set(Object.values(style?.places ?? {}))
  return PLACE_PALETTE.find((c) => !used.has(c)) ?? PLACE_PALETTE[used.size % PLACE_PALETTE.length]
}

/** how many matches the place search lists. */
export const PLACE_MATCHES = 6

// the rows as the search reads them, made once per list (the search keeps each row's normalised text against the object)
const asIndex = new WeakMap<object, { id: string; name: string; row: { name: string; place_id: string; keywords: null } }[]>()

/**
 * the place search of "Colour a place": the layer's places that match `q` by the one place search of every app
 * (`matchScore`, `@oceanmetrics/places/search`: exact, prefix, word starts, substring, one typo), the best match first and
 * equal matches A to Z, less those that already have their own colour, at most `PLACE_MATCHES`; nothing for an empty box.
 */
export function placeMatches(rows: readonly { id: string; name: string }[], q: string, style: PlaceStyle | undefined, max = PLACE_MATCHES): { id: string; name: string }[] {
  const sq = searchQuery(q)
  if (!sq.words.length) return []
  let index = asIndex.get(rows)
  if (!index) asIndex.set(rows, (index = byName(rows).map((r) => ({ id: r.id, name: r.name, row: { name: r.name, place_id: r.id, keywords: null } }))))
  const own = style?.places ?? {}
  const scored: [number, number, { id: string; name: string }][] = []
  index.forEach((r, i) => {
    if (Object.hasOwn(own, r.id)) return
    const s = matchScore(r.row, sq)
    if (s !== null) scored.push([s, i, { id: r.id, name: r.name }])
  })
  return scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, max).map((s) => s[2])
}
