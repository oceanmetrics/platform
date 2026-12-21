// synthetic gazetteer pieces for the tests: layers.json rows, index rows, a stub client over them, and the real
// @oceanmetrics/places client over the places package's own fixtures (fx_alias: the sanctuaries before, during and after
// the one sanctuary collection) through a fetch that reads the files from disk. nothing here is real gazetteer data.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient, groupHits } from '@oceanmetrics/places'
import type { IndexPlace, Layer, SearchOptions } from '@oceanmetrics/places'
import { fold } from '../src/rules.js'
import type { PlacesClient } from '../src/element.js'

/** a layers.json row; every field a test does not name has a plain value */
export function layer(slug: string, over: Partial<Layer> = {}): Layer {
  return {
    slug, title: `${slug} title`, collection: slug, kind: 'vector', raster: null, display: null,
    pmtiles: `https://fx.test/${slug}/places.pmtiles`, source_layer: slug, geom_type: 'MultiPolygon', n: 2, updated: null, version: '1.0.0',
    paint: { line: { 'line-color': '#a85f00' }, fill: { 'fill-color': '#e08a1e' } }, authority: null, place_type: null, bbox: null,
    attribution: '', attribution_html: '', license: null, license_url: null, citation: '', access: 'public', ...over,
  }
}

/** an index row */
export function row(place_id: string, name: string, collection: string, over: Partial<IndexPlace> = {}): IndexPlace {
  return {
    place_id, name, authority: place_id.split(':')[0], place_type: 'mpa', geom_type: 'Polygon', collection,
    bbox: [-81, 24, -80, 25], centroid: [-80.5, 24.5], area_km2: 100, license: null, attribution: null, version: null, updated: null,
    group_id: null, ...over,
  }
}

/** a client over rows in memory: `search` keeps every word of q in the name or id, `group` folds by group_id as the real client does */
export function stubClient(layers: Layer[], rows: IndexPlace[], calls: string[] = []): PlacesClient {
  return {
    async listLayers() { calls.push('layers'); return layers.filter((l) => l.access !== 'unlisted') },
    async loadIndex() { calls.push('index'); return rows },
    async search(q: string, opts: SearchOptions = {}) {
      calls.push(`search ${q}`)
      const w = fold(q).split(/\s+/).filter(Boolean)
      const hits = rows.filter((r) => w.every((x) => `${fold(r.name)} ${fold(r.place_id)}`.includes(x)))
      const pref = opts.prefer ?? []
      const rank = (p: IndexPlace) => { const i = pref.indexOf(p.collection); return i < 0 ? pref.length : i }
      return (opts.group ? groupHits(hits, rank) : hits).slice(0, opts.limit ?? 20)
    },
  }
}

/** the stub with `searchWithTotal` (@oceanmetrics/places 0.7.0): `keep` judges each hit after grouping, `total` counts those kept */
export function countingClient(layers: Layer[], rows: IndexPlace[], calls: string[] = []): PlacesClient & Required<Pick<PlacesClient, 'searchWithTotal'>> {
  const c = stubClient(layers, rows, calls)
  return {
    ...c,
    async searchWithTotal(q: string, opts: SearchOptions = {}) {
      const kept = (await c.search(q, { ...opts, limit: Infinity })).filter((h) => !opts.keep || opts.keep(h))
      return { hits: kept.slice(0, opts.limit ?? 20), total: kept.length }
    },
  }
}

// node:path, not URL: under happy-dom the global URL does not resolve a file: URL as Node does
const PLACES_FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../places/test/fixtures') + path.sep

/** the real client over fx_alias (`both`: the legacy `places` and `noaa_sanctuaries` side by side, and fx_mpa) */
export function aliasClient(which: 'old' | 'both' | 'new' = 'both'): PlacesClient {
  const files: Record<string, string> = {
    'https://fx.test/index/layers.json': `fx_alias/layers_${which}.json`,
    'https://fx.test/index/places_index.parquet': `fx_alias/index_${which}/places_index.parquet`,
  }
  const fetch = (async (url: string) => {
    const f = files[String(url)]
    if (!f) return { ok: false, status: 404, statusText: 'Not Found' }
    const buf = await readFile(PLACES_FIXTURES + f)
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
    return { ok: true, status: 200, statusText: 'OK', json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => ab }
  }) as unknown as typeof globalThis.fetch
  return createClient({ base: 'https://fx.test/', fetch })
}
