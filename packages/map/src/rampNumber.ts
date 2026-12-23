// the number format of the colour scale (map 0.8.0, moved out of rampScale.ts unchanged): the bar's ticks (<om-ramp>) and the
// words of its range (`@oceanmetrics/map/scale`) say a value the same way. a module of its own with no imports, so a host
// that puts the scale's range picker in another chunk than the element takes this alone, not the palettes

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
