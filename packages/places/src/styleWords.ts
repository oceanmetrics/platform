// the words of a places layer's style control and the swatch that names a style (0.8.0; moved from the Atlas's
// `src/places/overlayLook.ts` and `OverlayStyleEditor.svelte`, Atlas 0.11.0): one set of words for every app that offers
// the control, so the Atlas and the places page say the same thing. Colour is never the only sign: a swatch goes with
// its words. No map, no DOM, no network.
import { MAX_PLACE_COLORS, type FillStep, type StyleRamp, type WidthStep } from './styleLink.js'
import { PLACE_PALETTE, PLACE_PALETTE_NAMES, RAMP_MAX_PLACES, rampStops, type ResolvedStyle } from './styleRules.js'

/** what each ramp is called in the control. */
export const RAMP_LABEL: Readonly<Record<StyleRamp, string>> = {
  okabe: 'Distinct colours',
  viridis: 'Viridis',
  cividis: 'Cividis',
  magma: 'Magma',
  spectral_r: 'Spectral',
}
export const WIDTH_WORDS: Readonly<Record<WidthStep, string>> = { 1: 'Thin', 2: 'Medium', 3: 'Thick' }
export const FILL_WORDS: Readonly<Record<FillStep, string>> = { 0: 'None', 1: 'Faint', 2: 'Medium' }

/** the control's other words, in its order (the Atlas's style popover): an app's control reads them from here. */
export const STYLE_WORDS = {
  title: (label: string) => `Style of ${label}`,
  colour: 'Colour',
  one: 'One colour',
  ramp: 'From a ramp',
  everyPlace: 'The colour of every place',
  defaultColour: 'Default',
  ownColour: 'Own colour',
  theRamp: 'The ramp',
  rampReading: 'Reading the places…',
  rampUnread: 'The places could not be read: drawn in one colour until they are.',
  rampOrder: 'Each place its own colour, in A to Z order of their names.',
  outline: 'Outline',
  fill: 'Fill',
  single: 'Single places',
  placeColour: (name: string) => `Colour of ${name}`,
  remove: 'Remove',
  removeLabel: (name: string) => `${name}: back to the collection's colour`,
  find: 'Colour a place',
  findPlaceholder: 'Find by name',
  findReading: 'Reading…',
  findUnread: 'Places not read',
  noMatch: 'No place matches.',
  reset: 'Back to the default style',
} as const

/** the palette's colours with their names, for the control's swatches. */
export function paletteSwatches(): { color: string; name: string }[] {
  return PLACE_PALETTE.map((color, i) => ({ color, name: PLACE_PALETTE_NAMES[i] ?? color }))
}

/** why "From a ramp" cannot be chosen for a layer of `n` places, or `null` when it can (`n` unknown: it can). */
export function rampRefusal(n: number | null): string | null {
  if (n === null || n <= RAMP_MAX_PLACES) return null
  return (
    `A ramp gives each place its own entry in the map's paint, at most ${RAMP_MAX_PLACES.toLocaleString('en-US')}; ` +
    `this collection has ${n.toLocaleString('en-US')} places. Use one colour, or colour single places.`
  )
}

/** why a raster layer offers no style: drawn from its publisher's tiles, it has no places to colour here. */
export const RASTER_REFUSAL = "Drawn from its publisher's own tiles: its places cannot take colours here."

/** the CSS background of a style's swatch: the outline colour, or the ramp as a small gradient (the palette in hard
 * steps). */
export function swatchBackground(r: Pick<ResolvedStyle, 'mode' | 'ramp' | 'line'>): string {
  if (r.mode === 'one' || !r.ramp) return r.line
  const stops = rampStops(r.ramp)
  if (r.ramp !== 'okabe') return `linear-gradient(to right, ${stops.join(', ')})`
  const w = 100 / stops.length
  const parts = stops.map((c, i) => `${c} ${+(i * w).toFixed(2)}% ${+((i + 1) * w).toFixed(2)}%`)
  return `linear-gradient(to right, ${parts.join(', ')})`
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** the style in words (the swatch button's name): "one colour", "from Viridis", then ", 2 places in their own colour"
 * and the outline and fill when they are not the default. */
export function styleWords(r: Pick<ResolvedStyle, 'mode' | 'ramp' | 'places' | 'widthStep' | 'fillStep'>): string {
  const parts = [r.mode === 'ramp' && r.ramp ? `from ${RAMP_LABEL[r.ramp]}` : 'one colour']
  const own = Object.keys(r.places).length
  if (own) parts.push(`${plural(own, 'place', 'places')} in their own colour`)
  if (r.widthStep !== 1) parts.push(`${WIDTH_WORDS[r.widthStep].toLowerCase()} outline`)
  if (r.fillStep !== 1) parts.push(`fill ${FILL_WORDS[r.fillStep].toLowerCase()}`)
  return parts.join(', ')
}

/** the line under the single places: how many have their own colour, and what happens at the cap. */
export function placeCapWords(count: number, max = MAX_PLACE_COLORS): string {
  if (count >= max) return `${count} of ${max} places have their own colour, the most a link holds. Remove one to colour another.`
  return count === 0 ? `Up to ${max} places can have their own colour.` : `${count} of ${max} places have their own colour.`
}
