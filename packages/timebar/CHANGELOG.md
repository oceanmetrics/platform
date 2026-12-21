# Changelog

## 0.2.0 (2026-12-21)

Marks on the chart (the audit's "Bookmarks on the time bar").

- New: marks on the chart at the record high (⊤), the record low (⊥) and the latest value (a ring). They are on by
  default; `no-marks` turns them off. They differ in shape, not in colour, and say where a value stands in the place's
  own record, never better or worse. A line under the chart names the shapes drawn.
- New: the `marks` attribute (JSON) and the `marks` property (an array) add the app's own bookmarks, drawn the same way
  as a ribbon: `marks='[{"t":"2016-08","label":"2016 bleaching"}]'`. A bookmark's `t` is read as the map reads a date.
  The value is read defensively: anything that is not a JSON array draws no bookmark, and an entry without a readable
  date or without words is left out. At most 20 are drawn, labels are cut to 80 characters and set as text. `no-marks`
  leaves the app's bookmarks drawn.
- Each mark is a native button, in a group named "Marks on the record", in date order, after the chart in tab order.
  - Its name and its label on hover and focus give the value and the day ("Record high: 30.62 °C on 3 Aug 2025"); Escape
    hides the label.
  - A click, Enter or Space moves the date to its step at once and fires the same cancelable `om-timebar-change`
    (`{ t }`) a move fires, stopping Play. A polite live line says the new date and the mark.
  - The mark at the cursor has `aria-current`, and the chart's value text names it.
- A mark outside the chart's window waits at its edge in the muted colour and says "(before the window)" or "(after the
  window)". Marks that would cover each other move apart up or down, never sideways, and none covers the cursor's flag.
- New rules, exported: `lastValue`, `parseMarks`, `recordMarks`, `spreadMarks`, `markLabel`, `MARK_WORDS`, `MAX_MARKS`,
  `MARK_CHARS`, and the types `Bookmark`, `Mark` and `MarkKind`.
- Unchanged for an app that sets nothing new, apart from the three marks: the attributes, the events and the keys of
  0.1.0 work as they did.
- 13.5 kB gzip bundled and minified (`define`, budget 15 kB unchanged; 11.6 kB at 0.1.0). The package's `dist` totals
  23.8 kB (budget 30 kB).

## 0.1.0 (2026-12-20)

The time bar of the places page (`oceanmetrics/places` `web/src/lib/TimeBar.svelte` and `timeBar.ts`), lifted into a
framework-free custom element so every app with a map under a date can use it. The places page is unchanged; it switches
to this package after the release.

- New: `<om-timebar>` (`@oceanmetrics/timebar/define`, or `defineTimebar(tag?)`). It shows:
  - the place's record as a chart, with a cursor at the map's date and a window over the whole record (presets 30 days,
    1 year, 5 years, All; drag the band or an edge);
  - the readouts at the cursor: the place mean, the spread inside the place, and the mean relative to the usual for that
    time of year in its own record;
  - ◀ Play ▶, the Step choice (1 day, 1 week, 1 month, 1 year), Latest, Record high and Record low;
  - the same ◀ Play ▶ and a slider over the map's bottom edge, in the frame that `onmap` names.
- The date is `t`. A move fires `om-timebar-change` (`{ t }`, cancelable), then sets `t` unless a listener cancels it. A
  drag is sent on release and a run of key presses after `SEND_MS` (250 ms), so each step is one request for the map.
  Play waits until the host says the map has drawn the step (`drawn`); a `problem` stops it.
- Without a record, the bar steps through the dataset's own steps: the `steps` property (`@oceanmetrics/engine`
  `fetchTimeAxis`), else `first`, `last` and `step`. The bar says why it draws no chart, and a `note` slot holds the
  host's own offer.
- Its attributes cover the host's states (`status`: `loading`, `error` with a Try again that fires `om-timebar-retry`,
  `none`, `categorical`), the theme (`theme`, else `<html data-theme>`, else the OS) and a record carried from an earlier
  place id (`carried-from`).
- Keyboard: the chart and the window are sliders (the arrows, Home and End).
- Below 560 px of its own width the bar takes the phone layout, with 40 px targets.
- Colours come only from `tokens.ts`: `--om-timebar-<role>`, then the host's semantic token, then the brand pair. In both
  themes, text reads at 4.5:1 and the line, cursor and focus ring at 3:1.
- Every rule is a pure function in `rules.ts` (exported). The places tests came with them, except for the statistics
  Item reader, which stays in the app.
- Changed from the places copy: a year or a month now stands on the first step inside it, as the map draws it.
  `cursorOf(s, '2026-03')` on a monthly record held at mid-month is 16 March; the places bar read it as 16 February
  (regression test).
- Changed from the places copy: `isDrawn(drawn, t)` replaces `sliceDrawn(legend, t)`, since the element knows nothing of
  the map's legend.
- Changed from the places copy: the dark fallback for captions is `#8aa7ae`, which reads 4.8:1 on the card; the brand's
  `#83a0a7` reads 4.4:1. A host's own `--text-muted` still wins.
- 11.6 kB gzip bundled and minified (`define`, budget 15 kB). The package's `dist` totals 20.2 kB (budget 30 kB).
