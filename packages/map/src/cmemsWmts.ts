// Copernicus Marine's WMTS (https://wmts.marine.copernicus.eu/teroWmts, KVP only, no login, CORS open), in plain functions:
// the capabilities of a product (one request, every dataset of the product with its layers, styles, value range, time and
// elevation, and each variable's name, CF standard name and unit), the tile url template for MapLibre, the GetLegend answer
// as a ramp, and a clicked value (GetFeatureInfo, whose GeoJSON point comes back [lat, lon]). no MapLibre and no DOM: the
// capabilities are read with regular expressions, so the tests run in node. moved in from the Dashboards viewer
// (`viewer/src/lib/map/cmemsWmts.ts`, measured 2026-12-20); the names, standard names and elevations added 2026-12-21.
export const WMTS_URL = 'https://wmts.marine.copernicus.eu/teroWmts'

/**
 * the palettes Copernicus Marine draws its tiles in (STYLE=cmap:<id>), of this package's (ramps.ts), each one reversed too
 * (`<id>_r` is the style's `inverse` option). checked on 2026-12-22 against a live tile and the GetLegend answer
 * (GLOBAL_MULTIYEAR_PHY_001_030 thetao): these 19 each drew their own (its legend's `cmapName`); oxy, deep, turbid, rain, topo,
 * curl, diff, tarn and GEBCO came back as the server's `thermal`, so they are not offered (nor jet and rainbow, which it draws:
 * they are not perceptually uniform, and this package has neither). No stepped option was found (`nbins`, `steps`, `levels`…). `inverse` turned the legend's
 * colour map and the tile round; `_r`, `inverted`, `reverse` and `-thermal` did nothing
 */
export const CMEMS_PALETTES: readonly string[] = ['viridis', 'cividis', 'plasma', 'magma', 'inferno', 'thermal', 'haline', 'solar', 'ice', 'gray', 'dense', 'algae', 'matter', 'speed', 'amp', 'tempo', 'phase', 'balance', 'delta']

/** whether Copernicus Marine draws a palette id (`haline`, `balance_r`) */
export const cmemsDraws = (palette: string | null | undefined): boolean => !!palette && CMEMS_PALETTES.includes(palette.replace(/_r$/, ''))

/**
 * the layer's style with the palette asked in place of its own (`cmap:haline`, `cmap:balance,inverse`), its other options
 * kept (a range, a log scale); a palette the server does not draw, or none: the layer's own style
 */
export function styleFor(layer: Pick<WmtsLayer, 'style'>, palette: string | null | undefined, range?: readonly [number, number] | null): string {
  const base = !palette || !cmemsDraws(palette) ? layer.style : (() => {
    const rest = layer.style.split(',').filter((p) => p && !/^cmap:/i.test(p) && p !== 'inverse')
    return [`cmap:${palette.replace(/_r$/, '')}`, ...rest, ...(palette.endsWith('_r') ? ['inverse'] : [])].join(',')
  })()
  return range ? withStyleRange(base, range) : base
}

/** a range as the style writes it: at most 12 significant digits, never "-0" */
const styleNumber = (n: number) => String(Number(n.toPrecision(12)) || 0)

/**
 * the style asked to draw over `range` (map 0.9.0, the colour scale's custom range): its `range:` part replaced, or added
 * (`cmap:thermal,range:20/30`); the server then draws its tiles and its GetLegend over that range, and clamps the values
 * beyond it to the end colours (checked live on 2026-12-23: GetLegend answered `valueMin` 20, `valueMax` 30, `clamp` true).
 * a pair that is not a range leaves the style as it is
 */
export function withStyleRange(style: string, range: readonly [number, number]): string {
  if (!(Number.isFinite(range[0]) && Number.isFinite(range[1]) && range[0] < range[1])) return style
  const parts = style.split(',').filter((p) => p && !/^range:/i.test(p))
  return [...parts, `range:${styleNumber(range[0])}/${styleNumber(range[1])}`].join(',')
}

/** the palette a style draws (`cmap:algae` -> algae, `cmap:balance,inverse` -> balance_r), '' for none */
export function paletteOf(style: string): string {
  const parts = style.split(',')
  const base = /^cmap:([a-z0-9_]+)$/i.exec(parts[0] ?? '')?.[1] ?? ''
  return base && parts.includes('inverse') ? `${base}_r` : base
}
export const WMTS_HOST = 'wmts.marine.copernicus.eu'

/** one layer of the capabilities: `<product>/<dataset with version>/<variable>` */
export interface WmtsLayer {
  id: string
  product: string
  /** with its version suffix (`cmems_mod_glo_phy_my_0.083deg_P1M-m_202311`) */
  dataset: string
  variable: string
  /** the variable's name in the capabilities (`VariableInformation/Name`: "Salinity"); the title's words when it has none */
  name: string
  /** its CF standard name (`sea_water_salinity`); null when the capabilities give none */
  standardName: string | null
  /** the default style (`cmap:thermal`) */
  style: string
  min: number | null
  max: number | null
  units: string | null
  /** the months of the time dimension, ascending ("1993-01" ...) */
  months: string[]
  /** the default elevation (the top level of a 3-D variable, negative metres); null without one */
  elevation: number | null
  /** every elevation the layer offers, from the surface down (negative metres); empty for a 2-D field */
  elevations: number[]
  /** a daily time dimension (`start/end/P1D`, or a list of days): its first and last day and the time of day of its steps (map 0.6.0) */
  days?: DayRange | null
  /** the capabilities' sample period (`admp_sample_period`: "month", "day", "hour", "year"); null when not given (map 0.6.0) */
  period?: string | null
}

/** the days a daily layer holds: the first and last ("2024-01-17"), and the time of day each step is at ("T00:00:00Z") */
export interface DayRange { first: string; last: string; at: string }

export const capabilitiesUrl = (product: string) => `${WMTS_URL}/${product}?service=WMTS&request=GetCapabilities`

const tag = (s: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(s)?.[1] ?? null
const numOr = (v: string | null) => (v != null && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null)
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

/** the months of a time dimension: its `Value`s, a list of instants or a `start/end/P1M` range */
export function monthsOf(values: readonly string[]): string[] {
  const out = new Set<string>()
  for (const v of values) {
    const r = /^(\d{4})-(\d{2})[^/]*\/(\d{4})-(\d{2})[^/]*\/P1M$/.exec(v)
    if (r) {
      for (let y = +r[1], m = +r[2]; y < +r[3] || (y === +r[3] && m <= +r[4]); m === 12 ? (y++, (m = 1)) : m++) out.add(`${y}-${String(m).padStart(2, '0')}`)
    } else if (/^\d{4}-\d{2}-01T[^/]*$/.test(v)) out.add(v.slice(0, 7))
  }
  return [...out].sort()
}

/**
 * the days of a daily time dimension: `start/end/P1D` ranges (several: the first start to the last end), or a list of
 * instants a day apart; null for anything else (a monthly list, an hourly range). the time of day is the first step's,
 * seconds kept, fractions dropped
 */
export function daysOf(values: readonly string[]): DayRange | null {
  if (!values.length) return null
  const at = (v: string) => `T${/T(\d{2}:\d{2}:\d{2})/.exec(v)?.[1] ?? '00:00:00'}Z`
  const ranges = values.map(v => /^(\d{4}-\d{2}-\d{2})(?:T[^/]*)?\/(\d{4}-\d{2}-\d{2})[^/]*\/P1D$/.exec(v))
  if (ranges.every(Boolean)) {
    const first = ranges.map(r => r![1]).sort()[0], last = ranges.map(r => r![2]).sort().at(-1)!
    return first <= last ? { first, last, at: at(values[0]) } : null
  }
  const ds = values.filter(v => /^\d{4}-\d{2}-\d{2}T[^/]*$/.test(v)).map(v => v.slice(0, 10)).sort()
  if (ds.length < 2 || ds.length !== values.length) return null
  const gaps = ds.slice(1).map((d, i) => (Date.parse(d) - Date.parse(ds[i])) / 864e5)
  return gaps.every(g => g >= 1 && g < 2) ? { first: ds[0], last: ds.at(-1)!, at: at(values[0]) } : null
}

/** a dataset id without its version suffix (`..._P1M-m_202311` -> `..._P1M-m`) */
export const familyOf = (dataset: string) => dataset.replace(/_\d{6}$/, '')

/** the words of a layer title without the dataset before " - " and the variable in brackets after */
const titleWords = (title: string | null, variable: string) =>
  (title ?? variable).replace(/^.* - /, '').replace(new RegExp(` \\(${variable.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)$`), '')

/** every layer of a capabilities document, in document order (the `<product>/<dataset>/<variable>` ones) */
export function allLayers(xml: string): WmtsLayer[] {
  const out: WmtsLayer[] = []
  for (const m of xml.matchAll(/<Layer\b[^>]*>([\s\S]*?)<\/Layer>/g)) {
    const body = m[1]
    const id = tag(body, 'ows:Identifier')
    const bits = id?.split('/') ?? []
    if (bits.length !== 3) continue
    const dims = [...body.matchAll(/<Dimension>([\s\S]*?)<\/Dimension>/g)].map(d => d[1])
    const dim = (name: string) => dims.find(d => tag(d, 'ows:Identifier') === name) ?? null
    const values = (d: string | null) => (d ? [...d.matchAll(/<Value>([^<]*)<\/Value>/g)].map(v => v[1]) : [])
    const time = dim('time')
    const elev = dim('elevation')
    const styles = [...body.matchAll(/<Style\b([^>]*)>\s*<ows:Identifier>([^<]+)<\/ows:Identifier>/g)]
    const style = styles.find(s => /isDefault="true"/.test(s[1]))?.[2] ?? styles[0]?.[2] ?? ''
    const name = tag(body, 'Name')
    out.push({
      id: id!, product: bits[0], dataset: bits[1], variable: bits[2],
      name: unescape(name ?? titleWords(tag(body, 'ows:Title'), bits[2])), standardName: tag(body, 'StandardName'), style,
      min: numOr(tag(body, 'MinimumValue')), max: numOr(tag(body, 'MaximumValue')), units: tag(body, 'Unit'),
      months: monthsOf(values(time)),
      elevation: elev ? numOr(tag(elev, 'Default')) : null,
      elevations: values(elev).map(Number).filter(Number.isFinite).sort((a, b) => b - a),
      days: daysOf(values(time)), period: tag(body, 'admp_sample_period'),
    })
  }
  return out
}

/**
 * the layers of a variable in a product's capabilities whose dataset (its version suffix dropped) is one of `datasets`: the
 * monthly datasets a key can draw from (the multi-year one and its interim twin, or an analysis-forecast one). a dataset
 * listed in several versions keeps its latest
 */
export function layersOf(xml: string, variable: string, datasets: readonly string[]): WmtsLayer[] {
  const out = new Map<string, WmtsLayer>()
  for (const layer of allLayers(xml)) {
    if (layer.variable !== variable) continue
    const family = familyOf(layer.dataset)
    if (!datasets.includes(family)) continue
    const had = out.get(family)
    if (!had || had.dataset < layer.dataset) out.set(family, layer)
  }
  return [...out.values()]
}

const enc = encodeURIComponent
const elevationParam = (elevation: number | null | undefined) => (elevation != null ? `&ELEVATION=${enc(String(elevation))}` : '')

/**
 * the tile url template of a layer at a month (EPSG:3857, 256-px PNG); without an elevation the server draws the layer's
 * default, its top level; with one (a value the layer lists) that level
 */
export function tileTemplate(layer: Pick<WmtsLayer, 'id' | 'style'>, time: string, elevation?: number | null): string {
  return `${WMTS_URL}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${enc(layer.id)}&STYLE=${enc(layer.style)}&FORMAT=image%2Fpng`
    + `&TILEMATRIXSET=EPSG%3A3857&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&TIME=${enc(time)}${elevationParam(elevation)}`
}

/** the layer's legend as JSON (the capabilities' own LegendURL double-encodes FORMAT, and the server refuses that form) */
export const legendUrl = (layer: Pick<WmtsLayer, 'id' | 'style'>) => `${WMTS_URL}?SERVICE=WMTS&REQUEST=GetLegend&LAYER=${enc(layer.id)}&STYLE=${enc(layer.style)}&FORMAT=application%2Fjson`

/** a continuous GetLegend answer as a ramp: `n` colours sampled evenly from its colour map, over its value range */
export function legendRamp(json: unknown, n = 9): { min: number; max: number; colors: string[]; units: string | null } | null {
  const c = (json as { continuous?: { valueMin?: number; valueMax?: number; units?: string; cmap?: { colorMap?: number[][] } } })?.continuous
  const map = c?.cmap?.colorMap
  if (!c || !map?.length || !Number.isFinite(c.valueMin) || !Number.isFinite(c.valueMax)) return null
  const hex = (rgb: number[]) => `#${rgb.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`
  const colors = Array.from({ length: n }, (_, i) => hex(map[Math.round((i * (map.length - 1)) / (n - 1))]))
  return { min: c.valueMin!, max: c.valueMax!, colors, units: c.units ?? null }
}

/** the tile and the pixel in it of a point at zoom `z` (Web Mercator, 256-px tiles; the latitude held inside the projection) */
export function tilePixel(lng: number, lat: number, z: number): { col: number; row: number; i: number; j: number } {
  const n = 2 ** z
  const la = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180
  const x = ((((lng + 180) % 360) + 360) % 360) / 360 * n
  const y = (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n
  const col = Math.min(n - 1, Math.floor(x)), row = Math.min(n - 1, Math.floor(y))
  return { col, row, i: Math.min(255, Math.floor((x - col) * 256)), j: Math.min(255, Math.floor((y - row) * 256)) }
}

/** the value of the layer under a point at a month (GetFeatureInfo, JSON), asked at zoom `z`, at the elevation drawn */
export function featureInfoUrl(layer: Pick<WmtsLayer, 'id' | 'style'>, time: string, lng: number, lat: number, z: number, elevation?: number | null): string {
  const p = tilePixel(lng, lat, z)
  return `${WMTS_URL}?SERVICE=WMTS&REQUEST=GetFeatureInfo&VERSION=1.0.0&LAYER=${enc(layer.id)}&STYLE=${enc(layer.style)}&FORMAT=image%2Fpng`
    + `&TILEMATRIXSET=EPSG%3A3857&TILEMATRIX=${z}&TILEROW=${p.row}&TILECOL=${p.col}&I=${p.i}&J=${p.j}&INFOFORMAT=application%2Fjson&TIME=${enc(time)}${elevationParam(elevation)}`
}

/** the value GetFeatureInfo gave, with the cell centre from its properties (its GeoJSON point is [lat, lon], so it is not read); null off the data */
export function featureValue(json: unknown): { value: number; units: string | null; lat: number; lon: number } | null {
  const p = (json as { features?: { properties?: { value?: unknown; units?: string; lat?: number; lon?: number } }[] })?.features?.[0]?.properties
  if (!p || typeof p.value !== 'number' || !Number.isFinite(p.value) || typeof p.lat !== 'number' || typeof p.lon !== 'number') return null
  return { value: p.value, units: p.units ?? null, lat: p.lat, lon: p.lon }
}

/** what the legend says of a server without the layer (the grid kind's words, Dashboards gridLayer.ts MISSING_DATASET) */
export const CMEMS_MISSING = 'does not have this dataset right now'

/**
 * a failure as the legend says it: the host and the status, never the server's XML; a layer or dataset the server does not
 * know ("... not found") as `CMEMS_MISSING`; a request that got no answer at all as "did not answer"
 */
export function cmemsProblem(e: unknown): string {
  const m = String((e as Error)?.message ?? e)
  if (/not found/i.test(m)) return `${WMTS_HOST} ${CMEMS_MISSING}`
  const status = /(?:HTTP |\()([1-5]\d\d)\b/.exec(m)?.[1] ?? (e as { status?: number })?.status
  if (status) return `${WMTS_HOST} answered HTTP ${status}`
  return `${WMTS_HOST} did not answer`
}

/** the text of an OGC exception report ("Layer ... not found in catalogue"), or the status */
export function exceptionText(body: string, status: number): string {
  const t = /<Exception\b[^>]*>([\s\S]*?)<\/Exception>/.exec(body)?.[1]?.replace(/<[^>]*>/g, '').trim()
  return t ? `${t} (HTTP ${status})` : `HTTP ${status}`
}
