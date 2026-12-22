// @oceanmetrics/engine: the browser engine of Ocean Metrics. the mask, the lobes, the ERDDAP requests, the SQL templates
// shared with the Python engine (om_extract), DuckDB-WASM as the statistics engine, the chunked live preview and the
// map's grid slice. see the README for what moved from where.
export { axisEdges, boxRings, countVertices, gridMask, pointMask, polygonParts, reduceBoxed, reduceRing, reduceRings, ringBox } from './mask.js'
export type { BoxedRings, GeoInput, MaskCell, MaskMethod, MaskOptions, MaskPoint, MaskResult, PointMaskResult } from './mask.js'
export { polygonCoordinates, wkbToGeoJSON } from './wkb.js'
export { placeLobes } from './lobes.js'
export type { Lobe, LobePlace } from './lobes.js'
export {
  AXIS_TIMEOUT_MS, SLICE_TIMEOUT_MS, constraint, fetchAxis, fetchJsonp, fetchSlab, griddapSliceUrl, griddapUrl, griddapUrls,
  isParquet, noonZ, parseCsvp, pickFormat, tableConstraint, tableToRows, tabledapPlaceConstraints, tabledapUrl,
} from './erddap.js'
export type { Collection, ErddapMeta, Format, GriddapSpec, Slab, TableConstraint, TableOp, TabledapSpec } from './erddap.js'
export {
  INFO_TIMEOUT_MS, addDays, clampWindow, day, daysBetween, defaultWindow, fetchTimeExtent, parseInfoExtent, parseSpacing,
  spanDays, stepLabel, timeInstant,
} from './extent.js'
export type { ClampResult, InfoTable, TimeExtent, Window, WindowOpts } from './extent.js'
export { ErddapUnreachable, fetchRetry, hostOf, mapFailMessage } from './fetchRetry.js'
// a grid dataset named at run time (0.4.0): its info read with CORS or as JSONP into the gazetteer's collection shape
export { durationOf, ErddapSourceError, erddapInfoUrl, griddapPageUrl, infoAxes, infoVariables, MAX_LEVELS, parseErddapInfo, readErddapDataset } from './erddapInfo.js'
export type { ErddapCollection, ErddapDatasetRead, ErddapProblem, InfoAxis, InfoVariable, ReadErddapOptions } from './erddapInfo.js'
export { jsonpFetch, jsonpUrl } from './jsonp.js'
export type { RetryOpts } from './fetchRetry.js'
export { PatientFetchError, UNKNOWN_DATASET, isRetryable, isUnknownDataset, patientFetch } from './patient.js'
export type { PatientOpts, PatientRetry } from './patient.js'
export { axisSpacing, cellPoints, cellSquares, indexBounds, normalizeLon, pickCenter, placeMapBounds } from './cells.js'
export type { CellPoints, CellProps, CellSquares, CellSquaresOptions, LonCenter, ValueCell } from './cells.js'
export {
  isCategorical, lobeLonSpan, resolveDataset, statsTemplate, toDataset, toDatasetLon, toLongFormat, valueExpr, valueLabel,
} from './dataset.js'
export type { CubeVariable, Dataset, LongFormat } from './dataset.js'
export { MAX_CHUNK_DAYS, MAX_REQUEST_VALUES, chunkDaysFor, chunks, window } from './chunks.js'
export type { ChunkLimits } from './chunks.js'
export { lit, render, template, templateNames } from './sql.js'
export type { Param, Params, TemplateName } from './sql.js'
export { TEMPLATES } from './sqlTemplates.js'
export { Engine, connectBrowser, toRows } from './engine.js'
export type { Duck, DuckConnLike, DuckDbLike, EngineEvent, Row } from './engine.js'
export { isoDay, lobeAxes, lobeMasks, previewWindow, rowsSlab, runPreview, sliceSource } from './preview.js'
export type {
  LobeAxes, PreviewChunk, PreviewDataset, PreviewOptions, PreviewResult, SliceCell, SliceSource, SliceSourceOptions,
} from './preview.js'
export { fetchTimeAxis, neighbours, parseTimeAxis, periodOf, pickStep, timeAxisUrl, toTimeAxis } from './timeAxis.js'
export type { StepPick, TimeAxis, TimeAxisOptions } from './timeAxis.js'
export { sliceCache } from './sliceCache.js'
export type { PrefetchOptions, SliceCache, SliceCacheOptions } from './sliceCache.js'
