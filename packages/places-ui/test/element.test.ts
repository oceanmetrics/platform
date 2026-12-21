// @vitest-environment happy-dom
// the element (element.ts) in a DOM: the chooser by theme, a collection's table, the selection out as a cancelable event
// and in as `value`, the cap, the filter and the pages, the one search folded by place, the keys, the phone sheet, the
// theme, the map slot, the hover and the show events, the errors, the escaping, the registration, and the real
// @oceanmetrics/places client over its own fixtures
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { OmPlacePicker, SEARCH_MS, definePlacePicker } from '../src/index.js'
import type { PlacePickerChangeDetail, PlacePickerHoverDetail, PlacePickerShowDetail, PlacePickerViewDetail, PlacesClient } from '../src/index.js'
import { aliasClient, layer, row, stubClient } from './fixtures.js'

// a ResizeObserver the test drives: resize(el, width) calls the observer of `el` as a browser would
const observers = new Map<Element, ResizeObserverCallback>()
class FakeRO {
  constructor(private cb: ResizeObserverCallback) {}
  observe(el: Element) { observers.set(el, this.cb) }
  unobserve() {}
  disconnect() { for (const [el, cb] of observers) if (cb === this.cb) observers.delete(el) }
}
const resize = (el: Element, width: number) => observers.get(el)!([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver)

beforeAll(() => { vi.stubGlobal('ResizeObserver', FakeRO); definePlacePicker() })
beforeEach(() => { document.body.innerHTML = ''; document.documentElement.removeAttribute('data-theme') })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

// ---- a small synthetic gazetteer ----
const g = 'noaa_sanctuaries/ONMS:FKNMS'
const LAYERS = [
  layer('mpa_inventory', { title: 'MPA Inventory', place_type: 'mpa', authority: 'MPAINV', n: 2 }),
  layer('places', { title: 'Legacy sanctuaries', n: 3 }),
  layer('noaa_sanctuaries', { title: 'NOAA National Marine Sanctuaries', place_type: 'protected_area', authority: 'ONMS', n: 3 }),
  layer('boem_wind_leases', { title: 'BOEM wind leases', place_type: 'lease', authority: 'BOEM', n: 250 }),
  layer('calcofi_lines', { title: 'CalCOFI lines', place_type: 'transect', geom_type: 'LineString', n: 1 }),
]
const sanct = (code: string, name: string, coll: string, prefix: string, over = {}) => row(`${prefix}:${code}`, name, coll, { place_type: 'sanctuary', ...over })
const ROWS = [
  sanct('FKNMS', 'Florida Keys National Marine Sanctuary', 'noaa_sanctuaries', 'ONMS', { group_id: g, area_km2: 11764, bbox: [-83, 24, -80, 26] }),
  sanct('CINMS', 'Channel Islands National Marine Sanctuary', 'noaa_sanctuaries', 'ONMS', { bbox: [-121, 33, -119, 35] }),
  sanct('MBNMS', 'Monterey Bay National Marine Sanctuary', 'noaa_sanctuaries', 'ONMS', { bbox: [-123, 35, -121, 38] }),
  sanct('FKNMS', 'Florida Keys National Marine Sanctuary', 'places', 'NMS', { group_id: g }),
  row('MPAI:FK1', 'Florida Keys MPA', 'mpa_inventory', { group_id: g }),
  row('MPAI:2', 'Elkhorn <b>reef</b>', 'mpa_inventory'),
  ...Array.from({ length: 250 }, (_, i) => row(`BOEM:W${String(i).padStart(3, '0')}`, `Wind lease ${String(i).padStart(3, '0')}`, 'boem_wind_leases', { place_type: 'lease' })),
  row('LINE:80', 'Line 80', 'calcofi_lines', { geom_type: 'LineString', place_type: 'transect' }),
]

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

async function mount(attrs: Record<string, string> = {}, client: PlacesClient = stubClient(LAYERS, ROWS), inner = '', width = 800): Promise<OmPlacePicker> {
  const el = document.createElement('om-place-picker') as OmPlacePicker
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  el.innerHTML = inner
  el.client = client
  document.body.append(el)
  resize(el, width)
  await flush()
  return el
}
const $ = (el: OmPlacePicker, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement
const $$ = (el: OmPlacePicker, sel: string) => [...el.shadowRoot!.querySelectorAll(sel)] as HTMLElement[]
const texts = (el: OmPlacePicker, sel: string) => $$(el, sel).map((x) => x.textContent)
const changes = (el: OmPlacePicker) => { const got: PlacePickerChangeDetail[] = []; el.addEventListener('om-place-picker-change', (e) => got.push((e as CustomEvent<PlacePickerChangeDetail>).detail)); return got }
const entry = (el: OmPlacePicker, slug: string) => $(el, `[data-r=chooser] [data-slug="${slug}"]`) as HTMLButtonElement
const box = (el: OmPlacePicker, id: string) => $(el, `input[data-id="${id}"]`) as HTMLInputElement
const tick = (el: OmPlacePicker, id: string) => { const b = box(el, id); b.checked = !b.checked; b.dispatchEvent(new Event('change', { bubbles: true })) }
async function openColl(el: OmPlacePicker, slug: string) { entry(el, slug).click(); await flush() }
async function type(el: OmPlacePicker, q: string) {
  const input = $(el, '#q') as HTMLInputElement
  input.value = q
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await vi.advanceTimersByTimeAsync(SEARCH_MS)
  await flush()
}
const key = (target: HTMLElement, k: string) => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true, cancelable: true }); target.dispatchEvent(e); return e }

describe('the chooser', () => {
  it('lists the collections on offer by theme, each a button with its count and kind of place; the legacy sanctuaries are not offered', async () => {
    const el = await mount()
    expect(texts(el, '[data-r=chooser] h3')).toEqual(['Protection', 'Energy'])
    expect(texts(el, '[data-r=chooser] .etitle')).toEqual(['MPA Inventory', 'NOAA National Marine Sanctuaries', 'BOEM wind leases'])
    expect(texts(el, '[data-r=chooser] .ewords')).toEqual(['2 places · mpa', '3 places · protected area', '250 places · lease'])
    expect($(el, '[data-r=say]').textContent).toBe('3 collections')
    expect($(el, '[data-r=label]').textContent).toBe('Choose places')
    // one tab stop along the entries
    expect($$(el, '[data-r=chooser] .entry').map((b) => b.tabIndex)).toEqual([0, -1, -1])
    // the swatch takes the collection's own line colour
    expect($(el, '[data-r=chooser] .swatch').getAttribute('style')).toBe('background:#a85f00')
  })
  it('group-by="authority" groups under the authority; `collections` restricts (an old slug read as new); `kinds` changes the kinds offered', async () => {
    const el = await mount({ 'group-by': 'authority' })
    expect(texts(el, '[data-r=chooser] h3')).toEqual(['BOEM', 'MPAINV', 'ONMS'])
    el.setAttribute('collections', 'places, boem_wind_leases')
    expect(texts(el, '[data-r=chooser] .etitle')).toEqual(['BOEM wind leases', 'NOAA National Marine Sanctuaries'])
    el.removeAttribute('collections')
    el.setAttribute('kinds', 'line')
    expect(texts(el, '[data-r=chooser] .etitle')).toEqual(['CalCOFI lines'])
  })
  it('reads the manifest at once and the places index only when needed', async () => {
    const calls: string[] = []
    const el = await mount({}, stubClient(LAYERS, ROWS, calls))
    expect(calls).toEqual(['layers'])
    $(el, '#q').dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
    await flush()
    expect(calls).toEqual(['layers', 'index'])
  })
  it('the `collection` attribute opens on a collection\'s places (an old slug read as new)', async () => {
    const views: PlacePickerViewDetail[] = []
    document.addEventListener('om-place-picker-view', (e) => views.push((e as CustomEvent<PlacePickerViewDetail>).detail))
    const el = await mount({ collection: 'places' })
    expect($(el, '[data-r=places]').hidden).toBe(false)
    expect($(el, '[data-r=coll]').textContent).toBe('NOAA National Marine Sanctuaries · 3 places · 0 chosen')
    expect(el.collection?.slug).toBe('noaa_sanctuaries')
    const last = views.at(-1)!
    expect([last.view, last.collection?.slug, last.bounds]).toEqual(['places', 'noaa_sanctuaries', [[-123, 24], [-80, 38]]])
  })
})

describe('a collection\'s places', () => {
  it('a table of its places by name with the area; back to the collections, the focus on its entry', async () => {
    const el = await mount()
    await openColl(el, 'noaa_sanctuaries')
    expect(texts(el, 'tbody th label')).toEqual(['Channel Islands National Marine Sanctuary', 'Florida Keys National Marine Sanctuary', 'Monterey Bay National Marine Sanctuary'])
    expect(texts(el, 'tbody td.area')).toEqual(['100 km²', '11,764 km²', '100 km²'])
    expect(el.shadowRoot!.activeElement).toBe($(el, '[data-a=back]'))
    $(el, '[data-a=back]').click()
    expect($(el, '[data-r=chooser]').hidden).toBe(false)
    expect(el.shadowRoot!.activeElement).toBe(entry(el, 'noaa_sanctuaries'))
  })
  it('a tick fires om-place-picker-change with the ids, the places and what changed; `value` follows; a chip names the place', async () => {
    const el = await mount()
    const got = changes(el)
    await openColl(el, 'noaa_sanctuaries')
    tick(el, 'ONMS:FKNMS')
    expect(got).toEqual([{ ids: ['ONMS:FKNMS'], places: [{ id: 'ONMS:FKNMS', name: 'Florida Keys National Marine Sanctuary', collection: 'noaa_sanctuaries' }], added: ['ONMS:FKNMS'], removed: [], notFit: 0 }])
    expect(el.getAttribute('value')).toBe('ONMS:FKNMS')
    expect(el.value).toEqual(['ONMS:FKNMS'])
    expect(texts(el, '.chip span')).toEqual(['Florida Keys National Marine Sanctuary'])
    expect($(el, '[data-r=status]').textContent).toBe('1 place chosen')
    expect($(el, 'tr[data-id="ONMS:FKNMS"]').classList.contains('on')).toBe(true)
    // the chooser says how many of a collection are chosen
    $(el, '[data-a=back]').click()
    expect($(el, '[data-held=noaa_sanctuaries]').textContent).toBe('1 chosen')
    // a chip's × drops it
    $(el, '[data-a=drop]').click()
    expect(got.at(-1)!.removed).toEqual(['ONMS:FKNMS'])
    expect(el.hasAttribute('value')).toBe(false)
  })
  it('a cancelled change keeps the selection, and the box is unticked again', async () => {
    const el = await mount()
    el.addEventListener('om-place-picker-change', (e) => e.preventDefault())
    await openColl(el, 'noaa_sanctuaries')
    tick(el, 'ONMS:CINMS')
    expect(el.value).toEqual([])
    expect(box(el, 'ONMS:CINMS').checked).toBe(false)
  })
  it('`value` in: an old id read as new, no event; names given with the property show at once', async () => {
    const el = await mount({ value: 'NMS:CINMS, MPAI:2' })
    const got = changes(el)
    expect(el.value).toEqual(['ONMS:CINMS', 'MPAI:2'])
    el.value = [{ id: 'ONMS:MBNMS', name: 'Monterey Bay' }]
    expect(texts(el, '.chip span')).toEqual(['Monterey Bay'])
    expect(el.getAttribute('value')).toBe('ONMS:MBNMS')
    expect(got).toEqual([])
    // once the index is read, an id given alone is named
    el.setAttribute('value', 'ONMS:CINMS')
    await openColl(el, 'noaa_sanctuaries')
    expect(texts(el, '.chip span')).toEqual(['Channel Islands National Marine Sanctuary'])
    expect(box(el, 'ONMS:CINMS').checked).toBe(true)
  })
  it('the cap: Choose all chooses up to `max` and says what did not fit; the other boxes are off', async () => {
    const el = await mount({ max: '2' })
    const got = changes(el)
    await openColl(el, 'noaa_sanctuaries')
    $(el, '[data-a=bulk-on]').click()
    expect(got[0]).toMatchObject({ ids: ['ONMS:CINMS', 'ONMS:FKNMS'], notFit: 1 })
    expect($(el, '[data-r=status]').textContent).toBe('2 places chosen · The list holds at most 2 places. · 1 did not fit: the list holds at most 2 places.')
    expect(box(el, 'ONMS:MBNMS').disabled).toBe(true)
    expect(el.toggle('ONMS:MBNMS')).toBe(false)
    $(el, '[data-a=bulk-off]').click()
    expect(el.value).toEqual([])
  })
  it('the default cap is 50 places', async () => {
    const el = await mount()
    await openColl(el, 'boem_wind_leases')
    $(el, '[data-a=bulk-on]').click()
    expect(el.value).toHaveLength(50)
    expect($(el, '[data-r=status]').textContent).toContain('200 did not fit: the list holds at most 50 places.')
  })
  it('the filter and Chosen only narrow the rows, and the bulk buttons speak of the rows shown', async () => {
    const el = await mount()
    await openColl(el, 'noaa_sanctuaries')
    const f = $(el, '#filter') as HTMLInputElement
    f.value = 'keys'
    f.dispatchEvent(new Event('input', { bubbles: true }))
    expect(texts(el, 'tbody th label')).toEqual(['Florida Keys National Marine Sanctuary'])
    expect([$(el, '[data-a=bulk-on]').textContent, $(el, '[data-a=bulk-off]').textContent]).toEqual(['Choose the 1 shown', 'Drop the 1 shown'])
    f.value = ''
    f.dispatchEvent(new Event('input', { bubbles: true }))
    tick(el, 'ONMS:MBNMS')
    const only = $(el, '[data-a=only]') as HTMLInputElement
    only.checked = true
    only.dispatchEvent(new Event('change', { bubbles: true }))
    expect(texts(el, 'tbody th label')).toEqual(['Monterey Bay National Marine Sanctuary'])
  })
  it('100 rows a page, with Previous and Next', async () => {
    const el = await mount()
    await openColl(el, 'boem_wind_leases')
    expect($$(el, 'tbody tr')).toHaveLength(100)
    expect($(el, '[data-r=pagewords]').textContent).toBe('1 to 100 of 250')
    $(el, '[data-a=next]').click()
    $(el, '[data-a=next]').click()
    expect($(el, '[data-r=pagewords]').textContent).toBe('201 to 250 of 250')
    expect(($(el, '[data-a=next]') as HTMLButtonElement).disabled).toBe(true)
    expect($(el, '[data-r=pager] span').textContent).toBe('Page 3 of 3')
  })
  it('toggle() turns to the page of the row; with `listed`, a place the list does not hold is not chosen', async () => {
    const el = await mount()
    await openColl(el, 'boem_wind_leases')
    expect(el.toggle('BOEM:W230')).toBe(true)
    expect($(el, '[data-r=pagewords]').textContent).toBe('201 to 250 of 250')
    expect(el.toggle('ELSEWHERE:1', { listed: true })).toBe(false)
    expect(el.value).toEqual(['BOEM:W230'])
  })
})

describe('the one search', () => {
  beforeEach(() => { vi.useFakeTimers() })
  it('runs after a pause, one hit per place in its offered copy, the other collections counted; the collections that match too', async () => {
    const el = await mount()
    await type(el, 'florida')
    expect($(el, '[data-r=found]').hidden).toBe(false)
    expect($(el, '[data-r=chooser]').hidden).toBe(true)
    expect(texts(el, '.hname')).toEqual(['Florida Keys National Marine Sanctuary'])
    expect(texts(el, '.hmeta')).toEqual(['sanctuary · 11,764 km² · NOAA National Marine Sanctuaries'])
    expect(texts(el, '.also summary')).toEqual(['Also in 1 other collection'])
    expect(texts(el, '.also span')).toEqual(['MPA Inventory'])
    expect($(el, '[data-r=fc]').hidden).toBe(true)
    expect($(el, '[data-r=say]').textContent).toBe('1 place')
    await type(el, 'wind')
    expect(texts(el, '[data-r=fcolls] .etitle')).toEqual(['BOEM wind leases'])
    expect($(el, '[data-r=say]').textContent).toBe('8 places · 1 collection')
  })
  it('a hit is a toggle: pressed once chosen, the change fired with the hit\'s collection', async () => {
    const el = await mount()
    const got = changes(el)
    await type(el, 'monterey')
    const hit = $(el, '.hbtn')
    hit.click()
    expect(hit.getAttribute('aria-pressed')).toBe('true')
    expect(got[0].places).toEqual([{ id: 'ONMS:MBNMS', name: 'Monterey Bay National Marine Sanctuary', collection: 'noaa_sanctuaries' }])
  })
  it('Escape clears the search (and stops there, so a host\'s dialog stays open); a collection found opens its places', async () => {
    const el = await mount()
    let outside = 0
    document.addEventListener('keydown', () => outside++)
    await type(el, 'wind')
    const e = key($(el, '#q'), 'Escape')
    expect(e.defaultPrevented).toBe(true)
    expect(outside).toBe(0)
    expect(($(el, '#q') as HTMLInputElement).value).toBe('')
    expect($(el, '[data-r=chooser]').hidden).toBe(false)
    await type(el, 'wind')
    $(el, '[data-r=fcolls] .entry').click()
    await flush()
    expect(el.collection?.slug).toBe('boem_wind_leases')
    expect(($(el, '#q') as HTMLInputElement).value).toBe('')
  })
  it('a search the gazetteer does not answer says so, with Try again', async () => {
    const c = stubClient(LAYERS, ROWS)
    c.search = async () => { throw new Error('offline') }
    const el = await mount({}, c)
    await type(el, 'keys')
    expect($(el, '[data-r=hits]').textContent).toBe('The search could not reach the gazetteer (offline). Try again')
  })
})

describe('the keys', () => {
  it('ArrowDown from the search box reaches the chooser\'s entry; the arrows, Home and End move along it (one tab stop)', async () => {
    const el = await mount()
    key($(el, '#q'), 'ArrowDown')
    expect(el.shadowRoot!.activeElement).toBe(entry(el, 'mpa_inventory'))
    key(entry(el, 'mpa_inventory'), 'ArrowDown')
    expect(el.shadowRoot!.activeElement).toBe(entry(el, 'noaa_sanctuaries'))
    expect($$(el, '[data-r=chooser] .entry').map((b) => b.tabIndex)).toEqual([-1, 0, -1])
    key(entry(el, 'noaa_sanctuaries'), 'End')
    expect(el.shadowRoot!.activeElement).toBe(entry(el, 'boem_wind_leases'))
    key(entry(el, 'boem_wind_leases'), 'Home')
    key(entry(el, 'mpa_inventory'), 'ArrowUp')
    expect(el.shadowRoot!.activeElement).toBe($(el, '#q'))
  })
  it('ArrowDown from the search box reaches the first hit; the arrows move along the hits; ArrowUp from the first goes back', async () => {
    vi.useFakeTimers()
    const el = await mount()
    await type(el, 'national')
    key($(el, '#q'), 'ArrowDown')
    const hits = $$(el, '.hbtn')
    expect(el.shadowRoot!.activeElement).toBe(hits[0])
    key(hits[0], 'ArrowDown')
    expect(el.shadowRoot!.activeElement).toBe($$(el, '.hbtn')[1])
    expect($$(el, '.hbtn').map((b) => b.tabIndex)).toEqual([-1, 0, -1])
    key($$(el, '.hbtn')[1], 'ArrowUp')
    key($$(el, '.hbtn')[0], 'ArrowUp')
    expect(el.shadowRoot!.activeElement).toBe($(el, '#q'))
  })
})

describe('the look', () => {
  it('`theme` sets the scheme, else the page\'s <html data-theme> (followed), else the OS', async () => {
    const el = await mount({ theme: 'dark' })
    expect($(el, '.pp').dataset.scheme).toBe('dark')
    el.removeAttribute('theme')
    expect($(el, '.pp').dataset.scheme).toBe('auto')
    document.documentElement.setAttribute('data-theme', 'light')
    await flush()
    expect($(el, '.pp').dataset.scheme).toBe('light')
  })
  it('at 390 px: the phone layout; while the search is in use, a full-height sheet with Done (`sheet-full` reflected)', async () => {
    vi.useFakeTimers()
    const el = await mount({}, undefined, '', 390)
    expect($(el, '.pp').classList.contains('narrow')).toBe(true)
    expect(el.hasAttribute('sheet-full')).toBe(false)
    $(el, '#q').dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
    expect(el.hasAttribute('sheet-full')).toBe(true)
    expect($(el, '.pp').classList.contains('full')).toBe(true)
    expect($(el, '[data-a=done]').hidden).toBe(false)
    await type(el, 'keys')
    $(el, '[data-a=done]').click()
    expect(el.hasAttribute('sheet-full')).toBe(false)
    expect(($(el, '#q') as HTMLInputElement).value).toBe('')
  })
  it('sheet="off": the attribute is still reflected for the host, but the element keeps its place', async () => {
    const el = await mount({ sheet: 'off' }, undefined, '', 390)
    $(el, '#q').dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
    expect(el.hasAttribute('sheet-full')).toBe(true)
    expect($(el, '.pp').classList.contains('full')).toBe(false)
  })
  it('text from the gazetteer is escaped', async () => {
    const el = await mount()
    await openColl(el, 'mpa_inventory')
    expect($(el, 'tbody th label').textContent).toBe('Elkhorn <b>reef</b>')
    expect($$(el, 'tbody b')).toHaveLength(0)
  })
})

describe('a map', () => {
  it('a map in the `map` slot is laid out beside the table, and "Show all" and each row offer to frame the map', async () => {
    const el = await mount({}, undefined, '<div slot="map" id="m"></div>')
    await flush()
    await openColl(el, 'noaa_sanctuaries')
    expect($(el, '.pp').classList.contains('with-map')).toBe(true)
    expect($(el, '[data-r=map]').hidden).toBe(false)
    expect($(el, '[data-r=hint]').textContent).toBe('Choose places in the table or on the map.')
    const shows: PlacePickerShowDetail[] = []
    el.addEventListener('om-place-picker-show', (e) => shows.push((e as CustomEvent<PlacePickerShowDetail>).detail))
    ;($(el, '[data-a=show][data-id="ONMS:FKNMS"]')).click()
    $(el, '[data-a=frame]').click()
    expect(shows).toEqual([
      { id: 'ONMS:FKNMS', collection: 'noaa_sanctuaries', bounds: [[-83, 24], [-80, 26]] },
      { id: null, collection: 'noaa_sanctuaries', bounds: [[-123, 24], [-80, 38]] },
    ])
  })
  it('without a map, the table alone: no map box, no "Show on the map"; `mapped` (a host\'s own map) brings the buttons', async () => {
    const el = await mount()
    await openColl(el, 'noaa_sanctuaries')
    expect($(el, '[data-r=map]').hidden).toBe(true)
    expect($$(el, '[data-a=show]')).toHaveLength(0)
    el.setAttribute('mapped', '')
    expect($$(el, '[data-a=show]')).toHaveLength(3)
  })
  it('the row under the pointer fires om-place-picker-hover; hover(id) from a map lights the row', async () => {
    const el = await mount()
    await openColl(el, 'noaa_sanctuaries')
    const got: PlacePickerHoverDetail[] = []
    el.addEventListener('om-place-picker-hover', (e) => got.push((e as CustomEvent<PlacePickerHoverDetail>).detail))
    $(el, 'tr[data-id="ONMS:CINMS"] td.area').dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }))
    expect(got).toEqual([{ id: 'ONMS:CINMS', collection: 'noaa_sanctuaries' }])
    el.hover('NMS:FKNMS')
    expect($(el, 'tr.hov')?.dataset.id).toBe('ONMS:FKNMS')
  })
})

describe('when the gazetteer does not answer', () => {
  it('the manifest: says so, and Try again reads it again', async () => {
    const c = stubClient(LAYERS, ROWS)
    let fail = true
    const list = c.listLayers
    c.listLayers = async () => { if (fail) throw new Error('403 Forbidden'); return list() }
    const el = await mount({}, c)
    expect($(el, '[data-r=msg]').textContent).toBe("The gazetteer's collections could not be read (403 Forbidden). Try again")
    fail = false
    $(el, '[data-a=retry-layers]').click()
    await flush()
    expect($(el, '[data-r=msg]').textContent).toBe('')
    expect($$(el, '[data-r=chooser] .entry')).toHaveLength(3)
  })
  it('the places index: the table says so, with Try again', async () => {
    const c = stubClient(LAYERS, ROWS)
    c.loadIndex = async () => { throw new Error('offline') }
    const el = await mount({}, c)
    await openColl(el, 'noaa_sanctuaries')
    expect($(el, '[data-r=scroll]').textContent).toBe('The places of this collection could not be read (offline). Try again')
  })
})

describe('registration', () => {
  it('definePlacePicker twice does nothing the second time; another tag is a subclass', () => {
    definePlacePicker()
    definePlacePicker('my-picker')
    expect(customElements.get('om-place-picker')).toBe(OmPlacePicker)
    expect(document.createElement('my-picker')).toBeInstanceOf(OmPlacePicker)
  })
})

describe('the real @oceanmetrics/places client over its fixtures (fx_alias)', () => {
  // the client reads the files from disk: real timers, and wait for what the element draws
  const wait = (f: () => void) => vi.waitFor(f, { timeout: 3000, interval: 10 })
  it('beside the legacy collection: the sanctuaries offered once, a search folds the three Florida Keys into one hit', async () => {
    const el = await mount({}, aliasClient('both'))
    await wait(() => expect(texts(el, '[data-r=chooser] .etitle')).toEqual(['MPA Inventory (fixture)', 'NOAA Office of National Marine Sanctuaries (fixture)']))
    const input = $(el, '#q') as HTMLInputElement
    input.value = 'florida'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await wait(() => expect(texts(el, '.hname')).toEqual(['Florida Keys National Marine Sanctuary']))
    expect($(el, '.hbtn').dataset.id).toBe('ONMS:FKNMS')
    expect(texts(el, '.also summary')).toEqual(['Also in 1 other collection'])
  })
  it('an old id in `value` is chosen as its new one, and named from the index once a collection is opened', async () => {
    const el = await mount({ value: 'NMS:CINMS' }, aliasClient('new'))
    await wait(() => expect($$(el, '[data-r=chooser] .entry')).toHaveLength(2))
    expect(el.open('places')).toBe(true)
    await wait(() => expect(texts(el, '.chip span')).toEqual(['Channel Islands National Marine Sanctuary']))
    expect(el.value).toEqual(['ONMS:CINMS'])
    expect(box(el, 'ONMS:CINMS').checked).toBe(true)
  })
})
