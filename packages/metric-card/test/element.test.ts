// @vitest-environment happy-dom
// the element (element.ts) in a DOM: the card from a catalog it is given, the shared read of the published catalog (a fake
// fetch over @oceanmetrics/catalog's own synthetic indicators.json and coverage.parquet), the absences, the error with Try again, the attributes, the theme, the
// escaping, the registration
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { STATUS_NOTE } from '@oceanmetrics/status'
import { OmMetricCard, clearCatalogs, defineMetricCard, loadCatalog } from '../src/index.js'
import type { MetricCardErrorDetail, MetricCardLoadDetail } from '../src/index.js'
import { GLYPH } from '../src/glyphs.js'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CATALOG, IDS, MANIFEST } from './fixtures.js'

// catalog's own synthetic catalog (packages/catalog/fixtures/indicators): node:path, as happy-dom's URL does not resolve file: URLs as Node does
const FX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../catalog/fixtures/indicators')
const FX_MANIFEST = readFileSync(path.join(FX, 'indicators.json'), 'utf8')
const FX_COVERAGE = new Uint8Array(readFileSync(path.join(FX, 'coverage.parquet')))

beforeAll(() => defineMetricCard())
beforeEach(() => { document.body.innerHTML = ''; document.documentElement.removeAttribute('data-theme'); clearCatalogs() })
afterEach(() => vi.unstubAllGlobals())

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
const until = (f: () => void) => vi.waitFor(f, { timeout: 3000, interval: 5 })

async function mount(attrs: Record<string, string>, catalog: OmMetricCard['catalog'] = CATALOG): Promise<OmMetricCard> {
  const el = document.createElement('om-metric-card') as OmMetricCard
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  if (catalog) el.catalog = catalog
  document.body.append(el)
  await flush()
  return el
}
const $ = (el: OmMetricCard, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement
const text = (el: OmMetricCard, sel: string) => $(el, sel)?.textContent

describe('the card', () => {
  it('the metric, the place, the value and unit, the status with its glyphs, the date, the citation and the link back', async () => {
    const el = await mount({ place: 'ONMS:FKNMS', metric: IDS.SST })
    expect(text(el, '.title')).toBe('Sea surface temperature')
    expect(text(el, '.place')).toBe('Fixture Keys')
    expect(text(el, '.value')).toBe('28.5 °C')
    expect(text(el, '.status span')).toBe('Above its own record · trend up')
    expect($(el, '.status').title).toBe(STATUS_NOTE)
    expect([...el.shadowRoot!.querySelectorAll('.status path')].map((p) => p.getAttribute('d'))).toEqual([GLYPH['st-above'], GLYPH['tr-up']])
    expect(text(el, '.through')).toBe('Data through 2025')
    expect(text(el, '.cite')).toContain('place ONMS:FKNMS')
    const a = $(el, 'a.more') as HTMLAnchorElement
    expect([a.textContent, a.getAttribute('href'), a.target, a.rel]).toEqual(['Open in Dashboards', `https://oceanmetrics.io/dashboards/#view=place&place=ONMS:FKNMS&coll=noaa_sanctuaries&ind=${IDS.SST}`, '_blank', 'noopener'])
    expect($(el, '.mc').hasAttribute('aria-busy')).toBe(false)
    expect(el.card?.id).toBe(IDS.SST)
  })
  it('the sparkline: a line broken at the gap, a dot on the last value, and its words for a screen reader', async () => {
    const el = await mount({ place: 'ONMS:FKNMS', metric: IDS.SST })
    const svg = $(el, 'svg.spark')
    expect(svg.getAttribute('role')).toBe('img')
    expect(svg.getAttribute('aria-label')).toBe('Sparkline of 3 years with a value, 2022–2025.')
    expect(svg.querySelector('path')!.getAttribute('d')!.match(/M/g)).toHaveLength(2)
    expect(svg.querySelector('circle')!.getAttribute('cx')).toBe('117')
  })
  it('one value: a dot and no line; no values: no sparkline at all', async () => {
    const one = await mount({ place: 'ONMS:FKNMS', metric: IDS.CHL })
    expect([$(one, 'svg.spark path'), $(one, 'svg.spark circle')?.getAttribute('cx')]).toEqual([null, '60'])
    const none = await mount({ place: 'ONMS:FKNMS', metric: IDS.OBIS })
    expect($(none, 'svg.spark')).toBeNull()
    expect(text(none, '.status span')).toBe('No status rule: shown as a value')
    expect($(none, '.status path').getAttribute('d')).toBe(GLYPH['st-none'])
  })
  it('an old sanctuary id in `place` is read as its new one', async () => {
    const el = await mount({ place: 'NMS:FKNMS', metric: IDS.SST })
    expect(text(el, '.place')).toBe('Fixture Keys')
  })
  it('a new `place` or `metric` shows that card; `app` sends the link elsewhere', async () => {
    const el = await mount({ place: 'ONMS:FKNMS', metric: IDS.SST })
    el.setAttribute('metric', IDS.CHL)
    await flush()
    expect(text(el, '.title')).toBe('Chlorophyll-a')
    el.setAttribute('app', 'https://example.org/dash/')
    await flush()
    expect($(el, 'a.more').getAttribute('href')).toBe(`https://example.org/dash/#view=place&place=ONMS:FKNMS&coll=noaa_sanctuaries&ind=${IDS.CHL}`)
  })
  it('fires om-metric-card-load with the card, or with why there is none', async () => {
    const got: MetricCardLoadDetail[] = []
    document.addEventListener('om-metric-card-load', (e) => got.push((e as CustomEvent<MetricCardLoadDetail>).detail))
    await mount({ place: 'ONMS:FKNMS', metric: IDS.SST })
    await mount({ place: 'ONMS:CINMS', metric: IDS.SST })
    expect(got.map((d) => [d.place, d.metric, d.card?.id ?? null, d.absence?.kind ?? null])).toEqual([['ONMS:FKNMS', IDS.SST, IDS.SST, null], ['ONMS:CINMS', IDS.SST, null, 'nodata']])
  })
})

describe('when there is no card', () => {
  it('a place with metrics but no value of this one: says so, with a link to the place in Dashboards', async () => {
    const el = await mount({ place: 'ONMS:CINMS', metric: IDS.SST })
    expect([...el.shadowRoot!.querySelectorAll('.msg')].map((p) => p.textContent)).toEqual(['Sea surface temperature: no value for this place in the metrics catalog.', 'Its other metrics in Dashboards'])
    expect(el.card).toBeNull()
  })
  it('a place nobody computed: the catalog\'s "not computed yet" with both of its links', async () => {
    const el = await mount({ place: 'ONMS:ELSEWHERE', metric: IDS.SST })
    expect([...el.shadowRoot!.querySelectorAll('.msg a')].map((a) => a.textContent)).toEqual(['ERDDAP Places', 'Dashboards'])
  })
  it('no metric named', async () => {
    const el = await mount({ place: 'ONMS:FKNMS' })
    expect(text(el, '.msg')).toBe('Name a place and a metric: <om-metric-card place="ONMS:FKNMS" metric="<metric id>">.')
  })
})

describe('reading the published catalog', () => {
  // a fake fetch over catalog's synthetic files, counting the requests; the first `fail` answer 503
  function fakeStore(fail = 0) {
    const calls: string[] = []
    let failing = fail
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url)
      if (failing > 0) { failing--; return new Response('no', { status: 503 }) }
      if (url.endsWith('indicators.json')) return new Response(FX_MANIFEST, { status: 200 })
      if (url.endsWith('coverage.parquet')) return new Response(FX_COVERAGE, { status: 200 })
      return new Response('', { status: 404 })
    })
    return calls
  }
  it('every card of the page shares one read of each file under the catalog base', async () => {
    const calls = fakeStore()
    const a = await mount({ place: 'MRGID:1', metric: 'sdg:mpa', base: 'https://fx.test/indicators/' }, null)
    const b = await mount({ place: 'NMS:A', metric: 'cmems:chl', base: 'https://fx.test/indicators/' }, null)
    await until(() => expect([text(a, '.place'), text(a, '.value')]).toEqual(['Z', '12.3 %']))
    // a catalog keyed the old way (NMS:A) is still read: the place as given
    await until(() => expect([text(b, '.place'), text(b, '.value')]).toEqual(['A', '1.27 mg m⁻³']))
    expect(calls.sort()).toEqual(['https://fx.test/indicators/coverage.parquet', 'https://fx.test/indicators/indicators.json'])
  })
  it('the published catalog by default', async () => {
    const calls = fakeStore()
    await loadCatalog()
    expect(calls.sort()).toEqual(['https://storage.oceanmetrics.io/indicators/coverage.parquet', 'https://storage.oceanmetrics.io/indicators/indicators.json'])
  })
  it('a catalog that cannot be read: says so, fires om-metric-card-error, and Try again reads it again', async () => {
    fakeStore(2)
    const errors: MetricCardErrorDetail[] = []
    document.addEventListener('om-metric-card-error', (e) => errors.push((e as CustomEvent<MetricCardErrorDetail>).detail))
    const el = await mount({ place: 'NMS:A', metric: 'erddap:sst', base: 'https://fx.test/indicators/' }, null)
    await until(() => expect(text(el, '.msg')).toMatch(/^The metrics catalog could not be read \(.*HTTP 503.*\)\.$/))
    expect(errors[0]).toMatchObject({ place: 'ONMS:A', metric: 'erddap:sst' })
    $(el, '[data-a=retry]').click()
    await until(() => expect(text(el, '.title')).toBe('Sea surface temperature'))
  })
  it('while it reads: a skeleton, and aria-busy', async () => {
    let release!: (c: typeof CATALOG) => void
    const el = await mount({ place: 'ONMS:FKNMS', metric: IDS.SST }, new Promise((r) => { release = r }))
    expect($(el, '.mc').getAttribute('aria-busy')).toBe('true')
    expect(el.shadowRoot!.querySelectorAll('.skel').length).toBeGreaterThan(0)
    release(CATALOG)
    await flush()
    expect($(el, '.mc').hasAttribute('aria-busy')).toBe(false)
  })
  it('a late answer for an earlier place never replaces the card of the current one', async () => {
    let release!: (c: typeof CATALOG) => void
    const el = await mount({ place: 'ONMS:FKNMS', metric: IDS.SST }, new Promise((r) => { release = r }))
    el.catalog = CATALOG
    el.setAttribute('metric', IDS.CHL)
    await flush()
    release(CATALOG)
    await flush()
    expect(text(el, '.title')).toBe('Chlorophyll-a')
  })
})

describe('the look', () => {
  it('`theme` sets the scheme, else the page\'s <html data-theme> (followed), else the OS', async () => {
    const el = await mount({ place: 'ONMS:FKNMS', metric: IDS.SST, theme: 'dark' })
    expect($(el, '.mc').dataset.scheme).toBe('dark')
    el.removeAttribute('theme')
    expect($(el, '.mc').dataset.scheme).toBe('auto')
    document.documentElement.setAttribute('data-theme', 'light')
    await flush()
    expect($(el, '.mc').dataset.scheme).toBe('light')
  })
  it('text from the catalog is escaped', async () => {
    const cat = { manifest: { ...MANIFEST, indicators: MANIFEST.indicators.map((i) => (i.id === IDS.SST ? { ...i, title: 'SST <b>x</b>' } : i)) }, rows: CATALOG.rows }
    const el = await mount({ place: 'ONMS:FKNMS', metric: IDS.SST }, cat)
    expect(text(el, '.title')).toBe('SST <b>x</b>')
    expect(el.shadowRoot!.querySelectorAll('.title b')).toHaveLength(0)
  })
})

describe('registration', () => {
  it('defineMetricCard twice does nothing the second time; another tag is a subclass', () => {
    defineMetricCard()
    defineMetricCard('my-card')
    expect(customElements.get('om-metric-card')).toBe(OmMetricCard)
    expect(document.createElement('my-card')).toBeInstanceOf(OmMetricCard)
  })
})
