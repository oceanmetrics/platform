# @oceanmetrics/places-ui

The place picker of the Ocean Metrics apps: `<om-place-picker>`, a framework-free custom element (Shadow DOM, no
framework, no font, no stylesheet to load) that lets a person choose places from the Ocean Metrics places gazetteer.
It reads the gazetteer through [`@oceanmetrics/places`](../places/) and holds no geometry.

- The gazetteer's collections, **grouped by theme** (Protection, Habitat, Energy, Boundaries, Ocean regions, ...), each
  with its number of places and its kind of place; `group-by="authority"` groups them by publisher instead.
- **One search** over places and collections. Places are **folded by place**: the copies of one place in several
  collections are one hit, in the copy the picker offers (the sanctuary collection's first), with "Also in N other
  collections" and their titles. The collections whose title, slug, kind or heading match are listed below. The hits are
  ranked by the gazetteer client's rules (`@oceanmetrics/places` 0.7.0: the best match first, one typo forgiven), and the
  picker says how many places match in all: "8 of 250 places · 1 collection".
- A collection's places as a **table**: filter by name or id, Chosen only, **Choose all** (or "Choose the 12 shown"),
  Choose none, 100 rows a page, the area of each place.
- A **cap**: at most 50 places by default (`max`). Choose all adds places in order until the list is full and says how
  many did not fit. With `choose-all="collection"`, Choose all chooses the **whole collection as one entry** (`coll:<slug>`,
  one chip), so all 285 EEZs are one entry rather than 285.
- The host can name a **start entry** (`focus-slug`, `focus()`), **mark** what its map draws (`drawn`, a mark in words), and
  give a **fallback** collection for when the gazetteer's list cannot be read.
- On a phone (the element narrower than 560 px), one column with 40 px targets, and a **full-height sheet** while the
  search is in use, with Done.
- The sanctuaries are the collection `noaa_sanctuaries` with ids `ONMS:<CODE>`. An old id (`NMS:FKNMS`) or slug
  (`places`) is read as its new one through `@oceanmetrics/places/alias`, and the legacy collection is never offered beside
  the new one.
- The map is **optional**: an app with its own map uses the list and the search alone, or binds its map with
  `@oceanmetrics/places-ui/map` (below).

Lifted from the Atlas's place picker (`oceanmetrics/atlas` `src/lib/placePicker/` and its hosts, atlas #9 and #16), its
rules with their tests. The Atlas uses it since Atlas 0.14.0 (atlas #17); 0.2.0 closes the five gaps it worked around there.

MIT. ESM and TypeScript. Version 0.3.3 (see [CHANGELOG.md](CHANGELOG.md)).

## Use

```sh
npm install @oceanmetrics/places-ui
```

```html
<om-place-picker value="ONMS:FKNMS,ONMS:CINMS" max="20">
  <button slot="actions" type="button">Apply</button>
</om-place-picker>
<script type="module">
  import '@oceanmetrics/places-ui/define'
  const picker = document.querySelector('om-place-picker')
  picker.addEventListener('om-place-picker-change', (e) => console.log(e.detail.ids, e.detail.places))
</script>
```

`import '@oceanmetrics/places-ui/define'` registers the element once. `definePlacePicker(tag?)` registers it under
another tag (a subclass, so two versions can live on one page). The module also loads in plain Node: the class then
extends an empty base and is never defined.

## Attributes

| attribute | value | default |
| --- | --- | --- |
| `value` | the chosen place ids, separated by commas (an id may hold a space: `BOEM:OCS-P 0562`); `coll:<slug>` is a whole collection (below). An old id or slug is read as its new one. The element writes it back after every change. | none chosen |
| `max` | the most entries that may be chosen, a whole number of at least 1 (a whole collection is one entry) | `50` |
| `choose-all` | `collection`: Choose all (no filter) chooses the whole collection as one entry, `coll:<slug>`; `places`: its places one by one, as 0.1.0 | `places` |
| `focus-slug` | the chooser's entry that is its tab stop and takes the focus on `focus()`, a slug (an old slug read as new); one not on offer is ignored | the first entry |
| `drawn` | collections (slugs) and places (ids) the host's map draws, separated by commas: each gets a mark in words | none |
| `drawn-label` | the words of that mark | `drawn` |
| `collection` | the collection to open on (its places), a slug; an old slug is read as its new one | the collections |
| `collections` | the collections offered, slugs separated by commas or spaces | every listed collection |
| `kinds` | the kinds of place offered: `polygon`, `line`, `point`, separated by spaces | `polygon` (areas) |
| `group-by` | `theme` (from each collection's `place_type`) or `authority` (its publisher, from `source_link`) | `theme` |
| `base` | the gazetteer root, when the page does not set a `client` | `@oceanmetrics/places`' default client |
| `limit` | the most search hits shown | `8` |
| `label` | the words over the search box | `Choose places` |
| `theme` | `light` or `dark`; else the page's `<html data-theme>` (followed when it changes), else the OS | |
| `narrow-at` | the width in px below which the phone layout is taken | `560` |
| `sheet` | `off`: never take the full-height sheet itself (the host's own sheet reacts to `sheet-full`) | `auto` |
| `mapped` | there is a map for the picker's places (set by `bindPickerMap`): the rows offer "Show on the map" | |
| `sheet-full` | **set by the element**: it is in the phone layout and the search is in use. A host's own sheet can stand full with `.sheet:has(om-place-picker[sheet-full])`. | |

## Properties and methods

| name | |
| --- | --- |
| `value` | the chosen entries (`string[]`): place ids, and `coll:<slug>` for a whole collection. Set it to entries, or to `{ id, name?, collection? }` objects to show the names at once. No event. |
| `places` | the chosen places as `{ id, name, collection }`. A name is the id until the places index is read, unless the host gave it. A whole collection is `{ id: 'coll:<slug>', name: <its title>, collection: <slug>, all: true }`. |
| `selectionByCollection` | the selection by collection, `{ [slug]: { all, ids } }`: `all` when the whole collection is chosen, `ids` the places of it chosen one by one; a place whose collection is not known is under `''` |
| `drawn` | the `drawn` list (`string[]`); set it to slugs and ids (an iterable, or a string with commas). The marks follow at once. |
| `fallback` | a layers.json row (`{ slug, title?, n?, geom_type?, place_type?, pmtiles?, source_layer?, paint?, attribution? }`) offered when the manifest cannot be read (the picker says so, with Try again) or does not list its collection. Set it before the element connects. |
| `focusSlug` | the `focus-slug` attribute |
| `focus(opts?)` | move the focus into the picker: the chooser's start entry (`focus-slug`, else the entry used last, else the first), "All collections" on a collection's places, the search box while it is in use. Before the manifest is read it waits for it; while the picker cannot take the focus (a host's dialog not open yet) it tries again for up to 30 frames. |
| `client` | the gazetteer client: `@oceanmetrics/places`' default client, `createClient({ base })`, or anything with `listLayers()`, `loadIndex()` and `search()`. Set it before the element connects to keep it from reading the default. A client that also has `searchWithTotal()` (`@oceanmetrics/places` 0.7.0) lets the search say "8 of 250 places"; without it the picker says "8 places", as before. |
| `offered` | the collections on offer (`PickerCollection[]`), `[]` until the manifest is read |
| `collection` | the collection whose places are shown, `null` on the collections |
| `placeIds(slug)` | the ids of a collection's places as its table lists them (of the kinds offered), `null` until the places index is read. The map binding lights them all when the collection is chosen whole. |
| `open(slug)` | show a collection's places; `false` when it is not on offer |
| `showChooser()` | back to the collections |
| `search(q)` | fill the search box and run the search (a host's own search entry) |
| `toggle(id, { name?, collection?, listed? })` | choose or drop one place and fire the change; `false` when the list is full, the change was cancelled, or (with `listed`) the collection shown does not list the place. The table turns to the row's page. |
| `hover(id \| null)` | light a place's row and scroll it into view (the place under the pointer on a map) |
| `clear()` | drop every chosen place (fires the change) |

## Events

All bubble and cross the shadow boundary (`composed`).

| event | detail | |
| --- | --- | --- |
| `om-place-picker-change` | `{ ids, places, added, removed, notFit, byCollection }` | `ids` are the entries, as `value`; `byCollection` as `selectionByCollection`. **cancelable**: a host that keeps the selection itself calls `preventDefault()` and sets `value`; otherwise the element takes the change and writes `value`. `notFit` counts the places Choose all left out. |
| `om-place-picker-view` | `{ view, collection, bounds }` | `view` is `chooser`, `places` or `search`; with `places`, the collection shown and, once its places are read, the box that frames them (`[[w, s], [e, n]]`, east may pass 180) |
| `om-place-picker-hover` | `{ id, collection }` | the row under the pointer or focused, `null` when none |
| `om-place-picker-show` | `{ id, collection, bounds }` | "Show on the map" of one row (`id`), or "Show all on the map" (`id` null) |

## Slots

| slot | |
| --- | --- |
| `map` | a map element, laid out beside the table (above it on a phone) while a collection's places are shown: the height of the pane, the table scrolling beside it; on a phone a band above the table. Give it `width:100%;height:100%`; `--om-place-picker-map-height` and `--om-place-picker-map-band` set its height (Theming). |
| `actions` | the host's own buttons in the footer (Apply, Cancel) |

## Whole collections

With `choose-all="collection"`, Choose all in a collection's table (with no filter) chooses the collection as **one entry**,
`coll:<slug>` (the rule form of `@oceanmetrics/catalog/report`, so a Dashboards selection reads it as is): one chip ("All 285
of Exclusive Economic Zones"), one entry against `max`, its places one by one leave the selection, and `byCollection` says
`{ all: true }`. Its rows stay ticked. Unticking one of them, or "Drop the N shown", sets the collection place by place
again, all but those; when that would pass `max` the whole collection stays chosen and the footer says why. Choose none
drops it. Without the attribute Choose all is as in 0.1.0, but a `coll:` entry the host puts in `value` is still read as the
whole collection. The flat payload stays: `ids` and `places` list the entries, one per chip.

## A map, or none

Without a map the picker is the search and the table. With one, the picker and the map are kept in step both ways by
`bindPickerMap` (`@oceanmetrics/places-ui/map`, 2.7 kB gzip). It draws the shown collection's PMTiles on a MapLibre map you
pass in, the chosen places and the row under the pointer lit by feature state (`on`, `hover`), so a collection of thousands
of places costs a state per chosen place and never a restyle. A whole collection (`coll:<slug>`) is lit place by place, every
place of it (`placeIds`), once the places index is read; in `addLayers: false` mode too. A click on a place chooses it (a place of the tiles the list
does not hold is not chosen), the place under the pointer lights its row, and the map frames a collection when it is shown
and a row's place on "Show on the map". MapLibre is never imported: the map is yours, and so is the `pmtiles://` protocol
(`registerPmtiles` of `@oceanmetrics/places`, once per page). Raster and derived collections (the Marine Regions reference
layers, the FAO high seas) have no PMTiles of ours: the binding draws nothing for them and the table still chooses.

```ts
import maplibregl from 'maplibre-gl'
import * as pmtiles from 'pmtiles'
import { registerPmtiles } from '@oceanmetrics/places'
import '@oceanmetrics/places-ui/define'
import { bindPickerMap } from '@oceanmetrics/places-ui/map'

registerPmtiles(maplibregl, pmtiles)
const picker = document.querySelector('om-place-picker')
const map = new maplibregl.Map({ container: picker.querySelector('[slot=map]'), style })   // or the app's own map
map.on('load', () => {
  const binding = bindPickerMap(picker, map, { beforeId: 'place-labels' })
  // binding.destroy() takes the layers and listeners off the map
})
```

`bindPickerMap(picker, map, { colors, beforeId, padding, rowPadding, scheme, addLayers, onstyle, fit })`: `colors` overrides
the paint (`line`, `fill`, `chosen`, `hover`; a collection's own published colours at rest, the brand's sun for chosen);
`padding` (28) and `rowPadding` (48) are the px around a framed collection and place. The source carries the collection's
credit (`attribution`: the manifest's `attribution_html`, else its `attribution`) for the map's attribution control. The
rules (`pickerSource`, `pickerLayers`, `pickerStyle`, `hitQueries`, `placeOfFeatures`, `litIds`, `stateChanges`, `specOf`, `paintOf`)
are exported for a host that draws on its own terms. The binding follows the picker's `value` attribute, so a selection the
host sets is drawn too, and draws its layers again after a new style (a theme flip).

An app whose map rules forbid adding layers to a live map, or moving it on its own:

- `addLayers: false`: the binding adds and removes nothing. `onstyle(style)` is called (also once at bind time) with the shown
  collection's `{ sourceId, source, layers }`, or `null`, whenever it changes, and `binding.style()` returns it in the scheme of
  now; the host puts them in its own style. The binding still sets the feature states (chosen, hover), once the map holds a
  source of that id and url (on `styledata`), and still answers the pointer and clicks on those layers. `destroy()` leaves the
  host's style alone.
- `fit: false`: the binding never calls `fitBounds`; the host frames on `om-place-picker-view` (`bounds`) and
  `om-place-picker-show` itself.

```ts
const binding = bindPickerMap(picker, map, {
  addLayers: false, fit: false,
  onstyle: (s) => map.setStyle(withPickerLayers(baseStyle, s)),   // the app's own style composition
})
```

## Reading the gazetteer

The element imports `@oceanmetrics/places` with `import()` when it connects (an app that already imports the client shares
the chunk), then reads `layers.json` (a few kB). The places index (`places_index.parquet`, about 5 MB, one GET) is read on
the first search, the first collection opened, or the first focus in the search box, never on page load. Until then the
chips of a `value` set by id show the ids; set `value` with names to show them at once. A manifest or index that cannot be
read says so where it is needed, with Try again.

## Keyboard

- The search box: ArrowDown goes to the first hit (or the first collection); Escape clears the search and stops there, so
  a host's dialog stays open.
- The hits and the collections are each one tab stop (a roving tab stop): the arrows, Home and End move along them; ArrowUp
  from the first goes back to the search box; Enter or Space chooses a hit or opens a collection.
- A collection's places: "All collections" takes the focus when they open and gives it back to their entry; each row is a
  checkbox with the place's name as its label.
- A chip's × removes the place, and the focus goes to the next chip.
- `focus()` puts the focus on the chooser's start entry (`focus-slug`).
- **Tab order** (the flat tree): the search box (and Done on the phone sheet), then the view (the hits and the collections
  found; the chooser's one stop; or on a collection's places All collections, Show all on the map, the `map` slot, the
  filter, Chosen only, the bulk buttons, the table and the pager), then the chips
  (`part="chips"`, each `part="chip"`), then the `actions` slot. The host's own buttons are the last stops, so a host's dialog
  that traps Tab by its own (light DOM) controls wraps after the chips, not before them; a host with no `actions` that puts
  its buttons after the element gets the same.

## Theming

Colours come only from `src/tokens.ts`. Each role reads `--om-place-picker-<role>`, then the host's semantic tokens of the
same role (`--bg-card`, `--text-muted`, `--link`, `--focus`, ...), then the brand pair through `light-dark()`, so a page
with no tokens still reads right in both themes. Words read at 4.5:1 on the picker, the search box, a hovered row and the
phone sheet in both themes, the focus ring at 3:1 (tested). Other properties: `--om-place-picker-height` (32rem),
`--om-place-picker-font`, `--om-place-picker-z` (the sheet's z-index, 1000); `part`s: `picker`, `head`, `map`, `footer`,
`chips`, `chip`.

The layout of a collection's places: the picker is `--om-place-picker-height` tall, and its places view fills it. Beside the
table the map is the height of the pane (at least 16rem; a shorter picker scrolls the rest) and the table scrolls in its own
box, its header and the pager in view. On a phone the pane scrolls, the map a band above the table, and the pager sticks to
the bottom of the pane while the table is in view (since 0.3.2). Previous and Next show the other page from its first row.
Two properties tune the map:

| property | | default |
| --- | --- | --- |
| `--om-place-picker-map-height` | the map's height beside the table, at the top of the pane; never taller than the pane | the pane's height |
| `--om-place-picker-map-band` | the band's height above the table on a phone | `clamp(8rem, 25dvh, 12rem)` |

```css
om-place-picker { --om-place-picker-height: min(36rem, 62dvh); --om-place-picker-map-height: 22rem; --om-place-picker-map-band: 10rem }
``` The drawn mark is the brand colour's words in a dashed outline; a whole collection's chip has a double outline
and bold words (both say it in words too).

## Size

What a page fetches at once, bundled and minified (`scripts/places-ui-size.mjs`): 14.6 kB gzip (budget 17 kB) for the
element, its stylesheet, the theme file, the rules and the alias (12.8 kB at 0.1.0; 0.2.0 adds the start entry, the drawn
marks, the fallback and whole collections, 14.3 kB; 0.3.0 the search's total; 0.3.1 the split's layout, 14.5 kB; 0.3.2 the
pager on a phone, 14.6 kB). The gazetteer client is a chunk of its own (99 kB gzip with hyparquet and its compressors,
`@oceanmetrics/places`' own size), loaded on first need. The map binding is 2.8 kB (budget 3.5 kB). The package's `dist`
totals 31.4 kB with comments (budget 36 kB). No budget was raised for 0.2.0, 0.3.0, 0.3.1 or 0.3.2.

## Develop

```sh
npm run build                                   # from the repo root: status and places first, then every package
npx vitest run packages/places-ui               # rules, element (happy-dom), map binding, tokens, size
node scripts/places-ui-size.mjs
```

The element tests use a stub client over synthetic rows, and the real `@oceanmetrics/places` client over the places
package's own fixtures (`packages/places/test/fixtures/fx_alias`: the sanctuaries before, during and after the one
sanctuary collection).
