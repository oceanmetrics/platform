# Changelog

## 0.1.0 (2026-12-21)

The Atlas's place picker (`oceanmetrics/atlas` `src/lib/placePicker/` and its hosts at 4d0ac057, atlas #9 and #16), lifted
into a framework-free custom element so every app can choose places from the gazetteer the same way. The Atlas is
unchanged; it can switch to this package after the release.

- New: `<om-place-picker>` (`@oceanmetrics/places-ui/define`, or `definePlacePicker(tag?)`), reading the gazetteer through
  `@oceanmetrics/places` (a dependency, loaded with `import()` when the element connects; the places index only on first
  need). It shows:
  - the collections grouped by theme (from `place_type`), or by authority (`group-by="authority"`), each a button with
    its number of places, its kind of place and how many of its places are chosen;
  - one search over places and collections: one hit per place in the copy the picker offers (the sanctuary collection's
    first), "Also in N other collections" with their titles, and the collections that match;
  - a collection's places as a table: filter by name or id, Chosen only, Choose all / Choose the N shown, Choose none,
    100 rows a page, the area of each place;
  - the chosen places as chips with ×, and how many are chosen.
- The selection is place ids: in as `value` (attribute or property; names may come with the property), out as
  `om-place-picker-change` (`{ ids, places, added, removed, notFit }`, cancelable; otherwise the element writes `value`).
- A cap: `max`, 50 by default (the Atlas's list since 0.13.0). Choose all fills to the cap and says how many did not fit.
- The sanctuaries: `noaa_sanctuaries`, ids `ONMS:<CODE>`; an old id or slug (`NMS:FKNMS`, `places`) is read as its new one
  through `@oceanmetrics/places/alias`, and the legacy collection is never offered beside the new one.
- The map is optional: a `map` slot laid out beside the table, and `@oceanmetrics/places-ui/map` `bindPickerMap(picker, map)`,
  which draws the shown collection's PMTiles on a MapLibre map the host passes in (feature states for chosen and hover; a
  click chooses, the pointer lights the row; the map frames a collection and a row's place). MapLibre is never imported.
  `om-place-picker-view`, `-hover` and `-show` give a host the rest.
- On a phone (narrower than 560 px): one column, 40 px targets, the id under the name, and a full-height sheet with Done
  while the search is in use (`sheet-full` reflected for a host's own sheet; `sheet="off"` leaves the layout to the host).
- Keyboard: ArrowDown from the search box into the hits or the collections, one roving tab stop each (the arrows, Home,
  End), ArrowUp back to the box, Escape clears the search without closing a host's dialog.
- Colours only in `tokens.ts` (`--om-place-picker-<role>`, the host's semantic tokens, the brand pair); text at 4.5:1 on the
  picker, the search box, a hovered row and the phone sheet in both themes (tested). `muted` is darker than timebar's in
  light (`#56727a`) and lighter in dark (`#98b4ba`): timebar's pair reads 4.2:1 on a hovered row and 4.0:1 on the sheet.
- Every rule is a pure function in `rules.ts` (exported) with its test. Added to the Atlas's: themes for the place types the
  gazetteer gained since (the Marine Regions layers, ProtectedSeas, the Navy, EPA; a test holds every type of the manifest
  of 2026-12-21 to a theme), `foldHits` over the client's own `search({ group: true, prefer })` rather than a second
  grouping, and `cssColor` (a published paint colour is written into a style only when it is a plain colour).
- 12.8 kB gzip bundled and minified (`define`, budget 17 kB); the client chunk is `@oceanmetrics/places`' own and lazy. The
  map binding 2.5 kB (budget 3.5 kB). The package's `dist` totals 25.9 kB (budget 36 kB).
