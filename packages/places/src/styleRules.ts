// the rules behind a places layer's style (0.8.0; moved from the Atlas's `src/places/overlayStyle.ts`,
// `overlayLook.ts`, `overlayStyleRuntime.ts` and `src/lib/raster/categorical.ts`, Atlas 0.11.0, with their tests): the
// categorical palette, the default colour of a layer by its draw position, the style with its defaults filled in, each
// place's colour along a ramp, and what the map paints. No map, no DOM, no network.
//
// Three ways to colour a layer (`styleLink.ts` holds the style and its link grammar):
//   1. one colour for every place: by default the first layer drawn keeps its published colours and each one after it
//      takes the next colour of the categorical palette, so two layers differ without anyone doing anything;
//   2. from a ramp or palette: each place its own colour, by its position among ALL the layer's places in A to Z order of
//      their names, so a place keeps its colour whatever else is drawn; the tiles carry only strings (`place_id`, `name`),
//      so the paint is one `match` entry per place and a layer over `RAMP_MAX_PLACES` is refused with a reason;
//   3. places in their own colour, on top of 1 or 2 (at most `MAX_PLACE_COLORS` a layer).
// Plus the outline (thin, medium, thick) and the fill (none, faint, medium).
//
// The ramps are `@oceanmetrics/map`'s (an optional peer of this package, needed by this entry alone), so a layer's viridis
// is the legend's viridis.
import { interpolateColors, rampHex } from '@oceanmetrics/map'
import { isRaster } from './map.js'
import { colourEntries, placeColourPaint } from './paint.js'
import { norm } from './search.js'
import type { AddLayerOptions, Layer } from './types.js'
import type { FillStep, PlaceStyle, PlaceStyles, StyleRamp, WidthStep } from './styleLink.js'

// ---- the categorical palette ----

/**
 * the places' categorical palette, `#rrggbb` lowercase: Okabe and Ito's colour-blind-safe set (Color Universal Design,
 * 2008) without its black, which vanishes on a navy basemap; ordered so the first colours stand apart from the
 * gazetteer's own orange (what the first layer keeps drawing in). Distinct colours in no order of value, never
 * interpolated. A layer drawn beside another takes its next colour, and "Distinct colours" (`okabe`) deals it in turn.
 */
export const PLACE_PALETTE: readonly string[] = ['#56b4e9', '#009e73', '#cc79a7', '#f0e442', '#d55e00', '#0072b2', '#e69f00']
/** the names of `PLACE_PALETTE`'s colours, in its order: what a swatch is called, never its colour alone. */
export const PLACE_PALETTE_NAMES: readonly string[] = ['sky blue', 'bluish green', 'reddish purple', 'yellow', 'vermillion', 'blue', 'orange']

/**
 * the default colour of the layer drawn at `index` (its position among the layers drawn, the link's order): `null` for
 * the first (it keeps its published colours), then the palette's colours in turn.
 */
export function defaultColorAt(index: number): string | null {
  if (index <= 0) return null
  return PLACE_PALETTE[(index - 1) % PLACE_PALETTE.length]
}

// ---- the steps ----

/** the most places a layer may have for "From a ramp": the map's paint holds one entry per place (about 25 bytes each, in
 * the fill and in the outline), restyled on every change; 1,000 keeps that under 50 KB. Eight of the gazetteer's 51
 * layers are larger (2026-12-22: up to 13,061 places). */
export const RAMP_MAX_PLACES = 1000
/** outline widths of the medium and thick steps in px (thin is the layer's own width). */
export const OUTLINE_WIDTHS: Readonly<Record<2 | 3, number>> = { 2: 2.5, 3: 4 }
/** the fill opacity of each fill step: faint, the default, is a whisper (the outline carries the shape). */
export const FILL_OPACITIES: Readonly<Record<FillStep, number>> = { 0: 0, 1: 0.12, 2: 0.35 }

// ---- a layer's published look ----

/** a layer's own colours and outline width, what its default style draws in. */
export interface PlaceLook {
  fillColor: string
  lineColor: string
  lineWidth: number
}
/** the colour of a layer that publishes none. */
export const GAZETTEER_COLOR = '#3388ff'

const paintColor = (l: Pick<Layer, 'paint'>, kind: 'fill' | 'line' | 'circle', key: string): string | null => {
  const v = (l.paint?.[kind] as Record<string, unknown> | undefined)?.[key]
  return typeof v === 'string' && v ? v : null
}

/** the published look of a layers.json row: the outline from the line (else the circle, else the fill), the fill from the
 * fill (else the circle, else the outline), the width a number (an expression or none reads as 1). */
export function lookOf(layer: Pick<Layer, 'paint'>): PlaceLook {
  const lineColor = paintColor(layer, 'line', 'line-color') ?? paintColor(layer, 'circle', 'circle-color') ?? paintColor(layer, 'fill', 'fill-color') ?? GAZETTEER_COLOR
  const fillColor = paintColor(layer, 'fill', 'fill-color') ?? paintColor(layer, 'circle', 'circle-color') ?? lineColor
  const width = Number((layer.paint?.line as Record<string, unknown> | undefined)?.['line-width'])
  return { fillColor, lineColor, lineWidth: Number.isFinite(width) && width > 0 ? width : 1 }
}

/** whether a layer's places can take a style: not a raster layer, drawn from its publisher's tiles (no features here). */
export const canStyle = (layer: Pick<Layer, 'kind'>): boolean => !isRaster(layer)

// ---- the resolved style ----

/** one layer's style with every default filled in: what the map paints and the control shows. */
export interface ResolvedStyle {
  mode: 'one' | 'ramp'
  ramp: StyleRamp | null
  /** the one colour of every place (the style's, else the default of its draw position); `null`: the published colours. */
  color: string | null
  /** the uniform colours (`color`, else the published ones): a ramp's places are drawn in them until the place list is
   * read, and so is a place the list does not hold. */
  fill: string
  line: string
  widthStep: WidthStep
  /** px: the layer's own width for thin. */
  width: number
  fillStep: FillStep
  fillOpacity: number
  /** place id -> colour: the places in their own colour. */
  places: Readonly<Record<string, string>>
  /** true when the link says nothing of this layer's style. */
  isDefault: boolean
}

/** a layer's style at draw position `index`, from the link's `style` (absent: the default). */
export function resolveStyle(look: PlaceLook, index: number, style: PlaceStyle | undefined): ResolvedStyle {
  const s = style ?? {}
  const own = s.color ?? defaultColorAt(index)
  const widthStep: WidthStep = s.width ?? 1
  const fillStep: FillStep = s.fill ?? 1
  return {
    mode: s.ramp ? 'ramp' : 'one',
    ramp: s.ramp ?? null,
    color: own,
    fill: own ?? look.fillColor,
    line: own ?? look.lineColor,
    widthStep,
    width: widthStep === 1 ? look.lineWidth : OUTLINE_WIDTHS[widthStep],
    fillStep,
    fillOpacity: FILL_OPACITIES[fillStep],
    places: s.places ?? {},
    isDefault: style === undefined,
  }
}

/** a drawn layer's style with its defaults filled in (its colour by its draw position), `null` when it is not drawn. */
export function styleOf(drawn: readonly ({ slug: string } & PlaceLook)[], styles: PlaceStyles | undefined, slug: string): ResolvedStyle | null {
  const index = drawn.findIndex((l) => l.slug === slug)
  if (index < 0) return null
  return resolveStyle(drawn[index], index, styles && Object.hasOwn(styles, slug) ? styles[slug] : undefined)
}

// ---- ramps ----

/** the colours of a ramp, low to high: the palette as it is, a data ramp as `@oceanmetrics/map`'s 11 stops. */
export function rampStops(ramp: StyleRamp): readonly string[] {
  return ramp === 'okabe' ? PLACE_PALETTE : rampHex(ramp)
}

/** the colour of a ramp's one place: a data ramp's middle, the palette's first colour. */
export function rampMiddle(ramp: StyleRamp): string {
  return ramp === 'okabe' ? PLACE_PALETTE[0] : interpolateColors(3, ramp)[1]
}

/** the places in A to Z order of their names (case and accents ignored; a place with no name by its id), then by id. */
export function byName<T extends { id: string; name: string }>(rows: readonly T[]): T[] {
  const key = (r: T) => norm(r.name || r.id)
  return [...rows].sort((a, b) => {
    const ka = key(a), kb = key(b)
    return ka < kb ? -1 : ka > kb ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

/**
 * each place's colour along `ramp`: the places in A to Z order of their names (`byName`), the first at the ramp's low end
 * and the last at its high end (one place: the middle); the categorical palette dealt in turn. The position is among
 * every place of the layer, never the ones drawn, so a place keeps its colour whatever is chosen. An id listed twice is
 * coloured once, by its first row. `null` for a layer over `RAMP_MAX_PLACES` (it is drawn in its one colour).
 */
export function rampPlaceColors(ramp: StyleRamp, rows: readonly { id: string; name: string }[]): Map<string, string> | null {
  const once = new Map<string, { id: string; name: string }>()
  for (const r of rows) if (!once.has(r.id)) once.set(r.id, r)
  const sorted = byName([...once.values()])
  if (sorted.length > RAMP_MAX_PLACES) return null
  const n = sorted.length
  const colours = ramp === 'okabe' ? sorted.map((_, i) => PLACE_PALETTE[i % PLACE_PALETTE.length]) : n === 1 ? [rampMiddle(ramp)] : interpolateColors(n, ramp)
  return new Map(sorted.map((r, i) => [r.id, colours[i]]))
}

/** the ramp colours an app made for a layer, and the ramp they were made for. */
export type RampColors = Readonly<Record<string, { ramp: string; colors: ReadonlyMap<string, string> }>>

/** the drawn layers whose ramp colours are still to make: a ramp, no colours made for it, not too large. */
export function rampTargets(drawn: readonly { slug: string; n: number | null }[], styles: PlaceStyles | undefined, made: RampColors): { slug: string; ramp: StyleRamp }[] {
  const out: { slug: string; ramp: StyleRamp }[] = []
  for (const l of drawn) {
    const ramp = styles && Object.hasOwn(styles, l.slug) ? styles[l.slug].ramp : undefined
    if (!ramp || (Object.hasOwn(made, l.slug) && made[l.slug].ramp === ramp)) continue
    if (l.n !== null && l.n > RAMP_MAX_PLACES) continue
    out.push({ slug: l.slug, ramp })
  }
  return out
}

/** `made`'s colours for `slug` when they were made for the style's own ramp, else `null` (made for another, or none). */
export function rampColorsFor(r: Pick<ResolvedStyle, 'mode' | 'ramp'>, made: RampColors, slug: string): ReadonlyMap<string, string> | null {
  if (r.mode !== 'ramp' || !Object.hasOwn(made, slug)) return null
  return made[slug].ramp === r.ramp ? made[slug].colors : null
}

// ---- the paint ----

/** each place's own colour: the ramp's (in ramp mode, once made), then the places' own colours over them. */
export function placeColors(r: Pick<ResolvedStyle, 'mode' | 'places'>, rampColors: ReadonlyMap<string, string> | null): Map<string, string> {
  const merged = new Map(r.mode === 'ramp' && rampColors ? rampColors : [])
  for (const [id, c] of colourEntries(r.places)) merged.set(id, c)
  return merged
}

/** the fill and outline colour paint of a resolved style, for an app that composes its own MapLibre style: a colour, or
 * one `match` on `place_id` with the uniform colour as its fallback (`placeColourPaint`). */
export function stylePaint(r: ResolvedStyle, rampColors: ReadonlyMap<string, string> | null): { fill: unknown; line: unknown } {
  const each = placeColors(r, rampColors)
  return { fill: placeColourPaint(each, r.fill), line: placeColourPaint(each, r.line) }
}

/**
 * the `addLayer` options that draw a resolved style (`rampColors` once the place list is read): the one colour (none for
 * the published colours), the outline width (none for thin: the layer's own, which may change with the zoom), the fill's
 * opacity and the places' own colours. For a point layer the width is its circle's ring.
 */
export function layerOptions(r: ResolvedStyle, rampColors: ReadonlyMap<string, string> | null): AddLayerOptions {
  const each = placeColors(r, rampColors)
  return {
    ...(r.color ? { colour: r.color } : {}),
    ...(r.widthStep !== 1 ? { width: r.width } : {}),
    fillOpacity: r.fillOpacity,
    ...(each.size ? { placeColours: each } : {}),
  }
}
