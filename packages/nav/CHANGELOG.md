# Changelog

## 0.7.0

- Fixed: **the Data door is in the default items**, after Atlas. The site's own bar lists it (its `items` attribute), but
  Places, Dashboards and the Atlas show the defaults, so Data disappeared from the menu on every page of the apps
  (Ben, 2026-12-23). A page that passes its own `items` is unchanged.

## 0.6.0

- Added: **`@oceanmetrics/nav/fresh`'s `reloadOnStaleChunks()`**, for every app that deploys by replacing its files. A
  page opened before a deploy keeps that build's entry, and its first visit to a lazy part asked for a chunk the deploy
  had removed: a 404, and the part never loaded (the Dashboards' Map stuck on "Loading the map...", 2026-12-22; GitHub
  Pages lets browsers keep the html for 10 minutes). Called once in the app's entry, it reloads the page on Vite's
  `vite:preloadError`, or on an unhandled rejection that says a module could not be fetched, so the page takes the new
  build. It never reloads twice within a minute (`STALE_WINDOW`, the time kept in `sessionStorage`), so a chunk that is
  really missing cannot loop. Also exported: `isStaleChunk`, `shouldReload`, `STALE_KEY`. Not imported by `define.ts`:
  the bar's size is unchanged.

## 0.5.1

- Fixed: a redraw of the bar (any attribute change, such as a page setting `items` once its place has loaded) keeps the
  phone menu open and keeps the search field's text and focus. Before, it closed the menu and emptied a field one was
  typing in (seen on the places site at 390 px, 2026-12-22).

## 0.5.0

- Added: **places suggested as one types in the bar's search field**, from the host's own search:
  `@oceanmetrics/nav/suggest`'s `attachSuggest(nav, suggest, opts?)`, where `suggest(q, signal)` returns
  `{ label, detail?, href }[]`. A listbox under the field (the field a combobox: the arrows, Enter or a click to go, Escape
  to close); Enter with nothing chosen is the search as before (`om-nav-search`). A pick fires `om-nav-pick`
  (bubbles, composed, cancelable; `detail: { suggestion, q }`), else the bar goes to the place's `href`. From two
  characters, after a pause of 150 ms, at most 8 places, an older answer never shown over a newer one. A separate entry
  (2,253 B gzip bundled, its own size line), so the bar a page fetches stays under 6 kB (5,842 B). The bar fires
  `om-nav-render` after each draw, so the list follows a redraw. Before, the bar's field only searched on Enter while
  the apps' own boxes suggested (Ben 2026-12-22).

## 0.4.0

- Changed: the second door reads "Dashboards" (it read "Reports") and links to `https://oceanmetrics.io/dashboards/`. The id
  stays `indicators`, so `current="indicators"` keeps marking it; `current="dashboards"` is accepted as an alias (`isCurrent()`).
  A host that passes its own `items` keeps its own label and address.

## 0.3.0 (unreleased)

- Changed: the second door reads "Reports" (it read "Indicators"). The app is the one that combines many places with many
  indicators in one custom view; each place page now shows that place's own indicators. The id (`indicators`, what `current`
  matches) and the address (`/indicators/`) are unchanged, so a host needs no change but the package version; a host that passes
  its own `items` keeps its own label. Default `data-ga-title` is not touched: a host fixes its own.

## 0.2.0 (2026-10-23)

- New: analytics, off unless the page passes an id. `<om-nav data-ga="G-…">` loads Google Analytics (GA4) for the page
  once; `data-ga-keep="view,…"` names the query or hash keys kept in page_location, `data-ga-title` fixes the page_title. No id ships in the package or in
  any consumer: each reads a build variable (`VITE_GA_ID`, the site's `GA_ID`).
- New: `installGa(id, { anonymize, pageView, keep, title, win })` (also `@oceanmetrics/nav/ga`, a page without the bar):
  the async gtag.js script, a config with `anonymize_ip: true`, `allow_google_signals: false`,
  `allow_ad_personalization_signals: false` and `send_page_view: false`, its own page_view on load and, with
  `pageView: 'history'` (the default), on each change of the location (pushState, replaceState, popstate, hashchange).
  Every hit carries a rebuilt `page_location` (origin + path + the kept keys): no query or fragment reaches Google.
  Nothing loads for a malformed id, a second call, `window.__om_ga_disabled`, Do Not Track or Global Privacy Control.
  Also `gaLocation`, `gaAllowed`, `GA_ID_RE`, `GA_SRC`.
- The GA4 stream's enhanced measurement "Page changes based on browser history events" must be off (README "Analytics").
- 5,793 B gzip bundled and minified (budget 6,000; 0.1.0 was 4,947).

## 0.1.0 (2026-10-23)

- New: `<om-nav>`, the one navigation bar of the Ocean Metrics apps and site (build week 5 step 3, decision D7). A
  framework-free custom element in Shadow DOM: the ensō mark and wordmark, the three doors (Places, Indicators, Atlas)
  with `current` marked `aria-current="page"`, a place search that goes to `https://oceanmetrics.io/places/?q=<text>`
  on Enter (`search-href`; a cancelable `om-nav-search` event first), "What changed" (`changes-href`, default the
  site's /docs/ until the change feed page lands), Docs, and a slot on the right for the app's own controls.
- Items from the `items` attribute (a JSON array of `{id, label, href, door?}`; bad JSON keeps the defaults); an
  instance's own `mark` and `label`; `home-href`; `nosearch`.
- Styled by the host's semantic tokens (`--bg-surface`, `--text-body`, `--brand-text`, ...), each behind its own
  `--om-nav-<role>` and falling back to the brand v1 light-dark() pair; light and dark from `theme`, else the page's
  `<html data-theme>` (watched), else `prefers-color-scheme`. No external font or stylesheet.
- Below `collapse-at` (860 px) the bar collapses to the mark, the app's controls and a menu button (`.narrow`), the doors,
  search and links in a panel; Escape closes it and returns focus.
- `defineNav(tag?)` and the side-effect entry `@oceanmetrics/nav/define`. The pure rules are exported too:
  `parseItems`, `searchUrl`, `isNarrow`, `schemeOf`, `DEFAULT_ITEMS`, `TOKENS`, `tokenDecl`.
- 4,947 B gzip bundled and minified (budget 6,000).
