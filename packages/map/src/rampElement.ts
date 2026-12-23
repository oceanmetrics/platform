// <om-ramp>: the colour scale under a map, one element for the places pages, the Dashboards Map and the Atlas (map 0.5.0,
// 2026-12-22). the bar runs the width it is given, ticks under it carry the values, and
// with `choose` a click on the bar opens a small menu of this package's palettes (cmocean, viridis's family, GEBCO; `rampMenu`):
// those that suit the layer first (`rampSuits`), every one under "All palettes",
// which sends `palettechange` for the host to redraw with. a change of colours fades over 250 ms (none under reduced
// motion). the rules are rampScale.ts; this file is the DOM. a host that draws a histogram puts it in the `above` slot,
// and `marker` draws a value's line through it and the bar.
//
// since map 0.10.0 the menu is a chooser (one control in every app, Ben 2026-12-23): the palettes and Reversed, then, when the
// host gives `scale-modes`, the colour scale's section (rampScaleMenu.ts, loaded with import() the first time it is needed:
// this day, this place over its whole record, the whole dataset, a custom pair; `@oceanmetrics/map/scale`'s words), which
// sends `scalechange` ({ scale: the link value, null for this day }). the host keeps the link and the slot, and hands back
// `scale` (the value drawn), `scale-context` (the ranges it read, a property or JSON) and `scale-note` (why no mode can be
// chosen now). `chooseropen` tells the host the chooser opened (a moment to read the ranges). a tap opens it on pointerup,
// not on a click a phone may hold back; the bar's hit area is 12 px taller than the bar.
//
// properties (and attributes): colors (an array, or a comma or space separated attribute; else the colours of `palette`),
// min, max, units, ticks (by itself, since map 0.10.3: the ends and the middle on a phone, five on a larger screen, fewer when
// their labels would touch; 2, 3 or 5 holds a count), log (the bar's values run on a log scale), palette (the id drawn), default-palette (the layer's own: the menu's first entry sends
// ''), choose, marker, marker-label, label (a title for the words a screen reader hears), quiet (no such words: the host's
// own text says the range), scale, scale-modes, scale-context, scale-note; `format` is a property only. colours come from the host's tokens (`--text-muted`, `--border`,
// `--overlay-bg`, ...) or `--om-ramp-<role>`, else the Ocean Metrics brand values in both themes.

import { parseRamp, rampHex } from './ramps.js'
import type { ScaleSection, ScaleSectionState } from './rampScaleMenu.js'
import type { ScaleContext, ScaleMode } from './scale.js'
import { flipRamp, isReversed, RAMP_NARROW, rampGradient, rampLabel, rampMenu, rampNumber, rampSuits, rampTickCount, rampTicks, rampTicksFit, rampWords, type RampTick } from './rampScale.js'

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
.bar{all:unset;box-sizing:border-box;display:block;position:relative;width:100%;padding:6px 0;margin:-6px 0;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.track{display:block;position:relative;height:var(--om-ramp-height,12px);border-radius:2px;box-shadow:inset 0 0 0 1px var(--_edge);overflow:hidden}
.bar.choose{cursor:pointer}
.bar.choose:hover .track{box-shadow:inset 0 0 0 1px var(--_strong)}
.bar:focus-visible .track{outline:2px solid var(--_focus);outline-offset:2px}
.fill{position:absolute;inset:0;border-radius:inherit}
.fill.b{opacity:0}
.fill.b.go{opacity:1;transition:opacity 250ms ease}
.ticks{position:relative;height:1.3em;padding-top:6px;pointer-events:none;color:var(--_ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.ticks span{position:absolute;top:6px}
.ticks span::before{content:'';position:absolute;top:-6px;width:1px;height:5px;background:var(--_ink)}
.ticks .lo{left:0}.ticks .lo::before{left:0}
.ticks .hi{right:0}.ticks .hi::before{right:0}
.ticks .mid{transform:translateX(-50%)}.ticks .mid::before{left:50%}
.marker{position:absolute;top:0;bottom:0;width:0;border-left:2px solid var(--_strong);filter:drop-shadow(0 0 1px var(--_menu));pointer-events:none}
.marker span{position:absolute;bottom:100%;left:0;transform:translateX(-50%);padding:0 3px;border-radius:3px;background:var(--_menu);color:var(--_strong);font-variant-numeric:tabular-nums;white-space:nowrap}
.marker.start span{transform:none}.marker.end span{transform:translateX(-100%)}
.chart.marked{padding-top:1.4em}.chart.marked .marker{top:1.4em}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.menu{position:fixed;inset:auto;margin:0;box-sizing:border-box;font-family:var(--om-ramp-menu-font,var(--font-sans,inherit));width:min(17rem,calc(100vw - 16px));max-height:min(22rem,60vh);overflow:auto;padding:6px;border:1px solid var(--_rim);border-radius:8px;background:var(--_menu);color:var(--_text);box-shadow:var(--overlay-shadow,0 2px 10px #0821293d);font-size:13px;opacity:0;transform:translateY(-4px);transition:opacity 120ms ease,transform 120ms ease}
.menu.open{opacity:1;transform:none}
.menu.wide{width:min(20rem,calc(100vw - 16px));max-height:min(32rem,75vh)}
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
@media (forced-colors:active){.fill,.sw{forced-color-adjust:none}.track,.sw{box-shadow:none;border:1px solid CanvasText}.marker{border-left-color:CanvasText}}
`

const PROPS = ['colors', 'min', 'max', 'units', 'ticks', 'log', 'format', 'palette', 'defaultPalette', 'palettes', 'noReverse', 'choose', 'marker', 'markerLabel', 'label', 'quiet', 'scale', 'scaleModes', 'scaleContext', 'scaleNote'] as const
const ATTRS: Record<string, (typeof PROPS)[number]> = {
  colors: 'colors', min: 'min', max: 'max', units: 'units', ticks: 'ticks', log: 'log', palette: 'palette', 'default-palette': 'defaultPalette',
  palettes: 'palettes', 'no-reverse': 'noReverse', choose: 'choose', marker: 'marker', 'marker-label': 'markerLabel', label: 'label', quiet: 'quiet',
  scale: 'scale', 'scale-modes': 'scaleModes', 'scale-context': 'scaleContext', 'scale-note': 'scaleNote',
}
const MODES = ['day', 'place', 'dataset', 'custom']

/** the detail of `palettechange`: the palette id chosen, '' for the layer's own */
export interface PaletteChangeDetail { palette: string }

/** the detail of `scalechange` (map 0.10.0): the colour scale's link value chosen (`place`, `dataset`, `20:30`), null for this day */
export interface ScaleChangeDetail { scale: string | null }

// the colour scale's section, its own chunk: loaded the first time an element is given scale modes
let scaleMenu: Promise<typeof import('./rampScaleMenu.js')> | null = null
const loadScaleMenu = () => (scaleMenu ??= import('./rampScaleMenu.js'))

/** the Popover API (the menu in the top layer); without it the menu is a fixed box */
const TOP_LAYER = typeof HTMLElement !== 'undefined' && typeof (HTMLElement.prototype as { showPopover?: unknown }).showPopover === 'function'

const num = (v: unknown): number | null => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)
const colorList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(/[\s,]+/).filter(Boolean) : [])
const flag = (v: unknown): boolean => v === true || v === '' || v === 'true'
/**
 * a boolean property set as a host sets it (map 0.10.2): '' is on, as the attribute's presence is. Svelte, and any host that
 * sets a defined element's property in place of its attribute, passes an attribute's value: `choose=""` became `!!''`, false,
 * so a chooser written as an empty attribute never opened once the element was defined before the host rendered it.
 */
const on = (v: unknown): boolean => v === '' || (v !== 'false' && !!v)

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
  #section: ScaleSection | null = null
  #sectionHost!: HTMLDivElement
  #pal!: HTMLDivElement
  /** a tap opened the chooser on pointerup: the click that follows it is not a second press */
  #tapped = false
  /** the most ticks whose labels fit the bar's width now (null: not measured at this width) */
  #cap: number | null = null
  #width = -1
  #narrow: MediaQueryList | null = null
  #resize: ResizeObserver | null = null
  #restep = () => { this.#cap = null; this.#schedule() }
  #outside = (e: Event) => { if (!e.composedPath().includes(this)) this.close() }
  // a page scroll or resize closes it; a scroll inside the chooser (a long list of palettes), or one a phone's keyboard makes
  // while a custom field is typed in, does not (map 0.10.0)
  #away = (e?: Event) => {
    const t = e?.target as Node | null
    if (t && (t === this || this.#menu.contains(t) || e!.composedPath?.().includes(this.#menu))) return
    if (this.#section?.typing()) return
    this.close()
  }

  constructor() {
    super()
    this.#root = this.attachShadow({ mode: 'open' })
    this.#root.innerHTML = `<style>${STYLE}</style><div class="chart" part="chart"><slot name="above"></slot><button class="bar" part="bar" type="button" tabindex="-1"><span class="track"><span class="fill a"></span><span class="fill b"></span></span></button><div class="marker" hidden><span></span></div></div><div class="ticks" part="ticks" aria-hidden="true"></div><span class="sr"></span><div class="menu" role="dialog" hidden><div class="pal" role="listbox"></div><div class="scs"></div></div>`
    const q = <T extends Element>(s: string) => this.#root.querySelector(s) as T
    this.#chart = q('.chart'); this.#bar = q('.bar'); this.#a = q('.fill.a'); this.#b = q('.fill.b')
    this.#ticks = q('.ticks'); this.#marker = q('.marker'); this.#sr = q('.sr'); this.#menu = q('.menu')
    this.#pal = q('.pal'); this.#sectionHost = q('.scs')
    // a tap opens on pointerup (a phone may hold the click back, or send none after a slow press); the click after it is skipped
    this.#bar.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'mouse' || !this.#opens()) return
      this.#tapped = true
      setTimeout(() => { this.#tapped = false }, 600)
      this.toggle()
    })
    this.#bar.addEventListener('click', () => {
      if (this.#tapped) { this.#tapped = false; return }
      if (this.#opens()) this.toggle()
    })
    this.#bar.addEventListener('keydown', (e) => { if (this.#opens() && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); this.open() } })
    if (TOP_LAYER) this.#menu.popover = 'manual'
    this.#menu.addEventListener('keydown', (e) => this.#menuKey(e))
    this.#menu.addEventListener('click', (e) => this.#menuClick(e))
  }

  connectedCallback() {
    // a property set before the element was defined (a framework that rendered first) is read through its setter
    for (const p of PROPS) {
      if (Object.hasOwn(this, p)) { const v = (this as Record<string, unknown>)[p]; delete (this as Record<string, unknown>)[p]; (this as Record<string, unknown>)[p] = v }
    }
    // the ticks a bar shows by itself follow the screen (a phone shows three) and the bar's width (fewer when labels would touch)
    this.#narrow ??= globalThis.matchMedia?.(RAMP_NARROW) ?? null
    this.#narrow?.addEventListener?.('change', this.#restep)
    if (typeof ResizeObserver !== 'undefined') {
      this.#resize ??= new ResizeObserver(() => {
        const w = Math.round(this.getBoundingClientRect().width)
        if (w !== this.#width) { this.#width = w; this.#restep() }
      })
      this.#resize.observe(this)
    }
    this.#render()
  }

  disconnectedCallback() {
    this.close()
    this.#narrow?.removeEventListener?.('change', this.#restep)
    this.#resize?.disconnect()
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null) {
    const p = ATTRS[name]
    this.#v[p] = p === 'choose' || p === 'quiet' || p === 'noReverse' || p === 'log' ? value !== null : value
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
  /** how many ticks: 'auto' (the default: three on a phone, five on a larger screen, fewer when their labels would touch), or 2, 3 or 5 */
  get ticks(): 'auto' | 2 | 3 | 5 { const n = num(this.#v.ticks); return n === 2 || n === 3 || n === 5 ? n : 'auto' }
  set ticks(v: 'auto' | 2 | 3 | 5 | number | string | null) { this.#v.ticks = v; this.#restep() }
  /** the bar's values run on a log scale: its middle ticks are the geometric steps (map 0.10.3) */
  get log(): boolean { return flag(this.#v.log) }
  set log(v: boolean | string | null) { this.#v.log = on(v); this.#schedule() }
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
  set noReverse(v: boolean | string | null) { this.#v.noReverse = on(v); this.#schedule() }
  get choose(): boolean { return flag(this.#v.choose) }
  set choose(v: boolean | string | null) { this.#v.choose = on(v); this.#schedule() }
  get marker(): number | null { return num(this.#v.marker) }
  set marker(v: number | null) { this.#v.marker = v; this.#schedule() }
  get markerLabel(): string { return String(this.#v.markerLabel ?? '') }
  set markerLabel(v: string | null) { this.#v.markerLabel = v; this.#schedule() }
  get label(): string { return String(this.#v.label ?? '') }
  set label(v: string | null) { this.#v.label = v; this.#schedule() }
  get quiet(): boolean { return flag(this.#v.quiet) }
  set quiet(v: boolean | string | null) { this.#v.quiet = on(v); this.#schedule() }
  /** the colour scale drawn, as its link value (`place`, `dataset`, `20:30`); '' or null: this day (map 0.10.0) */
  get scale(): string | null { const v = this.#v.scale; return v == null || v === '' ? null : String(v) }
  set scale(v: string | null) { this.#v.scale = v; this.#schedule() }
  /** the colour scale's modes the layer offers (`day place dataset custom`, or a tile layer's `dataset custom`); none: no colour scale section */
  get scaleModes(): ScaleMode[] { return colorList(this.#v.scaleModes).filter((m) => MODES.includes(m)) as ScaleMode[] }
  set scaleModes(v: readonly string[] | string | null) { this.#v.scaleModes = v; this.#schedule() }
  /** what the host knows of the ranges (`@oceanmetrics/map/scale` `ScaleContext`: the place's and the dataset's, null while read, or why not) */
  get scaleContext(): ScaleContext {
    let v = this.#v.scaleContext
    if (typeof v === 'string') { try { v = JSON.parse(v) } catch { v = null } }
    return v && typeof v === 'object' ? v as ScaleContext : { place: 'this place', variable: '' }
  }
  set scaleContext(v: ScaleContext | string | null) { this.#v.scaleContext = v; this.#schedule() }
  /** why no colour scale can be chosen now (the difference of two periods keeps its own); '' when one can */
  get scaleNote(): string { return String(this.#v.scaleNote ?? '') }
  set scaleNote(v: string | null) { this.#v.scaleNote = v; this.#schedule() }

  /** the bar opens the chooser: palettes to choose, or a colour scale */
  #opens(): boolean { return this.choose || this.scaleModes.length > 0 }

  /** whether the palette menu is open */
  get isOpen(): boolean { return !this.#menu.hidden }

  // ---- drawing ----
  #schedule() {
    if (this.#queued) return
    this.#queued = true
    queueMicrotask(() => { this.#queued = false; if (this.isConnected) this.#render() })
  }

  /** the ticks: the count asked for, or by itself the screen's (`rampTickCount`), then fewer while their labels would touch */
  #drawTicks(min: number | null, max: number | null, fmt: (v: number) => string) {
    const asked = this.ticks
    let n = asked === 'auto' ? Math.min(rampTickCount(!!this.#narrow?.matches), this.#cap ?? 5) : asked
    for (;;) {
      const ticks: RampTick[] = min != null && max != null ? rampTicks(min, max, this.units, n, fmt, this.log) : []
      const spans = ticks.map((t, i) => {
        const s = document.createElement('span')
        s.className = i === 0 ? 'lo' : i === ticks.length - 1 ? 'hi' : 'mid'
        if (s.className === 'mid') s.style.left = `${t.at * 100}%`
        s.textContent = t.label
        return s
      })
      this.#ticks.replaceChildren(...spans)
      this.#ticks.hidden = !ticks.length
      // measured only when the bar is laid out (a hidden legend has no width: its ticks are measured when it shows)
      if (asked !== 'auto' || n <= 2 || !spans.length || this.#ticks.getBoundingClientRect().width === 0) return
      if (rampTicksFit(spans.map((s) => s.getBoundingClientRect()))) return
      n = n > 3 ? 3 : 2
      this.#cap = n
    }
  }

  #render() {
    const colors = this.colors, min = this.min, max = this.max, fmt = this.format ?? rampNumber
    const css = colors.length ? rampGradient(colors) : 'transparent'
    if (css !== this.#drawn) this.#fade(css)
    this.#drawTicks(min, max, fmt)
    // the words a screen reader hears (the ticks are hidden from it); none with `quiet`
    this.#sr.textContent = !this.quiet && min != null && max != null ? rampWords(min, max, this.units, this.label || null, fmt) : ''
    // the bar is a button only when it opens the chooser
    const name = this.palette ? rampLabel(this.palette) : 'the layer’s own'
    const opens = this.#opens(), scaled = this.scaleModes.length > 0
    this.#bar.classList.toggle('choose', opens)
    this.#bar.tabIndex = opens ? 0 : -1
    if (scaled) void loadScaleMenu()
    if (opens) {
      this.#bar.setAttribute('aria-label', !this.choose ? 'Colour scale. Choose what the colours stretch over' : scaled ? `Palette: ${name}. Choose another palette or the colour scale` : `Palette: ${name}. Choose another`)
      this.#bar.setAttribute('aria-haspopup', 'dialog')
      this.#bar.setAttribute('aria-expanded', String(this.isOpen))
      this.#bar.title = this.choose ? (scaled ? 'Palette and colour scale' : 'Choose another palette') : 'Colour scale'
      this.#bar.removeAttribute('aria-hidden')
      if (this.isOpen) this.#drawSection()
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
    if (!this.#opens() || this.isOpen) return
    this.#reversed = !this.noReverse && isReversed(this.palette || this.defaultPalette)
    // the short list, unless the palette drawn is not on it
    const own = this.defaultPalette || this.palette
    this.#all = !!this.palette && !rampSuits(own).includes(parseRamp(this.palette).base)
    this.#fillMenu()
    this.#menu.classList.toggle('wide', this.scaleModes.length > 0)
    this.#menu.setAttribute('aria-label', this.choose ? (this.scaleModes.length ? 'Palette and colour scale' : 'Palette') : 'Colour scale')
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
    // no scroll for the focus: a page scrolled to the menu would close it as it opens
    sel?.focus({ preventScroll: true })
    this.#drawSection(!sel)
    this.dispatchEvent(new CustomEvent('chooseropen', { bubbles: true, composed: true }))
  }

  /** the colour scale's section, made (its chunk loaded) the first time, then updated; `focus` puts the focus in it */
  #drawSection(focus = false) {
    const modes = this.scaleModes
    this.#sectionHost.hidden = !modes.length
    if (!modes.length) return
    const state = (): ScaleSectionState => ({
      value: this.scale, modes, context: this.scaleContext, note: this.scaleNote,
      drawn: this.min != null && this.max != null ? [this.min, this.max] : null,
    })
    if (this.#section) { this.#section.update(state()); if (focus) this.#section.first()?.focus({ preventScroll: true }); return }
    void loadScaleMenu().then((m) => {
      if (!this.isOpen) return
      this.#section ??= m.scaleSection(this.#sectionHost, state(), (v) => this.#pickScale(v))
      this.#section.update(state())
      this.#place()
      if (focus) this.#section.first()?.focus({ preventScroll: true })
    })
  }

  /** a colour scale chosen: kept as drawn and sent; the chooser closes, the focus back on the bar */
  #pickScale(v: string | null) {
    this.close(true)
    if (v === this.scale) return
    this.scale = v
    this.dispatchEvent(new CustomEvent<ScaleChangeDetail>('scalechange', { detail: { scale: v }, bubbles: true, composed: true }))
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
    const w = this.#menu.getBoundingClientRect().width || Math.min(272, vw - 16)
    const below = vh - r.bottom, above = r.top
    const left = Math.max(8, Math.min(r.right - w, vw - w - 8))
    this.#menu.style.left = `${left}px`
    const down = below >= 200 || below >= above
    if (down) { this.#menu.style.top = `${r.bottom + 6}px`; this.#menu.style.bottom = '' }
    else { this.#menu.style.bottom = `${vh - r.top + 6}px`; this.#menu.style.top = '' }
    // never taller than the room on its side: it fits a phone's screen, scrolling inside
    this.#menu.style.maxHeight = `min(${Math.max(120, Math.floor((down ? below : above) - 14))}px, ${this.#menu.classList.contains('wide') ? 32 : 22}rem)`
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
    if (!this.choose) { this.#pal.hidden = true; this.#pal.innerHTML = ''; return }
    this.#pal.hidden = false
    let html = `<div class="head"><strong>Palette</strong>${this.noReverse ? '' : `<button class="rev" type="button" aria-pressed="${this.#reversed}">Reversed</button>`}</div>`
    if (def) html += opt('', `The layer’s own (${rampLabel(def)})`, rampGradient(rampHex(def)), !cur)
    for (const g of groups) {
      html += `<div class="grp" role="presentation">${g.label}</div>`
      html += g.options.map((o) => opt(o.id, o.label, o.css, o.id === cur)).join('')
    }
    if (more) html += `<button class="more" type="button" aria-pressed="${this.#all}">${this.#all ? 'Fewer palettes' : 'All palettes'}</button>`
    this.#pal.innerHTML = html
    this.#pal.setAttribute('aria-label', 'Palette')
  }

  #options = () => [...this.#pal.querySelectorAll<HTMLElement>('.opt')]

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
    // the palette drawn turns round, the layer's own too (map 0.10.1: with none chosen, Reversed only reversed the list); back to
    // the layer's own palette is '' (the layer's own), so a link keeps no key for it
    const cur = this.palette || this.defaultPalette
    if (cur && isReversed(cur) !== this.#reversed) {
      const next = flipRamp(cur)
      this.#pick(next === this.defaultPalette ? '' : next, false)
    }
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
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(true); return }
    // Tab moves through the chooser (the palettes, the colour scale, its fields); a Tab that leaves it closes it
    if (e.key === 'Tab') { setTimeout(() => { if (this.isOpen && !this.#menu.contains(this.#root.activeElement)) this.close() }); return }
    // the arrows and Enter belong to the palettes: never to the colour scale's buttons and fields
    if (this.#sectionHost.contains(this.#root.activeElement)) return
    const opts = this.#options()
    const i = opts.indexOf(this.#root.activeElement as HTMLElement)
    const go = (j: number) => { e.preventDefault(); opts[Math.max(0, Math.min(opts.length - 1, j))]?.focus() }
    switch (e.key) {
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
