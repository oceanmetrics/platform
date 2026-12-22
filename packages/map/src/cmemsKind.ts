// the `cmems` kind of the layer slot: Copernicus Marine's own map tiles under the places, a MapLibre raster source on its
// public WMTS (ids `slot:cmems`), at the month of the app's `t`. the factory reads the product's capabilities (one request,
// kept for the page) and picks, month by month, the dataset that holds it (cmemsLayer.ts `pickDataset`: the multi-year one,
// or the interim one that continues it when the capabilities list it; an analysis-forecast one alone); the legend's colours
// come from the layer's GetLegend. a 3-D variable draws its top level, or the listed level nearest the depth asked
// (`depth`, metres down). a tile the server refuses (or no answer) is said in the legend line, with a Retry. the rules are
// cmemsLayer.ts and cmemsWmts.ts. no maplibre-gl at run time (types only). moved in from the Dashboards viewer
// (`viewer/src/lib/map/cmemsKind.ts`, 2026-12-20); depths added 2026-12-21.
import type { ErrorEvent, Map as MlMap } from 'maplibre-gl'
import { CMEMS_KIND, cmemsLayerOf } from './cmemsChoices.js'
import {
  clickLine, CMEMS_VIA, cmemsCredit, cmemsLegendLine, cmemsTitle, datasetsOf, levelText, monthOf, monthWords, moveLine, nearestElevation, pickDataset,
  scaleText, stepOf, TILE_OPACITY, tileMaxZoom, wmtsTime,
} from './cmemsLayer.js'
import type { MonthPick } from './cmemsLayer.js'
import { unitText } from './cmemsUnits.js'
import { capabilitiesUrl, CMEMS_MISSING, CMEMS_PALETTES, cmemsDraws, cmemsProblem, exceptionText, featureInfoUrl, featureValue, layersOf, legendRamp, legendUrl, paletteOf, styleFor, tileTemplate, WMTS_HOST } from './cmemsWmts.js'
import type { WmtsLayer } from './cmemsWmts.js'
import type { LayerSlot, SlotFactory, SlotOptions } from './slot.js'

/** what `update` takes: a period (a string, or null for the latest), or any of the period and the depth */
export type CmemsUpdate = string | null | { t?: string | null; depth?: number | null }

/** a cmems slot with what an app adds to its legend */
export interface CmemsSlot extends LayerSlot {
  /** tiles drawn by the server: no slice, no compare; a palette of those it draws, or one reversed (`palettes`, map 0.5.0) */
  serverDrawn: true
  /** the palettes the server draws (`CMEMS_PALETTES`), each also reversed (`<id>_r`: the style's `inverse`) */
  palettes: readonly string[]
  /** the palette drawn: the one asked (`opts.palette`, `setRamp`), else the layer's own style's (`algae`) */
  ramp(): string
  /** draws the tiles and the legend in another of `palettes`, or one reversed; null or one it does not draw: the layer's own */
  setRamp(id: string | null): void
  update(arg: CmemsUpdate): void
  /** the dataset and month drawn for the period asked, and whether it was moved into the record (null before mount) */
  drawn(): MonthPick | null
  /** the depths (metres, positive down, from the surface) a 3-D variable offers; empty for a 2-D one */
  depths(): number[]
  /** the depth drawn (metres, positive down); null for a 2-D field or before mount */
  depth(): number | null
  /** "at the surface (0.49 m)", "at 1062 m depth", "at the sea floor" or nothing */
  level(): string
  /** the colour scale in words (cmemsLayer.ts `scaleText`) */
  scale(): string
  /** ask for the tiles again after a failure */
  retry(): void
  /** the value under a point at the month and depth drawn (GetFeatureInfo); null off the data */
  valueAt(lng: number, lat: number): Promise<{ value: number; units: string | null; lat: number; lon: number } | null>
  /** the legend's line (cmemsLayer.ts `cmemsLegendLine`), with what a month moved into the record says, `asked` being the period asked in words */
  legendLine(asked: string | null): string
  /** the month drawn in words, for under a period scrubber; null when it was moved into the record, or nothing draws */
  monthText(): string | null
  /** the legend's "Cell:" line for a click, the cell centre in the caller's words */
  valueLine(lng: number, lat: number, centre: (lat: number, lon: number) => string): Promise<string>
}

export interface CmemsSlotOptions extends SlotOptions {
  /** a palette of `CMEMS_PALETTES` to draw in (map 0.5.0); else the layer's own */
  palette?: string | null
  /** the depth to draw a 3-D variable at, metres down (the nearest level the layer lists); null or absent: its top level */
  depth?: number | null
}

export const CMEMS_SOURCE = 'slot:cmems'

// one capabilities document a product, for the page (a failure is not kept: a retry asks again); kept per fetch function,
// so a test's fake server never answers for another's
const caps = new WeakMap<typeof fetch, Map<string, Promise<string>>>()
const pageFetch: typeof fetch = (u, i) => fetch(u, i)
async function getText(url: string, fetchFn: typeof fetch): Promise<string> {
  const r = await fetchFn(url)
  const body = await r.text()
  if (!r.ok) throw new Error(exceptionText(body, r.status))
  return body
}
function loadCaps(product: string, fetchFn: typeof fetch): Promise<string> {
  let byProduct = caps.get(fetchFn)
  if (!byProduct) caps.set(fetchFn, (byProduct = new Map()))
  let p = byProduct.get(product)
  if (!p) {
    p = getText(capabilitiesUrl(product), fetchFn)
    byProduct.set(product, p)
    p.catch(() => byProduct.delete(product))
  }
  return p
}

/** the slot of a `cmems:<dataset>:<variable>` spec (register it: `registerSlotKind('cmems', cmemsKind)`) */
export async function cmemsSlot(spec: { id: string; variable: string | null }, opts: CmemsSlotOptions = {}): Promise<CmemsSlot> {
  const fetchFn = opts.fetch ?? pageFetch
  const found = cmemsLayerOf(spec)
  if (!found) throw new Error(`${spec.id}${spec.variable ? `:${spec.variable}` : ''} is not one of the Copernicus Marine layers offered here`)
  const { product, variable } = found
  let xml: string
  try { xml = await loadCaps(product.id, fetchFn) } catch (e) { throw new Error(cmemsProblem(e)) }
  const layers = layersOf(xml, variable.variable, datasetsOf(variable.dataset))
  if (!layers.some(l => l.months.length)) throw new Error(`${WMTS_HOST} ${CMEMS_MISSING}`)
  const byId = new Map(layers.map(l => [l.dataset, l]))
  const records = layers.map(l => ({ id: l.dataset, months: l.months }))
  const title = cmemsTitle(variable, product)
  const units = unitText(variable.units)
  const maxzoom = tileMaxZoom(stepOf(variable.dataset) ?? 0.25)
  // the colours of each layer drawn, from its GetLegend (null when it did not answer: the range is then the capabilities')
  // and of each palette asked: the legend is the server's own for the style drawn
  const ramps = new Map<string, Promise<ReturnType<typeof legendRamp>>>()
  let palette: string | null = cmemsDraws(opts.palette) ? opts.palette! : null
  const styled = (l: WmtsLayer): WmtsLayer => ({ ...l, style: styleFor(l, palette) })
  const rampOf = (l: WmtsLayer) => {
    const s = styled(l), key = `${s.id}|${s.style}`
    let p = ramps.get(key)
    if (!p) {
      p = fetchFn(legendUrl(s)).then(r => (r.ok ? r.json() : null)).then(j => legendRamp(j)).catch(() => null)
      ramps.set(key, p)
    }
    return p
  }

  let map: MlMap | null = null
  let pick: MonthPick | null = null
  let problem: string | null = null
  let ramp: Awaited<ReturnType<typeof legendRamp>> = null
  let before: string | null = null
  let depthAsked: number | null = opts.depth ?? null
  const changed = () => opts.onchange?.()
  const layerNow = () => (pick ? byId.get(pick.dataset)! : null)
  // the elevation drawn: the listed one nearest the depth asked, or none (the server's default, the top level)
  const elevationNow = () => { const l = layerNow(); return l ? nearestElevation(depthAsked, l.elevations) : null }

  function choose(t: string | null) {
    pick = pickDataset(monthOf(t), records)
    const l = layerNow()
    if (!l) return
    const asked = palette
    void rampOf(l).then(r => { if (layerNow() === l && palette === asked) { ramp = r; changed() } })
  }
  const tiles = () => { const l = layerNow(); return l && pick ? [tileTemplate(styled(l), wmtsTime(pick.month), elevationNow())] : [] }
  // a tile the server refused, or no answer: said once in the legend, until the next period or a retry
  const onError = (e: ErrorEvent & { sourceId?: string }) => {
    if (e.sourceId !== CMEMS_SOURCE || problem) return
    problem = `no data: ${cmemsProblem(e.error)}`
    changed()
  }
  function add(m: MlMap) {
    m.addSource(CMEMS_SOURCE, { type: 'raster', tiles: tiles(), tileSize: 256, maxzoom })
    m.addLayer({ id: CMEMS_SOURCE, type: 'raster', source: CMEMS_SOURCE, paint: { 'raster-opacity': TILE_OPACITY, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, before && m.getLayer(before) ? before : undefined)
  }
  function remove(m: MlMap) {
    if (m.getLayer(CMEMS_SOURCE)) m.removeLayer(CMEMS_SOURCE)
    if (m.getSource(CMEMS_SOURCE)) m.removeSource(CMEMS_SOURCE)
  }
  let tNow: string | null = null

  const slot: CmemsSlot = {
    id: `${CMEMS_KIND}:${variable.dataset}:${variable.variable}`,
    kind: CMEMS_KIND,
    title,
    credit: cmemsCredit(product),
    serverDrawn: true,
    palettes: CMEMS_PALETTES,
    ramp: () => palette ?? paletteOf(layerNow()?.style ?? layers[0]?.style ?? ''),
    setRamp(id) {
      const next = cmemsDraws(id) ? id : null
      if (next === palette) return
      palette = next
      choose(tNow)
      const src = map?.getSource(CMEMS_SOURCE) as { setTiles?: (t: string[]) => void } | undefined
      src?.setTiles?.(tiles())
      changed()
    },
    mount(m, beforeId, t) {
      map = m
      before = beforeId
      problem = null
      tNow = t
      choose(t)
      add(m)
      m.on('error', onError)
      changed()
    },
    update(arg) {
      if (arg === null || typeof arg === 'string') tNow = arg
      else {
        if ('t' in arg) tNow = arg.t ?? null
        if ('depth' in arg) depthAsked = arg.depth ?? null
      }
      choose(tNow)
      problem = null
      const src = map?.getSource(CMEMS_SOURCE) as { setTiles?: (t: string[]) => void } | undefined
      src?.setTiles?.(tiles())
      changed()
    },
    unmount(m) {
      m.off('error', onError)
      remove(m)
      map = null
    },
    retry() {
      if (!map) return
      problem = null
      remove(map)
      add(map)
      changed()
    },
    legend() {
      const l = layerNow()
      return {
        title, t: pick ? `${pick.month}-01` : null, via: CMEMS_VIA, problem, units: units || null,
        ramp: ramp ? { min: ramp.min, max: ramp.max, colors: ramp.colors } : null,
        stats: l?.min != null && l.max != null ? { minimum: l.min, maximum: l.max } : null,
      }
    },
    drawn: () => pick,
    depths: () => (layerNow() ?? layers[0]).elevations.map(e => Math.abs(e)),
    depth() {
      const l = layerNow()
      if (!l || variable.level !== 'surface') return null
      const e = elevationNow() ?? l.elevation
      return e != null ? Math.abs(e) : null
    },
    level: () => { const l = layerNow(); return levelText(variable.level, elevationNow() ?? l?.elevation ?? null, l?.elevation ?? null) },
    scale() {
      const l = layerNow()
      if (!l) return ''
      const style = styled(l).style
      if (ramp) return scaleText({ style, min: ramp.min, max: ramp.max, units, from: 'GetLegend' })
      return l.min != null && l.max != null ? scaleText({ style, min: l.min, max: l.max, units, from: 'capabilities' }) : ''
    },
    async valueAt(lng, lat) {
      const l = layerNow()
      if (!l || !pick) return null
      const r = await fetchFn(featureInfoUrl(l, wmtsTime(pick.month), lng, lat, maxzoom, elevationNow()))
      return r.ok ? featureValue(await r.json()) : null
    },
    legendLine(asked) {
      const line = cmemsLegendLine({ title, month: pick?.month ?? null, level: slot.level(), scale: slot.scale(), problem })
      return pick?.clamped && asked ? `${line} · ${moveLine(asked, pick.month, pick.clamped)}` : line
    },
    monthText: () => (pick && !pick.clamped && !problem ? monthWords(pick.month) : null),
    async valueLine(lng, lat, centre) {
      const month = pick?.month
      try {
        const v = month ? await slot.valueAt(lng, lat) : null
        return v && month ? clickLine(v, centre(v.lat, v.lon), units, month) : 'Cell: no value here (land, or outside the record)'
      } catch { return `Cell: ${WMTS_HOST} did not answer` }
    },
  }
  return slot
}

/** the factory for the registry: `registerSlotKind('cmems', cmemsKind)` */
export const cmemsKind: SlotFactory = (spec, opts) => cmemsSlot(spec, opts)
