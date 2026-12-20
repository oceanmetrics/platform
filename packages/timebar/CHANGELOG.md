# Changelog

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
