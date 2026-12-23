// the colour scale's section of <om-ramp>'s chooser (map 0.10.0): what a grid's colours stretch over, under the palettes in
// the same chooser, the same in every app (Ben, 2026-12-23: "We need consistency across apps"). the four choices of
// `@oceanmetrics/map/scale` (this day or month, this place over its whole record, the whole dataset, a custom pair), each with
// its numbers and where they come from, one that cannot be had disabled with the reason; Custom opens two fields filled with
// the range drawn, checked before they apply. a choice is sent to the element (`change`), which sends `scalechange`; the host
// keeps the link and the slot. loaded by the element with import() the first time a chooser with a colour scale opens (or is
// about to), so `@oceanmetrics/map/ramp/define` stays the size it was. its nodes are made once and updated in place, so the
// focus is never lost to a redraw. no rule is written here: they are scale.ts's.
import {
  checkCustom, customPrefill, formatScale, parseScale, rangeText, SCALE_TITLE, scaleOptions,
  type ScaleContext, type ScaleMode,
} from './scale.js'

/** what the section shows: the link value, the modes offered, what the host knows, why none can be chosen now, the range drawn */
export interface ScaleSectionState {
  /** the link value (`scale=`): null or `day` this day's own range */
  value: string | null
  /** the modes the layer offers, in the picker's order (`SCALE_MODES`, or a tile layer's `TILE_SCALE_MODES`) */
  modes: readonly ScaleMode[]
  /** the place's and the dataset's ranges as the host read them (null: still reading), the slice's own, the words' names */
  context: ScaleContext
  /** why no mode can be chosen now (the difference of two periods keeps its own scale); '' when they can */
  note: string
  /** the range drawn now (the bar's ends): the custom fields' first values */
  drawn: [number, number] | null
}

export interface ScaleSection {
  update(s: ScaleSectionState): void
  /** the element to focus first: the choice drawn, else the first that can be chosen */
  first(): HTMLElement | null
  /** a custom field has the focus (a phone's keyboard may scroll or resize the page meanwhile) */
  typing(): boolean
}

const STYLE = `
.sc{border-top:1px solid var(--_rim);margin-top:6px;padding:6px 0 2px}
.sc h3{margin:2px 4px 4px;font:inherit;font-weight:600}
.sc .note{margin:2px 4px 6px;font-size:12px;color:var(--_ink)}
.sc .m{all:unset;box-sizing:border-box;display:grid;grid-template-columns:1fr auto;gap:0 10px;width:100%;padding:5px 6px;border-radius:5px;cursor:pointer}
.sc .m:hover:not(:disabled),.sc .m[aria-pressed=true]{background:var(--_tint)}
.sc .m:focus-visible{box-shadow:inset 0 0 0 2px var(--_focus)}
.sc .m[aria-pressed=true] .n{font-weight:600}
.sc .m[aria-pressed=true] .n::before{content:'\\2713  '}
.sc .m:disabled{cursor:not-allowed;opacity:.62}
.sc .v{font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--_strong)}
.sc .w{grid-column:1/-1;font-size:11.5px;color:var(--_ink);overflow-wrap:anywhere}
.sc form{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding:4px 6px 2px}
.sc form[hidden],.sc .p[hidden],.sc .note[hidden]{display:none}
.sc label{display:flex;align-items:center;gap:4px;color:var(--_ink)}
.sc input{box-sizing:border-box;width:5.5rem;padding:4px 6px;border:1px solid var(--_edge);border-radius:5px;background:var(--_menu);color:var(--_text);font:inherit;font-size:16px;font-variant-numeric:tabular-nums}
.sc input:focus-visible{outline:2px solid var(--_focus);outline-offset:1px}
.sc input[aria-invalid=true]{border-color:var(--_strong);box-shadow:0 0 0 1px var(--_strong)}
.sc .ap{all:unset;cursor:pointer;padding:4px 12px;border-radius:999px;box-shadow:inset 0 0 0 1px var(--_strong);font-weight:600;color:var(--_strong)}
.sc .ap:focus-visible{outline:2px solid var(--_focus);outline-offset:1px}
.sc .p{flex-basis:100%;margin:0;font-size:12px;color:var(--_strong)}
@media (pointer:fine){.sc input{font-size:inherit}}
`

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

/** the section in `host` (the chooser's own part), sending each choice to `change` (a link value; null is this day) */
export function scaleSection(host: HTMLElement, first: ScaleSectionState, change: (value: string | null) => void): ScaleSection {
  let s = first
  let editing = false
  let problem: { field: 'min' | 'max'; message: string } | null = null
  const style = el('style', '')
  style.textContent = STYLE
  const box = el('div', 'sc')
  box.setAttribute('role', 'group')
  const h = el('h3', '', SCALE_TITLE)
  h.id = 'om-ramp-scale-h'
  box.setAttribute('aria-labelledby', h.id)
  const note = el('p', 'note')
  box.append(h, note)
  const rows = new Map<ScaleMode, { b: HTMLButtonElement; n: HTMLSpanElement; v: HTMLSpanElement; w: HTMLSpanElement }>()
  for (const mode of ['day', 'place', 'dataset', 'custom'] as const) {
    const b = el('button', 'm')
    b.type = 'button'
    b.dataset.mode = mode
    const n = el('span', 'n'), v = el('span', 'v'), w = el('span', 'w')
    b.append(n, v, w)
    b.addEventListener('click', () => pick(mode))
    rows.set(mode, { b, n, v, w })
    box.append(b)
  }
  const form = el('form', '')
  form.noValidate = true
  form.setAttribute('aria-label', 'A custom range')
  const field = (label: string) => {
    const l = el('label', '', `${label} `)
    const i = el('input', '')
    i.inputMode = 'decimal'
    i.autocomplete = 'off'
    i.spellcheck = false
    i.name = label.toLowerCase()
    l.append(i)
    return { l, i }
  }
  const lo = field('Min'), hi = field('Max')
  const unit = el('span', 'u')
  const apply = el('button', 'ap', 'Apply')
  apply.type = 'submit'
  const said = el('p', 'p')
  said.setAttribute('role', 'alert')
  form.append(lo.l, hi.l, unit, apply, said)
  box.append(form)
  host.replaceChildren(style, box)

  const choice = () => parseScale(s.value)
  function fill() {
    ;[lo.i.value, hi.i.value] = customPrefill(choice().custom ?? s.drawn)
    problem = null
  }
  function pick(mode: ScaleMode) {
    if (mode === 'custom') {
      editing = true
      fill()
      draw()
      lo.i.focus({ preventScroll: true })
      // the fields in view inside the chooser (it scrolls), never by scrolling the page
      const menu = host.parentElement, f = form.getBoundingClientRect(), m = menu?.getBoundingClientRect()
      if (menu && m && f.bottom > m.bottom) menu.scrollTop += f.bottom - m.bottom + 8
      return
    }
    editing = false
    change(formatScale({ mode, custom: null }))
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const c = checkCustom(lo.i.value, hi.i.value)
    if (!c.ok) {
      problem = { field: c.field, message: c.message }
      draw()
      ;(c.field === 'min' ? lo.i : hi.i).focus({ preventScroll: true })
      return
    }
    problem = null
    editing = false
    change(formatScale({ mode: 'custom', custom: c.range }))
  })

  function draw() {
    const ch = choice()
    const opts = scaleOptions({ ...s.context, custom: ch.custom }, s.modes)
    for (const [mode, r] of rows) {
      const o = opts.find((x) => x.mode === mode)
      r.b.hidden = !o
      if (!o) continue
      r.n.textContent = o.label
      r.v.textContent = o.range ? rangeText(o.range, s.context.units ?? null) : ''
      r.w.textContent = s.note ? '' : o.detail
      r.b.disabled = !!s.note || !!o.disabled
      r.b.setAttribute('aria-pressed', String(ch.mode === mode))
    }
    note.hidden = !s.note
    note.textContent = s.note ? `${s.note}.` : ''
    form.hidden = !editing || !!s.note
    unit.textContent = s.context.units ?? ''
    said.hidden = !problem
    said.textContent = problem?.message ?? ''
    lo.i.setAttribute('aria-invalid', String(problem?.field === 'min'))
    hi.i.setAttribute('aria-invalid', String(problem?.field === 'max'))
  }
  // a custom pair already drawn opens with its fields
  editing = choice().mode === 'custom' && !first.note
  if (editing) fill()
  draw()
  return {
    update(next) { s = next; if (s.note) editing = false; draw() },
    first: () => {
      const bs = [...rows.values()].map((r) => r.b).filter((b) => !b.hidden && !b.disabled)
      return bs.find((b) => b.getAttribute('aria-pressed') === 'true') ?? bs[0] ?? null
    },
    typing: () => { const a = (host.getRootNode() as ShadowRoot | Document).activeElement; return a === lo.i || a === hi.i },
  }
}
