// @oceanmetrics/map/cmems: the `cmems` kind of the layer slot, Copernicus Marine's own WMTS tiles of its global monthly
// products under an app's places (README "Copernicus Marine tiles"). its own entry so an app that never draws one pays
// nothing for it; like the rest of the package, free of side effects and of a run-time maplibre-gl import.
export {
  CMEMS_KIND, CMEMS_PRODUCTS, CMEMS_VARIABLES, cmemsChoices, cmemsGroup, cmemsKey, cmemsLayerOf, GRID_TO_CMEMS, gridToCmems, isCmemsLayer, SERVER_DRAWN_LINE,
  withCmemsChoices, cmemsLeftOut, isSeaIce, seaIceCanReach, SEA_ICE_NORTH, SEA_ICE_SOUTH,
} from './cmemsChoices.js'
export type { CmemsMenuPlace, CmemsProduct, CmemsVariable, LatBox, LayerChoice } from './cmemsChoices.js'
export {
  clickLine, CMEMS_VIA, cmemsCredit, cmemsLegendLine, cmemsTitle, datasetRole, datasetsOf, interimOf, levelOf, levelText, monthOf, monthWords, moveLine,
  nearestElevation, paletteWords, pickDataset, scaleText, stepOf, TILE_OPACITY, tileMaxZoom, wmtsTime,
} from './cmemsLayer.js'
export type { DatasetRecord, MonthPick } from './cmemsLayer.js'
// the units in words: a module of their own (0.4.1), so a host that imports them with the menu does not load the layer's rules
export { unitText } from './cmemsUnits.js'
export {
  allLayers, capabilitiesUrl, CMEMS_MISSING, CMEMS_PALETTES, cmemsDraws, cmemsProblem, exceptionText, familyOf, featureInfoUrl, featureValue, layersOf, legendRamp, legendUrl, monthsOf,
  paletteOf, styleFor, tilePixel, tileTemplate, WMTS_HOST, WMTS_URL,
} from './cmemsWmts.js'
export type { WmtsLayer } from './cmemsWmts.js'
export { CMEMS_SOURCE, cmemsKind, cmemsSlot } from './cmemsKind.js'
export type { CmemsSlot, CmemsSlotOptions, CmemsUpdate } from './cmemsKind.js'
