// how each drawn places layer is coloured, as a link carries it (0.8.0; moved from the Atlas's `?ovs=`,
// `src/lib/gazetteer/overlayStyleUrl.ts`, Atlas 0.11.0, with its tests): the style type and the grammar of its value. The
// key that holds the value is the app's (the Atlas's `ovs=`); a layer without an entry draws in its default style, so a
// link from before a style draws as it did. No imports.
//
//   value = [ "v1;" ] entry *( ";" entry )        entries written sorted by slug, so a link is stable
//   entry = slug ":" token *( "," token )
//   token = "c" HEX6                              one colour for every place (`c56b4e9`)
//         | "r" RAMP                              each place from a ramp or palette (`rviridis`, `rokabe`)
//         | "w2" | "w3"                           outline medium | thick (thin, the default, is not written)
//         | "f0" | "f2"                           fill none | medium (faint, the default, is not written)
//         | "p" HEX6 ID                           one place in its own colour (`pd55e00ONMS:CINMS`)
//
// e.g. `fx_other:c56b4e9,w3;fx_picker:rviridis,pd55e00FXP:GULF`. An id is escaped (`%`, `,`, `;` as `%25`, `%2C`, `%3B`);
// it needs no separator because the colour before it is always six digits. A value that starts with a version other than
// `v1` is ignored whole (a newer grammar is never half read); an unknown or malformed token, entry or slug is dropped,
// never thrown on; places past `MAX_PLACE_COLORS` are dropped.

/** the ramps and palettes a layer's places can take their colours from: `okabe` is the categorical palette
 * (`PLACE_PALETTE`), the others are `@oceanmetrics/map`'s ramps of those ids. */
export const STYLE_RAMPS = ['okabe', 'viridis', 'cividis', 'magma', 'spectral_r'] as const
export type StyleRamp = (typeof STYLE_RAMPS)[number]

/** the most places of one layer a link gives their own colour: each costs about 25 characters of link and an entry in
 * the map's paint, and a person colouring more than this wants a ramp. */
export const MAX_PLACE_COLORS = 20
/** the most layers a value styles (the Atlas's most boundary collections). */
export const MAX_STYLED_LAYERS = 40
/** a layer slug the grammar reads (the gazetteer's slugs). */
export const STYLE_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/
export const STYLE_VERSION = 'v1'
const HEX6_RE = /^[0-9a-fA-F]{6}$/
const MAX_ID_LENGTH = 200

/** the outline width steps: 1 thin (the layer's own width, the default), 2 medium, 3 thick. */
export type WidthStep = 1 | 2 | 3
/** the fill steps (polygons): 0 none, 1 faint (the default), 2 medium. */
export type FillStep = 0 | 1 | 2

/** one layer's style; every field absent is the default (and is never written). */
export interface PlaceStyle {
  /** `#rrggbb`: one colour for every place; absent = the layer's default colour. */
  color?: string
  /** each place takes its colour from this ramp or palette; wins over `color`. */
  ramp?: StyleRamp
  width?: WidthStep
  fill?: FillStep
  /** place id -> `#rrggbb`: places in their own colour, on top of `color` or `ramp`. */
  places?: Readonly<Record<string, string>>
}
/** layer slug -> its style; a layer without an entry draws in its default style. */
export type PlaceStyles = Readonly<Record<string, PlaceStyle>>

/** an id as the value writes it: `%`, `,` and `;` escaped, so a list always splits where it was joined. */
export const escapeId = (id: string): string => id.replace(/%/g, '%25').replace(/,/g, '%2C').replace(/;/g, '%3B')
export const unescapeId = (id: string): string =>
  id.replace(/%(25|2C|3B)/gi, (_, h: string) => (h === '25' ? '%' : h.toUpperCase() === '2C' ? ',' : ';'))

const isRamp = (v: string): v is StyleRamp => (STYLE_RAMPS as readonly string[]).includes(v)

function parseEntry(tokens: string): PlaceStyle | null {
  const style: { -readonly [K in keyof PlaceStyle]: PlaceStyle[K] } = {}
  const places: Record<string, string> = {}
  for (const raw of tokens.split(',')) {
    const t = raw.trim()
    const kind = t.charAt(0)
    const body = t.slice(1)
    if (kind === 'c' && HEX6_RE.test(body)) style.color ??= `#${body.toLowerCase()}`
    else if (kind === 'r' && isRamp(body)) style.ramp ??= body
    else if (kind === 'w' && (body === '2' || body === '3')) style.width ??= +body as WidthStep
    else if (kind === 'f' && (body === '0' || body === '2')) style.fill ??= +body as FillStep
    else if (kind === 'p' && HEX6_RE.test(body.slice(0, 6))) {
      const id = unescapeId(body.slice(6))
      if (!id || id.length > MAX_ID_LENGTH || Object.hasOwn(places, id)) continue
      if (Object.keys(places).length < MAX_PLACE_COLORS) places[id] = `#${body.slice(0, 6).toLowerCase()}`
    }
  }
  if (style.ramp) delete style.color
  if (Object.keys(places).length > 0) style.places = places
  return Object.keys(style).length > 0 ? style : null
}

/** a style's tokens as they are (the places sorted by id); `parseEntry` is what checks them. */
function tokensOf(s: PlaceStyle): string {
  const tokens: string[] = []
  if (s.ramp) tokens.push(`r${s.ramp}`)
  if (s.color) tokens.push(`c${s.color.slice(1)}`)
  if (s.width !== undefined) tokens.push(`w${s.width}`)
  if (s.fill !== undefined) tokens.push(`f${s.fill}`)
  for (const [id, c] of Object.entries(s.places ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) tokens.push(`p${c.slice(1)}${escapeId(id)}`)
  return tokens.join(',')
}

/**
 * the style with what a link cannot hold or need not say dropped (a default step, a bad colour, a colour beside a ramp,
 * places past the cap); `null` when nothing is left. It is the style as `parseStyles` would read it back.
 */
export function cleanStyle(style: PlaceStyle | null | undefined): PlaceStyle | null {
  return style ? parseEntry(tokensOf(style)) : null
}

/** a value -> styles by layer; absent (`null`), another version or nothing valid -> `undefined`. */
export function parseStyles(v: string | null): PlaceStyles | undefined {
  if (v === null) return undefined
  const parts = v.split(';')
  if (/^v\d+$/.test(parts[0].trim())) {
    if (parts[0].trim() !== STYLE_VERSION) return undefined
    parts.shift()
  }
  const out: Record<string, PlaceStyle> = {}
  for (const part of parts) {
    const i = part.indexOf(':')
    if (i <= 0) continue
    const slug = part.slice(0, i).trim()
    if (!STYLE_SLUG_RE.test(slug) || Object.hasOwn(out, slug)) continue
    if (Object.keys(out).length >= MAX_STYLED_LAYERS) break
    const style = parseEntry(part.slice(i + 1))
    if (style) out[slug] = style
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** the value to write, `null` when no layer has a style of its own. */
export function formatStyles(styles: PlaceStyles | undefined): string | null {
  const entries = Object.entries(styles ?? {})
    .filter(([slug]) => STYLE_SLUG_RE.test(slug))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([slug, s]) => {
      const clean = cleanStyle(s)
      return clean ? `${slug}:${tokensOf(clean)}` : ''
    })
    .filter(Boolean)
    .slice(0, MAX_STYLED_LAYERS)
  return entries.length > 0 ? entries.join(';') : null
}

/** the styles with `slug`'s replaced (`null`: back to its default style); `undefined` when none is left. */
export function withStyle(styles: PlaceStyles | undefined, slug: string, style: PlaceStyle | null): PlaceStyles | undefined {
  const next: Record<string, PlaceStyle> = { ...(styles ?? {}) }
  const clean = cleanStyle(style)
  if (clean) next[slug] = clean
  else delete next[slug]
  return Object.keys(next).length > 0 ? next : undefined
}
