# Changelog

## 0.3.3 (2026-12-22)

- Takes `@oceanmetrics/places` 0.8.0 (the dependency is now `^0.8.0`, was `^0.7.0`): one places client in an app that
  takes 0.8.0 for its place colours (`@oceanmetrics/places/style`), not a second, nested 0.7.0 with its own index cache.
  The picker uses nothing new of it, so nothing here changes.

## 0.3.2 (2026-12-21)

- Fix (a phone): **the pager is in view while the table is.** In the phone layout the pane scrolls, the map a band above
  the table, and the pager (Previous, "Page 1 of 3", Next) came after the page's 100 rows, so the next page was reached only
  by scrolling through all of them. Now the pager sticks to the bottom of the pane as soon as the table is in view, over the
  rows (opaque, a line above it), and comes back to its own place after the last row, so no row stays under it. A collection
  of one page has no pager, so nothing sticks. The desktop layout is 0.3.1's (the pager is the list's last row, below the
  table's own scrolling box).
- **Previous and Next show the other page from its first row.** The table's own box goes back to its top (on the desktop
  0.3.1 kept the box's scroll, so Next showed page 2 as far down as page 1 had been scrolled); on a phone, where the pane
  scrolls, the pane goes back to the filter above the table when that is above the view.
- Regression tests on the stylesheet's rule (happy-dom lays nothing out) and on the page turn (`getBoundingClientRect`
  stubbed); checked in Chrome at 390×844 and 1280×900, in a box with no height, in a fixed-height dialog and with the
  Dashboards' host CSS, in both themes.
- Sizes: the entry 14,608 B gzip (14,513 at 0.3.1, budget 17,000), the map binding 2,788 (unchanged, budget 3,500), the
  package 31,355 (31,026, budget 36,000). No budget raised.

## 0.3.1 (2026-12-21)

- Fix (the Dashboards): **the map beside the table is no longer as tall as the table.** A collection's places split the
  pane into the map and the table, and the split was sized `calc(100% - 44px)` of a parent with no height, so it took the
  table's own height: with 100 rows a page the map pane grew to about 3,800 px and the whole pane scrolled, the map, the
  filter and the pager with it. On a phone the band above the table was 30% of that (about 1,500 px). Now the places view
  fills the picker's height (`--om-place-picker-height`, as before): beside the table the map is the height of the pane, the
  table scrolls in its own box with its header and the pager in view, and the pane keeps at least 16rem (a shorter picker
  scrolls the rest). On a phone the pane scrolls as before, the map a band of 8rem to 12rem above the table (25% of the
  screen's height). A host with a fixed height (the Atlas's dialog) looks the same at rest; the map and the pager now stay
  in view. The Dashboards' own rule on `::part(map)` (a sticky map with its own height) still works and is no longer
  needed. Regression tests on the stylesheet's rules (happy-dom lays nothing out); checked in Chrome at 1280×900 and
  390×844.
- New properties: `--om-place-picker-map-height`, the map's height beside the table (default: the pane's, never more), and
  `--om-place-picker-map-band`, the band's height on a phone (default `clamp(8rem, 25dvh, 12rem)`).
- Sizes: the entry 14,513 B gzip (14,480 at 0.3.0, budget 17,000), the map binding 2,788 (unchanged, budget 3,500), the
  package 31,026 (30,849, budget 36,000). No budget raised.

## 0.3.0 (2026-12-21)

Takes `@oceanmetrics/places` 0.7.0 (the dependency is now `^0.7.0`): the one place search of every app, and its total.

- The search hits are **ranked by the client's new rules**, the places page's: the best match first and one typo forgiven,
  so `montery` finds Monterey Bay; a near-miss (`reef` and a "Reed Point") comes after every true match; a query whose
  first word starts a word but whose other words do not now ranks below a place where every word starts a word (the
  places package's CHANGELOG, 0.7.0, lists each change).
- The search says **how many places match in all**: "8 of 250 places · 1 collection" (`foundWords(places, collections,
  total)`), when the client has `searchWithTotal` (`@oceanmetrics/places` 0.7.0). It counts only the places the picker
  would show (the collections it offers, the kinds it asks for: new rule `offersHit`, the client's `keep`), each once
  however many collections hold it. A client without it (a host's own, or an older one) says "8 places", as before. The
  picker has no "show more"; `limit` still sets how many hits it shows. New rule `searchTotal(shown, limit, total)`.
  `PlacesClient.searchWithTotal` is optional.
- Fix (the Atlas): **a whole collection is lit on the map.** `bindPickerMap` lit only the place ids of `value`, so a
  collection chosen whole (`coll:<slug>`, `choose-all="collection"`) showed none of its places as chosen while every row
  of the table was ticked. It now lights every place of the shown collection when `value` holds it whole, the same way
  as ids (feature state `on`), in `addLayers: false` mode too, and a place dropped from it goes dark. New element method
  `placeIds(slug)` (the ids of a collection's places, null until the index is read), optional in `PickerLike`; new rule
  `litIds(value, shown, idsOf)`. The binding draws the states again when the picker's view says the collection's places
  are read. An Atlas that sets `max` high to choose every place one by one can use `choose-all="collection"` instead.
- Sizes: the entry 14,480 B gzip (14,307 at 0.2.0, budget 17,000), the map binding 2,788 (2,671, budget 3,500), the
  package 30,849 (29,928, budget 36,000). No budget raised.

## 0.2.0 (2026-12-21)

The five gaps the Atlas worked around when it adopted the element (atlas #17, Atlas 0.14.0), closed in the package so the
Dashboards and the places page need no adapters. 0.1.0 behaviour is the default: every addition is opt-in.

- New: the **start entry**. `focus-slug` (attribute; `focusSlug` property) names the chooser's entry that is its tab stop,
  and `focus()` moves the focus into the picker: that entry on the chooser, "All collections" on a collection's places, the
  search box while it is in use. It waits for the manifest, and tries again for up to 30 frames while the picker cannot take
  the focus (a host's dialog not open yet).
- New: the **drawn mark**. `drawn` (attribute with commas, or property: slugs and ids, old ones read as new) marks the
  chooser's entries, the search's hits and the table's rows the host's map draws, in words (`drawn-label`, default
  `drawn`; a dashed outline in the brand colour, never a colour alone). In a row the mark is inside the checkbox's label.
- New: the **fallback** collection. `fallback` (a layers.json row; only `slug` is required) is offered when the manifest
  cannot be read (the picker says so, "Only <title> is offered", with Try again) or does not list its collection; the start
  `collection` opens on it. `collectionOf` and `offeredCollections` take such a row (`LayerLike`); new rule `withFallback`.
- New: **whole collections**. With `choose-all="collection"`, Choose all (no filter) chooses the collection as one entry,
  `coll:<slug>` (the rule form of `@oceanmetrics/catalog/report`): one chip ("All 285 of ..."), one entry against `max`, its
  places one by one leave. Unticking a row of it, or "Drop the N shown", sets it place by place again when that fits `max`,
  else it stays and the footer says why; Choose none drops it. A `coll:` entry in `value` is read in either mode (`coll:places`
  is `coll:noaa_sanctuaries`). New `selectionByCollection` (`{ [slug]: { all, ids } }`) and `byCollection` in the change
  event; `ids` and `places` stay flat (one per chip; a whole collection's place has `all: true`). New rules `WHOLE_PREFIX`,
  `wholeEntry`, `wholeSlug`, `canonicalEntry`, `byCollection`, `chooseWhole`, `expandWhole`, `wholeWords`, `selectionWords`,
  `splitWords`; `parseIds` reads `coll:` entries.
- `bindPickerMap`: `addLayers: false` adds and removes nothing on the map; `onstyle(style)` and `binding.style()` give the
  shown collection's `{ sourceId, source, layers }` (new rule `pickerStyle`) for the host's own style, and the binding sets
  the feature states once the map holds that source (by id and url). `fit: false` never calls `fitBounds`. `addSource`,
  `addLayer`, `removeSource`, `removeLayer` and `fitBounds` are optional in `PickerMapLike` for such a map. The source carries
  the collection's credit: `PickerCollection.attribution` (the manifest's `attribution_html`, else its `attribution`),
  `PickerMapSpec.attribution`, `pickerSource` writes it.
- **Tab order**: the chips now come before the `actions` slot in the footer, so the host's own buttons are the last tab
  stops and a host's dialog that traps Tab by its light-DOM controls reaches the chips (it wrapped before them in 0.1.0).
  The chips are `part="chips"`, each `part="chip"`; the order is in the README ("Keyboard"). The footer lays out the count and
  the chips on the left, the host's actions on the right. A focused chip's ring is no longer cut by the chips' scroller
  (padding inside it), and the scroller is a little taller on a phone, where two 40 px chips did not fit.
- 129 tests (102 at 0.1.0). 14.3 kB gzip bundled (`define`, budget 17 kB), the map binding 2.7 kB (budget 3.5 kB), `dist`
  29.9 kB (budget 36 kB): no budget raised.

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
