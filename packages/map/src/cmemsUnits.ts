// the units of the `cmems` kind in words, alone in a module with no imports: the menu (cmemsChoices.ts, the labels
// "Temperature (°C)") needs them before any layer is drawn, the slot (cmemsKind.ts) for its legend. until map 0.4.1 they lived
// in cmemsLayer.ts, so a host whose first chunk holds the menu also took the layer's rules (the month, the legend, the click
// line), which belong to the chunk the slot loads; exported from `@oceanmetrics/map/cmems` as before.

const SUPER: Record<string, string> = { 1: '¹', 2: '²', 3: '³', 4: '⁴' }
const sup = (n: number) => String(n).split('').map(d => SUPER[d] ?? d).join('')

/**
 * a capabilities unit (UDUNITS, as Copernicus Marine writes it) in words: "degrees_C" -> "°C", "mmol m-3" -> "mmol/m³",
 * "mg m-3 day-1" -> "mg/m³/day", "m s-1" -> "m/s", "m-1" -> "m⁻¹", "1" (a fraction or pH) -> "", "1e-3" (CF's practical
 * salinity) -> "PSU"; anything else as it is
 */
export function unitText(units: string | null | undefined): string {
  const u = units?.trim() ?? ''
  if (!u || u === '1') return ''
  if (/^degrees?_C$/.test(u)) return '°C'
  if (u === '1e-3') return 'PSU'
  const num: string[] = [], den: { base: string; n: number }[] = []
  for (const p of u.split(/\s+/)) {
    const m = /^([A-Za-z%]+)(-?\d+)?$/.exec(p)
    if (!m) return u
    const n = m[2] ? Number(m[2]) : 1
    if (n < 0) den.push({ base: m[1], n: -n })
    else num.push(n === 1 ? m[1] : `${m[1]}${sup(n)}`)
  }
  if (!num.length) return den.map(d => `${d.base}⁻${sup(d.n)}`).join(' ')
  return [num.join(' '), ...den.map(d => (d.n === 1 ? d.base : `${d.base}${sup(d.n)}`))].join('/')
}
