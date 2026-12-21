// <om-place-picker>: the place picker of the Ocean Metrics apps. framework-free, Shadow DOM, styled by the host's tokens
// (custom properties reach into the shadow root). lifted from the Atlas's place picker (oceanmetrics/atlas
// `src/lib/placePicker/PlacePicker.svelte` and its hosts, atlas #9 and #16): the gazetteer's collections grouped by theme,
// one search over places and collections (folded by place, "Also in N other collections"), a collection's places as a
// table (filter, Chosen only, Choose all, 100 a page), a cap on the places chosen (50 by default), and a full-height sheet
// on a phone while the search is in use. The Atlas's own map is not part of the element: a host that wants one puts its
// map in the `map` slot (or keeps it where it is) and binds it with `@oceanmetrics/places-ui/map`.
//
// the selection is place ids (`ONMS:FKNMS`; an old `NMS:` id is read as its new one through @oceanmetrics/places/alias).
// it comes in as the `value` attribute (or property) and goes out as `om-place-picker-change` (cancelable: a host that
// keeps the selection itself cancels and sets `value`). the gazetteer is read through @oceanmetrics/places, loaded on
// first need (`import()`): the manifest when the element connects, the places index (one GET) on the first search, the
// first collection opened or the first focus in the search box. every rule is in rules.ts; this file renders them and
// wires the keys, the pointer and the timers.
import { canonicalColl, canonicalPlaceId } from '@oceanmetrics/places/alias'
import type { IndexPlace, Layer, SearchOptions, SearchResult } from '@oceanmetrics/places'
import {
  DRAWN_LABEL, NARROW_AT, areaWords, authorityGroups, bulkWords, byCollection, canChoose, canonicalEntry, capWords, chooseWhole, chooserOrder,
  collectionOf, cssColor, drawnSet, entryWords, expandWhole, filterChooser, filterPickRows, foldHits, foundWords, hitWords, idsAttr, matchWords,
  notFitWords, offeredCollections, offersHit, overFetch, pageHolding, pageOf, pageWords, parseIds, parseKinds, parseMax, parseSlugs, pickRowsOf,
  preferFor, rowBounds, schemeOf, searchTotal, selectionWords, setMany, splitWords, stepIn, themeGroups, unionBounds, wholeEntry, wholeSlug,
  wholeWords, withFallback,
} from './rules.js'
import type { CollectionChoice, LayerLike, PickBounds, PickRow, PickerCollection, PickerGroup, PlaceHit } from './rules.js'
import { STYLE } from './style.js'

/** the slice of the @oceanmetrics/places client the picker reads: the default client, `createClient(...)`, or a stub */
export interface PlacesClient {
  listLayers(opts?: { refresh?: boolean }): Promise<Layer[]>
  loadIndex(): Promise<IndexPlace[]>
  search(q: string, opts?: SearchOptions): Promise<IndexPlace[]>
  /** optional (@oceanmetrics/places 0.7.0): the hits and how many places match in all, so the search says "8 of 250 places" */
  searchWithTotal?(q: string, opts?: SearchOptions): Promise<SearchResult>
}

/**
 * a chosen place as the events give it: its id, its name (the id until the index is read) and the collection it was chosen
 * in. A whole collection (`coll:<slug>`) is one, with `all`, the collection's title as its name and its slug.
 */
export interface PickedPlace { id: string; name: string; collection: string | null; all?: true }
/** the detail of `om-place-picker-change` (cancelable) */
export interface PlacePickerChangeDetail {
  /** the selection after the change, in the order the places were chosen */
  ids: string[]
  places: PickedPlace[]
  added: string[]
  removed: string[]
  /** places Choose all left out because the selection was full */
  notFit: number
  /** the selection by collection: a whole collection `{ all: true }`, places chosen one by one by their collection ('' when not known) */
  byCollection: Record<string, CollectionChoice>
}
/** the detail of `om-place-picker-view`: what the picker shows, and the box of the collection's places once they are read */
export interface PlacePickerViewDetail { view: 'chooser' | 'places' | 'search'; collection: PickerCollection | null; bounds: PickBounds | null }
/** the detail of `om-place-picker-hover`: the place under the pointer in the table (or focused), null when none */
export interface PlacePickerHoverDetail { id: string | null; collection: string | null }
/** the detail of `om-place-picker-show`: "Show on the map" of one row (`id`), or of the whole collection (`id` null) */
export interface PlacePickerShowDetail { id: string | null; collection: string | null; bounds: PickBounds }

/** ms the search waits after the last key before it runs */
export const SEARCH_MS = 200
/** search hits shown when the host names no `limit` */
export const DEFAULT_LIMIT = 8

// one client per gazetteer root, shared by every picker of the page: '' is the package's default client (the one an app
// configures with `configure()`), any other root its own `createClient({ base })`
const clients = new Map<string, Promise<PlacesClient>>()
function clientFor(base: string): Promise<PlacesClient> {
  let p = clients.get(base)
  if (!p) {
    p = import('@oceanmetrics/places').then((m): PlacesClient => (base ? m.createClient({ base }) : { listLayers: m.listLayers, loadIndex: m.loadIndex, search: m.search, searchWithTotal: m.searchWithTotal }))
    p.catch(() => clients.delete(base))
    clients.set(base, p)
  }
  return p
}

// plain Node (no DOM) can still import the module: the class then extends an empty base and is never defined
const Base = (globalThis.HTMLElement ?? class {}) as typeof HTMLElement
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ESC[c])
const num = (v: number) => v.toLocaleString('en-US')
const css = (s: string) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : s.replace(/["\\]/g, '\\$&'))
type Phase = 'idle' | 'loading' | 'ready' | 'failed'
const errText = (e: unknown) => (e as Error)?.message ?? String(e)

export class OmPlacePicker extends Base {
  static observedAttributes = [
    'value', 'max', 'collection', 'collections', 'kinds', 'group-by', 'base', 'theme', 'narrow-at', 'sheet', 'label', 'limit', 'mapped',
    'focus-slug', 'drawn', 'drawn-label', 'choose-all',
  ]

  #client: PlacesClient | null = null
  #root?: ShadowRoot
  #layers: Layer[] | null = null
  #layersPhase: Phase = 'idle'
  #layersError = ''
  #index: IndexPlace[] | null = null
  #indexPhase: Phase = 'idle'
  #indexError = ''
  #byId: Map<string, IndexPlace[]> | null = null
  #fallback: LayerLike | null = null
  #drawnList: string[] = []
  #drawn = new Set<string>()
  #wantFocus = 0                             // focus() still to be done: frames left to try (a host's dialog not open yet)
  #gen = 0                                   // bumped when the client or the root changes: late answers are dropped
  // what is shown
  #view: 'chooser' | 'places' = 'chooser'
  #slug: string | null = null
  #started = false                           // the `collection` attribute has been honoured once the manifest was read
  #focusSlug: string | null = null
  #focusHit: string | null = null
  #filter = ''
  #only = false
  #page = 0
  #hover: string | null = null
  // the search
  #q = ''
  #hits: PlaceHit[] = []
  #total: number | null = null                // every place the search found, null when the client does not count them
  #searchPhase: Phase = 'idle'
  #searchError = ''
  #searchTimer: ReturnType<typeof setTimeout> | undefined
  #searchToken = 0
  #searchFocus = false
  // the selection
  #sel: string[] = []
  #names = new Map<string, { name: string; collection: string | null }>()
  #notFit = 0
  #split = false                             // a whole collection could not be set place by place (the cap)
  #reflecting = false
  // layout
  #width = 0
  #hasMap = false
  #ro?: ResizeObserver
  #mo?: MutationObserver
  #keys: Record<string, string> = {}
  #viewKey = ''

  // ---- the host's API ----

  /** the client the picker reads the gazetteer with; default: @oceanmetrics/places' own (or `createClient({ base })`) */
  get client(): PlacesClient | null { return this.#client }
  set client(c: PlacesClient | null) {
    this.#client = c
    this.#reset()
  }

  /** the chosen place ids, in the order they were chosen */
  get value(): string[] { return [...this.#sel] }
  /** set the chosen places, without an event: ids (old ids read as new), or `{ id, name?, collection? }` to name them at once */
  set value(v: readonly (string | { id: string; name?: string; collection?: string | null })[] | string | null | undefined) {
    const items = typeof v === 'string' ? parseIds(v) : (v ?? [])
    const ids: string[] = []
    for (const it of items) {
      const id = canonicalEntry(typeof it === 'string' ? it.trim() : it.id)
      if (!id || ids.includes(id)) continue
      ids.push(id)
      if (typeof it !== 'string' && it.name) this.#names.set(id, { name: it.name, collection: it.collection ? canonicalColl(it.collection) : null })
    }
    this.#sel = ids
    this.#reflect()
    this.#update()
  }

  /** the chosen places with their names and collections */
  get places(): PickedPlace[] { return this.#sel.map((id) => this.#picked(id)) }

  /** the selection by collection: `{ [slug]: { all, ids } }`, a whole collection `all`, a place of no known collection under '' */
  get selectionByCollection(): Record<string, CollectionChoice> { return this.#byColl(this.#sel) }

  /** collections (slugs) and places (ids) the host draws on its map: each is marked with `drawn-label` (default "drawn") */
  get drawn(): string[] { return [...this.#drawnList] }
  set drawn(v: Iterable<string> | string | null | undefined) {
    this.#drawnList = typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : [...(v ?? [])]
    this.#drawn = drawnSet(this.#drawnList)
    this.#update()
  }

  /**
   * a collection the picker offers when the gazetteer's manifest cannot be read, or does not list it: a layers.json row
   * (`slug` and what is known: `title`, `n`, `geom_type`, `pmtiles`, `source_layer`, `paint`, `attribution`, ...)
   */
  get fallback(): LayerLike | null { return this.#fallback }
  set fallback(l: LayerLike | null | undefined) {
    this.#fallback = l ?? null
    this.#begin()
  }

  /** the chooser's entry that is its tab stop (and takes the focus on `focus()`) until a person moves it: the `focus-slug` attribute */
  get focusSlug(): string | null { return this.getAttribute('focus-slug') }
  set focusSlug(s: string | null) { if (s) this.setAttribute('focus-slug', s); else this.removeAttribute('focus-slug') }

  /**
   * move the focus into the picker: on the chooser its start entry (`focus-slug`, else the entry used last, else the first),
   * on a collection's places "All collections", while searching the search box. Before the manifest is read it waits for
   * it; while the picker cannot take the focus (a host's dialog not open yet) it tries again on the next frames.
   */
  focus(opts?: FocusOptions): void {
    this.#wantFocus = 30
    this.#tryFocus(opts)
  }

  /** the collections on offer (after `collections` and `kinds`), in manifest order; [] until the manifest is read */
  get offered(): PickerCollection[] { return this.#offered() }

  /**
   * the ids of a collection's places as its table lists them (of the kinds offered; an old slug read as its new one), null
   * until the places index is read. The map binding lights them all when the collection is chosen whole (`coll:<slug>`).
   */
  placeIds(slug: string): string[] | null {
    return this.#rows(canonicalColl(slug))?.map((r) => r.id) ?? null
  }

  /** the collection whose places are shown, null on the chooser */
  get collection(): PickerCollection | null { return this.#view === 'places' && this.#slug ? this.#offered().find((c) => c.slug === this.#slug) ?? null : null }

  /** show the places of a collection (an old slug read as its new one); false when it is not on offer */
  open(slug: string): boolean {
    const s = canonicalColl(slug)
    if (!this.#offered().some((c) => c.slug === s)) return false
    if (this.#slug !== s) { this.#filter = ''; this.#only = false; this.#page = 0 }
    this.#slug = s
    this.#view = 'places'
    this.#focusSlug = s
    this.#hover = null
    this.#needIndex()
    this.#update()
    return true
  }

  /** back to the collections */
  showChooser(): void {
    this.#view = 'chooser'
    this.#hover = null
    this.#update()
  }

  /** set the search box (a host's own search entry) and run the search */
  search(q: string): void {
    this.#setQuery(q)
    const input = this.#root?.querySelector<HTMLInputElement>('#q')
    if (input) input.value = q
  }

  /**
   * choose or drop one place (a click on a map: `@oceanmetrics/places-ui/map` calls it). Fires the change; false when the
   * selection is full, a listener cancelled the change, or nothing changed. The table turns to the row's page.
   */
  toggle(id: string, opts: { name?: string; collection?: string | null; listed?: boolean } = {}): boolean {
    const pid = canonicalPlaceId(id)
    // a place of a collection chosen whole: the collection is set place by place again, all but this one
    const slug = opts.collection ? canonicalColl(opts.collection) : this.#slug
    const rows = slug && this.#sel.includes(wholeEntry(slug)) ? this.#rows(slug) : null
    if (slug && rows?.some((r) => r.id === pid)) return this.#expand(slug, rows, new Set([pid]))
    const set = new Set(this.#sel)
    if (!canChoose(set, pid, this.#max())) return false
    // `listed` (a click on the map): a place of the tiles that the collection's list does not hold is not chosen
    const listed = opts.listed && !set.has(pid) ? this.#rows(this.#slug) : null
    if (listed && !listed.some((r) => r.id === pid)) return false
    if (opts.name && !set.has(pid)) this.#names.set(pid, { name: opts.name, collection: opts.collection ? canonicalColl(opts.collection) : this.#slug })
    const ok = this.#commit(set.has(pid) ? this.#sel.filter((x) => x !== pid) : [...this.#sel, pid])
    if (ok) this.#reveal(pid, true)
    return ok
  }

  /** light a place's row (the place under the pointer on a map), null for none; the row is scrolled into view */
  hover(id: string | null): void {
    this.#setHover(id === null ? null : canonicalPlaceId(id))
    if (this.#hover) this.#reveal(this.#hover, false)
  }

  /** drop every chosen place (fires the change) */
  clear(): boolean { return this.#commit([]) }

  // ---- lifecycle ----

  connectedCallback() {
    this.#build()
    if (typeof ResizeObserver !== 'undefined') {
      this.#ro = new ResizeObserver((es) => { const w = es[0]?.contentRect.width ?? 0; if (w !== this.#width) { this.#width = w; this.#update() } })
      this.#ro.observe(this)
    }
    // follow the page's theme switch (<html data-theme>) unless `theme` pins one
    this.#mo = new MutationObserver(() => this.#update())
    this.#mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    this.#width = this.getBoundingClientRect().width || this.#width
    this.#loadLayers()
    this.#update()
  }

  disconnectedCallback() {
    this.#ro?.disconnect()
    this.#mo?.disconnect()
    this.#ro = this.#mo = undefined
    clearTimeout(this.#searchTimer)
  }

  attributeChangedCallback(name: string, old: string | null, now: string | null) {
    if (old === now) return
    if (name === 'value') {
      if (this.#reflecting) return
      this.#sel = parseIds(now)
    } else if (name === 'base') {
      if (!this.#client) return this.#reset()
    } else if (name === 'collection') {
      if (now && this.#ready()) { this.open(now); return }
    } else if (name === 'drawn') {
      this.drawn = now
      return
    } else if (name === 'collections' || name === 'kinds') {
      if (this.#slug && !this.#offered().some((c) => c.slug === this.#slug)) { this.#view = 'chooser'; this.#slug = null }
      if (this.#q.trim()) this.#queueSearch()
    }
    this.#update()
  }

  // ---- reading the gazetteer ----

  #getClient(): Promise<PlacesClient> {
    return this.#client ? Promise.resolve(this.#client) : clientFor((this.getAttribute('base') || '').trim())
  }

  #reset() {
    this.#gen++
    this.#layers = this.#index = this.#byId = null
    this.#layersPhase = this.#indexPhase = 'idle'
    this.#hits = []
    this.#searchPhase = 'idle'
    this.#started = false
    this.#keys = {}
    if (this.isConnected) { this.#loadLayers(); if (this.#q.trim()) this.#queueSearch() }
    this.#update()
  }

  #loadLayers() {
    if (this.#layersPhase === 'loading' || this.#layersPhase === 'ready') return
    const gen = this.#gen
    this.#layersPhase = 'loading'
    this.#getClient().then((c) => c.listLayers()).then(
      (layers) => {
        if (gen !== this.#gen) return
        this.#layers = layers
        this.#layersPhase = 'ready'
        this.#begin()
      },
      (e) => {
        if (gen !== this.#gen) return
        this.#layersPhase = 'failed'
        this.#layersError = errText(e)
        this.#begin()
      },
    )
  }

  /** the collection the host opens on, once the collections are known: an old slug is its new one; one not on offer leaves the chooser */
  #begin() {
    const start = this.getAttribute('collection')
    if (this.#ready() && !this.#started && start) { this.#started = true; if (this.open(start)) return }
    this.#update()
  }

  /** the collections are known: the manifest is read, or it is not and the host gave a fallback */
  #ready() { return this.#layersPhase === 'ready' || (this.#layersPhase === 'failed' && !!this.#fallback) }

  /** the manifest's rows with the host's fallback; null until they are known */
  #all(): LayerLike[] | null {
    return this.#layersPhase === 'ready' ? withFallback(this.#layers, this.#fallback) : this.#layersPhase === 'failed' ? withFallback(null, this.#fallback) : null
  }

  #needIndex() {
    if (this.#indexPhase === 'loading' || this.#indexPhase === 'ready') return
    const gen = this.#gen
    this.#indexPhase = 'loading'
    this.#getClient().then((c) => c.loadIndex()).then(
      (rows) => {
        if (gen !== this.#gen) return
        this.#index = rows
        this.#indexPhase = 'ready'
        this.#update()
      },
      (e) => {
        if (gen !== this.#gen) return
        this.#indexPhase = 'failed'
        this.#indexError = errText(e)
        this.#update()
      },
    )
  }

  #setQuery(q: string) {
    this.#q = q
    this.#needIndex()
    this.#queueSearch()
    this.#update()
  }

  #queueSearch() {
    clearTimeout(this.#searchTimer)
    this.#searchToken++
    if (!this.#q.trim()) { this.#hits = []; this.#searchPhase = 'idle'; return }
    this.#searchPhase = 'loading'
    this.#searchTimer = setTimeout(() => void this.#runSearch(this.#q), SEARCH_MS)
  }

  async #runSearch(q: string) {
    const mine = ++this.#searchToken, gen = this.#gen
    const offered = this.#offered().map((c) => c.slug)
    const limit = Math.max(1, Number(this.getAttribute('limit')) || DEFAULT_LIMIT)
    try {
      const c = await this.#getClient()
      const set = new Set(offered), kinds = this.#kinds()
      const opts: SearchOptions = { group: true, prefer: preferFor(offered), limit: overFetch(limit) }
      // a client that counts: only the hits the picker offers, so the total is the places it would show
      const r = c.searchWithTotal ? await c.searchWithTotal(q, { ...opts, keep: (h) => offersHit(h, set, kinds) }) : { hits: await c.search(q, opts), total: null }
      if (mine !== this.#searchToken || gen !== this.#gen) return
      this.#hits = foldHits(r.hits, { limit, offered: set, kinds })
      this.#total = searchTotal(this.#hits.length, limit, r.total)
      this.#searchPhase = 'ready'
      this.#focusHit = null
    } catch (e) {
      if (mine !== this.#searchToken || gen !== this.#gen) return
      this.#hits = []
      this.#total = null
      this.#searchPhase = 'failed'
      this.#searchError = errText(e)
    }
    this.#update()
  }

  // ---- the model ----

  #kinds() { return parseKinds(this.getAttribute('kinds')) }
  #max() { return parseMax(this.getAttribute('max')) }

  #offered(): PickerCollection[] {
    const all = this.#all()
    return all ? offeredCollections(all, { kinds: this.#kinds(), only: parseSlugs(this.getAttribute('collections')) }) : []
  }

  /** a collection by slug: as offered, else as the manifest lists it (a whole collection of another kind), else null */
  #coll(slug: string): PickerCollection | null {
    const l = this.#offered().find((c) => c.slug === slug) ?? this.#all()?.find((x) => canonicalColl(x.slug) === slug)
    return !l ? null : 'label' in l ? l : collectionOf(l)
  }

  #byColl(entries: readonly string[]) { return byCollection(entries, (id) => this.#picked(id).collection) }

  #groups(): PickerGroup[] {
    const cs = this.#offered()
    return this.getAttribute('group-by') === 'authority' ? authorityGroups(cs) : themeGroups(cs)
  }

  #titleOf = (slug: string) => this.#all()?.find((l) => l.slug === slug)?.title

  #rows(slug: string | null): PickRow[] | null {
    return slug && this.#index ? pickRowsOf(this.#index, slug, this.#kinds()) : null
  }

  /** an index row of a chosen id: the copy in the collection it was chosen in, else the sanctuary or an offered copy */
  #rowOf(id: string): IndexPlace | null {
    if (!this.#index) return null
    if (!this.#byId) {
      this.#byId = new Map()
      for (const r of this.#index) {
        const k = canonicalPlaceId(r.place_id)
        const list = this.#byId.get(k)
        if (list) list.push(r); else this.#byId.set(k, [r])
      }
    }
    const rows = this.#byId.get(id)
    if (!rows?.length) return null
    const want = this.#names.get(id)?.collection
    const offered = new Set(this.#offered().map((c) => c.slug))
    return rows.find((r) => want && canonicalColl(r.collection) === want) ?? rows.find((r) => offered.has(canonicalColl(r.collection))) ?? rows[0]
  }

  #picked(id: string): PickedPlace {
    const whole = wholeSlug(id)
    if (whole) return { id, name: this.#coll(whole)?.label ?? whole, collection: whole, all: true }
    const known = this.#names.get(id)
    const row = known?.name && known.collection ? null : this.#rowOf(id)
    return { id, name: known?.name || row?.name || id, collection: known?.collection ?? (row ? canonicalColl(row.collection) : null) }
  }

  // ---- the moves ----

  /** fire `om-place-picker-change`; unless a listener cancels it, the selection follows */
  #commit(next: string[], notFit = 0): boolean {
    const before = new Set(this.#sel), after = new Set(next)
    const added = next.filter((id) => !before.has(id)), removed = this.#sel.filter((id) => !after.has(id))
    this.#notFit = notFit
    this.#split = false
    if (!added.length && !removed.length) { this.#update(); return false }
    const detail: PlacePickerChangeDetail = { ids: [...next], places: next.map((id) => this.#picked(id)), added, removed, notFit, byCollection: this.#byColl(next) }
    const ok = this.dispatchEvent(new CustomEvent<PlacePickerChangeDetail>('om-place-picker-change', { detail, bubbles: true, composed: true, cancelable: true }))
    if (ok) { this.#sel = [...next]; this.#reflect() }
    this.#update()
    return ok
  }

  /** a whole collection set place by place again, all but `drop`; refused (and said) when they would pass the cap */
  #expand(slug: string, rows: PickRow[], drop: ReadonlySet<string>): boolean {
    const r = expandWhole(this.#sel, slug, rows.map((x) => x.id), drop, this.#max())
    if (r.notFit) { this.#notFit = 0; this.#split = true; this.#update(); return false }
    for (const x of rows) if (!drop.has(x.id) && !this.#names.has(x.id)) this.#names.set(x.id, { name: x.name, collection: slug })
    return this.#commit(r.next)
  }

  #reflect() {
    this.#reflecting = true
    if (this.#sel.length) this.setAttribute('value', idsAttr(this.#sel)); else this.removeAttribute('value')
    this.#reflecting = false
  }

  #setHover(id: string | null) {
    if (id === this.#hover) return
    this.#hover = id
    this.dispatchEvent(new CustomEvent<PlacePickerHoverDetail>('om-place-picker-hover', { detail: { id, collection: this.#slug }, bubbles: true, composed: true }))
    this.#update()
  }

  /** the row of `id` scrolled into view; with `turn`, on the page that holds it */
  #reveal(id: string, turn: boolean) {
    if (this.#view !== 'places' || this.#q.trim()) return
    const rows = this.#rows(this.#slug)
    if (!rows) return
    if (turn) {
      const filtered = filterPickRows(rows, this.#filter, this.#only ? new Set(this.#sel) : null)
      const p = pageHolding(filtered, id)
      if (p >= 0 && p !== this.#page) { this.#page = p; this.#update() }
    }
    this.#root?.querySelector<HTMLElement>(`tr[data-id="${css(id)}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }

  /**
   * Previous or Next: the other page from its first row. the table's own box goes back to its top; on a phone, where the
   * body scrolls and the pager sticks to its bottom, the body goes back to the filter when it is above the view (0.3.2)
   */
  #turn(by: number) {
    this.#page += by
    this.#update()
    const root = this.#root!
    const body = root.querySelector<HTMLElement>('[data-r=body]')!, list = root.querySelector<HTMLElement>('.list')!
    root.querySelector<HTMLElement>('[data-r=scroll]')!.scrollTop = 0
    const above = list.getBoundingClientRect().top - body.getBoundingClientRect().top
    if (above < 0) body.scrollTop += above
  }

  // ---- the skeleton, built once ----

  #build() {
    if (this.#root) return
    const root = this.#root = this.shadowRoot ?? this.attachShadow({ mode: 'open' })
    root.innerHTML = `<style>${STYLE}</style>` +
      `<section class="pp" part="picker" aria-labelledby="lbl">` +
      `<div class="head" part="head"><label id="lbl" for="q" data-r="label"></label>` +
      `<input id="q" type="search" autocomplete="off" spellcheck="false" enterkeyhint="search" placeholder="Search places or collections" aria-describedby="say">` +
      `<button type="button" class="done" data-a="done" hidden>Done</button>` +
      `<p class="say" id="say" role="status" aria-live="polite" data-r="say"></p></div>` +
      `<div class="body" data-r="body">` +
      `<div data-r="msg"></div>` +
      `<div class="found" data-r="found" hidden><section data-r="fp"><h3 id="hp">Places</h3><ul data-r="hits" aria-labelledby="hp"></ul></section>` +
      `<section data-r="fc"><h3 id="hc">Collections</h3><ul data-r="fcolls" aria-labelledby="hc"></ul></section></div>` +
      `<div class="cols" data-r="chooser" hidden></div>` +
      `<div class="places" data-r="places" hidden>` +
      `<div class="top"><button type="button" data-a="back"><span aria-hidden="true">←</span> All collections</button>` +
      `<p class="coll" data-r="coll"></p><button type="button" data-a="frame" hidden>Show all on the map</button><p class="cap hint" data-r="hint"></p></div>` +
      `<div class="split"><div class="map" data-r="map" part="map" hidden><slot name="map"></slot></div>` +
      `<div class="list"><div class="filt"><label class="sr" for="filter">Filter the places by name or id</label>` +
      `<input class="filter" id="filter" type="search" placeholder="Filter by name or id" autocomplete="off" spellcheck="false">` +
      `<label class="only"><input type="checkbox" data-a="only"> Chosen only</label></div>` +
      `<div class="bulk"><button type="button" data-a="bulk-on"></button><button type="button" data-a="bulk-off"></button><span class="cap" data-r="pagewords"></span></div>` +
      `<div class="scroll" data-r="scroll"></div><div class="pager" data-r="pager"></div></div></div></div>` +
      `</div>` +
      // the chips before the host's actions: the host's own buttons are the last tab stops, so a host's dialog that traps Tab
      // by its own (light DOM) controls wraps after the chips, never before them
      `<div class="foot" part="footer"><div class="sum"><p class="status" role="status" aria-live="polite" data-r="status"></p>` +
      `<ul class="chips" part="chips" data-r="chips" aria-label="Chosen places"></ul></div><slot name="actions"></slot></div>` +
      `</section>`
    root.addEventListener('click', (e) => this.#click(e))
    root.addEventListener('change', (e) => this.#change(e))
    root.addEventListener('input', (e) => this.#input(e))
    root.addEventListener('keydown', (e) => this.#keys_(e as KeyboardEvent))
    root.addEventListener('focusin', (e) => this.#focusIn(e))
    root.addEventListener('focusout', (e) => this.#focusOut(e))
    root.addEventListener('mouseover', (e) => this.#over(e))
    root.querySelector('[data-r=scroll]')!.addEventListener('mouseleave', () => this.#setHover(null))
    const slot = root.querySelector<HTMLSlotElement>('slot[name=map]')!
    slot.addEventListener('slotchange', () => { const has = slot.assignedElements().length > 0; if (has !== this.#hasMap) { this.#hasMap = has; this.#update() } })
    this.#hasMap = slot.assignedElements?.().length > 0
  }

  // ---- input ----

  #click(e: Event) {
    const b = (e.target as Element).closest?.('[data-a]') as HTMLElement | null
    if (!b || (b as HTMLButtonElement).disabled) return
    const id = b.dataset.id ?? ''
    switch (b.dataset.a) {
      case 'open': {
        this.#clearQuery()
        if (this.open(b.dataset.slug!)) this.#focus('[data-a=back]')
        break
      }
      case 'back': this.showChooser(); this.#focus(`[data-slug="${css(this.#slug ?? '')}"]`, true); break
      case 'hit': {
        const hit = this.#hits.find((h) => h.id === id)
        this.#focusHit = id
        this.toggle(id, { name: hit?.name, collection: hit?.collection })
        break
      }
      case 'bulk-on': case 'bulk-off': {
        const shown = this.#shownRows(), rows = this.#rows(this.#slug), slug = this.#slug
        if (!shown || !rows || !slug) break
        const ids = rows.map((x) => x.id), all = shown.length === rows.length
        if (b.dataset.a === 'bulk-on' && all && this.getAttribute('choose-all') === 'collection') {
          // the whole collection as one entry
          const r = chooseWhole(this.#sel, slug, ids, this.#max())
          this.#commit(r.next, r.notFit)
          break
        }
        if (this.#sel.includes(wholeEntry(slug))) {
          // Choose none (or Drop the N shown) of a collection chosen whole (Choose all is off then)
          if (all) { const on = new Set(ids); this.#commit(this.#sel.filter((x) => x !== wholeEntry(slug) && !on.has(x))) }
          else this.#expand(slug, rows, new Set(shown.map((x) => x.id)))
          break
        }
        const r = setMany(new Set(this.#sel), shown.map((x) => x.id), b.dataset.a === 'bulk-on', this.#max())
        for (const x of shown) if (r.next.has(x.id) && !this.#names.has(x.id)) this.#names.set(x.id, { name: x.name, collection: this.#slug })
        const kept = this.#sel.filter((x) => r.next.has(x))
        this.#commit([...kept, ...[...r.next].filter((x) => !kept.includes(x))], r.notFit)
        break
      }
      case 'prev': this.#turn(-1); break
      case 'next': this.#turn(1); break
      case 'show': case 'frame': {
        const rows = this.#rows(this.#slug) ?? []
        const row = b.dataset.a === 'show' ? rows.find((r) => r.id === id) : null
        const bounds = row ? rowBounds(row) : unionBounds(rows)
        if (bounds) this.dispatchEvent(new CustomEvent<PlacePickerShowDetail>('om-place-picker-show', { detail: { id: row ? id : null, collection: this.#slug, bounds }, bubbles: true, composed: true }))
        break
      }
      case 'drop': {
        const i = this.#sel.indexOf(id)
        if (this.#commit(this.#sel.filter((x) => x !== id))) {
          // the focus goes to the chip that took its place, else the search box
          const chips = this.#root!.querySelectorAll<HTMLElement>('[data-a=drop]')
          ;(chips[Math.min(i, chips.length - 1)] ?? this.#root!.querySelector<HTMLElement>('#q'))?.focus()
        }
        break
      }
      case 'retry-layers': this.#layersPhase = 'idle'; this.#loadLayers(); this.#update(); break
      case 'retry-index': this.#indexPhase = 'idle'; this.#needIndex(); this.#update(); break
      case 'retry-search': this.#needIndex(); this.#queueSearch(); this.#update(); break
      case 'done': this.#clearQuery(); (this.#root!.querySelector('#q') as HTMLElement).blur(); this.#searchFocus = false; this.#update(); break
    }
  }

  #change(e: Event) {
    const t = e.target as HTMLInputElement
    if (t.dataset.a === 'row') {
      const id = t.dataset.id!
      const row = this.#rows(this.#slug)?.find((r) => r.id === id)
      // refused: the box shows the selection again (a place of a collection chosen whole stays ticked)
      if (!this.toggle(id, { name: row?.name, collection: this.#slug })) t.checked = [canonicalPlaceId(id), wholeEntry(this.#slug ?? '')].some((x) => this.#sel.includes(x))
    } else if (t.dataset.a === 'only') {
      this.#only = t.checked
      this.#page = 0
      this.#update()
    }
  }

  #input(e: Event) {
    const t = e.target as HTMLInputElement
    if (t.id === 'q') this.#setQuery(t.value)
    else if (t.id === 'filter') { this.#filter = t.value; this.#page = 0; this.#update() }
  }

  #clearQuery() {
    const input = this.#root?.querySelector<HTMLInputElement>('#q')
    if (input) input.value = ''
    this.#q = ''
    this.#queueSearch()
  }

  #focus(sel: string, scroll = false) {
    const el = this.#root?.querySelector<HTMLElement>(sel)
    if (!el) return
    el.focus()
    if (scroll) el.scrollIntoView?.({ block: 'nearest' })
  }

  #keys_(e: KeyboardEvent) {
    const t = e.target as HTMLElement
    if (t.id === 'q') {
      if (e.key === 'Escape' && (this.#q || this.#searchFocus && this.hasAttribute('sheet-full'))) {
        // the search's own Escape: a host's dialog does not close under it
        e.preventDefault(); e.stopPropagation()
        if (this.#q) { this.#clearQuery(); this.#update() } else (t as HTMLInputElement).blur()
        return
      }
      if (e.key !== 'ArrowDown') return
      e.preventDefault()
      if (this.#q.trim()) {
        const first = this.#hitOrder()[0] ?? null
        if (first) { this.#focusHit = first; this.#update(); this.#focus(`.hbtn[data-id="${css(first)}"]`, true) }
        else this.#focus('[data-r=fcolls] .entry')
      } else if (this.#view === 'chooser') {
        const s = this.#tabSlug()
        if (s) this.#focus(`[data-r=chooser] [data-slug="${css(s)}"]`, true)
      } else this.#focus('[data-r=scroll] input[type=checkbox]')
      return
    }
    if (t.classList.contains('hbtn')) {
      const order = this.#hitOrder()
      if (e.key === 'ArrowUp' && order[0] === t.dataset.id) { e.preventDefault(); this.#focus('#q'); return }
      const next = stepIn(order, t.dataset.id ?? null, e.key)
      if (next === null) return
      e.preventDefault()
      this.#focusHit = next
      this.#update()
      this.#focus(`.hbtn[data-id="${css(next)}"]`, true)
      return
    }
    if (t.classList.contains('entry')) {
      const inFound = !!t.closest('[data-r=fcolls]')
      const order = inFound ? [...this.#root!.querySelectorAll<HTMLElement>('[data-r=fcolls] .entry')].map((x) => x.dataset.slug!) : chooserOrder(this.#groups())
      if (e.key === 'ArrowUp' && order[0] === t.dataset.slug) { e.preventDefault(); this.#focus('#q'); return }
      const next = stepIn(order, t.dataset.slug ?? null, e.key)
      if (next === null) return
      e.preventDefault()
      if (!inFound) { this.#focusSlug = next; this.#update() }
      this.#focus(`[data-r=${inFound ? 'fcolls' : 'chooser'}] [data-slug="${css(next)}"]`, true)
    }
  }

  #focusIn(e: Event) {
    const t = e.target as HTMLElement
    if (t.id === 'q') { this.#searchFocus = true; this.#needIndex(); this.#update() }
    else if (t.classList.contains('entry') && t.closest('[data-r=chooser]')) { this.#focusSlug = t.dataset.slug ?? null; this.#roving() }
    else if (t.dataset.a === 'row') this.#setHover(t.dataset.id ?? null)
  }

  #focusOut(e: Event) {
    const t = e.target as HTMLElement
    if (t.id === 'q') { this.#searchFocus = false; this.#update() }
    else if (t.dataset.a === 'row') this.#setHover(null)
  }

  #over(e: Event) {
    const tr = (e.target as Element).closest?.('tbody tr[data-id]') as HTMLElement | null
    this.#setHover(tr?.dataset.id ?? null)
  }

  /** what `focus()` focuses; null while the collections are being read */
  #focusTarget(): HTMLElement | null {
    const $ = (sel: string) => this.#root!.querySelector<HTMLElement>(sel)
    if (!this.#ready()) return this.#layersPhase === 'failed' ? $('#q') : null
    if (this.#q.trim()) return $('#q')
    if (this.#view === 'places') return $('[data-a=back]')
    const s = this.#tabSlug()
    return (s && $(`[data-r=chooser] [data-slug="${css(s)}"]`)) || $('#q')
  }

  #tryFocus(opts?: FocusOptions) {
    const t = this.#wantFocus && this.#root ? this.#focusTarget() : null
    if (!t) return
    const left = this.#wantFocus
    this.#wantFocus = 0
    t.focus(opts)
    if (this.#root!.activeElement === t) { t.scrollIntoView?.({ block: 'nearest' }); return }
    this.#wantFocus = left - 1
    if (this.#wantFocus > 0 && typeof requestAnimationFrame === 'function') requestAnimationFrame(() => this.#tryFocus(opts))
  }

  // ---- drawing ----

  /** the chooser's tab stop: the entry focused last, else the host's `focus-slug`, else the collection shown last, else the first */
  #tabSlug(): string | null {
    const order = chooserOrder(this.#groups())
    const start = this.getAttribute('focus-slug')
    for (const s of [this.#focusSlug, start ? canonicalColl(start) : null, this.#slug]) if (s && order.includes(s)) return s
    return order[0] ?? null
  }

  #hitOrder(): string[] { return this.#hits.map((h) => h.id) }

  #shownRows(): PickRow[] | null {
    const rows = this.#rows(this.#slug)
    return rows ? filterPickRows(rows, this.#filter, this.#only ? new Set(this.#sel) : null) : null
  }

  /** the number chosen in each collection (by the collection each place was chosen in, else its index row's), `all` when whole */
  #heldBy(): Map<string, number | 'all'> {
    const m = new Map<string, number | 'all'>()
    for (const id of this.#sel) {
      const p = this.#picked(id), c = p.collection
      const k = c ? m.get(c) ?? 0 : 'all'
      if (c && k !== 'all') m.set(c, p.all ? 'all' : k + 1)
    }
    return m
  }

  #set(key: string, sig: string): boolean {
    if (this.#keys[key] === sig) return false
    this.#keys[key] = sig
    return true
  }

  #update() {
    const root = this.#root
    if (!root) return
    const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel)!
    const pp = $('.pp')
    pp.dataset.scheme = schemeOf(this.getAttribute('theme'), document.documentElement.getAttribute('data-theme'))
    const narrow = this.#width > 0 && this.#width < (Number(this.getAttribute('narrow-at')) || NARROW_AT)
    const searching = this.#q.trim() !== ''
    const sheetFull = narrow && (this.#searchFocus || searching)
    if (sheetFull !== this.hasAttribute('sheet-full')) this.toggleAttribute('sheet-full', sheetFull)
    pp.classList.toggle('narrow', narrow)
    pp.classList.toggle('full', sheetFull && this.getAttribute('sheet') !== 'off')
    pp.classList.toggle('with-map', this.#hasMap)
    $('[data-a=done]').hidden = !sheetFull
    $('[data-r=label]').textContent = this.getAttribute('label') || 'Choose places'

    // the message, or one of the three views
    const msg = $('[data-r=msg]')
    const ready = this.#ready(), fb = this.#fallback
    const html = this.#layersPhase === 'failed'
      ? `<p class="note" role="alert">The gazetteer's collections could not be read (${esc(this.#layersError)}).${fb ? ` Only ${esc(fb.title || fb.slug)} is offered.` : ''} <button type="button" data-a="retry-layers">Try again</button></p>`
      : !ready ? `<p class="note">Reading the gazetteer's collections…</p>` : ''
    if (this.#set('msg', html)) msg.innerHTML = html
    $('[data-r=found]').hidden = !ready || !searching
    $('[data-r=chooser]').hidden = !ready || searching || this.#view === 'places'
    $('[data-r=places]').hidden = !ready || searching || this.#view !== 'places'
    const say = $('[data-r=say]')
    if (!ready) say.textContent = ''
    else if (searching) this.#drawFound(say)
    else if (this.#view === 'places') this.#drawPlaces(say)
    else this.#drawChooser(say)
    this.#drawFoot()
    this.#emitView()
    if (this.#wantFocus) this.#tryFocus()
  }

  #entry(c: PickerCollection, held: number, roving: boolean): string {
    const color = cssColor(c.paint?.line ?? c.paint?.fill)
    const words = entryWords(c)
    return `<li><button type="button" class="entry" data-a="open" data-slug="${esc(c.slug)}"${roving ? ' tabindex="-1"' : ''}>` +
      `<span class="swatch"${color ? ` style="background:${esc(color)}"` : ''} aria-hidden="true"></span>` +
      `<span class="etext"><span class="etitle">${esc(c.label)}</span>${words ? `<span class="ewords">${esc(words)}</span>` : ''}</span>` +
      `<span class="mark" data-drawn="${esc(c.slug)}" hidden></span>` +
      `<span class="held" data-held="${esc(c.slug)}"${held ? '' : ' hidden'}>${held ? `${num(held)} chosen` : ''}</span></button></li>`
  }

  #drawChooser(say: HTMLElement) {
    const box = this.#root!.querySelector<HTMLElement>('[data-r=chooser]')!
    const groups = this.#groups()
    const total = chooserOrder(groups).length
    say.textContent = total ? matchWords(total, total) : 'The gazetteer offers no collection of these places.'
    if (this.#set('chooser', JSON.stringify(groups.map((g) => [g.label, g.collections.map((c) => [c.slug, c.label, c.n])])))) {
      box.innerHTML = groups.map((g) => `<section class="grp" aria-label="${esc(g.label || 'Collections')}">${g.label ? `<h3>${esc(g.label)}</h3>` : ''}` +
        `<ul>${g.collections.map((c) => this.#entry(c, 0, true)).join('')}</ul></section>`).join('')
    }
    this.#held(box)
    this.#roving()
  }

  /** the "3 chosen" (or "all chosen") badge of each entry, and the drawn marks, in place */
  #held(box: HTMLElement) {
    const held = this.#heldBy()
    for (const el of box.querySelectorAll<HTMLElement>('[data-held]')) {
      const k = held.get(el.dataset.held!) ?? 0
      el.hidden = !k
      el.textContent = k === 'all' ? 'all chosen' : k ? `${num(k)} chosen` : ''
    }
    this.#marks(box)
  }

  /** the drawn mark of each entry, hit or row the host names in `drawn`: words, never a colour alone */
  #marks(box: HTMLElement) {
    const word = this.getAttribute('drawn-label') || DRAWN_LABEL
    for (const el of box.querySelectorAll<HTMLElement>('[data-drawn]')) {
      const on = this.#drawn.has(el.dataset.drawn!)
      el.hidden = !on
      el.textContent = on ? word : ''
    }
  }

  /** the chooser's one tab stop (a roving tab stop): the entry focused last, else the collection shown last, else the first */
  #roving() {
    const tab = this.#tabSlug()
    for (const b of this.#root!.querySelectorAll<HTMLElement>('[data-r=chooser] .entry')) {
      b.tabIndex = b.dataset.slug === tab ? 0 : -1
      b.classList.toggle('current', b.dataset.slug === this.#focusSlug)
    }
  }

  #drawFound(say: HTMLElement) {
    const root = this.#root!
    const colls = filterChooser(this.#groups(), this.#q).flatMap((g) => g.collections)
    const sel = new Set(this.#sel), full = sel.size >= this.#max()
    const collOf = new Map(this.#hits.map((h) => [h.id, h.collection]))
    say.textContent = this.#searchPhase === 'loading' ? 'Searching…' : this.#searchPhase === 'failed' ? '' : foundWords(this.#hits.length, colls.length, this.#total)
    const hitsBox = root.querySelector<HTMLElement>('[data-r=hits]')!
    if (this.#set('hits', JSON.stringify([this.#searchPhase, this.#hits.map((h) => h.id), this.#ready()]))) {
      hitsBox.innerHTML = this.#searchPhase === 'failed'
        ? `<li class="note" role="alert">The search could not reach the gazetteer (${esc(this.#searchError)}). <button type="button" data-a="retry-search">Try again</button></li>`
        : this.#hits.map((h) => {
          const w = hitWords(h, this.#titleOf)
          return `<li class="hit"><button type="button" class="hbtn" data-a="hit" data-id="${esc(h.id)}" aria-pressed="false" tabindex="-1">` +
            `<span class="box" aria-hidden="true"></span><span class="htext"><span class="hname">${esc(h.name || h.id)}<span class="mark" data-drawn="${esc(h.id)}" hidden></span></span><span class="hmeta">${esc(w.meta)}</span></span></button>` +
            (w.also ? `<details class="also"><summary>${esc(w.also)}</summary><span>${esc(w.alsoTitles.join('; '))}</span></details>` : '') + `</li>`
        }).join('')
    }
    const order = this.#hitOrder()
    const tab = this.#focusHit && order.includes(this.#focusHit) ? this.#focusHit : order[0]
    for (const b of hitsBox.querySelectorAll<HTMLButtonElement>('.hbtn')) {
      const on = sel.has(b.dataset.id!) || sel.has(wholeEntry(collOf.get(b.dataset.id!) ?? ''))
      b.setAttribute('aria-pressed', String(on))
      b.disabled = !on && full
      b.tabIndex = b.dataset.id === tab ? 0 : -1
    }
    this.#marks(hitsBox)
    root.querySelector<HTMLElement>('[data-r=fp]')!.hidden = this.#searchPhase !== 'failed' && !this.#hits.length
    const cbox = root.querySelector<HTMLElement>('[data-r=fcolls]')!
    if (this.#set('fcolls', colls.map((c) => c.slug).join(','))) cbox.innerHTML = colls.map((c) => this.#entry(c, 0, false)).join('')
    this.#held(cbox)
    root.querySelector<HTMLElement>('[data-r=fc]')!.hidden = !colls.length
  }

  #drawPlaces(say: HTMLElement) {
    const root = this.#root!
    const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel)!
    const c = this.collection
    if (!c) { this.#view = 'chooser'; return this.#drawChooser(say) }
    const rows = this.#rows(c.slug)
    const sel = new Set(this.#sel), max = this.#max(), full = sel.size >= max
    const whole = sel.has(wholeEntry(c.slug))
    const mapped = this.#hasMap || this.hasAttribute('mapped')
    const here = rows ? rows.filter((r) => sel.has(r.id)).length : 0
    say.textContent = ''
    $('[data-r=coll]').innerHTML = `${esc(c.label)} <span>· ${c.n === null ? '' : `${num(c.n)} ${c.n === 1 ? 'place' : 'places'} · `}${whole ? 'all' : num(here)} chosen</span>`
    $('[data-r=hint]').textContent = mapped ? 'Choose places in the table or on the map.' : 'Tick the places to choose them.'
    $('[data-r=map]').hidden = !this.#hasMap
    $('[data-a=frame]').hidden = !mapped || !rows?.some((r) => r.bbox)
    const filter = $<HTMLInputElement>('#filter')
    if (filter.value !== this.#filter) filter.value = this.#filter
    $<HTMLInputElement>('[data-a=only]').checked = this.#only

    const scroll = $('[data-r=scroll]')
    const shown = rows ? filterPickRows(rows, this.#filter, this.#only ? sel : null) : []
    const pg = pageOf(shown, this.#page)
    this.#page = pg.page
    const bulk = bulkWords(shown.length, rows?.length ?? 0)
    const on = $<HTMLButtonElement>('[data-a=bulk-on]'), off = $<HTMLButtonElement>('[data-a=bulk-off]')
    on.textContent = bulk.all; off.textContent = bulk.none
    on.disabled = whole || !shown.length || full && shown.every((r) => !sel.has(r.id)) || shown.every((r) => sel.has(r.id))
    off.disabled = !whole && !shown.some((r) => sel.has(r.id))
    $('[data-r=pagewords]').textContent = rows ? pageWords(pg) : ''

    const sig = JSON.stringify([c.slug, this.#indexPhase, this.#filter, this.#only ? this.#sel : 0, pg.page, rows?.length ?? -1, mapped])
    if (this.#set('table', sig)) {
      scroll.innerHTML = this.#indexPhase === 'failed'
        ? `<p class="note" role="alert">The places of this collection could not be read (${esc(this.#indexError)}). <button type="button" data-a="retry-index">Try again</button></p>`
        : !rows ? `<p class="note" role="status">Reading the places of this collection…</p>`
        : !pg.rows.length ? `<p class="note">${rows.length ? 'No place matches the filter.' : 'This collection lists no place.'}</p>`
        : `<table><caption class="sr">The places of ${esc(c.label)}: tick a place to choose it</caption><thead><tr>` +
          `<th scope="col"><span class="sr">Chosen</span></th><th scope="col">Name</th><th scope="col" class="id">Id</th><th scope="col" class="area">Area</th>` +
          (mapped ? `<th scope="col"><span class="sr">Show on the map</span></th>` : '') + `</tr></thead><tbody>` +
          pg.rows.map((r, i) => `<tr data-id="${esc(r.id)}"><td class="tick"><input type="checkbox" id="r${i}" data-a="row" data-id="${esc(r.id)}"></td>` +
            `<th scope="row"><label for="r${i}">${esc(r.name || r.id)}<span class="mark" data-drawn="${esc(r.id)}" hidden></span></label><span class="under">${esc(r.id)}</span></th>` +
            `<td class="id" title="${esc(r.id)}">${esc(r.id)}</td><td class="area">${esc(areaWords(r.areaKm2))}</td>` +
            (mapped ? `<td class="go">${r.bbox ? `<button type="button" data-a="show" data-id="${esc(r.id)}" aria-label="Show ${esc(r.name || r.id)} on the map" title="Show on the map">⌖</button>` : ''}</td>` : '') +
            `</tr>`).join('') + `</tbody></table>`
    }
    for (const tr of scroll.querySelectorAll<HTMLElement>('tr[data-id]')) {
      const id = tr.dataset.id!, isOn = whole || sel.has(id)
      tr.classList.toggle('on', isOn)
      tr.classList.toggle('hov', id === this.#hover)
      const box = tr.querySelector<HTMLInputElement>('input')!
      box.checked = isOn
      box.disabled = !isOn && full
    }
    this.#marks(scroll)
    const pager = $('[data-r=pager]')
    if (this.#set('pager', `${pg.page}/${pg.pages}`)) {
      pager.innerHTML = pg.pages > 1
        ? `<button type="button" data-a="prev"${pg.page === 0 ? ' disabled' : ''}>Previous</button><span>Page ${num(pg.page + 1)} of ${num(pg.pages)}</span>` +
          `<button type="button" data-a="next"${pg.page >= pg.pages - 1 ? ' disabled' : ''}>Next</button>`
        : ''
    }
  }

  #drawFoot() {
    const root = this.#root!
    const max = this.#max(), n = this.#sel.length, wholes = this.#sel.filter((x) => wholeSlug(x)).length
    const notes = [n >= max ? capWords(max) : '', this.#split ? splitWords(max) : this.#notFit ? notFitWords(this.#notFit, max) : ''].filter(Boolean)
    root.querySelector<HTMLElement>('[data-r=status]')!.innerHTML = esc(selectionWords(n - wholes, wholes)) + notes.map((s) => `<span class="warn"> · ${esc(s)}</span>`).join('')
    const chips = root.querySelector<HTMLElement>('[data-r=chips]')!
    const words = this.places.map((p) => [p.id, p.all ? wholeWords(p.name, this.#coll(p.collection!)?.n ?? null) : p.name])
    if (this.#set('chips', JSON.stringify(words))) {
      chips.innerHTML = words.map(([id, w]) => `<li class="chip${wholeSlug(id) ? ' whole' : ''}" part="chip"><span>${esc(w)}</span>` +
        `<button type="button" data-a="drop" data-id="${esc(id)}" aria-label="Remove ${esc(w)}" title="Remove ${esc(w)}">×</button></li>`).join('')
    }
  }

  /** `om-place-picker-view` when the view, the collection, or the box of its places changes */
  #emitView() {
    const searching = this.#q.trim() !== ''
    const view = !this.#ready() ? null : searching ? 'search' : this.#view
    if (!view) return
    const c = view === 'places' ? this.collection : null
    const rows = c ? this.#rows(c.slug) : null
    const bounds = rows ? unionBounds(rows) : null
    const key = `${view}|${c?.slug ?? ''}|${bounds ? bounds.flat().join(',') : ''}`
    if (key === this.#viewKey) return
    this.#viewKey = key
    this.dispatchEvent(new CustomEvent<PlacePickerViewDetail>('om-place-picker-view', { detail: { view, collection: c, bounds }, bubbles: true, composed: true }))
  }
}

/** register the element as `tag` (default `om-place-picker`); a second call, or a page without custom elements, does nothing */
export function definePlacePicker(tag = 'om-place-picker'): void {
  if (typeof customElements === 'undefined' || customElements.get(tag)) return
  customElements.define(tag, tag === 'om-place-picker' ? OmPlacePicker : class extends OmPlacePicker {})
}
