// `@oceanmetrics/map/scale/read` (map 0.9.0): what the colour scale reads, one reader for every app (moved from the places
// site, which read them first). the place's whole record: its statistics Item (statsItem.ts), then only its parquet's footer
// by one range request (`openRangeFile`, a 16 kB tail: a statistics file's footer is about 1.5 kB), whose column statistics
// hold each column's lowest and highest value; the columns themselves only for a file written without them. the dataset's
// range: its ERDDAP's `info/<dataset>/index.json`, on the route the host reads that server by. the rules of what they give
// are `@oceanmetrics/map/scale`'s (`footerExtremes`, `placeRange`, `erddapDatasetRange`). `scaleReads()` keeps each answer for
// the page and forgets a failure, so a later ask reads again. a subpath of its own: it imports hyparquet (a dependency), and
// fzstd only by import() when a file without footer statistics has its columns read.
import { parquetMetadataAsync, parquetReadObjects } from 'hyparquet'
import type { Compressors } from 'hyparquet'
import { openRangeFile } from './parquetFile.js'
import { erddapDatasetRange, footerExtremes, placeRange, RECORD_COLUMNS, rowExtremes, SCALE_WHY } from './scale.js'
import type { DatasetRange, PlaceRange, RecordExtremes, ScaleRead } from './scale.js'
import { findStatsItem, itemPlaceName, statsRecordUrl } from './statsItem.js'

export { findStatsItem, itemPlaceName, statsItemId, statsItemUrls, statsRecordUrl } from './statsItem.js'
export type { FoundStatsItem, StatsItem } from './statsItem.js'

/** the tail read first: a statistics file's footer (13 columns, one row group) is about 1.5 kB */
export const FOOTER_BYTES = 16_384

/** the place's range, with its name as its Item gives it (null when the title does not say it) and the id the Item was found under */
export type PlaceRead = PlaceRange & { name: string | null; placeId: string }

/** a unit of the statistics: the dataset, the variable, and the place's ids to ask (its own first, then each earlier one) */
export interface StatsUnit {
  /** the statistics root (`https://storage.oceanmetrics.io/gazetteer/stats/`), ending in a slash */
  root: string
  dataset: string
  variable: string
  ids: readonly string[]
  fetch?: typeof fetch
  /** beyond hyparquet's own snappy (default: ZSTD) */
  compressors?: Compressors
}

/**
 * the place's range over the layer's whole record from its published statistics; a reason when there are none (none
 * published, shares by class) or they hold no range. a read that fails is thrown (`scaleReads` turns it into `statsFailed`)
 */
export async function readPlaceRange(u: StatsUnit): Promise<ScaleRead<PlaceRead>> {
  const fetchFn = u.fetch ?? globalThis.fetch
  const found = await findStatsItem(u.root, u.dataset, u.variable, u.ids, fetchFn)
  if (!found) return { why: SCALE_WHY.noStats }
  if (found.item.properties?.['erddap-places:categorical']) return { why: SCALE_WHY.categorical }
  const file = await openRangeFile(statsRecordUrl(u.root, found.url, found.item), { fetch: fetchFn, tail: FOOTER_BYTES })
  if (!file) return { why: SCALE_WHY.noStats }
  const md = await parquetMetadataAsync(file)
  let got: RecordExtremes = footerExtremes(md)
  if (!placeRange(got) || !got.first) {
    // a file written without column statistics: its columns read (only those it holds)
    const have = new Set(md.schema.map((c) => c.name))
    const columns = ['date', ...RECORD_COLUMNS].filter((c) => have.has(c))
    // ZSTD through fzstd, loaded only here: the footer path never decompresses
    const compressors = u.compressors ?? (await import('./parquetCodecs.js')).COMPRESSORS
    const rows = await parquetReadObjects({ file, metadata: md, columns, compressors })
    got = rowExtremes(rows as Record<string, unknown>[], RECORD_COLUMNS)
  }
  const r = placeRange(got)
  return r ? { ...r, name: itemPlaceName(found.item.properties?.title, u.dataset, u.variable), placeId: found.placeId } : { why: SCALE_WHY.noRecordRange }
}

/** a dataset on its ERDDAP: the server, the dataset and variable, the variable's unit (it decides a kelvin conversion) and the route to ask on */
export interface DatasetUnit {
  /** the ERDDAP's base url (`https://pae-paha.pacioos.hawaii.edu/erddap`); '' when the layer names none */
  baseUrl: string
  dataset: string
  variable: string
  unit?: string | null
  /** the route the server answers on (a layer added from a URL may be read as JSONP) */
  fetch?: typeof fetch
}

/** the dataset's range of the variable as its ERDDAP states it, in the units drawn; a reason when it states none. a failure is thrown */
export async function readDatasetRange(d: DatasetUnit): Promise<ScaleRead<DatasetRange>> {
  if (!d.baseUrl) return { why: SCALE_WHY.datasetFailed }
  const r = await (d.fetch ?? globalThis.fetch)(`${d.baseUrl.replace(/\/+$/, '')}/info/${d.dataset}/index.json`)
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return erddapDatasetRange(await r.json(), d.variable, d.unit) ?? { why: SCALE_WHY.noDatasetRange }
}

/** the reads of a page, each kept once it answers */
export interface ScaleReads {
  /** the place's record (a failure is `statsFailed`, and forgotten) */
  place(u: StatsUnit): Promise<ScaleRead<PlaceRead>>
  /** the dataset's range (a failure is `datasetFailed`, and forgotten) */
  dataset(d: DatasetUnit): Promise<ScaleRead<DatasetRange>>
}

/** the page's reads: one answer a unit or dataset, kept; a failure is said and not kept, so the next ask reads again */
export function scaleReads(): ScaleReads {
  const places = new Map<string, Promise<ScaleRead<PlaceRead>>>()
  const datasets = new Map<string, Promise<ScaleRead<DatasetRange>>>()
  const once = <T>(m: Map<string, Promise<ScaleRead<T>>>, key: string, read: () => Promise<ScaleRead<T>>, why: string) => {
    let p = m.get(key)
    if (!p) {
      p = read().catch(() => { m.delete(key); return { why } })
      m.set(key, p)
    }
    return p
  }
  return {
    place: (u) => once(places, `${u.root}|${u.dataset}|${u.variable}|${u.ids.join(',')}`, () => readPlaceRange(u), SCALE_WHY.statsFailed),
    dataset: (d) => once(datasets, `${d.baseUrl}|${d.dataset}|${d.variable}`, () => readDatasetRange(d), SCALE_WHY.datasetFailed),
  }
}
