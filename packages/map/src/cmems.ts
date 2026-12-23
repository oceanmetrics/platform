// @oceanmetrics/map/cmems: the `cmems` kind of the layer slot, Copernicus Marine's own WMTS tiles of its global monthly
// products under an app's places (README "Copernicus Marine tiles"), and since 0.6.0 of any product read at run time. its own entry so an app that never draws one pays
// nothing for it; like the rest of the package, free of side effects and of a run-time maplibre-gl import.
export {
  addCmemsProduct, CMEMS_KIND, CMEMS_PRODUCTS, CMEMS_VARIABLES, cmemsChoices, cmemsGroup, cmemsKey, cmemsLayerOf, cmemsProductOf, GRID_TO_CMEMS, gridToCmems,
  isCmemsLayer, SERVER_DRAWN_LINE, withCmemsChoices, cmemsLeftOut, isSeaIce, seaIceCanReach, SEA_ICE_NORTH, SEA_ICE_SOUTH,
} from './cmemsChoices.js'
export type { CmemsMenuPlace, CmemsProduct, CmemsProductLayers, CmemsVariable, LatBox, LayerChoice } from './cmemsChoices.js'
export {
  clickLine, CMEMS_VIA, cmemsCredit, cmemsLegendLine, cmemsTitle, datasetRole, datasetsOf, dayOf, grainOf, interimOf, levelOf, levelText, monthOf, monthWords,
  moveLine, nearestElevation, paletteWords, periodWords, pickDataset, pickDay, scaleText, stepOf, TILE_OPACITY, tileMaxZoom, UNKNOWN_STEP, wmtsTime,
} from './cmemsLayer.js'
export type { DatasetRecord, DayRecord, MonthPick } from './cmemsLayer.js'
// a product read at run time (0.6.0): any product a person names, its monthly and daily layers from its own capabilities
export {
  buildCmemsProduct, CMEMS_STAC, cmemsProductChoices, mapLayers, PRODUCT_ID, productInfo, productPageUrl, productProblem, productRole, productStacUrl,
  productVariables, readCmemsProduct,
} from './cmemsProduct.js'
export type { CmemsProductInfo, CmemsProductRead } from './cmemsProduct.js'
// the units in words: a module of their own (0.4.1), so a host that imports them with the menu does not load the layer's rules
export { unitText } from './cmemsUnits.js'
export {
  allLayers, capabilitiesUrl, CMEMS_MISSING, CMEMS_PALETTES, cmemsDraws, cmemsProblem, daysOf, exceptionText, familyOf, featureInfoUrl, featureValue, layersOf, legendRamp,
  legendUrl, monthsOf, paletteOf, styleFor, tilePixel, tileTemplate, withStyleRange, WMTS_HOST, WMTS_URL,
} from './cmemsWmts.js'
export type { DayRange, WmtsLayer } from './cmemsWmts.js'
export { CMEMS_SOURCE, cmemsKind, cmemsSlot } from './cmemsKind.js'
export type { CmemsSlot, CmemsSlotOptions, CmemsUpdate } from './cmemsKind.js'
// what an app's layer control needs of a Copernicus Marine layer (0.7.0, moved from the places site): one capabilities read a
// product for the page, a product read once and registered, its layers as choices, the months and depths, the depth select,
// the menu after the grids and where the data is
export {
  capsFetch, cmemsHidden, cmemsInfo, cmemsMenu, cmemsProductMenu, cmemsSources, cmemsSpan, cmemsSpec, depthKey, depthLabel, depthValue, ensureCmemsProduct,
  pageCapsFetch, withoutReplaced,
} from './cmemsControl.js'
export type { CmemsInfo } from './cmemsControl.js'
