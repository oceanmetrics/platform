// @oceanmetrics/places-ui: <om-place-picker>, the place picker of the Ocean Metrics apps (the gazetteer's collections by
// theme, one search folded by place, a collection's places as a table, a cap, a phone sheet), framework-free. the element
// is element.ts; every rule it draws is in rules.ts; the optional map binding is the `./map` subpath.
export { DEFAULT_LIMIT, OmPlacePicker, SEARCH_MS, definePlacePicker } from './element.js'
export type {
  PickedPlace, PlacePickerChangeDetail, PlacePickerHoverDetail, PlacePickerShowDetail, PlacePickerViewDetail, PlacesClient,
} from './element.js'
export * from './rules.js'
export { MAP_COLORS, TOKENS, tokenDecl } from './tokens.js'
export type { Role } from './tokens.js'
