// @vitest-environment happy-dom
// the element (element.ts) in a DOM: the record drawn, the date sent and its pause, a cancelled change, Latest, the record
// high and low, the chart by keyboard, the marks on the chart, Play and the drawn step, the steps without a record, the
// host's states, the controls over the map, the theme, the 390 px layout, the escaping, the registration
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { OmTimebar, PLAY_MS, SEND_MS, defineTimebar, isoOf, dayOf } from '../src/index.js'
import type { RecordRow, TimebarChangeDetail } from '../src/index.js'

// a ResizeObserver the test drives: resize(el, width) calls the observer of `el` as a browser would
const observers = new Map<Element, ResizeObserverCallback>()
class FakeRO {
  constructor(private cb: ResizeObserverCallback) {}
  observe(el: Element) { observers.set(el, this.cb) }
  unobserve() {}
  disconnect() { for (const [el, cb] of observers) if (cb === this.cb) observers.delete(el) }
}
const resize = (el: Element, width: number) => observers.get(el)!([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver)

beforeAll(() => { vi.stubGlobal('ResizeObserver', FakeRO); defineTimebar() })
beforeEach(() => { document.body.innerHTML = ''; document.documentElement.removeAttribute('data-theme'); vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

/** a daily record from 1 Jan 2024, `n` days, its value a function of the day index */
const daily = (n: number, f: (i: number) => number | null = (i) => 20 + Math.sin(i / 20)): RecordRow[] =>
  Array.from({ length: n }, (_, i) => ({ date: isoOf(dayOf('2024-01-01') + i), value: f(i), sd: 0.5 }))

function mount(attrs: Record<string, string> = {}, record: RecordRow[] | null = daily(800), inner = ''): OmTimebar {
  const el = document.createElement('om-timebar') as OmTimebar
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  el.innerHTML = inner
  if (record) el.record = record
  document.body.append(el)
  resize(el, 800)
  return el
}
const $ = (el: OmTimebar, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement
const btn = (el: OmTimebar, a: string) => $(el, `[data-a=${a}]`) as HTMLButtonElement
const changes = (el: OmTimebar) => { const got: (string | null)[] = []; el.addEventListener('om-timebar-change', (e) => got.push((e as CustomEvent<TimebarChangeDetail>).detail.t)); return got }

describe('the record', () => {
  it('draws the chart, the readouts at the map\'s date, and the record high and low', () => {
    const el = mount({ t: '2026-01-15', unit: '°C', label: 'Sea surface temperature', place: 'Florida Keys' })
    expect($(el, '[data-r=date]').textContent).toBe('15 Jan 2026')
    expect($(el, '[data-r=read]').textContent).toMatch(/^Place mean \d+\.\d\d °C · spread inside the place ±0\.50 °C/)
    expect($(el, '[data-r=chart]').hidden).toBe(false)
    expect($(el, '[data-r=svg] path.line').getAttribute('d')).toMatch(/^M/)
    expect($(el, '.chart').getAttribute('role')).toBe('slider')
    expect($(el, '.chart').getAttribute('aria-valuetext')).toMatch(/^15 Jan 2026: /)
    expect($(el, '[data-r=alt]').textContent).toMatch(/^Sea surface temperature in Florida Keys, /)
    expect(btn(el, 'high').hidden).toBe(false)
    expect(btn(el, 'high').title).toMatch(/^The highest place mean of the record: /)
    // a year of a daily record by default, its button pressed
    expect([...el.shadowRoot!.querySelectorAll('[data-a=preset]')].map((b) => [b.textContent, b.getAttribute('aria-pressed')]))
      .toEqual([['30 days', 'false'], ['1 year', 'true'], ['All', 'false']])
  })
  it('without `t` stands on the latest step and says so; Latest is pressed', () => {
    const el = mount()
    expect($(el, '[data-r=date]').textContent).toBe('10 Mar 2026')
    expect($(el, '[data-r=now]').textContent).toBe(' · the latest step')
    expect(btn(el, 'latest').getAttribute('aria-pressed')).toBe('true')
    expect(btn(el, 'on').disabled).toBe(true)
  })
  it('never says better or worse, and says a value relative to its own record', () => {
    const el = mount({ t: '2026-01-15', unit: '°C' })
    expect(el.shadowRoot!.textContent).not.toMatch(/better|worse|good|bad/i)
    expect($(el, '[data-r=read]').textContent).toMatch(/relative to the usual for this day in its own record \(2024 to 2025\)/)
  })
})

describe('moving the date', () => {
  it('▶ shows the next day at once and sends it after a pause; a run of presses sends once', () => {
    const el = mount({ t: '2025-06-01' })
    const got = changes(el)
    btn(el, 'on').click()
    expect($(el, '[data-r=date]').textContent).toBe('2 Jun 2025')
    btn(el, 'on').click()
    expect(got).toEqual([])
    vi.advanceTimersByTime(SEND_MS)
    expect(got).toEqual(['2025-06-03'])
    expect(el.getAttribute('t')).toBe('2025-06-03')
  })
  it('the Step choice moves a month at a time, and ◀ ▶ say so', () => {
    const el = mount({ t: '2025-06-15' })
    const sel = $(el, 'select') as HTMLSelectElement
    expect([...sel.options].map((o) => o.textContent)).toEqual(['1 day', '1 week', '1 month', '1 year'])
    sel.value = 'month'
    sel.dispatchEvent(new Event('change'))
    expect(btn(el, 'back').getAttribute('aria-label')).toBe('Back 1 month')
    btn(el, 'back').click()
    vi.advanceTimersByTime(SEND_MS)
    expect(el.getAttribute('t')).toBe('2025-05-15')
  })
  it('a host that cancels the change keeps `t` itself (a router)', () => {
    const el = mount({ t: '2025-06-01' })
    el.addEventListener('om-timebar-change', (e) => e.preventDefault())
    btn(el, 'on').click()
    vi.advanceTimersByTime(SEND_MS)
    expect(el.getAttribute('t')).toBe('2025-06-01')
    expect($(el, '[data-r=date]').textContent).toBe('1 Jun 2025')
  })
  it('Latest sends null at once and drops `t`', () => {
    const el = mount({ t: '2025-06-01' })
    const got = changes(el)
    expect(btn(el, 'latest').getAttribute('aria-pressed')).toBe('false')
    btn(el, 'latest').click()
    expect(got).toEqual([null])
    expect(el.hasAttribute('t')).toBe(false)
    expect(btn(el, 'latest').getAttribute('aria-pressed')).toBe('true')
  })
  it('Record high and Record low go to the steps of the highest and lowest value at once', () => {
    const el = mount({}, daily(100, (i) => (i === 42 ? 99 : i === 7 ? -5 : 1)))
    const got = changes(el)
    btn(el, 'high').click()
    btn(el, 'low').click()
    expect(got).toEqual([isoOf(dayOf('2024-01-01') + 42), isoOf(dayOf('2024-01-01') + 7)])
  })
  it('the chart is a slider: arrows step, Home and End go to the window\'s ends', () => {
    const el = mount({ t: '2025-06-01' })
    const chart = $(el, '.chart')
    chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    vi.advanceTimersByTime(SEND_MS)
    expect(el.getAttribute('t')).toBe('2025-06-02')
    chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    vi.advanceTimersByTime(SEND_MS)
    const w = $(el, '[data-r=window]').textContent!
    expect(w).toMatch(/^Window: /)
    expect($(el, '[data-r=date]').textContent).toBe(w.slice('Window: '.length).split(' to ')[0])
  })
  it('the overview moves the window by keyboard, its length kept', () => {
    const el = mount({ t: '2025-06-01' })
    const before = $(el, '[data-r=window]').textContent
    $(el, '.over').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    expect($(el, '[data-r=window]').textContent).not.toBe(before)
    expect([...el.shadowRoot!.querySelectorAll('[data-a=preset]')].every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true)
  })
})

describe('the marks on the chart', () => {
  // 100 days from 1 Jan 2024: the high on day 42, the low on day 7, the last day (9 Apr 2024) the latest value
  const peaks = () => daily(100, (i) => (i === 42 ? 99 : i === 7 ? -5 : 1))
  const marks = (el: OmTimebar) => [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>('[data-r=marks] button')]
  const names = (el: OmTimebar) => marks(el).map((b) => b.getAttribute('aria-label'))
  it('draws the record high and low and the latest value by default, by date, each a named button', () => {
    const el = mount({ unit: '°C' }, peaks())
    expect(names(el)).toEqual(['Record low: -5.00 °C on 8 Jan 2024', 'Record high: 99.00 °C on 12 Feb 2024', 'Latest value: 1.00 °C on 9 Apr 2024'])
    expect(marks(el).map((b) => [b.type, b.dataset.k])).toEqual([['button', 'low'], ['button', 'high'], ['button', 'latest']])
    expect($(el, '[data-r=marks]').getAttribute('role')).toBe('group')
    expect($(el, '[data-r=marks]').getAttribute('aria-label')).toBe('Marks on the record')
    // the label shown on hover and focus says the same, and the key under the chart lists the kinds drawn
    expect(marks(el).map((b) => b.querySelector('.tip')!.textContent)).toEqual(names(el))
    expect($(el, '[data-r=mkey]').textContent).toBe('Marks:  record high ·  record low ·  latest value')
  })
  it('the marks come after the chart in tab order, before the window\'s slider', () => {
    const el = mount({}, peaks())
    const [chart, first, over] = [$(el, '.chart'), marks(el)[0], $(el, '.over')]
    expect(chart.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(first.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(marks(el).every((b) => b.tabIndex === 0 && !b.hidden)).toBe(true)
  })
  it('a mark moves the date to its step at once with the same om-timebar-change, stops Play and says so', () => {
    const el = mount({ t: '2024-03-01' }, peaks())
    const got = changes(el)
    el.play()
    marks(el)[1].click()
    expect(got).toEqual(['2024-02-12'])
    expect(el.getAttribute('t')).toBe('2024-02-12')
    expect(el.playing).toBe(false)
    expect($(el, '[data-r=said]').textContent).toBe('Map date 12 Feb 2024: Record high')
    expect($(el, '[data-r=said]').getAttribute('aria-live')).toBe('polite')
  })
  it('a host that cancels the change keeps `t`, as with any move', () => {
    const el = mount({ t: '2024-03-01' }, peaks())
    el.addEventListener('om-timebar-change', (e) => e.preventDefault())
    marks(el)[0].click()
    expect(el.getAttribute('t')).toBe('2024-03-01')
  })
  it('the mark at the cursor is current, and the chart\'s value says it', () => {
    const el = mount({ t: '2024-02-12' }, peaks())
    expect(marks(el).map((b) => b.getAttribute('aria-current'))).toEqual([null, 'true', null])
    expect($(el, '.chart').getAttribute('aria-valuetext')).toBe('12 Feb 2024: 99.00 · Record high')
  })
  it('keeps its focus as the date moves (the buttons are not rebuilt)', () => {
    const el = mount({ t: '2024-03-01' }, peaks())
    const b = marks(el)[1]
    b.focus()
    b.click()
    expect(marks(el)[1]).toBe(b)
    expect(el.shadowRoot!.activeElement).toBe(b)
  })
  it('a mark outside the window waits at its edge and says which side', () => {
    const el = mount({}, daily(800, (i) => (i === 10 ? 99 : 20 + Math.sin(i / 20))))
    const high = marks(el).find((b) => b.dataset.k === 'high')!
    expect(high.getAttribute('aria-label')).toBe('Record high: 99.00 on 11 Jan 2024 (before the window)')
    expect(high.classList.contains('out')).toBe(true)
    expect(high.style.left).toBe('40px')   // the plot's left edge (its margin)
  })
  it('`no-marks` turns the record\'s own marks off; the host\'s bookmarks stay', () => {
    const el = mount({ 'no-marks': '' }, peaks())
    expect(marks(el)).toHaveLength(0)
    expect($(el, '[data-r=marks]').hidden).toBe(true)
    expect($(el, '[data-r=mkey]').textContent).toBe('')
    el.setAttribute('marks', '[{"t":"2024-02","label":"survey"}]')
    expect(names(el)).toEqual(['survey: 1.00 on 1 Feb 2024'])
    el.removeAttribute('no-marks')
    expect(marks(el)).toHaveLength(4)
  })
  it('the host\'s bookmarks (attribute or property) are drawn as the marks are, and move the date the same way', () => {
    const el = mount({}, peaks())
    el.marks = [{ t: '2024-03-15', label: 'Bleaching survey' }]
    expect(el.getAttribute('marks')).toBe('[{"t":"2024-03-15","label":"Bleaching survey"}]')
    expect(el.marks).toEqual([{ t: '2024-03-15', label: 'Bleaching survey' }])
    const b = marks(el).find((x) => x.dataset.k === 'mark')!
    expect(b.getAttribute('aria-label')).toBe('Bleaching survey: 1.00 on 15 Mar 2024')
    expect($(el, '[data-r=mkey]').textContent).toMatch(/ · {2}bookmark$/)
    const got = changes(el)
    b.click()
    expect(got).toEqual(['2024-03-15'])
    el.marks = null
    expect(el.hasAttribute('marks')).toBe(false)
    expect(marks(el).map((x) => x.dataset.k)).toEqual(['low', 'high', 'latest'])
  })
  it('a bad `marks` value draws no extra mark, and the record\'s own marks stay', () => {
    const el = mount({ marks: '[{"t":"2024-02",' }, peaks())
    expect(marks(el).map((b) => b.dataset.k)).toEqual(['low', 'high', 'latest'])
    el.setAttribute('marks', '{"t":"2024-02","label":"not a list"}')
    expect(marks(el)).toHaveLength(3)
    const cyclic: Record<string, unknown> = {}; cyclic.self = cyclic
    el.marks = [cyclic as never]
    expect(marks(el)).toHaveLength(3)
  })
  it('escapes a bookmark\'s words', () => {
    const el = mount({ marks: JSON.stringify([{ t: '2024-02-01', label: '<img src=x onerror=alert(1)>' }]) }, peaks())
    expect(el.shadowRoot!.querySelector('[data-r=marks] img')).toBeNull()
    expect(marks(el).find((b) => b.dataset.k === 'mark')!.querySelector('.tip')!.textContent).toBe('<img src=x onerror=alert(1)>: 1.00 on 1 Feb 2024')
  })
  it('Escape hides a focused mark\'s label until focus leaves it', () => {
    const el = mount({}, peaks())
    const b = marks(el)[0]
    b.focus()
    b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(b.classList.contains('quiet')).toBe(true)
    b.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    expect(b.classList.contains('quiet')).toBe(false)
  })
  it('no marks without a record: the steps alone draw no chart', () => {
    const el = mount({ marks: '[{"t":"2026-01-01","label":"x"}]' }, null)
    el.steps = ['2026-01-01', '2026-01-02']
    expect($(el, '[data-r=chart]').hidden).toBe(true)
    expect(marks(el)).toHaveLength(0)
  })
  it('the marks never say better or worse', () => {
    const el = mount({ unit: '°C' }, peaks())
    expect(names(el).join(' ') + $(el, '[data-r=mkey]').textContent).not.toMatch(/better|worse|good|bad|warn|alert/i)
  })
})

describe('Play', () => {
  it('waits for the map to draw each step (`drawn`), then steps on', () => {
    const el = mount({ t: '2025-06-01', drawn: '2025-05-31' })
    const got = changes(el)
    btn(el, 'play').click()
    expect(btn(el, 'play').textContent).toBe('Pause')
    expect(btn(el, 'play').getAttribute('aria-pressed')).toBe('true')
    vi.advanceTimersByTime(PLAY_MS * 3)
    expect(got).toEqual([])                   // the map has not drawn 1 Jun yet
    el.setAttribute('drawn', '2025-06-01')
    vi.advanceTimersByTime(PLAY_MS)
    expect(got).toEqual(['2025-06-02'])
    vi.advanceTimersByTime(PLAY_MS * 3)
    expect(got).toEqual(['2025-06-02'])       // and waits again
  })
  it('without `drawn` it steps on its own; a `problem` stops it', () => {
    const el = mount({ t: '2025-06-01' })
    const play: boolean[] = []
    el.addEventListener('om-timebar-play', (e) => play.push((e as CustomEvent).detail.playing))
    el.play()
    vi.advanceTimersByTime(PLAY_MS * 2)
    expect(el.getAttribute('t')).toBe('2025-06-03')
    el.setAttribute('problem', 'no data')
    expect(el.playing).toBe(false)
    expect(play).toEqual([true, false])
  })
  it('stops at the last step; Play at the end starts again from the window\'s start', () => {
    const el = mount({}, daily(40))
    el.play()
    expect($(el, '[data-r=date]').textContent).toBe('1 Jan 2024')
    el.setAttribute('t', '2024-02-09')
    vi.advanceTimersByTime(PLAY_MS)
    expect(el.playing).toBe(false)
  })
})

describe('without a record', () => {
  const steps = Array.from({ length: 30 }, (_, i) => `${isoOf(dayOf('2026-11-20') + i)}T12:00:00Z`)
  it('walks the dataset\'s own steps and says why there is no chart; the host\'s note sits beside it', () => {
    const el = mount({ label: 'Sea surface temperature', place: 'Monterey Bay' }, null, '<button slot="note" id="alt">Show another layer</button>')
    el.steps = steps
    expect($(el, '[data-r=chart]').hidden).toBe(true)
    expect($(el, '[data-r=msg]').textContent).toBe('No series is computed for Monterey Bay from this layer: Sea surface temperature is sliced for the map one step at a time. ' +
      "The buttons above still step the map through the dataset's own daily steps, 20 Nov 2026 to 19 Dec 2026. ")
    expect($(el, '[data-r=msg] slot[name=note]')).toBeTruthy()
    expect($(el, '[data-r=date]').textContent).toBe('19 Dec 2026')
    expect(btn(el, 'high').hidden).toBe(true)
    btn(el, 'back').click()
    vi.advanceTimersByTime(SEND_MS)
    expect(el.getAttribute('t')).toBe('2026-12-18')
  })
  it('an extent alone (first, last, step) gives the steps, a calendar month apart when monthly', () => {
    const el = mount({ first: '2002-06-16', last: '2026-11-16', step: 'P1M', t: '2026-03' }, null)
    expect($(el, '[data-r=date]').textContent).toBe('16 Mar 2026')
    btn(el, 'back').click()
    vi.advanceTimersByTime(SEND_MS)
    expect(el.getAttribute('t')).toBe('2026-02-16')
  })
  it('says nothing until the host does: no record, no steps, no status', () => {
    const el = mount({}, null)
    expect($(el, '[data-r=msg]').textContent).toBe('')
    expect(btn(el, 'play').disabled).toBe(true)
  })
})

describe('the host\'s states', () => {
  it('loading, then an error with Try again, then the record', () => {
    const el = mount({ status: 'loading' }, null)
    expect($(el, '[data-r=msg]').textContent).toBe("Reading the place's record…")
    el.setAttribute('status', 'error')
    el.setAttribute('message', 'HTTP 503')
    expect($(el, '[data-r=msg]').textContent).toBe("The place's record could not be read (HTTP 503). Try again")
    let retried = 0
    el.addEventListener('om-timebar-retry', () => retried++)
    btn(el, 'retry').click()
    expect(retried).toBe(1)
    el.removeAttribute('status')
    el.record = daily(50)
    expect($(el, '[data-r=chart]').hidden).toBe(false)
  })
  it('a categorical layer is said, not charted', () => {
    const el = mount({ status: 'categorical' }, daily(50))
    expect($(el, '[data-r=chart]').hidden).toBe(true)
    expect($(el, '[data-r=msg]').textContent).toMatch(/^This layer is classes, not a quantity/)
  })
  it('a record read under an earlier id says so under the chart', () => {
    const el = mount({ 'carried-from': 'NMS:FKNMS' })
    expect($(el, '[data-r=key]').textContent).toMatch(/computed under the place's earlier id NMS:FKNMS and read as it was$/)
  })
  it('escapes what the host says', () => {
    const el = mount({ place: '<img src=x onerror=alert(1)>', status: 'none' }, null)
    el.steps = ['2026-01-01', '2026-01-02']
    expect($(el, '[data-r=msg] img')).toBeNull()
    expect($(el, '[data-r=msg]').textContent).toMatch(/^No series is computed for <img src=x onerror=alert\(1\)> from this layer/)
  })
})

describe('over the map', () => {
  it('puts ◀ Play ▶, a slider along the chart\'s window and the date in the frame `onmap` names', () => {
    document.body.innerHTML = '<div id="map" style="position:relative"></div>'
    const el = mount({ onmap: '#map', t: '2025-06-01' })
    const host = document.querySelector('#map > .om-timebar-onmap') as HTMLElement
    expect(host).toBeTruthy()
    const r = host.shadowRoot!
    expect(r.querySelector('[role=group]')!.getAttribute('aria-label')).toBe('Map date')
    const input = r.querySelector('input') as HTMLInputElement
    expect(input.getAttribute('aria-label')).toBe('Map date, along the window of the chart below')
    expect(input.getAttribute('aria-valuetext')).toBe('1 Jun 2025')
    expect(Number(input.max) - Number(input.min)).toBe(365)
    expect(r.querySelector('[data-a=to]')!.textContent).toBe('1 Jun 2025 ↓')
    input.value = String(Number(input.value) + 3)
    input.dispatchEvent(new Event('input'))
    expect($(el, '[data-r=date]').textContent).toBe('4 Jun 2025')
    input.dispatchEvent(new Event('change'))
    vi.advanceTimersByTime(SEND_MS)
    expect(el.getAttribute('t')).toBe('2025-06-04')
    ;(r.querySelector('[data-a=on]') as HTMLButtonElement).click()
    vi.advanceTimersByTime(SEND_MS)
    expect(el.getAttribute('t')).toBe('2025-06-05')
  })
  it('leaves with the element', () => {
    document.body.innerHTML = '<div id="map"></div>'
    const el = mount({ onmap: '#map' })
    expect(document.querySelectorAll('.om-timebar-onmap')).toHaveLength(1)
    el.remove()
    expect(document.querySelectorAll('.om-timebar-onmap')).toHaveLength(0)
  })
})

describe('the theme and the width', () => {
  it('`theme` pins the scheme; else the page\'s <html data-theme>, followed', async () => {
    const el = mount({ theme: 'dark' })
    expect($(el, '.tb').dataset.scheme).toBe('dark')
    el.removeAttribute('theme')
    expect($(el, '.tb').dataset.scheme).toBe('auto')
    document.documentElement.setAttribute('data-theme', 'light')
    await vi.waitFor(() => expect($(el, '.tb').dataset.scheme).toBe('light'))
  })
  it('at 390 px the bar takes the phone layout (larger targets)', () => {
    const el = mount()
    expect($(el, '.tb').classList.contains('narrow')).toBe(false)
    resize(el, 390)
    expect($(el, '.tb').classList.contains('narrow')).toBe(true)
    expect(Number($(el, '[data-r=svg]').getAttribute('width'))).toBe(390 - 26)
  })
  it('no external font or stylesheet: one inline style element, no link, no @import or url()', () => {
    const el = mount()
    expect(el.shadowRoot!.querySelectorAll('link')).toHaveLength(0)
    expect([...el.shadowRoot!.querySelectorAll('style')].map((s) => s.textContent).join('')).not.toMatch(/@import|@font-face|url\(/)
  })
})

describe('registration', () => {
  it('defines om-timebar once, and another tag on request', () => {
    defineTimebar()
    expect(customElements.get('om-timebar')).toBe(OmTimebar)
    defineTimebar('om-time')
    expect(customElements.get('om-time')).toBeTruthy()
    expect(customElements.get('om-time')).not.toBe(OmTimebar)
  })
})
