// @oceanmetrics/map/layers: the data layer under a map (map 0.7.0, README "The data layer"), the rules the places page and
// the Atlas share for it, moved from the places site with their tests and words: the gazetteer's ERDDAP grids as an app
// reads them, the link keys (`layer=`, `src=`, `pal=`, `lvl=`), the layer menu and what fits a place, the period control and
// the legend line, where the data is, a layer added from a URL, and the words of a clicked cell. its own entry, free of side
// effects and of imports beyond this package; never imported by the package index. five modules, so a host's bundler can
// put each where it is used: layersData and layersLink in a first load, layersMenu with the control, layersPaste with the
// paste form (it imports neither of the first two: `LayerRules` are handed in), layersCell with the map. what Copernicus
// Marine's layers need of the control (the months and depths, the depth select, the product read once) is in
// `@oceanmetrics/map/cmems`, so the tile kind stays in its own chunk.
export {
  axisSteps, boxCells, boxesMeet, capital, datasetMissing, erddapCollectionUrl, erddapEntries, gridCredit, gridKeyParts, gridTitle, gridVia, hostOf,
  isAuxVariable, layerTitle, loadErddapLayer, loadErddapLayers, MAX_LOBE_CELLS, MAX_SLICE_CELLS, MISSING_DATASET, overBudget, periodLabel, periodOf,
  problemText, producersOf, saysDatasetMissing, stageLine, stepDate, stepKind, stepLabel, toErddapLayer, unitLabel, withRetries,
} from './layersData.js'
export type { Box, ErddapCollection, ErddapLayer, GridProgress, GridStage, GridVariable, StepPick } from './layersData.js'
export { LEVEL_PARAM, PAL_PARAM, parseDepth, parseLayerParam, parsePal, parsePeriod, parseSrc, SRC_PARAM } from './layersLink.js'
// the colour scale's link key (map 0.9.0): its own module, so a first load reads `scale=` without the scale's words
export { formatScale, parseScale, SCALE_PARAM } from './scaleLink.js'
export type { ScaleChoice, ScaleMode } from './scaleLink.js'
export {
  atLabel, controlValue, fits, gridBands, gridExtentsUrl, hiddenCount, LAYER_RULES, layerChoices, legendLine, readGridBands, sourceLinks, variableLabel,
} from './layersMenu.js'
export type { GridBands, LayerChoice, LegendLike, PlaceFit, SourceLink } from './layersMenu.js'
export {
  atLevel, depthChoices, erddapReader, layerSrc, LAYER_URL_HINT, levelAt, levelChoices, levelDepth, levelLabel, levelValue, loadUrlLayer, NO_PRODUCT,
  readingLine, readPaste, toUrlLayer, urlChoices, urlNote, urlQuery,
} from './layersPaste.js'
export type { CmemsPaste, ErddapEngine, ErddapReader, LayerRead, LayerRules, LayerSrc, Pasted, UrlLayer } from './layersPaste.js'
export { cellNumber, cellWords, latLonText, shareText, tileCellLines } from './layersCell.js'
export type { CellWords, ClickedCell, TileValue } from './layersCell.js'
export { parseLayerUrl } from './layerUrl.js'
export type { LayerSource, LayerUrl } from './layerUrl.js'
