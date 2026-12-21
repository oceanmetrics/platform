# @oceanmetrics/metric-card

One Ocean Metrics metric for one place, on any web page: `<om-metric-card>`, a framework-free custom element (Shadow
DOM, no framework, no font, no stylesheet to load). It reads the published Dashboards catalog and shows:

- the metric and the place;
- the last value and its unit;
- the status **relative to the place's own record**, with its trend, as shape glyphs and words (statistical, never better
  or worse, so a status never gets a colour);
- a sparkline of the record;
- the data-through date;
- the citation, with the place in its "Values:" clause;
- a link back to the place in Dashboards, opened on the metric.

Every word about the value and the status is the catalog's own card (`cardsFor` of `@oceanmetrics/catalog/cards`, with the
words of `@oceanmetrics/status`). The status, the trend and the sentence are the published `coverage.parquet`'s, which the
Dashboards build computes with `@oceanmetrics/status`. The card never computes a status.

MIT. ESM and TypeScript. Version 0.1.0 (see [CHANGELOG.md](CHANGELOG.md)).

## Use

```sh
npm install @oceanmetrics/metric-card
```

```html
<script type="module">
  import '@oceanmetrics/metric-card/define'   // a site without a bundler: the same path from an ESM CDN (esm.sh, jsDelivr)
</script>

<om-metric-card place="ONMS:FKNMS" metric="cmems:cmems_obs-oc_glo_bgc-plankton_my_l4-multi-4km_P1M:CHL:mean"></om-metric-card>
```

A metric's id is the one Dashboards shows in its Place view and its links (`ind=` in the hash). A place's id is the
gazetteer's (`ONMS:FKNMS`, `MRGID:8456`).

`import '@oceanmetrics/metric-card/define'` registers the element once. `defineMetricCard(tag?)` registers it under
another tag (a subclass, so two versions can live on one page). The module also loads in plain Node: the class then
extends an empty base and is never defined.

## Attributes

| attribute | value | default |
| --- | --- | --- |
| `place` | the place id. An old sanctuary id (`NMS:FKNMS`) is read as its new one (`ONMS:FKNMS`) through `@oceanmetrics/places/alias`; a catalog still keyed the old way is read with the id as given. | |
| `metric` | the metric id, as the catalog's manifest lists it | |
| `base` | the catalog root (`indicators.json` and `coverage.parquet` under it) | `https://storage.oceanmetrics.io/indicators/` |
| `app` | the Dashboards app the link back opens | `https://oceanmetrics.io/dashboards/` |
| `theme` | `light` or `dark`; else the page's `<html data-theme>` (followed when it changes), else the OS | |

A new `place`, `metric`, `base` or `app` shows that card at once; the catalog is not read again.

## Properties and methods

| name | |
| --- | --- |
| `card` | the catalog's card shown (`IndicatorCard` of `@oceanmetrics/catalog/cards`: value, unit, period, status, trend, caption, sentence, method, citation, href, reproduce), `null` while loading or when there is none |
| `catalog` | set `{ manifest, rows }` (or a promise of it) to show a card from a catalog the page already read; `null` goes back to the published one under `base` |
| `refresh()` | read the catalog again (Try again does this) |

The package also exports `loadCatalog(base?)`, the shared read that every card of a page uses (one fetch of each file per
base), `clearCatalogs()` to forget it, `cardHtml` and `absenceHtml` (the markup), and every rule of `rules.ts`
(`metricCardOf`, `absenceOf`, `placeIn`, `parseSpark`, `sparkGeometry`, `sparkWords`, `throughWords`, ...).

## Events

Both bubble and cross the shadow boundary (`composed`).

| event | detail | |
| --- | --- | --- |
| `om-metric-card-load` | `{ place, metric, card, absence }` | the card is shown (`card`), or why there is none (`absence`: `nometric`, `notcomputed`, `nodata` or `noplace`, with its words and links) |
| `om-metric-card-error` | `{ place, metric, message }` | the catalog could not be read; the card says so, with Try again |

## When there is no card

- **The manifest has no such metric:** "The metrics catalog (manifest 2026.12.20) has no metric `<id>`.", with a link to
  the place in Dashboards.
- **Nobody computed metrics for the place:** the catalog's own "Not computed yet" (`absenceText`), with its links to
  ERDDAP Places and Dashboards.
- **The place has metrics but no value of this one:** "`<metric>`: no value for this place in the metrics catalog.", with
  a link to its other metrics in Dashboards.

## What it fetches

The first card of a page imports `@oceanmetrics/catalog/indicators` (the reader, with hyparquet) and reads two files once.
Every card of the page shares them, and the storage host allows any origin:
- `indicators.json`: 431 kB, about a tenth of that brotli-compressed;
- `coverage.parquet`: 1.9 MB on 2026-12-20.

The coverage file is one cacheable request (five minutes). Its two row groups are not sorted by place, so a range read
would save nothing. A small per-place file in the catalog would make a lone card cheaper; that is a change to the
Dashboards build, not to this element.

## Theming

Colours come only from `src/tokens.ts`. Each role reads `--om-metric-card-<role>` (`bg`, `border`, `text`, `strong`,
`muted`, `brand`, `focus`), then the host's semantic tokens of the same role, then the brand pair through
`light-dark()`, so a page with no tokens reads right in both themes. Every word reads at 4.5:1 on the card in both
themes; the glyphs, the sparkline and the focus ring reach 3:1 (tested). Other properties: `--om-metric-card-width`
(22rem, the most the card takes) and `--om-metric-card-font`. Parts: `card`, `spark`. Below 16rem the sparkline goes
under the value.

The status and trend glyphs are generated from the published brand kit
(`https://oceanmetrics.io/brand/v1/icons/om-icons.svg`) by `scripts/glyphs.mjs`, never typed by hand. A test checks
them against the site checkout when one is beside platform.

## Size

What a page fetches for a card, bundled and minified (`scripts/metric-card-size.mjs`): 24.9 kB gzip (budget 32 kB). That
is the element and the card rules (7.8 kB, the entry) plus the catalog reader with hyparquet (17.1 kB, loaded by
`import()` when the first card connects); a card always needs both, so they share one budget. The package's `dist` is
8.6 kB with comments (budget 12 kB). The catalog files are data, not code; see "What it fetches".

## Why a package of its own

The card could have been a subpath of `@oceanmetrics/catalog`. It is a package of its own for three reasons:
- **Catalog stays DOM-free.** Catalog is the contracts, readers and card rules, which Node builders and the alerts
  Worker also import. The element brings a DOM, a stylesheet, a theme file and glyphs.
- **Catalog's budget.** Catalog is at 14,768 of its 15,000 B.
- **One thing to install.** A site that embeds a card takes one small package and its own release, with no app code.

## Develop

```sh
npm run build                                   # from the repo root: status and places first, then every package
npx vitest run packages/metric-card             # rules, element (happy-dom), tokens, glyphs, size
npm run glyphs -w packages/metric-card          # after a change to the brand kit's sprite
node scripts/metric-card-size.mjs
```

The tests use a synthetic catalog (`test/fixtures.ts`), and the real reader over `@oceanmetrics/catalog`'s own synthetic
`fixtures/indicators/` through a fake fetch.
