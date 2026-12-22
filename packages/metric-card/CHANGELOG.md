# Changelog

## 0.1.2 (2026-12-22)

- Takes `@oceanmetrics/places` 0.8.0 (the dependency is now `^0.8.0`, was `^0.7.0`) and `@oceanmetrics/catalog` 0.8.3 (now
  `^0.8.3`, the catalog that takes places 0.8.0 too). The card uses only `@oceanmetrics/places/alias`, which 0.8.0 left as it
  was, so nothing on the card changes; a page that also takes places 0.8.0 installs one places.

## 0.1.1 (2026-12-21)

- Takes `@oceanmetrics/places` 0.7.0 (the dependency is now `^0.7.0`, was `^0.6.0`) and `@oceanmetrics/catalog` 0.8.2 (now
  `^0.8.2`, the catalog that takes places 0.7.0 too). The card uses only `@oceanmetrics/places/alias`, which 0.7.0 left as it
  was, so nothing on the card changes. A page that also loads the place picker (places 0.7.0) no longer installs a second,
  nested places 0.6.0, nor bundles a second copy of the alias module.

## 0.1.0 (2026-12-21)

A metric card for other sites: one Ocean Metrics metric for one place, read from the published Dashboards catalog.

- New: `<om-metric-card place="..." metric="...">` (`@oceanmetrics/metric-card/define`, or `defineMetricCard(tag?)`). It shows:
  - the metric and the place;
  - the last value and its unit;
  - the status relative to the place's own record, with its trend (shape glyphs from the brand kit, no status colour);
  - a sparkline of the record;
  - "Data through <period>";
  - the citation with the place;
  - "Open in Dashboards" (the place's view, on the metric).
- Every word is the catalog's own card: `cardsFor` and `pickRow` of `@oceanmetrics/catalog/cards`, `absenceText` for a place
  nobody computed, and the words of `@oceanmetrics/status`. The status is the published `coverage.parquet`'s; nothing is
  recomputed.
- The catalog is read through `@oceanmetrics/catalog/indicators`, loaded with `import()`, once per base for every card of the
  page (`loadCatalog`). A host can pass a catalog it already read (`catalog`).
- Attributes: `place` (old sanctuary ids read as new through `@oceanmetrics/places/alias`; a catalog keyed the old way still
  read), `metric`, `base`, `app`, `theme`. Events: `om-metric-card-load` (`{ place, metric, card, absence }`) and
  `om-metric-card-error`, with Try again on the card.
- The words for no card: no such metric, not computed yet, or no value of this metric at the place, each with its links.
- The sparkline rules (`parseSpark`, `sparkGeometry`) are lifted from the Dashboards viewer's `spark.ts` with its tests, plus
  `sparkWords`, the line's text alternative.
- Colours only in `tokens.ts`; words at 4.5:1, glyphs, sparkline and focus at 3:1 in both themes (tested).
- 24.9 kB gzip bundled for a page (budget 32 kB): the entry 7.8 kB and the catalog reader 17.1 kB. The package's `dist` is
  8.6 kB (budget 12 kB).
