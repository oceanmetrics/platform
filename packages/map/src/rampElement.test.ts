// @vitest-environment happy-dom
// <om-ramp> in a DOM (rampElement.ts): the bar and its ticks, the words, a property set before the element was defined, the
// palette menu by mouse and keyboard, the Reversed switch, the layer's own palette, a bar that is not a button, the marker,
// the registration
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { defineRamp, OmRamp, type PaletteChangeDetail } from './rampElement.js'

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
  it('draws the colours and puts the low and high values at ticks under its ends, the units with the high one', async () => {
    const el = await make({ colors: ['#000000', '#ffffff'], min: 9.71, max: 30.4, units: '°C' })
    expect($(el, '.fill.a').style.background).toContain('linear-gradient')
    expect($$(el, '.ticks span').map((s) => [s.className, s.textContent])).toEqual([['lo', '9.71'], ['hi', '30.4 °C']])
    expect($(el, '.ticks').getAttribute('aria-hidden')).toBe('true')
    expect($(el, '.sr').textContent).toBe('Colour scale from 9.71 to 30.4 °C')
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
    expect($$(el, '.ticks span').map((s) => s.textContent)).toEqual(['1.00', '2.00'])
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
    expect(bar.getAttribute('aria-haspopup')).toBe('listbox')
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
