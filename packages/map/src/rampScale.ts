// the rules of the colour scale under a map (<om-ramp>, rampElement.ts), shared by the places pages, the Dashboards Map and
// the Atlas so a scale reads the same in each (map 0.5.0, 2026-12-22): one number format for its ends, the ticks, and the
// palettes a reader may switch to, which are this package's own (`RAMPS`: cmocean, viridis's family, GEBCO). no DOM here

import { rampNumber } from './rampNumber.js'
import { parseRamp, RAMPS, rampHex, type RampKind } from './ramps.js'

// ---- the values at the ticks ----

// the number format is its own module since map 0.8.0 (rampNumber.ts: the words of the scale's range use it too)
export { rampNumber }

export interface RampTick {
  /** where it sits along the scale, 0 (the low end) to 1 */
  at: number
  label: string
}

/**
 * the ticks of a scale from `min` to `max`: the two ends (`n` 2), or the ends and the middle (`n` 3). the units go with the
 * high end only, as the legends wrote them ("9.71" ... "30.4 °C"). `format` replaces `rampNumber` (the Atlas's scores)
 */
export function rampTicks(min: number, max: number, units?: string | null, n = 2, format: (v: number) => string = rampNumber, log = false): RampTick[] {
  const k = Math.max(2, Math.round(n))
  // a log bar (map 0.10.3: the Atlas's record counts) puts its middle ticks at the geometric steps, where their colours are
  const geo = log && min > 0 && max > 0
  const at = (t: number) => (geo ? Math.exp(Math.log(min) + t * (Math.log(max) - Math.log(min))) : min + t * (max - min))
  return Array.from({ length: k }, (_, i) => {
    const t = i / (k - 1)
    return { at: t, label: `${format(i === 0 ? min : i === k - 1 ? max : at(t))}${i === k - 1 && units ? ` ${units}` : ''}` }
  })
}

/** the ticks a bar shows by itself (map 0.10.3, Frank Muller-Karger and Ben 2026-12-24): the ends and the middle on a phone, the quarters too on a larger screen */
export const rampTickCount = (narrow: boolean): 3 | 5 => (narrow ? 3 : 5)

/** the screens that count as a phone for `rampTickCount` */
export const RAMP_NARROW = '(max-width: 599px)'

/** the labels of a bar's ticks, left to right, stand apart by `gap` px at least (else the bar shows fewer) */
export function rampTicksFit(boxes: readonly { left: number; right: number }[], gap = 6): boolean {
  for (let i = 1; i < boxes.length; i++) if (boxes[i - 1].right + gap > boxes[i].left) return false
  return true
}

/** the scale's words for a screen reader: "Colour scale from 9.71 to 30.4 °C" (a title first when there is one) */
export function rampWords(min: number, max: number, units?: string | null, title?: string | null, format: (v: number) => string = rampNumber): string {
  const span = `from ${format(min)} to ${format(max)}${units ? ` ${units}` : ''}`
  return title ? `${title}, colour scale ${span}` : `Colour scale ${span}`
}

/** a CSS gradient through the colours, low on the left */
export const rampGradient = (colors: readonly string[]): string =>
  colors.length === 1 ? colors[0] : `linear-gradient(to right, ${colors.join(', ')})`

// ---- the palettes a reader may switch to ----

/** a palette's name: "thermal", "balance, reversed" */
export function rampLabel(id: string): string {
  const { base, reversed } = parseRamp(id)
  return `${RAMPS[base]?.label ?? base}${reversed ? ', reversed' : ''}`
}

/** the kind of a palette id (its base's), sequential when unknown */
export const rampKindOf = (id: string | null | undefined): RampKind => RAMPS[parseRamp(id).base]?.kind ?? 'sequential'

export interface RampOption { id: string; label: string; css: string }
export interface RampGroup { kind: RampKind; label: string; options: RampOption[] }

const GROUP_LABEL: Record<RampKind, string> = { sequential: 'Sequential', diverging: 'Diverging', cyclic: 'Cyclic' }

/**
 * the palettes made for any data of a kind: perceptually uniform and tied to no variable (cmocean's thermal is for
 * temperature, algae for chlorophyll; viridis and its family, gray, and the diverging ones are for any). topo is for
 * elevation, so it is not among them
 */
export const GENERAL_RAMPS: Readonly<Record<RampKind, readonly string[]>> = {
  sequential: ['viridis', 'cividis', 'plasma', 'magma', 'inferno', 'gray'],
  diverging: ['balance', 'curl', 'delta', 'diff', 'tarn'],
  cyclic: ['phase'],
}

/** the palettes that suit a layer whose own palette is `own` (its variable's, `defaultRampFor`): that one, then the
 * general ones of its kind; a temperature offers thermal and viridis's family, an anomaly the diverging ones */
export function rampSuits(own: string | null | undefined): string[] {
  const { base } = parseRamp(own)
  return [...new Set([base, ...GENERAL_RAMPS[RAMPS[base]?.kind ?? 'sequential']])]
}

/**
 * the palettes of the menu, by kind, the kind of the palette drawn first (an anomaly's diverging ramp offers the diverging
 * ones before the rest). `reversed` gives each palette's reverse ("_r"); a cyclic palette has none. the class palette
 * (`spectral`) is for classes, not a scale, and is left out. `only` keeps the palettes a server draws (Copernicus Marine's
 * tiles: `CMEMS_PALETTES`); a kind left with none is not listed. `suits` (the layer's own palette) keeps only those that suit
 * the layer (`rampSuits`), its own first: the menu's short list, before "All palettes"
 */
export function rampMenu(current: string | null | undefined, reversed = false, only?: readonly string[] | null, suits?: string | null): RampGroup[] {
  const rev = (id: string, kind: RampKind) => (reversed && kind !== 'cyclic' ? `${id}_r` : id)
  if (suits) {
    const kind = rampKindOf(suits)
    const ids = rampSuits(suits).filter((id) => id !== 'spectral' && (!only || only.includes(id)))
    return ids.length ? [{ kind, label: GROUP_LABEL[kind], options: ids.map((id) => rev(id, kind)).map((id) => ({ id, label: rampLabel(id), css: rampGradient(rampHex(id)) })) }] : []
  }
  const first = rampKindOf(current)
  const kinds: RampKind[] = [first, ...(['sequential', 'diverging', 'cyclic'] as RampKind[]).filter((k) => k !== first)]
  return kinds.map((kind) => ({
    kind,
    label: GROUP_LABEL[kind],
    options: Object.entries(RAMPS)
      .filter(([id, r]) => r.kind === kind && id !== 'spectral' && (!only || only.includes(id)))
      .map(([id]) => rev(id, kind))
      .map((id) => ({ id, label: rampLabel(id), css: rampGradient(rampHex(id)) })),
  })).filter((g) => g.options.length)
}

/** whether a palette id names a reversed palette ("thermal_r") */
export const isReversed = (id: string | null | undefined): boolean => parseRamp(id).reversed

/** the same palette the other way round: "thermal" <-> "thermal_r"; a cyclic palette stays as it is */
export function flipRamp(id: string): string {
  const { base, reversed } = parseRamp(id)
  if (RAMPS[base]?.kind === 'cyclic') return base
  return reversed ? base : `${base}_r`
}
