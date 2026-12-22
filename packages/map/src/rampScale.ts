// the rules of the colour scale under a map (<om-ramp>, rampElement.ts), shared by the places pages, the Dashboards Map and
// the Atlas so a scale reads the same in each (map 0.5.0, 2026-12-22): one number format for its ends, the ticks, and the
// palettes a reader may switch to, which are this package's own (`RAMPS`: cmocean, viridis's family, GEBCO). no DOM here

import { parseRamp, RAMPS, rampHex, type RampKind } from './ramps.js'

// ---- the values at the ticks ----

/**
 * a value at a tick of the scale: 0 decimals from 100, 1 from 10, else 2, and two significant digits under 0.01 (iron and
 * phosphate in mmol m-3 run 1e-5 to 1e-3, which two decimals would print as 0.00); never "-0"
 */
export function rampNumber(v: number): string {
  if (!Number.isFinite(v)) return String(v)
  const a = Math.abs(v)
  const s = a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 0.01 || a === 0 ? v.toFixed(2) : v.toPrecision(2)
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s
}

export interface RampTick {
  /** where it sits along the scale, 0 (the low end) to 1 */
  at: number
  label: string
}

/**
 * the ticks of a scale from `min` to `max`: the two ends (`n` 2), or the ends and the middle (`n` 3). the units go with the
 * high end only, as the legends wrote them ("9.71" ... "30.4 °C"). `format` replaces `rampNumber` (the Atlas's scores)
 */
export function rampTicks(min: number, max: number, units?: string | null, n: 2 | 3 = 2, format: (v: number) => string = rampNumber): RampTick[] {
  const at = n === 3 ? [0, 0.5, 1] : [0, 1]
  return at.map((t, i) => ({ at: t, label: `${format(min + t * (max - min))}${i === at.length - 1 && units ? ` ${units}` : ''}` }))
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
