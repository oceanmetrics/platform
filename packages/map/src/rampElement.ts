// <om-ramp>: the colour scale under a map, one element for the places pages, the Dashboards Map and the Atlas (map 0.5.0,
// 2026-12-22). the bar runs the width it is given, ticks under its ends (and its middle with ticks=3) carry the values, and
// with `choose` a click on the bar opens a small menu of this package's palettes (cmocean, viridis's family, GEBCO; `rampMenu`):
// those that suit the layer first (`rampSuits`), every one under "All palettes",
// which sends `palettechange` for the host to redraw with. a change of colours fades over 250 ms (none under reduced
// motion). the rules are rampScale.ts; this file is the DOM. a host that draws a histogram puts it in the `above` slot,
// and `marker` draws a value's line through it and the bar.
//
// properties (and attributes): colors (an array, or a comma or space separated attribute; else the colours of `palette`),
// min, max, units, ticks (2 or 3), palette (the id drawn), default-palette (the layer's own: the menu's first entry sends
// ''), choose, marker, marker-label, label (a title for the words a screen reader hears), quiet (no such words: the host's
// own text says the range); `format` is a property only. colours come from the host's tokens (`--text-muted`, `--border`,
// `--overlay-bg`, ...) or `--om-ramp-<role>`, else the Ocean Metrics brand values in both themes.

import { parseRamp, rampHex } from './ramps.js'
import { flipRamp, isReversed, rampGradient, rampLabel, rampMenu, rampNumber, rampSuits, rampTicks, rampWords, type RampTick } from './rampScale.js'

/** role -> [the host's tokens, in order; light value; dark value] */
const TOKENS: Record<string, [string[], string, string]> = {
  ink:     [['--text-muted', '--text-secondary'],          '#5c7880', '#8aa7ae'],   // the values and their ticks
  text:    [['--text-body', '--text', '--text-primary'],   '#3c5b64', '#b7d0d6'],
  strong:  [['--text', '--text-strong', '--text-primary'], '#123a45', '#e6f4f7'],   // the marker
  edge:    [['--border-strong', '--border', '--border-control'],               '#c2e0e7', '#2c5764'],   // round the bar
  menu:    [['--overlay-bg', '--surface-raised', '--bg-card'], '#ffffff', '#164755'],
  rim:     [['--overlay-border', '--border'],              '#d6ebef', '#234853'],
  tint:    [['--bg-tint', '--surface-hover'],              '#e6f5f8', '#12414d'],
  focus:   [['--focus', '--focus-ring'],                   '#1aa0bd', '#43b9d2'],
}

const tokenCss = Object.entries(TOKENS).map(([role, [hosts, light, dark]]) =>
  `--_${role}:var(--om-ramp-${role},${hosts.reduceRight((inner, t) => `var(${t},${inner})`, `light-dark(${light},${dark})`)});`).join('')

const STYLE = `
:host{display:block;position:relative;${tokenCss}font-size:var(--om-ramp-font-size,12px);line-height:1.3;color:var(--_text)}
:host([hidden]){display:none}
.chart{position:relative}
.bar{all:unset;box-sizing:border-box;display:block;position:relative;width:100%;height:var(--om-ramp-height,12px);border-radius:2px;box-shadow:inset 0 0 0 1px var(--_edge);overflow:hidden}
.bar.choose{cursor:pointer}
.bar.choose:hover{box-shadow:inset 0 0 0 1px var(--_strong)}
.bar:focus-visible{outline:2px solid var(--_focus);outline-offset:2px}
.fill{position:absolute;inset:0;border-radius:inherit}
.fill.b{opacity:0}
.fill.b.go{opacity:1;transition:opacity 250ms ease}
.ticks{position:relative;height:1.3em;padding-top:6px;color:var(--_ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.ticks span{position:absolute;top:6px}
.ticks span::before{content:'';position:absolute;top:-6px;width:1px;height:5px;background:var(--_ink)}
.ticks .lo{left:0}.ticks .lo::before{left:0}
.ticks .hi{right:0}.ticks .hi::before{right:0}
.ticks .mid{left:50%;transform:translateX(-50%)}.ticks .mid::before{left:50%}
.marker{position:absolute;top:0;bottom:0;width:0;border-left:2px solid var(--_strong);filter:drop-shadow(0 0 1px var(--_menu));pointer-events:none}
.marker span{position:absolute;bottom:100%;left:0;transform:translateX(-50%);padding:0 3px;border-radius:3px;background:var(--_menu);color:var(--_strong);font-variant-numeric:tabular-nums;white-space:nowrap}
.marker.start span{transform:none}.marker.end span{transform:translateX(-100%)}
.chart.marked{padding-top:1.4em}.chart.marked .marker{top:1.4em}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.menu{position:fixed;inset:auto;margin:0;box-sizing:border-box;width:min(17rem,calc(100vw - 16px));max-height:min(22rem,60vh);overflow:auto;padding:6px;border:1px solid var(--_rim);border-radius:8px;background:var(--_menu);color:var(--_text);box-shadow:var(--overlay-shadow,0 2px 10px #0821293d);font-size:13px;opacity:0;transform:translateY(-4px);transition:opacity 120ms ease,transform 120ms ease}
.menu.open{opacity:1;transform:none}
.menu[hidden]{display:none}
.head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 4px 6px}
.head strong{font-weight:600}
.rev{all:unset;cursor:pointer;font-size:12px;padding:2px 8px;border-radius:999px;box-shadow:inset 0 0 0 1px var(--_edge)}
.rev[aria-pressed=true]{background:var(--_tint);font-weight:600}
.rev:focus-visible,.more:focus-visible{outline:2px solid var(--_focus);outline-offset:1px}
.more{all:unset;display:block;cursor:pointer;margin:6px 4px 2px;font-size:12px;color:var(--_strong);text-decoration:underline;text-underline-offset:2px}
.grp{margin:6px 4px 2px;color:var(--_ink);font-size:11.5px;text-transform:uppercase;letter-spacing:.04em}
.opt{display:flex;align-items:center;gap:8px;padding:4px;border-radius:5px;cursor:pointer;outline:none}
.opt:hover,.opt:focus-visible{background:var(--_tint)}
.opt:focus-visible{box-shadow:inset 0 0 0 2px var(--_focus)}
.opt[aria-selected=true]{font-weight:600}
.opt[aria-selected=true]::after{content:'\\2713';margin-left:auto;color:var(--_strong)}
.sw{flex:none;width:64px;height:10px;border-radius:2px;box-shadow:inset 0 0 0 1px var(--_edge)}
@media (prefers-reduced-motion:reduce){.fill.b.go,.menu{transition:none}}
.fill,.sw,.marker{-webkit-print-color-adjust:exact;print-color-adjust:exact}
@media (forced-colors:active){.fill,.sw{forced-color-adjust:none}.bar,.sw{box-shadow:none;border:1px solid CanvasText}.marker{border-left-color:CanvasText}}
`

const PROPS = ['colors', 'min', 'max', 'units', 'ticks', 'format', 'palette', 'defaultPalette', 'palettes', 'noReverse', 'choose', 'marker', 'markerLabel', 'label', 'quiet'] as const
const ATTRS: Record<string, (typeof PROPS)[number]> = {
  colors: 'colors', min: 'min', max: 'max', units: 'units', ticks: 'ticks', palette: 'palette', 'default-palette': 'defaultPalette',
  palettes: 'palettes', 'no-reverse': 'noReverse', choose: 'choose', marker: 'marker', 'marker-label': 'markerLabel', label: 'label', quiet: 'quiet',
}

/** the detail of `palettechange`: the palette id chosen, '' for the layer's own */
export interface PaletteChangeDetail { palette: string }

/** the Popover API (the menu in the top layer); without it the menu is a fixed box */
const TOP_LAYER = typeof HTMLElement !== 'undefined' && typeof (HTMLElement.prototype as { showPopover?: unknown }).showPopover === 'function'

const num = (v: unknown): number | null => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)
const colorList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(/[\s,]+/).filter(Boolean) : [])
const flag = (v: unknown): boolean => v === true || v === '' || v === 'true'

/** HTMLElement, or a stand-in where there is no DOM, so the module loads in plain Node (scripts/esm-load.test.ts), as the timebar's */
const Base = (globalThis.HTMLElement ?? class {}) as typeof HTMLElement

export class OmRamp extends Base {
  static observedAttributes = Object.keys(ATTRS)

  #v: Record<string, unknown> = {}
  #root: ShadowRoot
  #bar!: HTMLButtonElement
  #a!: HTMLSpanElement
  #b!: HTMLSpanElement
  #chart!: HTMLDivElement
  #ticks!: HTMLDivElement
  #marker!: HTMLDivElement
  #sr!: HTMLSpanElement
  #menu!: HTMLDivElement
  #drawn = ''
  #queued = false
  #reversed = false
  /** the menu lists every palette, not only those that suit the layer */
  #all = false
  #outside = (e: Event) => { if (!e.composedPath().includes(this)) this.close() }
  #away = () => this.close()

  constructor() {
    super()
    this.#root = this.attachShadow({ mode: 'open' })
    this.#root.innerHTML = `<style>${STYLE}</style><div class="chart" part="chart"><slot name="above"></slot><button class="bar" part="bar" type="button" tabindex="-1"><span class="fill a"></span><span class="fill b"></span></button><div class="marker" hidden><span></span></div></div><div class="ticks" part="ticks" aria-hidden="true"></div><span class="sr"></span><div class="menu" role="listbox" hidden></div>`
    const q = <T extends Element>(s: string) => this.#root.querySelector(s) as T
    this.#chart = q('.chart'); this.#bar = q('.bar'); this.#a = q('.fill.a'); this.#b = q('.fill.b')
    this.#ticks = q('.ticks'); this.#marker = q('.marker'); this.#sr = q('.sr'); this.#menu = q('.menu')
    this.#bar.addEventListener('click', () => { if (this.choose) this.toggle() })
    this.#bar.addEventListener('keydown', (e) => { if (this.choose && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); this.open() } })
    if (TOP_LAYER) this.#menu.popover = 'manual'
    this.#menu.addEventListener('keydown', (e) => this.#menuKey(e))
    this.#menu.addEventListener('click', (e) => this.#menuClick(e))
  }

  connectedCallback() {
    // a property set before the element was defined (a framework that rendered first) is read through its setter
    for (const p of PROPS) {
      if (Object.hasOwn(this, p)) { const v = (this as Record<string, unknown>)[p]; delete (this as Record<string, unknown>)[p]; (this as Record<string, unknown>)[p] = v }
    }
    this.#render()
  }

  disconnectedCallback() { this.close() }

  attributeChangedCallback(name: string, _old: string | null, value: string | null) {
    const p = ATTRS[name]
    this.#v[p] = p === 'choose' || p === 'quiet' || p === 'noReverse' ? value !== null : value
    this.#schedule()
  }

  // ---- properties ----
  get colors(): string[] { const c = colorList(this.#v.colors); return c.length ? c : this.palette ? rampHex(this.palette) : [] }
  set colors(v: string[] | string | null) { this.#v.colors = v; this.#schedule() }
  get min(): number | null { return num(this.#v.min) }
  set min(v: number | null) { this.#v.min = v; this.#schedule() }
  get max(): number | null { return num(this.#v.max) }
  set max(v: number | null) { this.#v.max = v; this.#schedule() }
  get units(): string { return String(this.#v.units ?? '') }
  set units(v: string | null) { this.#v.units = v; this.#schedule() }
  get ticks(): 2 | 3 { return num(this.#v.ticks) === 3 ? 3 : 2 }
  set ticks(v: 2 | 3 | null) { this.#v.ticks = v; this.#schedule() }
  get format(): ((v: number) => string) | null { return typeof this.#v.format === 'function' ? this.#v.format as (v: number) => string : null }
  set format(v: ((v: number) => string) | null) { this.#v.format = v; this.#schedule() }
  get palette(): string { return String(this.#v.palette ?? '') }
  set palette(v: string | null) { this.#v.palette = v; this.#schedule() }
  get defaultPalette(): string { return String(this.#v.defaultPalette ?? '') }
  set defaultPalette(v: string | null) { this.#v.defaultPalette = v; this.#schedule() }
  /** the palettes the menu offers (a server's: Copernicus Marine's tiles); empty: every one of the package's */
  get palettes(): string[] { return colorList(this.#v.palettes) }
  set palettes(v: string[] | string | null) { this.#v.palettes = v; this.#schedule() }
  /** no Reversed switch (a server that cannot draw a palette reversed) */
  get noReverse(): boolean { return flag(this.#v.noReverse) }
  set noReverse(v: boolean) { this.#v.noReverse = !!v; this.#schedule() }
  get choose(): boolean { return flag(this.#v.choose) }
  set choose(v: boolean) { this.#v.choose = !!v; this.#schedule() }
  get marker(): number | null { return num(this.#v.marker) }
  set marker(v: number | null) { this.#v.marker = v; this.#schedule() }
  get markerLabel(): string { return String(this.#v.markerLabel ?? '') }
  set markerLabel(v: string | null) { this.#v.markerLabel = v; this.#schedule() }
  get label(): string { return String(this.#v.label ?? '') }
  set label(v: string | null) { this.#v.label = v; this.#schedule() }
  get quiet(): boolean { return flag(this.#v.quiet) }
  set quiet(v: boolean) { this.#v.quiet = !!v; this.#schedule() }

  /** whether the palette menu is open */
  get isOpen(): boolean { return !this.#menu.hidden }

  // ---- drawing ----
  #schedule() {
    if (this.#queued) return
    this.#queued = true
    queueMicrotask(() => { this.#queued = false; if (this.isConnected) this.#render() })
  }

  #render() {
    const colors = this.colors, min = this.min, max = this.max, fmt = this.format ?? rampNumber
    const css = colors.length ? rampGradient(colors) : 'transparent'
    if (css !== this.#drawn) this.#fade(css)
    const ticks: RampTick[] = min != null && max != null ? rampTicks(min, max, this.units, this.ticks, fmt) : []
    this.#ticks.replaceChildren(...ticks.map((t, i) => {
      const s = document.createElement('span')
      s.className = i === 0 ? 'lo' : i === ticks.length - 1 ? 'hi' : 'mid'
      s.textContent = t.label
      return s
    }))
    this.#ticks.hidden = !ticks.length
    // the words a screen reader hears (the ticks are hidden from it); none with `quiet`
    this.#sr.textContent = !this.quiet && min != null && max != null ? rampWords(min, max, this.units, this.label || null, fmt) : ''
    // the bar is a button only when it opens the menu
    const name = this.palette ? rampLabel(this.palette) : 'the layer’s own'
    this.#bar.classList.toggle('choose', this.choose)
    this.#bar.tabIndex = this.choose ? 0 : -1
    if (this.choose) {
      this.#bar.setAttribute('aria-label', `Palette: ${name}. Choose another`)
      this.#bar.setAttribute('aria-haspopup', 'listbox')
      this.#bar.setAttribute('aria-expanded', String(this.isOpen))
      this.#bar.title = 'Choose another palette'
      this.#bar.removeAttribute('aria-hidden')
    } else {
      for (const a of ['aria-label', 'aria-haspopup', 'aria-expanded', 'title']) this.#bar.removeAttribute(a)
      this.#bar.setAttribute('aria-hidden', 'true')
      if (this.isOpen) this.close()
    }
    // a value's line through the slot above and the bar
    const m = this.marker
    const f = m != null && min != null && max != null && max > min ? Math.min(1, Math.max(0, (m - min) / (max - min))) : null
    this.#marker.hidden = f == null
    this.#chart.classList.toggle('marked', f != null)
    if (f != null) {
      this.#marker.style.left = `${f * 100}%`
      this.#marker.classList.toggle('start', f < 0.12)
      this.#marker.classList.toggle('end', f > 0.88)
      ;(this.#marker.firstElementChild as HTMLElement).textContent = this.markerLabel || fmt(m!)
    }
  }

  /** the new colours over the old, faded in (at once the first time, and under reduced motion by the stylesheet) */
  #fade(css: string) {
    const first = !this.#drawn
    this.#drawn = css
    if (first) { this.#a.style.background = css; return }
    this.#b.classList.remove('go')
    this.#b.style.background = css
    void this.#b.offsetWidth
    this.#b.classList.add('go')
    const done = () => { this.#a.style.background = css; this.#b.classList.remove('go') }
    this.#b.addEventListener('transitionend', done, { once: true })
    setTimeout(done, 300)
  }

  // ---- the palette menu ----
  open() {
    if (!this.choose || this.isOpen) return
    this.#reversed = !this.noReverse && isReversed(this.palette || this.defaultPalette)
    // the short list, unless the palette drawn is not on it
    const own = this.defaultPalette || this.palette
    this.#all = !!this.palette && !rampSuits(own).includes(parseRamp(this.palette).base)
    this.#fillMenu()
    this.#menu.hidden = false
    // in the top layer where the browser has it, so no ancestor's overflow or transform clips or moves the menu
    if (TOP_LAYER) this.#menu.showPopover()
    this.#place()
    this.#bar.setAttribute('aria-expanded', 'true')
    requestAnimationFrame(() => this.#menu.classList.add('open'))
    document.addEventListener('pointerdown', this.#outside, true)
    window.addEventListener('resize', this.#away)
    window.addEventListener('scroll', this.#away, true)
    const sel = this.#menu.querySelector<HTMLElement>('[aria-selected=true]') ?? this.#menu.querySelector<HTMLElement>('.opt')
    sel?.focus()
  }

  close(focusBar = false) {
    if (this.#menu.hidden) return
    if (TOP_LAYER && this.#menu.matches(':popover-open')) this.#menu.hidePopover()
    this.#menu.hidden = true
    this.#menu.classList.remove('open')
    this.#bar.setAttribute('aria-expanded', 'false')
    document.removeEventListener('pointerdown', this.#outside, true)
    window.removeEventListener('resize', this.#away)
    window.removeEventListener('scroll', this.#away, true)
    if (focusBar) this.#bar.focus()
  }

  toggle() { if (this.isOpen) this.close(true); else this.open() }

  /** below the bar, or above it when the page has more room there; kept inside the window */
  #place() {
    const r = this.#bar.getBoundingClientRect()
    const vw = window.innerWidth || 1024, vh = window.innerHeight || 768
    const w = Math.min(272, vw - 16)
    const below = vh - r.bottom, above = r.top
    const left = Math.max(8, Math.min(r.right - w, vw - w - 8))
    this.#menu.style.left = `${left}px`
    if (below >= 200 || below >= above) { this.#menu.style.top = `${r.bottom + 6}px`; this.#menu.style.bottom = '' }
    else { this.#menu.style.bottom = `${vh - r.top + 6}px`; this.#menu.style.top = '' }
  }

  #fillMenu() {
    const cur = this.palette, def = this.defaultPalette
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
    const opt = (id: string, label: string, css: string, selected: boolean) =>
      `<div class="opt" role="option" tabindex="-1" data-id="${esc(id)}" aria-selected="${selected}"><span class="sw" style="background:${esc(css)}"></span><span>${esc(label)}</span></div>`
    const only = this.palettes.length ? this.palettes : null
    const suits = def || cur || null
    const groups = rampMenu(cur || def, this.#reversed, only, this.#all ? null : suits)
    const more = suits ? rampMenu(cur || def, this.#reversed, only).reduce((n, g) => n + g.options.length, 0) > rampMenu(cur || def, this.#reversed, only, suits).reduce((n, g) => n + g.options.length, 0) : false
    let html = `<div class="head"><strong>Palette</strong>${this.noReverse ? '' : `<button class="rev" type="button" aria-pressed="${this.#reversed}">Reversed</button>`}</div>`
    if (def) html += opt('', `The layer’s own (${rampLabel(def)})`, rampGradient(rampHex(def)), !cur)
    for (const g of groups) {
      html += `<div class="grp" role="presentation">${g.label}</div>`
      html += g.options.map((o) => opt(o.id, o.label, o.css, o.id === cur)).join('')
    }
    if (more) html += `<button class="more" type="button" aria-pressed="${this.#all}">${this.#all ? 'Fewer palettes' : 'All palettes'}</button>`
    this.#menu.innerHTML = html
    this.#menu.setAttribute('aria-label', 'Palette')
  }

  #options = () => [...this.#menu.querySelectorAll<HTMLElement>('.opt')]

  /** a palette chosen: drawn (by the host, which redraws the layer and sends its colours back) and sent */
  #pick(id: string, close = true) {
    if (close) this.close(true)
    if (id === this.palette) return
    this.palette = id
    this.dispatchEvent(new CustomEvent<PaletteChangeDetail>('palettechange', { detail: { palette: id }, bubbles: true, composed: true }))
  }

  /** the Reversed switch: the menu lists the palettes the other way round, and the palette drawn turns with it */
  #flip() {
    this.#reversed = !this.#reversed
    const cur = this.palette
    if (cur && isReversed(cur) !== this.#reversed) this.#pick(flipRamp(cur), false)
    this.#fillMenu()
    this.#menu.querySelector<HTMLElement>('.rev')?.focus()
  }

  /** "All palettes" / "Fewer palettes": the menu lists every palette, or those that suit the layer */
  #widen() {
    this.#all = !this.#all
    this.#fillMenu()
    this.#menu.querySelector<HTMLElement>('.more')?.focus()
  }

  #menuClick(e: MouseEvent) {
    const t = e.target as HTMLElement
    if (t.closest('.rev')) { this.#flip(); return }
    if (t.closest('.more')) { this.#widen(); return }
    const o = t.closest<HTMLElement>('.opt')
    if (o) this.#pick(o.dataset.id ?? '')
  }

  #menuKey(e: KeyboardEvent) {
    const opts = this.#options()
    const i = opts.indexOf(this.#root.activeElement as HTMLElement)
    const go = (j: number) => { e.preventDefault(); opts[Math.max(0, Math.min(opts.length - 1, j))]?.focus() }
    switch (e.key) {
      case 'Escape': e.preventDefault(); this.close(true); break
      case 'Tab': this.close(); break
      case 'ArrowDown': go(i < 0 ? 0 : i + 1); break
      case 'ArrowUp': go(i < 0 ? opts.length - 1 : i - 1); break
      case 'Home': go(0); break
      case 'End': go(opts.length - 1); break
      case 'Enter': case ' ':
        if ((this.#root.activeElement as HTMLElement)?.classList.contains('rev')) { e.preventDefault(); this.#flip() }
        else if ((this.#root.activeElement as HTMLElement)?.classList.contains('more')) { e.preventDefault(); this.#widen() }
        else if (i >= 0) { e.preventDefault(); this.#pick(opts[i].dataset.id ?? '') }
        break
    }
  }
}

/** registers <om-ramp> once (a second call, or a page that already has it, does nothing) */
export function defineRamp(name = 'om-ramp'): void {
  if (typeof customElements !== 'undefined' && !customElements.get(name)) customElements.define(name, class extends OmRamp {})
}

declare global {
  interface HTMLElementTagNameMap { 'om-ramp': OmRamp }
}
