// @oceanmetrics/timebar: <om-timebar>, the time bar of a map (the place's record under the map, the scrubber, Play,
// Latest, Record high and low), framework-free. the element is element.ts; every rule it draws is in rules.ts.
export { NARROW_AT, OmTimebar, PLAY_CALM_MS, PLAY_MS, SEND_MS, defineTimebar, schemeOf } from './element.js'
export type { RecordRow, TimebarChangeDetail, TimebarPlayDetail, TimebarStatus } from './element.js'
export * from './rules.js'
export { TOKENS, tokenDecl } from './tokens.js'
export type { Role } from './tokens.js'
