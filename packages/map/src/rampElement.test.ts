// @vitest-environment happy-dom
// <om-ramp> in a DOM (rampElement.ts): the bar and its ticks, the words, a property set before the element was defined, the
// palette menu by mouse and keyboard, the Reversed switch, the layer's own palette, a bar that is not a button, the marker,
// the registration
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { defineRamp, OmRamp, type PaletteChangeDetail, type ScaleChangeDetail } from './rampElement.js'
import { SCALE_WHY, type ScaleContext } from './scale.js'

beforeAll(() => defineRamp())
afterEach(() => { document.body.innerHTML = '' })

const tick = () => new Promise((r) => setTimeout(r, 0))
async function make(props: Partial<OmRamp> = {}, attrs: Record<string, string> = {}) {
  const el = document.createElement('om-ramp') as OmRamp
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  Object.assign(el, props)
  document.body.append(el)
  await tick()
  return el
}
const $ = (el: OmRamp, s: string) => el.shadowRoot!.querySelector(s) as HTMLElement
const $$ = (el: OmRamp, s: string) => [...el.shadowRoot!.querySelectorAll(s)] as HTMLElement[]
const key = (t: HTMLElement, k: string) => t.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true }))

describe('the bar and its ticks', () => {
  it('draws the colours and puts five ticks under it on a larger screen: the ends, the quarters and the middle, the units with the high one', async () => {
    const el = await make({ colors: ['#000000', '#ffffff'], min: 9.71, max: 30.4, units: '°C' })
    expect($(el, '.fill.a').style.background).toContain('linear-gradient')
    expect($$(el, '.ticks span').map((s) => [s.className, s.textContent, s.style.left])).toEqual([
      ['lo', '9.71', ''], ['mid', '14.9', '25%'], ['mid', '20.1', '50%'], ['mid', '25.2', '75%'], ['hi', '30.4 °C', ''],
    ])
    expect($(el, '.ticks').getAttribute('aria-hidden')).toBe('true')
    expect($(el, '.sr').textContent).toBe('Colour scale from 9.71 to 30.4 °C')
  })
  it('ticks=2 keeps the ends only', async () => {
    const el = await make({ colors: ['#000000', '#ffffff'], min: 9.71, max: 30.4, units: '°C', ticks: 2 })
    expect($$(el, '.ticks span').map((s) => [s.className, s.textContent])).toEqual([['lo', '9.71'], ['hi', '30.4 °C']])
  })
  it('three ticks on a phone: the ends and the middle (map 0.10.3)', async () => {
    const real = globalThis.matchMedia
    globalThis.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia
    try {
      const el = await make({ colors: ['#000000', '#ffffff'], min: 14.5, max: 33.6, units: '°C' })
      expect($$(el, '.ticks span').map((s) => s.textContent)).toEqual(['14.5', '24.1', '33.6 °C'])
    } finally { globalThis.matchMedia = real }
  })
  it('fewer ticks when their labels would touch, five again on a bar wide enough', async () => {
    const real = HTMLElement.prototype.getBoundingClientRect
    let W = 300
    const box = (left: number, width: number) => ({ left, right: left + width, width, top: 0, bottom: 10, height: 10, x: left, y: 0, toJSON() {} }) as DOMRect
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.classList.contains('ticks')) return box(0, W)
      if (this.tagName === 'SPAN' && this.parentElement?.classList.contains('ticks')) {
        const w = 80
        return box(this.className === 'lo' ? 0 : this.className === 'hi' ? W - w : (parseFloat(this.style.left) / 100) * W - w / 2, w)
      }
      return real.call(this)
    }
    try {
      const el = await make({ colors: ['#000000', '#ffffff'], min: 14.5, max: 33.6, units: '°C' })
      expect($$(el, '.ticks span').map((s) => s.textContent)).toEqual(['14.5', '24.1', '33.6 °C'])
      W = 600
      el.ticks = 'auto'
      await tick()
      expect($$(el, '.ticks span')).toHaveLength(5)
    } finally { HTMLElement.prototype.getBoundingClientRect = real }
  })
  it('a log bar (the log attribute) labels its middle ticks at the geometric steps', async () => {
    const el = await make({}, { colors: '#000000 #ffffff', min: '1', max: '10000', units: 'records', log: '' })
    expect($$(el, '.ticks span').map((s) => s.textContent)).toEqual(['1.00', '10.0', '100', '1000', '10000 records'])
  })
  it('three ticks with ticks=3; the attributes as well as the properties', async () => {
    const el = await make({}, { colors: '#000000 #888888 #ffffff', min: '0', max: '1', ticks: '3', label: 'Chlorophyll' })
    expect($$(el, '.ticks span').map((s) => s.textContent)).toEqual(['0.00', '0.50', '1.00'])
    expect($(el, '.sr').textContent).toBe('Chlorophyll, colour scale from 0.00 to 1.00')
  })
  it('no values, no ticks; quiet leaves the words to the host', async () => {
    const el = await make({ colors: ['#000000', '#ffffff'] })
    expect($(el, '.ticks').hidden).toBe(true)
    const q = await make({ colors: ['#000000', '#ffffff'], min: 0, max: 1, quiet: true })
    expect($(q, '.sr').textContent).toBe('')
  })
  it('a palette id gives the colours when none are set', async () => {
    const el = await make({ palette: 'thermal', min: 0, max: 1 })
    expect(el.colors[0]).toBe('#042333')
  })
  it('reads a property set before the element was defined (a framework that rendered first)', async () => {
    const el = document.createElement('om-ramp-late') as OmRamp
    ;(el as unknown as Record<string, unknown>).min = 1
    ;(el as unknown as Record<string, unknown>).max = 2
    ;(el as unknown as Record<string, unknown>).colors = ['#000000', '#ffffff']
    document.body.append(el)
    defineRamp('om-ramp-late')
    await tick()
    expect($$(el, '.ticks span').map((s) => s.textContent)).toEqual(['1.00', '1.25', '1.50', '1.75', '2.00'])
  })
})

describe('the palette menu', () => {
  it('the bar is not a button without choose', async () => {
    const el = await make({ colors: ['#000000', '#ffffff'], min: 0, max: 1 })
    expect($(el, '.bar').getAttribute('aria-hidden')).toBe('true')
    expect($(el, '.bar').tabIndex).toBe(-1)
    $(el, '.bar').click()
    expect(el.isOpen).toBe(false)
  })
  it('a click opens it on the palette drawn, by kind, and a choice sends palettechange and closes it', async () => {
    const el = await make({ palette: 'thermal', min: 0, max: 1, choose: true })
    const bar = $(el, '.bar')
    expect(bar.getAttribute('aria-label')).toBe('Palette: thermal. Choose another')
    expect(bar.getAttribute('aria-haspopup')).toBe('dialog')                  // a chooser since 0.10.0: the palettes are its listbox
    expect($(el, '.pal').getAttribute('role')).toBe('listbox')
    bar.click()
    expect(el.isOpen).toBe(true)
    expect(bar.getAttribute('aria-expanded')).toBe('true')
    expect($$(el, '.grp').map((g) => g.textContent)).toEqual(['Sequential'])     // the short list: those that suit thermal
    expect($(el, '.opt[aria-selected=true]').dataset.id).toBe('thermal')
    $(el, '.more').click()                                                        // All palettes: by kind, its own first
    expect($$(el, '.grp').map((g) => g.textContent)).toEqual(['Sequential', 'Diverging', 'Cyclic'])
    const sent: string[] = []
    el.addEventListener('palettechange', (e) => sent.push((e as CustomEvent<PaletteChangeDetail>).detail.palette))
    $(el, '.opt[data-id=haline]').click()
    expect(sent).toEqual(['haline'])
    expect(el.palette).toBe('haline')
    expect(el.isOpen).toBe(false)
  })
  it('by keyboard: arrows, Enter, Escape back to the bar', async () => {
    const el = await make({ palette: 'thermal', min: 0, max: 1, choose: true })
    const bar = $(el, '.bar')
    key(bar, 'ArrowDown')
    expect(el.isOpen).toBe(true)
    const menu = $(el, '.menu')
    expect((el.shadowRoot!.activeElement as HTMLElement).dataset.id).toBe('thermal')
    key(menu, 'ArrowDown')
    const next = (el.shadowRoot!.activeElement as HTMLElement).dataset.id
    expect(next).toBe('viridis')                                    // the short list: thermal, then viridis and its family, gray
    const sent: string[] = []
    el.addEventListener('palettechange', (e) => sent.push((e as CustomEvent<PaletteChangeDetail>).detail.palette))
    key(menu, 'Enter')
    expect(sent).toEqual(['viridis'])
    bar.click()
    key(menu, 'Escape')
    expect(el.isOpen).toBe(false)
    expect(el.shadowRoot!.activeElement).toBe(bar)
  })
  it('Reversed lists the palettes the other way round and turns the one drawn, the menu left open', async () => {
    const el = await make({ palette: 'thermal', min: 0, max: 1, choose: true })
    const sent: string[] = []
    el.addEventListener('palettechange', (e) => sent.push((e as CustomEvent<PaletteChangeDetail>).detail.palette))
    $(el, '.bar').click()
    $(el, '.rev').click()
    expect(sent).toEqual(['thermal_r'])
    expect(el.isOpen).toBe(true)
    expect($(el, '.rev').getAttribute('aria-pressed')).toBe('true')
    expect($(el, '.opt[aria-selected=true]').dataset.id).toBe('thermal_r')
  })
  it('regression (map 0.10.1): with the layer\'s own palette drawn, Reversed turns it round, and back to the layer\'s own (\'\')', async () => {
    const el = await make({ palette: '', defaultPalette: 'thermal', min: 0, max: 1, choose: true })
    const sent: string[] = []
    el.addEventListener('palettechange', (e) => sent.push((e as CustomEvent<PaletteChangeDetail>).detail.palette))
    $(el, '.bar').click()
    $(el, '.rev').click()
    expect(sent).toEqual(['thermal_r'])
    expect(el.palette).toBe('thermal_r')
    $(el, '.rev').click()
    expect(sent).toEqual(['thermal_r', ''])
    expect(el.isOpen).toBe(true)
  })
  it('the layer\'s own palette is the first entry and sends \'\'', async () => {
    const el = await make({ palette: 'haline', defaultPalette: 'thermal', min: 0, max: 1, choose: true })
    $(el, '.bar').click()
    const first = $$(el, '.opt')[0]
    expect(first.textContent).toBe('The layer’s own (thermal)')
    const sent: string[] = []
    el.addEventListener('palettechange', (e) => sent.push((e as CustomEvent<PaletteChangeDetail>).detail.palette))
    first.click()
    expect(sent).toEqual([''])
  })
  it('a press outside closes it', async () => {
    const el = await make({ palette: 'thermal', min: 0, max: 1, choose: true })
    $(el, '.bar').click()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }))
    expect(el.isOpen).toBe(false)
  })
})

describe('a boolean property set as a host sets it (map 0.10.2)', () => {
  it('regression: choose = \'\' (Svelte\'s choose="" on an element already defined) opens the chooser', async () => {
    const el = await make({ palette: 'thermal', min: 0, max: 1, choose: '' as never })
    expect(el.choose).toBe(true)
    expect($(el, '.bar').classList.contains('choose')).toBe(true)
    $(el, '.bar').click()
    expect(el.isOpen).toBe(true)
  })
  it('\'\' and true and \'true\' are on; false, null, undefined and \'false\' are off; quiet and noReverse the same', async () => {
    const el = await make({ min: 0, max: 1 })
    const seen = (['', true, 'true', 'x', false, null, undefined, 'false'] as unknown[]).map((v) => {
      Object.assign(el, { choose: v, quiet: v, noReverse: v })
      return [el.choose, el.quiet, el.noReverse].every((b) => b === el.choose) ? el.choose : 'mixed'
    })
    expect(seen).toEqual([true, true, true, true, false, false, false, false])
  })
})

describe('a tap on a phone (map 0.10.0)', () => {
  const tap = (t: HTMLElement) => {
    for (const type of ['pointerdown', 'pointerup']) t.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', bubbles: true, composed: true }))
  }
  it('a tap (pointer events of touch type) opens the chooser, without waiting for a click; the click after it does not close it', async () => {
    const el = await make({ palette: 'thermal', min: 0, max: 1, choose: true })
    tap($(el, '.bar'))
    expect(el.isOpen).toBe(true)
    $(el, '.bar').click()                                           // the click the phone sends after the tap
    expect(el.isOpen).toBe(true)
    tap($(el, '.bar'))                                              // a second tap closes it
    expect(el.isOpen).toBe(false)
  })
  it('a mouse still opens it by its click, not its pointerup', async () => {
    const el = await make({ palette: 'thermal', min: 0, max: 1, choose: true })
    $(el, '.bar').dispatchEvent(new PointerEvent('pointerup', { pointerType: 'mouse', bubbles: true, composed: true }))
    expect(el.isOpen).toBe(false)
    $(el, '.bar').click()
    expect(el.isOpen).toBe(true)
  })
  it('the bar\'s hit area is taller than the bar: 6 px above and below it', async () => {
    const el = await make({ palette: 'thermal', min: 0, max: 1, choose: true })
    const css = el.shadowRoot!.querySelector('style')!.textContent!
    expect(css).toMatch(/\.bar\{[^}]*padding:6px 0;margin:-6px 0/)
    expect($(el, '.bar .track .fill.a')).toBeTruthy()
  })
  it('regression: a scroll inside the chooser (a long list of palettes) leaves it open; a page scroll closes it', async () => {
    const el = await make({ palette: 'thermal', min: 0, max: 1, choose: true })
    $(el, '.bar').click()
    $(el, '.more').click()
    $(el, '.pal').dispatchEvent(new Event('scroll'))
    window.dispatchEvent(Object.assign(new Event('scroll'), {}))
    expect(el.isOpen).toBe(false)
    $(el, '.bar').click()
    const menu = $(el, '.menu')
    // a scroll whose target is the menu, as a capture listener on the window receives it
    const e = new Event('scroll')
    Object.defineProperty(e, 'target', { value: menu })
    window.dispatchEvent(e)
    expect(el.isOpen).toBe(true)
  })
  it('regression: the focus moves into the chooser without scrolling the page (a scroll would close it as it opens)', async () => {
    const el = await make({ palette: 'thermal', min: 0, max: 1, choose: true })
    const seen: (FocusOptions | undefined)[] = []
    const orig = HTMLElement.prototype.focus
    HTMLElement.prototype.focus = function (o?: FocusOptions) { seen.push(o); return orig.call(this, o) }
    try { $(el, '.bar').click() } finally { HTMLElement.prototype.focus = orig }
    expect(seen[0]).toEqual({ preventScroll: true })
    expect(el.isOpen).toBe(true)
  })
})

describe('the colour scale in the chooser (map 0.10.0)', () => {
  const ctx: ScaleContext = {
    place: 'Florida Keys National Marine Sanctuary', variable: 'CRW_SST', units: '°C', slice: [22.2, 27.1],
    placeRange: { min: 14.47, max: 33.6, basis: 'cell', first: '1985-04-01', last: '2026-12-20' },
    datasetRange: { min: -2, max: 34, source: 'colorBar', converted: false },
  }
  const settle = async () => { await tick(); await new Promise((r) => setTimeout(r, 30)) }
  it('under the palettes, the four choices with their numbers and where they come from; chooseropen is sent', async () => {
    const el = await make({ palette: 'thermal', min: 22.2, max: 27.1, units: '°C', choose: true, scaleModes: ['day', 'place', 'dataset', 'custom'], scaleContext: ctx })
    let opened = 0
    el.addEventListener('chooseropen', () => opened++)
    expect($(el, '.bar').getAttribute('aria-label')).toBe('Palette: thermal. Choose another palette or the colour scale')
    $(el, '.bar').click()
    await settle()
    expect(opened).toBe(1)
    expect($(el, '.menu').getAttribute('role')).toBe('dialog')
    expect($(el, '.sc h3').textContent).toBe('Colour scale')
    expect($$(el, '.sc .m').map((b) => [b.querySelector('.n')!.textContent, b.querySelector('.v')!.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['This day', '22.2 to 27.1 °C', 'true'], ['This place, whole record', '14.5 to 33.6 °C', 'false'], ['Whole dataset', '-2.00 to 34.0 °C', 'false'], ['Custom', '', 'false'],
    ])
    expect($$(el, '.sc .m')[1].querySelector('.w')!.textContent).toBe('lowest and highest daily cell value in Florida Keys National Marine Sanctuary, 1985\u20132026')
  })
  it('a choice sends scalechange with its link value and closes the chooser, the focus on the bar', async () => {
    const el = await make({ palette: 'thermal', min: 22.2, max: 27.1, choose: true, scaleModes: 'day place dataset custom' as never, scaleContext: ctx })
    const sent: (string | null)[] = []
    el.addEventListener('scalechange', (e) => sent.push((e as CustomEvent<ScaleChangeDetail>).detail.scale))
    $(el, '.bar').click()
    await settle()
    $$(el, '.sc .m')[1].click()
    expect(sent).toEqual(['place'])
    expect(el.scale).toBe('place')
    expect(el.isOpen).toBe(false)
    expect(el.shadowRoot!.activeElement).toBe($(el, '.bar'))
    $(el, '.bar').click()
    await settle()
    $$(el, '.sc .m')[0].click()
    expect(sent).toEqual(['place', null])                           // this day: null, so the link drops the key
  })
  it('Custom: two fields filled with the range drawn, checked, then sent; the arrows are the fields\' own', async () => {
    const el = await make({ palette: 'thermal', min: 22.2, max: 27.1, units: '°C', choose: true, scaleModes: ['day', 'place', 'dataset', 'custom'], scaleContext: ctx })
    const sent: (string | null)[] = []
    el.addEventListener('scalechange', (e) => sent.push((e as CustomEvent<ScaleChangeDetail>).detail.scale))
    $(el, '.bar').click()
    await settle()
    $$(el, '.sc .m')[3].click()
    const [lo, hi] = $$(el, '.sc input') as HTMLInputElement[]
    expect([lo.value, hi.value]).toEqual(['22.2', '27.1'])
    expect(el.shadowRoot!.activeElement).toBe(lo)
    key(lo, 'ArrowDown')
    expect(el.shadowRoot!.activeElement).toBe(lo)                   // not taken by the palette list
    hi.value = '20'
    ;($(el, '.sc form') as HTMLFormElement).requestSubmit()
    expect($(el, '.sc .p').textContent).toBe('The minimum must be below the maximum.')
    expect(sent).toEqual([])
    hi.value = '30'
    ;($(el, '.sc form') as HTMLFormElement).requestSubmit()
    expect(sent).toEqual(['22.2:30'])
  })
  it('a mode that cannot be had is disabled with the reason; a note disables every mode and says why', async () => {
    const el = await make({ palette: 'thermal', min: 0, max: 1, choose: true, scaleModes: ['day', 'place', 'dataset', 'custom'], scaleContext: { ...ctx, placeRange: { why: SCALE_WHY.url } } })
    $(el, '.bar').click()
    await settle()
    const place = $$(el, '.sc .m')[1] as HTMLButtonElement
    expect(place.disabled).toBe(true)
    expect(place.querySelector('.w')!.textContent).toBe(`not available: ${SCALE_WHY.url}`)
    el.scaleNote = SCALE_WHY.anomaly
    await settle()
    expect(($$(el, '.sc .m') as HTMLButtonElement[]).every((b) => b.disabled)).toBe(true)
    expect($(el, '.sc .note').textContent).toBe(`${SCALE_WHY.anomaly}.`)
  })
  it('a tile layer offers only its server\'s range and a custom one; the context as a JSON attribute', async () => {
    const el = await make({ palette: 'thermal', min: -1.79, max: 29.44, choose: true }, {
      'scale-modes': 'dataset custom', scale: 'dataset',
      'scale-context': JSON.stringify({ place: 'this place', variable: 'thetao', units: '°C', datasetRange: { min: -1.79, max: 29.44, source: 'provider', converted: false, by: 'Copernicus Marine' } }),
    })
    $(el, '.bar').click()
    await settle()
    expect($$(el, '.sc .m').filter((b) => !b.hidden).map((b) => b.querySelector('.n')!.textContent)).toEqual(['Whole dataset', 'Custom'])
    expect($$(el, '.sc .m')[2].querySelector('.w')!.textContent).toBe('the range Copernicus Marine draws thetao over (its own legend)')
  })
  it('a colour scale without palettes: the bar opens the scale alone, the focus on the choice drawn', async () => {
    const el = await make({ colors: ['#000000', '#ffffff'], min: 0, max: 1, scaleModes: ['day', 'custom'], scale: '0:2', scaleContext: ctx })
    expect($(el, '.bar').getAttribute('aria-label')).toBe('Colour scale. Choose what the colours stretch over')
    $(el, '.bar').click()
    await settle()
    expect($(el, '.pal').hidden).toBe(true)
    expect((el.shadowRoot!.activeElement as HTMLElement).dataset.mode).toBe('custom')
  })
  it('opened near the bottom of a short screen it opens upwards, no taller than the room above, and stays open', async () => {
    const el = await make({ palette: 'thermal', min: 0, max: 1, choose: true, scaleModes: ['day', 'place', 'dataset', 'custom'], scaleContext: ctx })
    const h0 = window.innerHeight, w0 = window.innerWidth
    Object.defineProperty(window, 'innerHeight', { value: 664, configurable: true })
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
    $(el, '.bar').getBoundingClientRect = () => ({ top: 600, bottom: 624, left: 16, right: 374, width: 358, height: 24, x: 16, y: 600, toJSON() {} })
    try {
      $(el, '.bar').click()
      await settle()
      const m = $(el, '.menu')
      expect(m.style.bottom).toBe(`${664 - 600 + 6}px`)
      expect(m.style.top).toBe('')
      expect(m.style.maxHeight).toBe(`min(${600 - 14}px, 32rem)`)
      expect(el.isOpen).toBe(true)
    } finally {
      Object.defineProperty(window, 'innerHeight', { value: h0, configurable: true })
      Object.defineProperty(window, 'innerWidth', { value: w0, configurable: true })
    }
  })
})

describe('the short list and All palettes', () => {
  it('lists the palettes that suit the layer, then every one at a press of All palettes, and back', async () => {
    const el = await make({ defaultPalette: 'thermal', min: 0, max: 1, choose: true })
    $(el, '.bar').click()
    const ids = () => $$(el, '.opt').map((o) => o.dataset.id)
    expect(ids()).toEqual(['', 'thermal', 'viridis', 'cividis', 'plasma', 'magma', 'inferno', 'gray'])
    expect($(el, '.more')!.textContent).toBe('All palettes')
    $(el, '.more')!.click()
    expect(ids()).toContain('algae')
    expect(ids()).toContain('balance')
    expect($(el, '.more')!.getAttribute('aria-pressed')).toBe('true')
    $(el, '.more')!.click()
    expect(ids()).not.toContain('algae')
  })
  it('opens on every palette when the one drawn is not on the short list', async () => {
    const el = await make({ defaultPalette: 'thermal', palette: 'algae', min: 0, max: 1, choose: true })
    $(el, '.bar').click()
    expect($$(el, '.opt').map((o) => o.dataset.id)).toContain('algae')
    expect($(el, '.more')!.textContent).toBe('Fewer palettes')
  })
})

describe('a server\'s palettes (Copernicus Marine\'s tiles)', () => {
  it('the menu offers only those, with no Reversed switch', async () => {
    const el = await make({ palette: 'algae', min: 0, max: 1, choose: true, palettes: ['algae', 'thermal', 'balance'], noReverse: true })
    $(el, '.bar').click()
    expect($$(el, '.opt').map((o) => o.dataset.id)).toEqual(['algae'])           // the short list: algae; no other that suits it
    $(el, '.more').click()
    expect($$(el, '.opt').map((o) => o.dataset.id)).toEqual(['thermal', 'algae', 'balance'])
    expect($(el, '.rev')).toBeNull()
  })
})

describe('the marker', () => {
  it('a value\'s line at its place along the bar, its label, kept inside at the ends', async () => {
    const el = await make({ colors: ['#000000', '#ffffff'], min: 0, max: 10, marker: 2.5 })
    expect($(el, '.marker').hidden).toBe(false)
    expect($(el, '.marker').style.left).toBe('25%')
    expect($(el, '.marker span').textContent).toBe('2.50')
    el.marker = 10; el.markerLabel = 'ten'
    await tick()
    expect($(el, '.marker').classList.contains('end')).toBe(true)
    expect($(el, '.marker span').textContent).toBe('ten')
    el.marker = null
    await tick()
    expect($(el, '.marker').hidden).toBe(true)
  })
})

describe('forced colours (Windows high contrast, map 0.5.2)', () => {
  it('keeps the colours of the bar and the swatches, which are the data, and draws their edges in the system colour', async () => {
    const el = await make({ colors: ['#000000', '#ffffff'], min: 0, max: 1 })
    const css = el.shadowRoot!.querySelector('style')!.textContent!
    expect(css).toContain('@media (forced-colors:active){.fill,.sw{forced-color-adjust:none}')
    expect(css).toContain('border:1px solid CanvasText')
  })
  it('keeps them in print too: a browser leaves out backgrounds when it prints unless told they matter', async () => {
    const el = await make({ colors: ['#000000', '#ffffff'], min: 0, max: 1 })
    expect(el.shadowRoot!.querySelector('style')!.textContent).toContain('.fill,.sw,.marker{-webkit-print-color-adjust:exact;print-color-adjust:exact}')
  })
})

describe('registration', () => {
  it('defines om-ramp once; a second call does nothing', () => {
    expect(customElements.get('om-ramp')).toBeDefined()
    expect(() => defineRamp()).not.toThrow()
    expect(document.createElement('om-ramp')).toBeInstanceOf(OmRamp)
  })
})
