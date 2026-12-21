# @oceanmetrics/timebar

The time bar of an Ocean Metrics map: `<om-timebar>`, a framework-free custom element in Shadow DOM. It shows the place's
record of the layer under the map as a chart, with a cursor at the map's date. On the chart, marks show the record high,
the record low, the latest value and any bookmarks the app adds; each mark is a button that moves the map's date there.
Under the chart it has ◀ Play ▶, a Step choice, Latest, and Record high and Record low, plus a window over the whole
record. The same ◀ Play ▶ and a slider can also sit over the map's bottom edge.

It was lifted from the places page (`oceanmetrics/places` `web/src/lib/TimeBar.svelte`, 2026-12-20), so that every app
with a map under a date steps through time the same way.

```ts
import '@oceanmetrics/timebar/define'      // registers <om-timebar> (once; a no-op without custom elements)
// or
import { defineTimebar } from '@oceanmetrics/timebar'
defineTimebar()                            // or defineTimebar('om-time') for another tag
```

```html
<div id="map"></div>
<om-timebar onmap="#map" t="2026-08-15" unit="°C" place="Florida Keys"
            label="Sea surface temperature from Coral Reef Watch"
            marks='[{"t":"2023-08","label":"2023 bleaching"}]'></om-timebar>
```

```ts
const bar = document.querySelector('om-timebar')!
bar.record = rows                                    // [{ date, value | mean_wt | mean, sd? }], e.g. a statistics parquet
bar.addEventListener('om-timebar-change', (e) => {   // the date chosen: re-slice the map
  map.setDate(e.detail.t)                            // yyyy-mm-dd, or null for the latest step
})
map.on('drawn', (t) => bar.setAttribute('drawn', t ?? 'latest'))   // Play steps on once the map has drawn the step
```

The element never slices or fetches anything: the host hands it a record (or the dataset's steps) and answers its
events. There is no framework, no external font or stylesheet and no network request. It is 13.5 kB gzip bundled and
minified (see "Size").

## Attributes

| attribute | default | what it does |
|---|---|---|
| `t` | absent: the latest step | the map's date: `yyyy-mm-dd`, `yyyy-mm` or `yyyy` (a year or a month stands on the first step inside it, as the map draws it), or an instant. The element sets it on a move unless `om-timebar-change` is cancelled |
| `latest` | absent | the day of the dataset's latest step, when the server has one the record does not (a record a few days behind). Without `t`, the bar stands on it and says the record's nearest step |
| `drawn` | absent: Play does not wait | the `t` the map has drawn (`latest` for the latest step). Play steps on only once `drawn` is the step it stands on |
| `problem` | absent | set when the map's slice failed: Play stops |
| `unit` | none | the record's unit, after every value (`°C`) |
| `label` | none | the layer's title, in the chart's alt text and the no-record sentence |
| `place` | none | the place's name, likewise |
| `status` | absent: from the record | `loading` ("Reading the place's record…"), `error` (with `message` and a Try again button), `none` (no series for the place), `categorical` (classes, not charted) |
| `message` | none | the error's words, with `status="error"` |
| `first`, `last`, `step` | none | a dataset known by its extent alone: its first and last day and its ISO step (`P1D`, `P8D`, `P1M`). The bar walks those steps when there is neither a record nor `steps` |
| `onmap` | absent | a CSS selector of the map's frame. The ◀ Play ▶ controls, a slider and the date sit over its bottom edge, in a `div.om-timebar-onmap` with its own shadow root, appended to that frame. The frame must be positioned (MapLibre's container is). Page CSS on `.om-timebar-onmap` moves it |
| `carried-from` | none | the earlier place id the record was computed under. Shown under the chart |
| `theme` | absent | `light` or `dark` pins the scheme. Absent: the page's `<html data-theme>` (watched), else `prefers-color-scheme` |
| `narrow-at` | `560` | the bar's own width in px below which it takes the phone layout (40 px targets) |
| `marks` | none | the app's bookmarks on the chart, as JSON: `[{"t":"2016-08","label":"2016 bleaching"}]` (see "Marks"). A value that is not a JSON array draws no bookmark |
| `no-marks` | absent: the marks are drawn | turns off the record's own marks (record high, record low, latest value). The app's `marks` are still drawn |

## Properties, methods, events

- `el.record` sets the place's record. It takes rows (`{ date, value?, mean_wt?, mean?, sd? }`: `value`, else the
  area-weighted `mean_wt`, else `mean`; a `date` may be a day, an instant, a `Date`, milliseconds or whole days) or a
  `Series`. `null` means no record. Setting it starts the bar afresh (the window, Play).
- `el.steps` sets the dataset's own steps: days or instants, e.g. `@oceanmetrics/engine` `fetchTimeAxis(...).ts`.
  Without a record the controls walk these, and the slider runs along the latest year of them.
- `el.marks` sets the app's bookmarks as an array (`[{ t, label }]`). It writes the `marks` attribute as JSON; reading it
  gives the bookmarks the bar draws (`parseMarks`). `null` removes them.
- `el.play()`, `el.pause()` and `el.playing`.
- **`om-timebar-change`** (bubbles, composed, cancelable) has `detail: { t }`: the date chosen (`yyyy-mm-dd`), or `null`
  for Latest.
  - It is fired on a click (a button or a mark), on the release of a drag, or `SEND_MS` (250 ms) after the last of a run
    of key presses.
  - Unless a listener calls `preventDefault()`, the element then sets its own `t`.
  - A host with a router cancels the event and sets `t` from the route.
- **`om-timebar-play`** (bubbles, composed) has `detail: { playing }`.
- **`om-timebar-retry`** (bubbles, composed) is fired by the Try again button of `status="error"`.
- **slot `note`**: shown beside the no-record sentence, for the host's own offer (a button to a layer that has a
  record here).

## Marks

The chart carries marks at:

- the record high (⊤, set above its value);
- the record low (⊥, set below it);
- the latest value (a ring round it);
- each of the app's bookmarks (a ribbon, set above the value at its date).

The marks differ in shape, not in colour. Like the rest of the bar, they say where a value stands in the place's own
record, never that it is better or worse. A line under the chart names the shapes drawn ("Marks: ⊤ record high ·
⊥ record low · ○ latest value · bookmark").

- **On by default.** The record high, the record low and the latest value are drawn unless `no-marks` is set. A record that
  holds one value throughout has no high or low mark.
- **A button each.** Every mark is a native `<button>` with a name such as "Record high: 30.62 °C on 3 Aug 2025". The same
  words show beside it on hover and on keyboard focus, and Escape hides them until focus leaves.
- **A mark moves the date.** A click, Enter or Space moves the date to the mark's step at once, as Record high does. It stops
  Play and fires the same cancelable `om-timebar-change` (`{ t }`, the step's day). A polite live line says "Map date
  3 Aug 2025: Record high".
- **Order.** The marks sit in a group named "Marks on the record", in date order, after the chart in tab order and before
  the window's slider. The mark at the cursor has `aria-current="true"`. The chart's value text names any mark at the
  cursor ("3 Aug 2025: 30.62 °C · Record high").
- **Outside the window.** A mark outside the chart's window waits at the window's edge in the muted colour. Its name adds
  "(before the window)" or "(after the window)", and following it moves the window there.
- **Marks that would cover each other** are moved apart up or down, never sideways, so each mark keeps the x of its date.
  The record's own marks stay put and a bookmark moves. A mark under the cursor's "map:" flag stays inside the plot.
- **The app's bookmarks.** Set them with `marks` or `el.marks`. A bookmark's `t` is read as the map reads a date
  (`yyyy`, `yyyy-mm`, `yyyy-mm-dd` or an instant), so a month stands on the first step inside it.
  - A bookmark more than half a step outside the record is not drawn.
  - An entry without a readable `t` or without words in `label` is left out, and a value that is not JSON or not an array
    draws no bookmark.
  - At most `MAX_MARKS` (20) are drawn, and a label is cut to `MARK_CHARS` (80) characters.
  - A label is set as text, never as HTML.

The marks are drawn on the chart, so a bar without a record (the dataset's steps alone) has none.

## Keyboard

Every control is a native button, select or range input. The chart is a `role="slider"`: ← and → (↓ and ↑) move by the
Step choice, Home and End go to the window's ends, and the date is sent after a short pause. The marks come next in tab
order; Enter or Space on one moves the date to it. The window over the whole record is a slider too: ← and → move it by a
tenth of its length. The button over the map that shows the date scrolls the bar into view and focuses the chart.

## Styling

Colours come only from `src/tokens.ts`. Each role is the bar's own property `--om-timebar-<role>`, then the host's
semantic tokens, then the brand's `light-dark()` pair. So a page that already defines `--bg-card`, `--text-body`,
`--link`, `--sun` and so on (the places page, the indicators themes, the site) needs nothing, and a page with no tokens
still reads right in both themes.

| role | host tokens tried | used for |
|---|---|---|
| `bg` | `--bg-card`, `--bg-surface` | the bar |
| `border`, `edge` | `--border`, `--border-strong` | the bar's edge, the controls' outline |
| `text`, `strong`, `muted` | `--text-body`, `--text` / `--text-strong`, `--text-muted` | words, the date and readouts, captions and ticks |
| `brand`, `line` | `--brand-text` / `--link`, `--link` | a button's words, the place mean and its band |
| `action`, `on-action` | none | a pressed button: teal with white words in both themes |
| `tint`, `control`, `overlay` | `--bg-tint`, `--control-bg`, `--overlay-bg` | hover, the Step select, the controls over the map |
| `sun`, `focus` | `--sun`, `--focus` / `--focus-ring` | the cursor's dot, the window's band and the slider; the focus ring |

The marks are drawn in `strong` (in `muted` outside the window) with a halo in `bg`. Their labels use `strong` on `overlay`.

`--display` and `--mono` (the host's font stacks) set the date and the readouts. `--om-timebar-font` sets the rest
(default: inherited). The parts `bar` and `controls` are exposed. In both themes, words read at 4.5:1 on the bar, and the
line, the cursor and the focus ring at 3:1 (`test/tokens.test.ts`).

## Rules

Every rule the element draws is a pure function in `src/rules.ts`, and the package exports all of them:

- the series (`toSeries`, `stepDays`);
- the cursor (`cursorOf`, `snap`, `mapDay`, `periodEnd`) and the moves (`move`, `jumpChoices`, `moveLabel`);
- `extremes` and the usual for the time of year (`fullYears`, `usualKey`, `usual`);
- the marks (`lastValue`, `parseMarks`, `recordMarks`, `spreadMarks`, `markLabel`, `MARK_WORDS`, `MAX_MARKS`, `MARK_CHARS`);
- the window (`PRESETS`, `presetWin`, `followWin`, `dragWin`, `winRange`);
- the scales and columns (`xOf`, `dayAt`, `valueAxis`, `timeTicks`, `columns`, `linePath`, `areaPath`);
- the steps without a record (`stepsSeries`, `extentSeries`, `reachRange`);
- `isDrawn` and the words (`readouts`, `chartKey`, `chartAlt`, `dateLabel`).

Statuses are statistical: a value is said relative to the place's own record, never as better or worse.

What changed from the places copy is in the CHANGELOG (0.1.0). It covers the month cursor, `isDrawn`, and the dark
caption colour. The statistics Item reader (`itemUrls`, `recordUrl`, the carry rule) stays in the places app: the
element is handed a series.

## Size

`npm run size` has two lines for this package:

- `timebar` is the gzipped sum of `dist/**/*.js`, comments included. It was 20 246 B on 2026-12-20 at 0.1.0 and 23 836 B
  on 2026-12-21 at 0.2.0, under a budget of 30 000 B.
- `timebar/define` is what a page fetches: `src/define.ts` bundled alone and minified by rolldown, gzip -9
  (`scripts/timebar-size.mjs`). It was 11 556 B at 0.1.0 and 13 484 B at 0.2.0 (the marks added 1 928 B), under a budget
  of 15 000 B, which is unchanged. Half of it is the rules: the chart's columns, ticks and words.

A page loads it when a layer is under the map, never in its first load.

## Tests

`npm test` from the repo root (the element tests run in happy-dom):

- `test/rules.test.ts`: every rule, on small synthetic series. These are the places page's cases, plus the month cursor
  regression, the steps without a record, and the marks (which steps, the bookmarks read defensively, the words, and
  moving apart marks that would cover each other).
- `test/element.test.ts`: the element in a DOM. It covers:
  - the record drawn, and the date sent after its pause;
  - a cancelled change, Latest, and Record high and low;
  - the marks: drawn by default, named, in tab order after the chart, moving the date with the same event, `no-marks`, the
    app's bookmarks by attribute and property, a bad value, the escaping, the edge of the window, Escape, the focus kept;
  - the chart and the window by keyboard;
  - Play, `drawn` and `problem`;
  - the steps and the extent without a record;
  - the host's states, the escaping, and the controls over the map;
  - the theme, the 390 px layout and the registration.
- `test/tokens.test.ts`: the fallback chain, the contrast in both themes, and no colour outside `tokens.ts`.
- `test/size.test.ts`: the bundle is one chunk under its budget.

## Licence

MIT, Copyright (c) 2026 Ocean Metrics LLC.
