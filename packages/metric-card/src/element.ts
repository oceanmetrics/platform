// <om-metric-card place="ONMS:FKNMS" metric="<metric id>">: one metric's card for one place, for any page. it reads the
// published Dashboards catalog (indicators.json and coverage.parquet) through @oceanmetrics/catalog/indicators, loaded
// with import() when the first card connects and shared by every card of the page (one fetch of each file per catalog
// base). the words are the catalog's cards (cardsFor) and @oceanmetrics/status's; the status is the published one.
// framework-free in Shadow DOM, like @oceanmetrics/nav: the module loads in plain Node (the class then extends an empty
// base and is never defined).
import { STATUS_NOTE } from '@oceanmetrics/status'
import type { IndicatorCard } from '@oceanmetrics/catalog/cards'
import { GLYPH } from './glyphs.js'
import { absenceOf, metricCardOf, parseSpark, placeIn, placeName, placeOf, schemeOf, sparkGeometry, sparkWords, throughWords, SPARK_H, SPARK_W } from './rules.js'
import type { CardAbsence, CardCatalog, MetricCard } from './rules.js'
import { STYLE } from './style.js'

const Base = (globalThis.HTMLElement ?? class {}) as typeof HTMLElement

// ---- the catalog, read once per base ----

/** the coverage columns a card reads: catalog's own projection, the sparkline and the place's name */
const COLUMNS = ['spark', 'place_name'] as const

const catalogs = new Map<string, Promise<CardCatalog>>()

/**
 * the published catalog under `base` (the catalog's DEFAULT_INDICATORS_BASE when none), read once and shared by every card
 * of the page; a failed read is forgotten, so Try again reads it again
 */
export function loadCatalog(base?: string | null): Promise<CardCatalog> {
  const key = base || ''
  let p = catalogs.get(key)
  if (!p) {
    p = import('@oceanmetrics/catalog/indicators').then(async (c) => {
      const b = base || c.DEFAULT_INDICATORS_BASE
      const [manifest, rows] = await Promise.all([c.loadManifest(b), c.loadCoverage(b, { columns: [...c.COVERAGE_COLUMNS, ...COLUMNS] })])
      return { manifest, rows }
    })
    p.catch(() => catalogs.delete(key))
    catalogs.set(key, p)
  }
  return p
}

/** forget the catalogs read so far (a page that knows the catalog was republished; the tests) */
export const clearCatalogs = () => catalogs.clear()

// ---- events ----

export interface MetricCardLoadDetail {
  place: string
  metric: string
  /** the catalog's card, null when there is none (then `absence` says why) */
  card: IndicatorCard | null
  absence: CardAbsence | null
}
export interface MetricCardErrorDetail { place: string; metric: string; message: string }

// ---- helpers ----

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const glyph = (id: keyof typeof GLYPH, cls = '') => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"${cls ? ` class="${cls}"` : ''}><path d="${GLYPH[id]}"/></svg>`
const link = (href: string, text: string, cls = '') => `<a${cls ? ` class="${cls}"` : ''} href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`

/** the card's markup (exported for the tests and for a page that renders on a server) */
export function cardHtml({ card, row }: MetricCard): string {
  const pts = parseSpark(row.spark)
  const g = sparkGeometry(pts)
  const words = sparkWords(pts, card.grain)
  const spark = g.n
    ? `<svg class="spark" part="spark" viewBox="0 0 ${SPARK_W} ${SPARK_H}" role="img" aria-label="${esc(words)}">${g.d ? `<path d="${g.d}"/>` : ''}${g.last ? `<circle cx="${g.last.x}" cy="${g.last.y}" r="2.6"/>` : ''}</svg>`
    : ''
  const through = throughWords(card)
  return `<p class="title">${esc(card.title)}</p>` +
    `<p class="place">${esc(placeName(row))}</p>` +
    `<div class="row"><p class="value">${esc(card.value)}${card.unit ? ` <span class="unit">${esc(card.unit)}</span>` : ''}</p>${spark}</div>` +
    `<p class="status" title="${esc(card.status ? STATUS_NOTE : card.caption)}">${glyph(card.glyph)}${card.trendGlyph ? glyph(card.trendGlyph) : ''}<span>${esc(card.caption)}</span></p>` +
    (through ? `<p class="through">${esc(through)}</p>` : '') +
    `<p class="cite">${esc(card.citation)}</p>` +
    link(card.href, 'Open in Dashboards', 'more')
}

/** an absence's markup: its words and its links */
export function absenceHtml(a: CardAbsence): string {
  const links = [...(a.href && a.linkText ? [{ href: a.href, linkText: a.linkText }] : []), ...(a.more ?? [])]
  return `<p class="msg">${esc(a.text)}</p>${links.length ? `<p class="msg">${links.map((l) => link(l.href, l.linkText)).join('')}</p>` : ''}`
}

const SKELETON = '<div class="skel" style="width:70%"></div><div class="skel" style="width:45%"></div><div class="skel wide"></div><div class="skel" style="width:60%"></div>'

// ---- the element ----

export class OmMetricCard extends Base {
  static observedAttributes = ['place', 'metric', 'base', 'app', 'theme']

  #root?: ShadowRoot
  #mo?: MutationObserver
  #catalog: CardCatalog | Promise<CardCatalog> | null = null
  #card: MetricCard | null = null
  #gen = 0

  /** the catalog's card shown, null while loading or when there is none */
  get card(): IndicatorCard | null { return this.#card?.card ?? null }

  /**
   * the catalog to read instead of the published one: `{ manifest, rows }` or a promise of it (a page that already read
   * the catalog, a test). null goes back to the published catalog under `base`.
   */
  get catalog(): CardCatalog | Promise<CardCatalog> | null { return this.#catalog }
  set catalog(c: CardCatalog | Promise<CardCatalog> | null) { this.#catalog = c; this.#load() }

  /** read the catalog again (after an error, or once a page knows it was republished: call clearCatalogs() first) */
  refresh() { this.#load() }

  connectedCallback() {
    this.#build()
    // follow the page's theme switch (<html data-theme>) unless `theme` pins one
    this.#mo = new MutationObserver(() => this.#scheme())
    this.#mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    this.#load()
  }

  disconnectedCallback() { this.#mo?.disconnect(); this.#gen++ }

  attributeChangedCallback(name: string, prev: string | null, next: string | null) {
    if (!this.#root || prev === next) return
    if (name === 'theme') this.#scheme()
    else this.#load()
  }

  #build() {
    if (this.#root) return
    this.#root = this.shadowRoot ?? this.attachShadow({ mode: 'open' })
    this.#root.innerHTML = `<style>${STYLE}</style><article class="mc" part="card" aria-busy="true" aria-live="polite"></article>`
    this.#root.addEventListener('click', (e) => {
      if ((e.target as Element).closest?.('[data-a=retry]')) this.refresh()
    })
    this.#scheme()
  }

  get #mc() { return this.#root!.querySelector('.mc') as HTMLElement }

  #scheme() {
    if (this.#root) this.#mc.dataset.scheme = schemeOf(this.getAttribute('theme'), document.documentElement.getAttribute('data-theme'))
  }

  async #load() {
    if (!this.#root || !this.isConnected) return
    const gen = ++this.#gen
    let place = placeOf(this.getAttribute('place'))
    const metric = (this.getAttribute('metric') ?? '').trim()
    const mc = this.#mc
    mc.setAttribute('aria-busy', 'true')
    mc.innerHTML = SKELETON
    let cat: CardCatalog
    try {
      cat = await (this.#catalog ?? loadCatalog(this.getAttribute('base')))
    } catch (err) {
      if (gen !== this.#gen) return
      const message = err instanceof Error ? err.message : String(err)
      this.#card = null
      mc.removeAttribute('aria-busy')
      mc.innerHTML = `<p class="msg">The metrics catalog could not be read (${esc(message)}).</p><p><button type="button" data-a="retry">Try again</button></p>`
      this.dispatchEvent(new CustomEvent<MetricCardErrorDetail>('om-metric-card-error', { bubbles: true, composed: true, detail: { place, metric, message } }))
      return
    }
    if (gen !== this.#gen) return
    place = placeIn(cat, this.getAttribute('place'))
    const app = this.getAttribute('app') || undefined
    const base = this.getAttribute('base') || undefined
    const got = place && metric ? metricCardOf(cat, place, metric, { appUrl: app, base }) : null
    this.#card = got
    const absence = got ? null : absenceOf(cat, place, metric, app)
    mc.removeAttribute('aria-busy')
    mc.innerHTML = got ? cardHtml(got) : absenceHtml(absence!)
    this.dispatchEvent(new CustomEvent<MetricCardLoadDetail>('om-metric-card-load', { bubbles: true, composed: true, detail: { place, metric, card: got?.card ?? null, absence } }))
  }
}

/** register the element (once; another tag registers a subclass, so two versions can share a page) */
export function defineMetricCard(tag = 'om-metric-card') {
  if (typeof customElements === 'undefined' || customElements.get(tag)) return
  customElements.define(tag, tag === 'om-metric-card' ? OmMetricCard : class extends OmMetricCard {})
}
