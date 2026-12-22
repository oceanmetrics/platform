// @vitest-environment happy-dom
// the bar's place suggestions in a DOM (suggest.ts): typing asks the host after a pause, the list, the arrows, Enter and a
// click go to a place (or the host routes it), Escape closes, a redraw of the bar keeps it, a bar without a field
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineNav, type OmNav } from '../src/index.js'
import { attachSuggest, type NavPickDetail, type NavSuggestion } from '../src/suggest.js'

class FakeRO { observe() {} unobserve() {} disconnect() {} }
beforeAll(() => { vi.stubGlobal('ResizeObserver', FakeRO); defineNav() })
beforeEach(() => { document.body.innerHTML = ''; vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

const PLACES: NavSuggestion[] = [
  { label: 'Florida Keys National Marine Sanctuary', detail: 'ONMS:FKNMS · NOAA National Marine Sanctuaries', href: 'https://oceanmetrics.io/places/p/ONMS:FKNMS' },
  { label: 'Flower Garden Banks National Marine Sanctuary', detail: 'ONMS:FGBNMS', href: 'https://oceanmetrics.io/places/p/ONMS:FGBNMS' },
]
function mount(attrs: Record<string, string> = {}): OmNav {
  const el = document.createElement('om-nav') as OmNav
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  document.body.append(el)
  return el
}
const field = (el: OmNav) => el.shadowRoot!.querySelector('input') as HTMLInputElement
const list = (el: OmNav) => el.shadowRoot!.querySelector('ul.sug') as HTMLUListElement
const options = (el: OmNav) => [...list(el).querySelectorAll('li')]
async function type(el: OmNav, text: string) {
  const f = field(el)
  f.value = text
  f.dispatchEvent(new Event('input'))
  await vi.advanceTimersByTimeAsync(200)
}
const key = (el: OmNav, k: string) => field(el).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))

describe('typing in the bar asks the host', () => {
  it('after a pause, from two characters, and lists what it found as options of the field', async () => {
    const el = mount()
    const fn = vi.fn((q: string) => PLACES.filter((p) => p.label.toLowerCase().startsWith(q.toLowerCase())))
    attachSuggest(el, fn)
    const f = field(el)
    expect(f.getAttribute('role')).toBe('combobox')
    expect(f.getAttribute('aria-controls')).toBe(list(el).id)
    await type(el, 'f')
    expect(fn).not.toHaveBeenCalled()
    expect(list(el).hidden).toBe(true)
    f.value = 'fl'; f.dispatchEvent(new Event('input'))
    f.value = 'flo'; f.dispatchEvent(new Event('input'))
    await vi.advanceTimersByTimeAsync(200)
    expect(fn).toHaveBeenCalledTimes(1)   // one question for a word typed at speed
    expect(fn.mock.calls[0][0]).toBe('flo')
    expect(list(el).hidden).toBe(false)
    expect(f.getAttribute('aria-expanded')).toBe('true')
    expect(options(el).map((li) => li.querySelector('.l')!.textContent)).toEqual(PLACES.map((p) => p.label))
    expect(options(el)[0].querySelector('.d')!.textContent).toBe('ONMS:FKNMS · NOAA National Marine Sanctuaries')
    expect(options(el).every((li) => li.getAttribute('role') === 'option')).toBe(true)
  })

  it('says a name with markup as text, never as markup', async () => {
    const el = mount()
    attachSuggest(el, () => [{ label: '<img src=x onerror=alert(1)>', href: '/p/x' }])
    await type(el, 'xx')
    expect(options(el)[0].querySelector('img')).toBeNull()
    expect(options(el)[0].textContent).toBe('<img src=x onerror=alert(1)>')
  })

  it('closes on nothing found, on text too short again, and when a newer question replaces an older one only the newer is shown', async () => {
    const el = mount()
    let slow: (v: NavSuggestion[]) => void = () => {}
    const fn = vi.fn((q: string) => (q === 'fl' ? new Promise<NavSuggestion[]>((r) => { slow = r }) : q === 'zz' ? [] : PLACES.slice(1)))
    attachSuggest(el, fn)
    await type(el, 'fl')
    await type(el, 'flow')
    slow(PLACES)   // the older answer arrives last
    await vi.advanceTimersByTimeAsync(0)
    expect(options(el).map((li) => li.querySelector('.l')!.textContent)).toEqual([PLACES[1].label])
    await type(el, 'zz')
    expect(list(el).hidden).toBe(true)
    await type(el, 'flow')
    await type(el, 'f')
    expect(list(el).hidden).toBe(true)
    expect(field(el).getAttribute('aria-expanded')).toBe('false')
  })

  it('a host that fails closes the list, nothing thrown', async () => {
    const el = mount()
    attachSuggest(el, () => Promise.reject(new Error('index unreachable')))
    await type(el, 'flo')
    expect(list(el).hidden).toBe(true)
  })
})

describe('choosing a place', () => {
  it('the arrows move through the options (aria-activedescendant), Enter goes to the place', async () => {
    const el = mount()
    attachSuggest(el, () => PLACES)
    const go = vi.fn()
    vi.stubGlobal('location', { ...location, assign: go })
    await type(el, 'fl')
    key(el, 'ArrowDown'); key(el, 'ArrowDown')
    expect(field(el).getAttribute('aria-activedescendant')).toBe(options(el)[1].id)
    expect(options(el).map((li) => li.getAttribute('aria-selected'))).toEqual(['false', 'true'])
    key(el, 'ArrowDown')
    expect(field(el).getAttribute('aria-activedescendant')).toBe(options(el)[0].id)   // wraps
    key(el, 'Enter')
    expect(go).toHaveBeenCalledWith(PLACES[0].href)
    expect(list(el).hidden).toBe(true)
  })

  it('a click goes to the place; a host that routes itself cancels om-nav-pick and gets the place and the text', async () => {
    const el = mount()
    attachSuggest(el, () => PLACES)
    const go = vi.fn()
    vi.stubGlobal('location', { ...location, assign: go })
    const got: NavPickDetail[] = []
    el.addEventListener('om-nav-pick', (e) => { got.push((e as CustomEvent<NavPickDetail>).detail); e.preventDefault() })
    await type(el, 'flow')
    options(el)[1].dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(got).toEqual([{ suggestion: PLACES[1], q: 'flow' }])
    expect(go).not.toHaveBeenCalled()
  })

  it('Enter with no option chosen is still the search of the field (om-nav-search)', async () => {
    const el = mount()
    attachSuggest(el, () => PLACES)
    const searched: string[] = []
    el.addEventListener('om-nav-search', (e) => { searched.push((e as CustomEvent<{ q: string }>).detail.q); e.preventDefault() })
    await type(el, 'flo')
    const form = el.shadowRoot!.querySelector('form')!
    form.dispatchEvent(new Event('submit', { cancelable: true }))
    expect(searched).toEqual(['flo'])
  })

  it('Escape closes the list and goes no further', async () => {
    const el = mount()
    attachSuggest(el, () => PLACES)
    await type(el, 'fl')
    const outer = vi.fn()
    el.shadowRoot!.querySelector('.bar')!.addEventListener('keydown', outer)
    key(el, 'Escape')
    expect(list(el).hidden).toBe(true)
    expect(outer).not.toHaveBeenCalled()
  })
})

describe('the bar around it', () => {
  it('a redraw of the bar (an attribute change) puts the list back under the new field', async () => {
    const el = mount()
    const fn = vi.fn(() => PLACES)
    attachSuggest(el, fn)
    el.setAttribute('current', 'places')
    expect(list(el)).not.toBeNull()
    await type(el, 'fl')
    expect(fn).toHaveBeenCalledTimes(1)
    expect(options(el)).toHaveLength(2)
  })

  it('a bar without a field (nosearch) is left alone, and gets the list once it has one', async () => {
    const el = mount({ nosearch: '' })
    attachSuggest(el, () => PLACES)
    expect(el.shadowRoot!.querySelector('ul.sug')).toBeNull()
    el.removeAttribute('nosearch')
    await type(el, 'fl')
    expect(options(el)).toHaveLength(2)
  })

  it('taken off, the field is a plain search field again', async () => {
    const el = mount()
    const fn = vi.fn(() => PLACES)
    const off = attachSuggest(el, fn)
    off()
    expect(el.shadowRoot!.querySelector('ul.sug')).toBeNull()
    expect(field(el).getAttribute('role')).toBeNull()
    await type(el, 'fl')
    expect(fn).not.toHaveBeenCalled()
  })
})
