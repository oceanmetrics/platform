// `@oceanmetrics/map/ramp` (0.5.0): the colour scale under a map, its rules and the <om-ramp> element (not registered:
// `@oceanmetrics/map/ramp/define` does that). the palettes are this package's (ramps.ts)
export { flipRamp, isReversed, rampGradient, rampKindOf, rampLabel, rampMenu, rampNumber, RAMP_NARROW, rampTickCount, rampTicks, rampTicksFit, rampWords } from './rampScale.js'
export type { RampGroup, RampOption, RampTick } from './rampScale.js'
export { OmRamp, defineRamp } from './rampElement.js'
export type { PaletteChangeDetail, ScaleChangeDetail } from './rampElement.js'
export { RAMPS, RAMP_IDS, rampHex, parseRamp, defaultRampFor } from './ramps.js'
export type { Ramp, RampKind } from './ramps.js'
