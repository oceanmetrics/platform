// the cross-check of cmems-arco against the published Copernicus series (live; skipped with OM_OFFLINE=1): twelve months
// of the Florida Keys (ONMS:FKNMS) read in Node from Copernicus Marine's public stores, against the series om-extract's
// Copernicus reader published under storage.oceanmetrics.io/indicators/producers/cmems/ (the Copernicus Marine Toolbox,
// with a login). the same rule on the same cells must give the same numbers: the polygon is the one the published file
// names in its provenance. sea water potential temperature (int16, scaled) and chlorophyll (float32).
import { describe, expect, it } from 'vitest'
import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects } from 'hyparquet'
import { compressors } from 'hyparquet-compressors'
import { cmemsPlaceSeries } from '../src/cmemsArco.js'
import { patientFetch } from '../src/patient.js'

const PUBLISHED = 'https://storage.oceanmetrics.io/indicators/producers/cmems/'
const PLACE = 'ONMS:FKNMS'
const UNITS = [
  { product: 'GLOBAL_MULTIYEAR_PHY_001_030', dataset: 'cmems_mod_glo_phy_my_0.083deg_P1M-m', variable: 'thetao' },
  { product: 'GLOBAL_MULTIYEAR_BGC_001_029', dataset: 'cmems_mod_glo_bgc_my_0.25deg_P1M-m', variable: 'chl' },
]
const START = '2025-01', END = '2025-12'
/** the published files through the same patience as the stores (a busy machine running every test at once drops a request now and then) */
const patient = ((u: RequestInfo | URL, init?: RequestInit) => patientFetch(String(u), init, { tries: 4 })) as typeof fetch

/** a place's WKB from a gazetteer GeoParquet, by range: the id column, then the one row */
async function placeWkb(url: string, placeId: string): Promise<Uint8Array> {
  const file = await asyncBufferFromUrl({ url, fetch: patient })
  const metadata = await parquetMetadataAsync(file)
  const ids = await parquetReadObjects({ file, metadata, columns: ['place_id'], compressors })
  const row = ids.findIndex((r) => r.place_id === placeId)
  if (row < 0) throw new Error(`${placeId} is not in ${url}`)
  const [rec] = await parquetReadObjects({ file, metadata, columns: ['geometry'], rowStart: row, rowEnd: row + 1, compressors })
  return rec.geometry as Uint8Array
}

describe.skipIf(process.env.OM_OFFLINE === '1')('cmems-arco against the published Copernicus series (live)', () => {
  for (const u of UNITS) {
    it(`${PLACE} ${u.variable}, ${START} to ${END}: the published mean and SD, every month`, async () => {
      const dir = `${PUBLISHED}${u.dataset}/${u.variable}/${PLACE.replace(':', '-')}/`
      const prov = await (await patient(`${dir}provenance.json`)).json() as { polygon: { url: string }; cells: number; dataset_version: string }
      const file = await asyncBufferFromUrl({ url: `${dir}data.parquet`, fetch: patient })
      const rows = (await parquetReadObjects({ file, columns: ['time_grain', 'time', 'value', 'sd'], compressors }))
        .filter((r) => r.time_grain === 'month')
      const published = new Map(rows.map((r) => [new Date(r.time as Date | string).toISOString().slice(0, 7), r as { value: number; sd: number | null }]))

      const t0 = performance.now()
      const s = await cmemsPlaceSeries({ ...u, geometry: await placeWkb(prov.polygon.url, PLACE), placeId: PLACE, start: START, end: END })
      const ms = performance.now() - t0

      expect(s.cells).toBe(prov.cells)
      expect(s.provenance.version).toBe(prov.dataset_version)
      expect(s.rows.map((r) => r.period)).toEqual(Array.from({ length: 12 }, (_, k) => `2025-${String(k + 1).padStart(2, '0')}`))
      let worstMean = 0, worstSd = 0
      for (const r of s.rows) {
        const p = published.get(r.period)
        expect(p, r.period).toBeTruthy()
        worstMean = Math.max(worstMean, Math.abs(r.mean! - p!.value))
        worstSd = Math.max(worstSd, Math.abs((r.sd ?? 0) - (p!.sd ?? 0)))
      }
      console.info(`[cmems-arco] ${PLACE} ${u.variable} ${START}..${END}: ${s.cells} cells, ${s.provenance.chunks} chunks, ` +
        `${(s.provenance.bytes / 1e6).toFixed(2)} MB, ${Math.round(ms)} ms; largest difference from the published series: mean ${worstMean}, sd ${worstSd}`)
      // the same rule on the same cells: equal within float tolerance (the published file is the Toolbox's NetCDF through xarray)
      expect(worstMean).toBeLessThanOrEqual(1e-9)
      expect(worstSd).toBeLessThanOrEqual(1e-9)
    }, 120_000)
  }
})
