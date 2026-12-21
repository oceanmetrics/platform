// a small synthetic catalog: a manifest of three metrics and coverage rows for two places. the shapes are the published
// files' (indicators.json, coverage.parquet as @oceanmetrics/catalog reads them); the numbers and names are made up.
import type { CoverageRow, IndicatorsManifest, ManifestIndicator } from '@oceanmetrics/catalog/cards'
import type { CardCatalog } from '../src/rules.js'

const SST = 'erddap:fx_sst:sst:mean'
const CHL = 'cmems:fx_chl:CHL:mean'
const OBIS = 'obis:fx:records'

export const IDS = { SST, CHL, OBIS }

export function metric(id: string, over: Partial<ManifestIndicator> = {}): ManifestIndicator {
  return {
    id, title: id, series: id.split(':')[1], lead: false, kind: 'continuous', status_method: 'iea-sd', status_grain: 'year', recent: 5, min_periods: 10,
    citation: `Fixture producer; Fixture dataset; https://doi.org/10.0000/fx. Values: Ocean Metrics Dashboards, manifest 2026.12.21, ${id}, CC BY 4.0, https://oceanmetrics.io/dashboards/`,
    collections: [{ coll: 'noaa_sanctuaries', path: `values/indicator=${id}/coll=noaa_sanctuaries/data.parquet` }],
    ...over,
  }
}

export function cov(place_id: string, indicator: string, over: Partial<CoverageRow> = {}): CoverageRow {
  return {
    place_id, coll: 'noaa_sanctuaries', indicator, time_grain: 'year', n_periods: 4, last_time: '2025-01-01', last_value: 28.4567, last_class: null,
    status_method: 'iea-sd', status: 'above', trend: 'up', why: null, sentence: 'The last 5 years are above its own record.', place_name: 'Fixture Keys', spark: '{"t0":"2022-01-01","g":"year","v":[27.1,null,27.9,28.46]}',
    ...over,
  }
}

export const MANIFEST: IndicatorsManifest = {
  version: '2026.12.21',
  indicators: [
    metric(SST, { title: 'Sea surface temperature', unit_label: '°C', decimals: 1, lead: true }),
    metric(CHL, { title: 'Chlorophyll-a', unit_label: 'mg m⁻³', decimals: 3 }),
    metric(OBIS, { title: 'OBIS records', status_method: 'values', decimals: 0 }),
  ],
}

export const CATALOG: CardCatalog = {
  manifest: MANIFEST,
  rows: [
    cov('ONMS:FKNMS', SST),
    // a month row beside the year row: the card shows the status grain's (catalog's pickRow)
    cov('ONMS:FKNMS', SST, { time_grain: 'month', last_time: '2025-07-01', last_value: 30.1, status: null, trend: null, spark: '[]' }),
    cov('ONMS:FKNMS', CHL, { last_value: 1.2544, status: 'within', trend: null, spark: '{"t0":"2025-01-01","g":"year","v":[1.2544]}' }),
    cov('ONMS:FKNMS', OBIS, { last_value: 1234, status_method: 'values', status: null, trend: null, spark: '[]' }),
    // a place with rows, none with a value of SST
    cov('ONMS:CINMS', CHL, { place_name: 'Fixture Islands', status: 'below', trend: 'down' }),
    cov('ONMS:CINMS', SST, { place_name: 'Fixture Islands', last_value: null, last_time: null, status: null, trend: null, why: 'no values', spark: '[]' }),
  ],
}
