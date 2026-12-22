// `@oceanmetrics/places/style` (0.8.0): how a places layer is coloured, one implementation for every app that colours
// places (moved from the Atlas 0.11.0's boundary style, with its tests): the style and its link grammar (`styleLink.ts`),
// the palette, the defaults, the ramps and the paint (`styleRules.ts`), the control's words (`styleWords.ts`) and what
// each of its gestures does (`styleEdit.ts`). An app draws a style with `addLayer(map, slug, layerOptions(...))`, or
// composes its own MapLibre style from `stylePaint`. Not in the package index: an app that does not colour places pays
// nothing for it. Its ramps are `@oceanmetrics/map`'s, an optional peer this entry alone needs.
export * from './styleLink.js'
export * from './styleRules.js'
export * from './styleWords.js'
export * from './styleEdit.js'
export { PLACE_ID_PROPERTY, placeColourPaint, derivedColours } from './paint.js'
export type { PlaceColours } from './paint.js'
