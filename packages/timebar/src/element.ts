// <om-timebar>: the time bar of a map. framework-free, Shadow DOM, styled by the host's brand tokens (custom properties
// reach into the shadow root). lifted from the places page's TimeBar.svelte (2026-12-20): the place's record of the
// layer under the map as a chart with a cursor at the map's date, ◀ Play ▶, the Step choice, Latest, Record high and
// Record low, the window over the whole record, and the same controls over the map's bottom edge (`onmap`).
//
// the date is `t`: the element never slices anything. a move fires `om-timebar-change` ({ t }, cancelable) and then sets
// its own `t` unless a listener cancels it (a host with a router cancels and sets `t` from its route). a drag is shown at
// once and sent on release, a run of key presses after a short pause, so each step is one request for the map. Play
// steps on once the host says the map has drawn the step before (`drawn`). without a record the controls still walk the
// dataset's own steps (`steps`, or `first`/`last`/`step`) and the bar says so. marks on the chart (0.2.0): the record high
// and low and the latest value (off with `no-marks`) and the host's bookmarks (`marks`), each a button after the chart that
// moves the date there as any move does. the rules are rules.ts; this file renders them and wires the pointer, the keys and
// the timers.
import {
  areaPath, chartAlt, chartKey, columns, cursorOf, dateLabel, dayAt, dayOf, defaultPreset, dragWin, extentSeries, extremes, followWin, fullYears,
  isDrawn, isMonthly, isoOf, isoStepDays, jumpChoices, linePath, mapDay, MARK_WORDS, markLabel, move, moveLabel, parseMarks, presetChoices, presetWin, PRESETS,
  reachRange, readouts, recordMarks, snap, spreadMarks, stepDays, stepsSeries, stepWord, timeTicks, toSeries, usual, valueAxis, valueLabel, winRange, xOf, yearsLabel,
} from './rules.js'
import type { Bookmark, Jump, Mark, MarkKind, PresetId, Readouts, Series, Win } from './rules.js'
import { ONMAP_STYLE, STYLE } from './style.js'

/** the detail of `om-timebar-change`: the date chosen (yyyy-mm-dd), or null for the latest step */
export interface TimebarChangeDetail { t: string | null }
/** the detail of `om-timebar-play` */
export interface TimebarPlayDetail { playing: boolean }
/** what the host says of the record (the `status` attribute); absent: the record is drawn when it has steps */
export type TimebarStatus = 'loading' | 'error' | 'none' | 'categorical'
/** a row of a record: `value` (else `mean_wt`, else `mean`) and `sd` by `date` (a day, an instant, a Date, ms or whole days) */
export interface RecordRow { date: unknown; value?: unknown; mean_wt?: unknown; mean?: unknown; sd?: unknown }

/** the bar's width in px below which it takes the phone layout (larger targets) */
export const NARROW_AT = 560
/** ms a run of key presses waits before the date is sent; ms Play waits on a drawn step (longer with reduced motion) */
export const SEND_MS = 250
export const PLAY_MS = 700
export const PLAY_CALM_MS = 1500

// plain Node (no DOM) can still import the module: the class then extends an empty base and is never defined
const Base = (globalThis.HTMLElement ?? class {}) as typeof HTMLElement
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ESC[c])
const dayOrNull = (v: string | null) => { if (!v) return null; const d = dayOf(v); return Number.isFinite(d) ? d : null }
/** the chart's margins and heights (px) */
const ML = 40, MR = 8, MT = 18, PH = 150, MB = 18, OH = 40
/** the marks' glyphs on a 16 px grid, told apart by shape (never by colour alone, never as better or worse): ⊤ the record
 * high, set above its value; ⊥ the record low, below it; a ring round the latest value; a bookmark's ribbon, above */
const SHAPES: Record<MarkKind, string> = {
  high: '<path d="M3 3h10M8 3v9"/>',
  low: '<path d="M8 4v9M3 13h10"/>',
  latest: '<circle cx="8" cy="8" r="6"/>',
  mark: '<path d="M4.5 2h7v12L8 11l-3.5 3z"/>',
}
const MARK_DY: Record<MarkKind, number> = { high: -7, low: 7, latest: 0, mark: -9 }
const glyph = (k: MarkKind) => `<svg class="g-${k}" viewBox="0 0 16 16" aria-hidden="true"><g class="h">${SHAPES[k]}</g>${SHAPES[k]}</svg>`

/** `light`, `dark` or `auto` (follow the OS) from the `theme` attribute, else the page's <html data-theme> */
export function schemeOf(theme: string | null, page: string | null): 'light' | 'dark' | 'auto' {
  for (const v of [theme, page]) if (v === 'light' || v === 'dark') return v
  return 'auto'
}

interface Model {
  s: Series | null
  charted: boolean
  status: TimebarStatus | null
  n: number
  step: number
  t: string | null
  ci: number
  head: { day: number; inRecord: boolean }
  atStart: boolean
  atEnd: boolean
  years: [number, number] | null
  usually: Float64Array | null
  peak: { hi: number; lo: number } | null
  read: Readouts | null
  unit: string | null
  label: string
  place: string
}

export class OmTimebar extends Base {
  static observedAttributes = ['t', 'latest', 'first', 'last', 'step', 'unit', 'label', 'place', 'status', 'message', 'drawn', 'problem', 'theme', 'onmap', 'carried-from', 'narrow-at', 'marks', 'no-marks']

  #record: Series | null = null
  #steps: Series | null = null
  #extent: { key: string; s: Series | null } = { key: '', s: null }
  #gen = 0
  #root?: ShadowRoot
  #float: HTMLElement | null = null
  #floatAt: Element | null = null
  // the state a host does not set
  #pending: number | null = null       // a day chosen and not yet sent
  #drag: number | null = null          // a step under the pointer (or the slider's thumb)
  #jump: Jump = 'step'
  #playing = false
  #win: Win | null = null
  #preset: PresetId | null = null
  #followed = ''
  #width = 0
  #grab: { part: 'band' | 'start' | 'end'; x: number; from: Win } | null = null
  #timer: ReturnType<typeof setTimeout> | undefined
  #playTimer: ReturnType<typeof setTimeout> | undefined
  #ro?: ResizeObserver
  #mo?: MutationObserver
  #m: Model | null = null

  // ---- the host's data ----

  /** the place's record of the layer: rows (`RecordRow`) or a `Series`; null for none. Setting it starts the bar afresh */
  get record(): Series | null { return this.#record }
  set record(v: Series | readonly RecordRow[] | null | undefined) {
    this.#record = !v ? null : Array.isArray(v) ? toSeries(v as readonly RecordRow[]) : (v as Series)
    this.#restart()
  }

  /** the dataset's own steps (days or instants, `@oceanmetrics/engine` `fetchTimeAxis`): walked when there is no record */
  get steps(): Series | null { return this.#steps }
  set steps(v: readonly string[] | null | undefined) {
    this.#steps = v?.length ? stepsSeries(v) : null
    this.#restart()
  }

  /**
   * the host's bookmarks on the chart (`[{ t, label }]`), drawn as the record's marks are. it reflects the `marks`
   * attribute (JSON): reading it gives what the bar draws (`parseMarks`); null removes them
   */
  get marks(): Bookmark[] { return parseMarks(this.getAttribute('marks')) }
  set marks(v: readonly Bookmark[] | string | null | undefined) {
    if (v == null) { this.removeAttribute('marks'); return }
    let json = '[]'
    try { json = typeof v === 'string' ? v : JSON.stringify(v) } catch { /* not JSON: no marks */ }
    this.setAttribute('marks', json)
  }

  /** whether Play is on */
  get playing(): boolean { return this.#playing }
  play() { if (!this.#playing) this.#togglePlay() }
  pause() { this.#stop() }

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
    this.#update()
  }

  disconnectedCallback() {
    this.#ro?.disconnect()
    this.#mo?.disconnect()
    this.#ro = this.#mo = undefined
    clearTimeout(this.#timer)
    clearTimeout(this.#playTimer)
    this.#float?.remove()
    this.#float = this.#floatAt = null
  }

  attributeChangedCallback(name: string, old: string | null, now: string | null) {
    if (old === now || !this.#root) return
    if (name === 'onmap') { this.#float?.remove(); this.#float = this.#floatAt = null }
    if (name === 'first' || name === 'last' || name === 'step') this.#restart()
    else this.#update()
  }

  // ---- the model: every rule's answer for the current state ----

  #series(): { s: Series | null; charted: boolean; step: number } {
    const status = this.#status()
    const rec = this.#record?.day.length ? this.#record : null
    if (rec && status === null) return { s: rec, charted: true, step: stepDays(rec) }
    if (this.#steps) return { s: this.#steps, charted: false, step: stepDays(this.#steps) }
    const first = dayOrNull(this.getAttribute('first')), last = dayOrNull(this.getAttribute('last')), iso = this.getAttribute('step')
    const step = isoStepDays(iso)
    const key = `${first}:${last}:${iso}`
    if (key !== this.#extent.key) this.#extent = { key, s: first !== null && last !== null && first <= last ? extentSeries(first, last, step) : null }
    return { s: this.#extent.s, charted: false, step }
  }

  #status(): TimebarStatus | null {
    const v = this.getAttribute('status')
    return v === 'loading' || v === 'error' || v === 'none' || v === 'categorical' ? v : null
  }

  #model(): Model {
    const { s, charted, step } = this.#series()
    const n = s?.day.length ?? 0
    const t = this.getAttribute('t') || null
    const latest = dayOrNull(this.getAttribute('latest')) ?? (!charted && s && n ? s.day[n - 1] : null)
    const ci = !s || !n ? -1 : this.#drag ?? (this.#pending !== null ? snap(s, this.#pending) : cursorOf(s, t, latest))
    const head = ci < 0 ? { day: NaN, inRecord: false }
      : charted ? (this.#drag !== null || this.#pending !== null ? { day: s!.day[ci], inRecord: true } : mapDay(s!, t, latest, step))
      : { day: s!.day[ci], inRecord: false }
    const years = charted ? fullYears(s!, step) : null
    const usually = charted ? usual(s!, step, years) : null
    const unit = this.getAttribute('unit') || null
    return {
      s, charted, status: this.#status(), n, step, t, ci, head,
      atStart: ci <= 0, atEnd: ci < 0 || ci >= n - 1,
      years, usually, peak: charted ? extremes(s!) : null,
      read: charted && usually && ci >= 0 ? readouts({ value: s!.value[ci], sd: s!.sd[ci], usual: usually[ci], years, unit, step }) : null,
      unit, label: this.getAttribute('label') || '', place: this.getAttribute('place') || '',
    }
  }

  // ---- the moves ----

  #restart() {
    this.#gen++
    this.#win = null; this.#preset = null; this.#followed = ''
    this.#pending = null; this.#drag = null
    clearTimeout(this.#timer)
    if (this.#playing) this.#stop(false)
    this.#update()
  }

  /** fire `om-timebar-change`; unless a listener cancels it, `t` follows */
  #send(t: string | null) {
    const ok = this.dispatchEvent(new CustomEvent<TimebarChangeDetail>('om-timebar-change', { detail: { t }, bubbles: true, composed: true, cancelable: true }))
    if (!ok) return this.#update()
    if (t === null) this.removeAttribute('t'); else this.setAttribute('t', t)
    this.#update()
  }

  /** a day chosen by a button or a key: shown at once, sent now or after a short pause */
  #go(day: number, now = false) {
    this.#pending = day
    clearTimeout(this.#timer)
    const send = () => { const p = this.#pending; this.#pending = null; if (p !== null) this.#send(isoOf(p)) }
    if (now) send()
    else { this.#timer = setTimeout(send, SEND_MS); this.#update() }
  }

  #stepBy(dir: 1 | -1, now = false) {
    const m = this.#model()
    if (!m.s || m.ci < 0) return
    const j = move(m.s, m.ci, dir, this.#jump)
    if (j !== m.ci) this.#go(m.s.day[j], now)
  }

  #stop(render = true) {
    clearTimeout(this.#playTimer)
    if (!this.#playing) return
    this.#playing = false
    this.dispatchEvent(new CustomEvent<TimebarPlayDetail>('om-timebar-play', { detail: { playing: false }, bubbles: true, composed: true }))
    if (render) this.#update()
  }

  #togglePlay() {
    if (this.#playing) return this.#stop()
    const m = this.#model()
    if (!m.s || m.n < 2) return
    // at the end Play starts again from the start of what the slider runs along
    if (m.atEnd) this.#go(m.s.day[this.#range(m)[0]], true)
    this.#playing = true
    this.dispatchEvent(new CustomEvent<TimebarPlayDetail>('om-timebar-play', { detail: { playing: true }, bubbles: true, composed: true }))
    this.#update()
  }

  /** one step on once the map has drawn the step before (or at once when the host does not say) */
  #schedule(m: Model) {
    clearTimeout(this.#playTimer)
    if (!this.#playing) return
    if (this.hasAttribute('problem')) return this.#stop()
    if (this.#pending !== null || !isDrawn(this.getAttribute('drawn'), m.t)) return
    const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    this.#playTimer = setTimeout(() => { if (this.#model().atEnd) this.#stop(); else this.#stepBy(1, true) }, calm ? PLAY_CALM_MS : PLAY_MS)
  }

  /** the indices the slider over the map runs along: the chart's window, else the latest steps */
  #range(m: Model): [number, number] {
    if (!m.s) return [-1, -1]
    if (m.charted && this.#win) return winRange(m.s, this.#win)
    return reachRange(m.n, m.ci, isMonthly(m.step) ? 24 : 365)
  }

  #pick(id: PresetId, m = this.#model()) {
    if (!m.charted || !m.s || m.ci < 0) return
    this.#preset = id
    this.#win = presetWin(PRESETS.find((p) => p.id === id)!.days, m.s.day[m.ci], m.s.day[0], m.s.day[m.n - 1])
  }

  // ---- the skeleton, built once ----

  #build() {
    if (this.#root) return
    const root = this.#root = this.shadowRoot ?? this.attachShadow({ mode: 'open' })
    const steps = `<button type="button" data-a="back">◀</button><button type="button" data-a="play" aria-pressed="false">Play</button><button type="button" data-a="on">▶</button>`
    root.innerHTML = `<style>${STYLE}</style>` +
      `<section class="tb" part="bar" aria-label="The place's record at the map's date">` +
      `<div class="head"><p class="date"><span class="cap">Map date</span> <strong data-r="date"></strong><span class="cap" data-r="now"></span></p>` +
      `<p class="read" data-r="read"></p></div>` +
      `<div class="ctl" part="controls">${steps}` +
      `<span class="cap" data-r="jumpcap">Step</span><select data-a="jump" aria-label="Step: how far ◀, ▶ and Play move the map's date" title="How far ◀, ▶ and Play move the map's date. The map always shows one step of the layer, not an average."></select>` +
      `<button type="button" data-a="latest">Latest</button>` +
      `<button type="button" data-a="high">Record high</button><button type="button" data-a="low">Record low</button></div>` +
      `<div data-r="msg"></div>` +
      `<div data-r="chart"><p class="cap" aria-live="polite" data-r="window"></p>` +
      `<div class="plot"><div class="chart" role="slider" tabindex="0" aria-label="Map date, along the place's record" aria-describedby="alt"><svg data-r="svg" aria-hidden="true"></svg></div>` +
      `<div class="marks" role="group" aria-label="Marks on the record" data-r="marks"></div></div>` +
      `<p class="sr" id="alt" data-r="alt"></p><p class="sr" aria-live="polite" data-r="said"></p><p class="cap" data-r="key"></p><p class="cap" data-r="mkey"></p><p class="cap" data-r="whole"></p>` +
      `<div class="over" role="slider" tabindex="0" aria-label="Window of the chart, along the whole record"><svg data-r="osvg" aria-hidden="true"></svg></div>` +
      `<div class="ctl" data-r="presets"><span class="cap">Window</span></div></div>` +
      `</section>`
    root.addEventListener('click', (e) => this.#click(e))
    root.querySelector('select')!.addEventListener('change', (e) => { this.#jump = (e.target as HTMLSelectElement).value as Jump; this.#update() })
    const chart = root.querySelector<HTMLElement>('.chart')!, over = root.querySelector<HTMLElement>('.over')!
    chart.addEventListener('pointerdown', (e) => this.#chartDown(e))
    chart.addEventListener('pointermove', (e) => this.#chartMove(e))
    chart.addEventListener('pointerup', () => this.#chartUp())
    chart.addEventListener('pointercancel', () => { this.#drag = null; this.#update() })
    chart.addEventListener('keydown', (e) => this.#chartKeys(e))
    over.addEventListener('pointerdown', (e) => this.#overDown(e))
    over.addEventListener('pointermove', (e) => this.#overMove(e))
    over.addEventListener('pointerup', () => { this.#grab = null })
    over.addEventListener('pointercancel', () => { this.#grab = null })
    over.addEventListener('keydown', (e) => this.#overKeys(e))
    // Escape hides a focused mark's label until focus leaves it
    const marks = root.querySelector<HTMLElement>('[data-r=marks]')!
    marks.addEventListener('keydown', (e) => { if (e.key === 'Escape') (e.target as Element).closest('.mk')?.classList.add('quiet') })
    marks.addEventListener('focusout', (e) => (e.target as Element).classList?.remove('quiet'))
  }

  /** the controls over the map: their own shadow root, put in the frame `onmap` names */
  #mountFloat() {
    const sel = this.getAttribute('onmap')
    if (!sel || this.#float?.isConnected) return
    const scope = this.getRootNode() as Document | ShadowRoot
    let at: Element | null = null
    try { at = scope.querySelector?.(sel) ?? null; at ??= document.querySelector(sel) } catch { at = null }
    if (!at) return
    const host = document.createElement('div')
    host.className = 'om-timebar-onmap'
    const root = host.attachShadow({ mode: 'open' })
    root.innerHTML = `<style>${ONMAP_STYLE}</style><div class="onmap" role="group" aria-label="Map date">` +
      `<button type="button" data-a="back">◀</button><button type="button" data-a="play" aria-pressed="false">Play</button><button type="button" data-a="on">▶</button>` +
      `<input type="range" step="1" data-a="slide"><button type="button" class="to" data-a="to" title="The place's record at this date, in the bar under the map"></button></div>`
    root.addEventListener('click', (e) => this.#click(e))
    const input = root.querySelector('input')!
    input.addEventListener('input', () => this.#slide(input, false))
    input.addEventListener('change', () => this.#slide(input, true))
    at.append(host)
    this.#float = host
    this.#floatAt = at
  }

  // ---- input ----

  #click(e: Event) {
    const b = (e.target as Element).closest?.('button[data-a]') as HTMLButtonElement | null
    if (!b || b.disabled) return
    const m = this.#model()
    switch (b.dataset.a) {
      case 'back': this.#stop(false); this.#stepBy(-1); break
      case 'on': this.#stop(false); this.#stepBy(1); break
      case 'play': this.#togglePlay(); break
      case 'latest': this.#stop(false); this.#pending = null; clearTimeout(this.#timer); this.#send(null); break
      case 'high': case 'low':
        if (m.s && m.peak) { this.#stop(false); this.#go(m.s.day[b.dataset.a === 'high' ? m.peak.hi : m.peak.lo], true) }
        break
      case 'mark': {
        // a mark moves the date to its step at once, as Record high does: the same om-timebar-change
        const d = Number(b.dataset.d)
        this.#stop(false)
        this.#root!.querySelector('[data-r=said]')!.textContent = `Map date ${dateLabel(d)}: ${b.dataset.n}`
        this.#go(d, true)
        break
      }
      case 'retry': this.dispatchEvent(new CustomEvent('om-timebar-retry', { bubbles: true, composed: true })); break
      case 'preset': this.#pick(b.dataset.id as PresetId); this.#update(); break
      case 'to': this.scrollIntoView?.({ block: 'nearest' }); (this.#root!.querySelector<HTMLElement>('[data-r=chart]:not([hidden]) .chart') ?? this.#root!.querySelector<HTMLElement>('[data-a=back]'))?.focus(); break
    }
  }

  /** the slider over the map: shown at once while it moves, sent when it is let go (or a short pause after a key) */
  #slide(input: HTMLInputElement, done: boolean) {
    const m = this.#model()
    if (!m.s) return
    const v = Math.min(Math.max(Math.round(Number(input.value)), 0), m.n - 1)
    this.#stop(false)
    if (done) { this.#drag = null; this.#go(m.s.day[v]) } else { this.#drag = v; this.#update() }
  }

  #pw() { return Math.max(40, this.#plotWidth() - ML - MR) }
  #plotWidth() { return Math.max(0, this.#width - 26) }   // the bar's padding and border
  #atPointer(e: PointerEvent, w: Win) { return dayAt(e.clientX - (e.currentTarget as Element).getBoundingClientRect().left - ML, w, this.#pw()) }

  #chartDown(e: PointerEvent) {
    const m = this.#model()
    if (!m.charted || !m.s || !this.#win) return
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    this.#stop(false)
    this.#drag = snap(m.s, this.#atPointer(e, this.#win))
    this.#update()
  }
  #chartMove(e: PointerEvent) {
    if (this.#drag === null || !this.#win || !this.#record) return
    this.#drag = snap(this.#record, this.#atPointer(e, this.#win))
    this.#update()
  }
  #chartUp() {
    const m = this.#model()
    if (!m.s || this.#drag === null) return
    const i = this.#drag
    this.#drag = null
    this.#go(m.s.day[i], true)
  }
  #chartKeys(e: KeyboardEvent) {
    const m = this.#model(), w = this.#win
    if (!m.charted || !m.s || !w) return
    const to = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1
      : e.key === 'Home' ? 'home' : e.key === 'End' ? 'end' : null
    if (to === null) return
    e.preventDefault()
    this.#stop(false)
    if (to === 1 || to === -1) this.#stepBy(to)
    else this.#go(m.s.day[snap(m.s, w[to === 'home' ? 0 : 1])])
  }

  // the overview's band: drag it whole, or an edge
  #whole(m = this.#model()): Win | null { return m.charted && m.s ? [m.s.day[0], m.s.day[m.n - 1]] : null }
  #overDown(e: PointerEvent) {
    const m = this.#model(), whole = this.#whole(m), win = this.#win
    if (!whole || !win) return
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    const pw = this.#pw()
    const x = e.clientX - (e.currentTarget as Element).getBoundingClientRect().left - ML
    const a = xOf(win[0], whole, pw), b = xOf(win[1], whole, pw)
    let from = win
    const part = Math.abs(x - a) <= 6 ? 'start' : Math.abs(x - b) <= 6 ? 'end' : 'band'
    if (part === 'band' && (x < a || x > b)) {
      from = dragWin(win, 'band', dayAt(x, whole, pw) - Math.round((win[0] + win[1]) / 2), whole[0], whole[1])
      this.#win = from; this.#preset = null
    }
    this.#grab = { part, x, from }
    this.#update()
  }
  #overMove(e: PointerEvent) {
    const m = this.#model(), whole = this.#whole(m), g = this.#grab
    if (!g || !whole) return
    const pw = this.#pw()
    const x = e.clientX - (e.currentTarget as Element).getBoundingClientRect().left - ML
    this.#win = dragWin(g.from, g.part, Math.round(((x - g.x) / pw) * (whole[1] - whole[0])), whole[0], whole[1], Math.max(7, 6 * m.step))
    this.#preset = null
    this.#update()
  }
  #overKeys(e: KeyboardEvent) {
    const whole = this.#whole(), win = this.#win
    if (!whole || !win || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    this.#win = dragWin(win, 'band', Math.max(1, Math.round((win[1] - win[0]) / 10)) * (e.key === 'ArrowLeft' ? -1 : 1), whole[0], whole[1])
    this.#preset = null
    this.#update()
  }

  // ---- drawing ----

  #update() {
    const root = this.#root
    if (!root) return
    const m = this.#m = this.#model()
    const { s, charted, ci, head, n } = m
    // the window follows the cursor when it leaves it, and opens on the record's default preset
    if (charted && s && ci >= 0) {
      const key = `${this.#gen}:${ci}`
      if (key !== this.#followed) {
        this.#followed = key
        if (this.#win) this.#win = followWin(this.#win, s.day[ci], s.day[0], s.day[n - 1])
        else this.#pick(defaultPreset(m.step, s.day[0], s.day[n - 1]), m)
      }
    }
    const scheme = schemeOf(this.getAttribute('theme'), document.documentElement.getAttribute('data-theme'))
    const narrowAt = Number(this.getAttribute('narrow-at')) || NARROW_AT
    const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!
    const tb = $('.tb')
    tb.dataset.scheme = scheme
    tb.classList.toggle('narrow', this.#width > 0 && this.#width < narrowAt)

    // the head: the date and the readouts
    const dayText = Number.isNaN(head.day) ? 'the latest step' : dateLabel(head.day)
    $('[data-r=date]').textContent = dayText
    $('[data-r=now]').textContent = !m.t && this.#pending === null && this.#drag === null && n ? ' · the latest step' : ''
    const read = $('[data-r=read]')
    read.setAttribute('aria-live', this.#playing ? 'off' : 'polite')
    read.innerHTML = m.read
      ? `Place mean <b>${esc(m.read.mean)}</b>${m.read.spread ? ` · spread inside the place <b>${esc(m.read.spread)}</b>` : ''}` +
        `${charted && s && !head.inRecord ? ` <span class="cap">(the record's nearest step, ${dateLabel(s.day[ci])})</span>` : ''}` +
        `${m.read.against ? `<br>${esc(m.read.against)}` : ''}`
      : charted ? 'The record has no value at this step.' : ''

    // the controls, in the bar and over the map
    const jumps = jumpChoices(m.step)
    const labels = { back: moveLabel(-1, this.#jump, jumps), on: moveLabel(1, this.#jump, jumps) }
    if (!jumps.some((j) => j.id === this.#jump)) this.#jump = 'step'
    for (const r of [root, this.#float?.shadowRoot].filter(Boolean) as ShadowRoot[]) {
      const back = r.querySelector<HTMLButtonElement>('[data-a=back]')!, on = r.querySelector<HTMLButtonElement>('[data-a=on]')!
      const play = r.querySelector<HTMLButtonElement>('[data-a=play]')!
      back.disabled = m.atStart; on.disabled = m.atEnd
      back.setAttribute('aria-label', labels.back); back.title = labels.back
      on.setAttribute('aria-label', labels.on); on.title = labels.on
      play.textContent = this.#playing ? 'Pause' : 'Play'
      play.setAttribute('aria-pressed', String(this.#playing))
      play.disabled = !this.#playing && n < 2
    }
    const select = $<HTMLSelectElement>('select')
    const opts = jumps.map((j) => `<option value="${j.id}">${esc(j.label)}</option>`).join('')
    if (select.dataset.opts !== opts) { select.innerHTML = opts; select.dataset.opts = opts }
    select.value = this.#jump
    select.hidden = $('[data-r=jumpcap]').hidden = n < 2 || jumps.length < 2
    const latest = $<HTMLButtonElement>('[data-a=latest]')
    latest.setAttribute('aria-pressed', String(!m.t))
    for (const k of ['high', 'low'] as const) {
      const b = $<HTMLButtonElement>(`[data-a=${k}]`)
      b.hidden = !m.peak
      if (m.peak && s) {
        const i = m.peak[k === 'high' ? 'hi' : 'lo']
        b.title = `The ${k === 'high' ? 'highest' : 'lowest'} place mean of the record: ${valueLabel(s.value[i], m.unit)} on ${dateLabel(s.day[i])}`
      }
    }

    // the message, or the chart
    $('[data-r=msg]').innerHTML = this.#message(m)
    const chartBox = $('[data-r=chart]')
    chartBox.hidden = !charted || !this.#win
    if (charted && s && this.#win) this.#drawChart(m, this.#win)

    // over the map
    this.#mountFloat()
    if (this.#float?.shadowRoot) this.#drawFloat(this.#float.shadowRoot, m, scheme, dayText)
    this.#schedule(m)
  }

  #message(m: Model): string {
    if (m.status === 'loading') return `<p class="cap">Reading the place's record…</p>`
    if (m.status === 'error') {
      const why = this.getAttribute('message')
      return `<p class="cap">The place's record could not be read${why ? ` (${esc(why)})` : ''}. <button type="button" data-a="retry">Try again</button></p>`
    }
    if (m.charted) return ''
    if (m.status === null && !this.#record && m.n === 0) return ''   // nothing known yet: the host has not said
    const first = m.s && m.n ? m.s.day[0] : null, last = m.s && m.n ? m.s.day[m.n - 1] : null
    const what = m.status === 'categorical'
      ? 'This layer is classes, not a quantity: its record is the share of each class, which is not charted here.'
      : `No series is computed for ${m.place ? esc(m.place) : 'this place'} from this layer${m.label ? `: ${esc(m.label)} is sliced for the map one step at a time` : ''}.`
    const still = m.n > 1 ? ` The buttons above still step the map through the dataset's own ${stepWord(m.step)} steps${first !== null && last !== null ? `, ${dateLabel(first)} to ${dateLabel(last)}` : ''}.` : ''
    return `<p class="none">${what}${still} <slot name="note"></slot></p>`
  }

  #drawChart(m: Model, win: Win) {
    const root = this.#root!, s = m.s!, ci = m.ci
    const $ = (sel: string) => root.querySelector<HTMLElement>(sel)!
    const width = this.#plotWidth(), pw = this.#pw()
    const cols = columns(s, m.usually, win, pw, 1.5 * m.step)
    const all = [...cols.bLo, ...cols.bHi, ...cols.u].filter((v) => !Number.isNaN(v))
    const axis = all.length ? valueAxis(Math.min(...all), Math.max(...all)) : valueAxis(0, 1)
    const y = (v: number) => PH - ((v - axis.min) / (axis.max - axis.min)) * PH
    const xTicks = timeTicks(win, Math.max(3, Math.floor(pw / 70)))
    const cx = ci >= 0 && s.day[ci] >= win[0] && s.day[ci] <= win[1] ? xOf(s.day[ci], win, pw) : null
    const marks = recordMarks(s, parseMarks(this.getAttribute('marks')), !this.hasAttribute('no-marks'), m.step)
    const here = marks.filter((k) => k.i === ci).map((k) => k.name)
    const svg = $('[data-r=svg]')
    svg.setAttribute('width', String(width)); svg.setAttribute('height', String(MT + PH + MB))
    svg.innerHTML = `<g transform="translate(${ML} ${MT})">` +
      axis.ticks.map((v) => `<line class="grid" x1="0" x2="${pw}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="-6" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('') +
      xTicks.map((x) => { const at = xOf(x.day, win, pw); return `<line class="grid" x1="${at}" x2="${at}" y1="0" y2="${PH}"/><text class="tick" x="${at}" y="${PH + 14}" text-anchor="middle">${x.label}</text>` }).join('') +
      `<path class="band" d="${areaPath(cols.x, cols.bLo, cols.bHi, y)}"/>` +
      (cols.binned ? `<path class="span" d="${areaPath(cols.x, cols.lo, cols.hi, y)}"/>` : '') +
      `<path class="usual" d="${linePath(cols.x, cols.u, y)}"/><path class="line" d="${linePath(cols.x, cols.mean, y)}"/>` +
      (cx === null ? '' : `<line class="cursor" x1="${cx}" x2="${cx}" y1="-4" y2="${PH}"/>` +
        (Number.isNaN(s.value[ci]) ? '' : `<circle class="dot" cx="${cx}" cy="${y(s.value[ci])}" r="4.5"/>`) +
        `<text class="flag" x="${cx > pw - 120 ? cx - 6 : cx + 6}" y="-6" text-anchor="${cx > pw - 120 ? 'end' : 'start'}">map: ${dateLabel(s.day[ci])}</text>`) +
      `</g>`
    const chart = $('.chart')
    chart.setAttribute('aria-valuemin', '0'); chart.setAttribute('aria-valuemax', String(m.n - 1)); chart.setAttribute('aria-valuenow', String(ci))
    chart.setAttribute('aria-valuetext', `${dateLabel(s.day[ci])}${m.read ? `: ${m.read.mean}` : ''}${here.length ? ` · ${here.join(', ')}` : ''}`)
    this.#drawMarks(m, win, pw, y, marks, cx)
    $('[data-r=window]').textContent = `Window: ${dateLabel(win[0])} to ${dateLabel(win[1])}${m.unit ? ` · ${m.unit}` : ''}`
    const los = cols.lo.filter((v) => !Number.isNaN(v)), his = cols.hi.filter((v) => !Number.isNaN(v))
    $('[data-r=alt]').textContent = cols.x.length
      ? chartAlt({ title: m.label || 'The layer', place: m.place || 'the place', win, lo: Math.min(...los), hi: Math.max(...his), unit: m.unit, cursor: s.day[ci], read: m.read }) : ''
    const carried = this.getAttribute('carried-from')
    $('[data-r=key]').textContent = chartKey(m.step, cols.bHi.some((v, i) => v !== cols.hi[i]), !!m.years) +
      (m.years ? ` (${yearsLabel(m.years)})` : '') + (carried ? ` · computed under the place's earlier id ${carried} and read as it was` : '')

    // the whole record and the window's band
    const whole: Win = [s.day[0], s.day[m.n - 1]]
    $('[data-r=whole]').textContent = `Whole record, ${dateLabel(whole[0])} to ${dateLabel(whole[1])} · drag the band, or an edge to resize it`
    const over = columns(s, null, whole, pw)
    const lo = over.lo.length ? Math.min(...over.lo.filter((v) => !Number.isNaN(v))) : 0, hi = over.hi.length ? Math.max(...over.hi.filter((v) => !Number.isNaN(v))) : 1
    const oy = (v: number) => OH - 2 - ((v - lo) / (hi - lo || 1)) * (OH - 4)
    const oTicks = timeTicks(whole, Math.max(3, Math.floor(pw / 60)))
    const osvg = $('[data-r=osvg]')
    osvg.setAttribute('width', String(width)); osvg.setAttribute('height', String(OH + 16))
    const b0 = xOf(win[0], whole, pw), b1 = xOf(win[1], whole, pw)
    osvg.innerHTML = `<g transform="translate(${ML} 0)">` +
      (over.x.length ? `<path class="span" d="${areaPath(over.x, over.lo, over.hi, oy)}"/><path class="line thin" d="${linePath(over.x, over.mean, oy)}"/>` : '') +
      `<rect class="brush" x="${b0}" y="0" width="${Math.max(3, b1 - b0)}" height="${OH}"/>` +
      oTicks.map((x) => `<text class="tick" x="${xOf(x.day, whole, pw)}" y="${OH + 13}" text-anchor="middle">${x.label}</text>`).join('') + `</g>`
    const ov = $('.over')
    ov.setAttribute('aria-valuemin', String(whole[0])); ov.setAttribute('aria-valuemax', String(whole[1])); ov.setAttribute('aria-valuenow', String(win[0]))
    ov.setAttribute('aria-valuetext', `${dateLabel(win[0])} to ${dateLabel(win[1])}`)

    // the window's presets
    const box = $('[data-r=presets]')
    const choices = presetChoices(m.step, whole[0], whole[1])
    const key = choices.map((p) => p.id).join(',')
    if (box.dataset.key !== key) {
      box.dataset.key = key
      box.innerHTML = `<span class="cap">Window</span>` + choices.map((p) => `<button type="button" data-a="preset" data-id="${p.id}" aria-pressed="false">${p.label}</button>`).join('')
    }
    for (const b of box.querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed', String(b.dataset.id === this.#preset))
  }

  /**
   * the marks over the chart: a button each, after the chart in tab order, at its step and value (a mark outside the
   * window waits at the window's edge). rebuilt only when the marks change, so a focused mark keeps its focus as it moves
   */
  #drawMarks(m: Model, win: Win, pw: number, y: (v: number) => number, marks: Mark[], cx: number | null) {
    const root = this.#root!, s = m.s!
    const box = root.querySelector<HTMLElement>('[data-r=marks]')!
    const key = marks.map((k) => `${k.kind}${s.day[k.i]} ${k.name}`).join('\n')
    if (box.dataset.key !== key) {
      box.dataset.key = key
      box.innerHTML = marks.map((k) => `<button type="button" class="mk" data-a="mark" data-k="${k.kind}" data-d="${s.day[k.i]}">${glyph(k.kind)}<span class="tip" aria-hidden="true"></span></button>`).join('')
      const kinds = (Object.keys(MARK_WORDS) as MarkKind[]).filter((kind) => marks.some((k) => k.kind === kind))
      root.querySelector('[data-r=mkey]')!.innerHTML = kinds.length ? 'Marks: ' + kinds.map((kind) => `<span class="kg">${glyph(kind)} ${MARK_WORDS[kind]}</span>`).join(' · ') : ''
    }
    box.hidden = !marks.length
    // the cursor's flag ("map: 1 Jun 2025", about 130 px wide beside the cursor) keeps the marks under it inside the plot
    const flag = cx === null ? null : cx > pw - 120 ? [cx - 136, cx + 8] : [cx - 8, cx + 136]
    const at = marks.map((k) => {
      const d = s.day[k.i], v = s.value[k.i]
      const side: -1 | 0 | 1 = d < win[0] ? -1 : d > win[1] ? 1 : 0
      const py = Number.isNaN(v) ? 0 : Math.min(Math.max(y(v), 0), PH)
      const x = side < 0 ? 0 : side > 0 ? pw : xOf(d, win, pw)
      return { side, x, y: MT + (side ? Math.min(Math.max(py, 8), PH - 8) : py + MARK_DY[k.kind]), up: k.kind !== 'low', own: k.kind !== 'mark', min: flag && x >= flag[0] && x <= flag[1] ? MT + 2 : 8 }
    })
    const tops = spreadMarks(at)
    marks.forEach((k, j) => {
      const b = box.children[j] as HTMLButtonElement, d = s.day[k.i], { side, x } = at[j], top = tops[j]
      const label = markLabel(k.name, s.value[k.i], d, m.unit, side)
      b.style.left = `${ML + x}px`; b.style.top = `${top}px`
      b.classList.toggle('out', side !== 0)
      b.dataset.h = x < pw / 4 ? 'l' : x > (3 * pw) / 4 ? 'r' : 'c'
      b.dataset.v = top < 44 ? 'd' : 'u'
      b.dataset.n = k.name
      b.setAttribute('aria-label', label)
      b.lastElementChild!.textContent = label
      if (k.i === m.ci) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current')
    })
  }

  #drawFloat(r: ShadowRoot, m: Model, scheme: string, dayText: string) {
    r.querySelector<HTMLElement>('.onmap')!.dataset.scheme = scheme
    const input = r.querySelector<HTMLInputElement>('input')!
    const range = this.#range(m)
    const show = !!m.s && range[1] > range[0]
    input.hidden = !show
    if (show && m.s) {
      input.min = String(range[0]); input.max = String(range[1])
      input.value = String(Math.min(Math.max(m.ci, range[0]), range[1]))
      input.setAttribute('aria-label', m.charted ? 'Map date, along the window of the chart below' : "Map date, along the dataset's latest steps")
      input.setAttribute('aria-valuetext', m.ci >= 0 ? dateLabel(m.s.day[m.ci]) : 'the latest step')
      input.title = m.charted && this.#win ? `${dateLabel(this.#win[0])} to ${dateLabel(this.#win[1])}` : ''
    }
    const to = r.querySelector<HTMLButtonElement>('[data-a=to]')!
    to.textContent = `${Number.isNaN(m.head.day) ? 'latest' : dateLabel(m.head.day)} ↓`
    to.setAttribute('aria-label', `${dayText}: the place's record at this date, in the bar under the map`)
  }
}

/** register the element as `tag` (default `om-timebar`); a second call, or a page without custom elements, does nothing */
export function defineTimebar(tag = 'om-timebar'): void {
  if (typeof customElements === 'undefined' || customElements.get(tag)) return
  customElements.define(tag, tag === 'om-timebar' ? OmTimebar : class extends OmTimebar {})
}
