// `@oceanmetrics/nav/suggest`: places suggested as one types in the bar's search field (0.5.0). the bar itself knows no
// places (it stays under 6 kB and has no data source); a host that can search them attaches its own search here, and
// the field then lists the places it finds: a listbox under the field, the arrows to move, Enter or a click to go,
// Escape to close, Enter with nothing chosen still the search (`om-nav-search`). a pick fires `om-nav-pick`
// (cancelable: a single-page app routes itself), else the bar goes to the place's href. one implementation for every
// app (Ben 2026-12-22: the bar's search did not suggest, the apps' own boxes did). the rules are in suggestRules.ts.
import { esc } from './items.js'
import { asks, cleanSuggestions, moveActive, SUGGEST_DELAY, SUGGEST_MAX, SUGGEST_MIN, type NavSuggestion } from './suggestRules.js'
import { OVERLAY_SHADOW } from './tokens.js'

export type { NavSuggestion } from './suggestRules.js'
export { cleanSuggestions, moveActive, SUGGEST_DELAY, SUGGEST_MAX, SUGGEST_MIN } from './suggestRules.js'

/** the host's search: the places for `q` (the signal aborts a question a newer one replaced) */
export type SuggestFn = (q: string, signal: AbortSignal) => Promise<readonly NavSuggestion[]> | readonly NavSuggestion[]

/** the detail of the `om-nav-pick` event */
export interface NavPickDetail { suggestion: NavSuggestion; q: string }

export interface SuggestOptions { delay?: number; min?: number; max?: number }

const ID = 'om-sug'
const CSS = `.sug{position:absolute;z-index:40;top:calc(100% + 4px);left:0;min-width:100%;width:max-content;max-width:min(28rem,90vw);max-height:60vh;overflow:auto;display:block;margin:0;padding:4px;list-style:none;background:var(--_overlay);border:1px solid var(--_edge);border-radius:8px;box-shadow:${OVERLAY_SHADOW}}
.sug[hidden]{display:none}
.sug li{padding:6px 8px;border-radius:6px;cursor:pointer}
.sug li[aria-selected=true],.sug li:hover{background:var(--_tint)}
.sug .l{display:block;color:var(--_strong)}
.sug .d{display:block;font-size:12px}
.narrow .sug{position:static;width:auto;max-width:none;margin-top:4px;box-shadow:none}`

/**
 * the bar `nav` (an `<om-nav>`) suggests places from `suggest` as one types; returns the function that takes it off.
 * the bar draws its field again on an attribute change (`om-nav-render`): the list is put back each time. a bar
 * without a field (`nosearch`) is left alone until it has one
 */
export function attachSuggest(nav: HTMLElement, suggest: SuggestFn, opts: SuggestOptions = {}): () => void {
  const delay = opts.delay ?? SUGGEST_DELAY, min = opts.min ?? SUGGEST_MIN, max = opts.max ?? SUGGEST_MAX
  let items: NavSuggestion[] = [], active = -1, seq = 0, q = ''
  let timer: ReturnType<typeof setTimeout> | undefined, ctrl: AbortController | undefined
  let input: HTMLInputElement | null = null, list: HTMLUListElement | null = null, off: (() => void) | null = null

  const mark = () => {
    list?.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === active)))
    if (active >= 0) { input?.setAttribute('aria-activedescendant', `${ID}-${active}`); list?.children[active]?.scrollIntoView?.({ block: 'nearest' }) }
    else input?.removeAttribute('aria-activedescendant')
  }
  const close = () => {
    clearTimeout(timer); ctrl?.abort(); seq++
    items = []; active = -1
    if (list) { list.hidden = true; list.innerHTML = '' }
    input?.setAttribute('aria-expanded', 'false'); mark()
  }
  const show = (found: NavSuggestion[]) => {
    if (!list || !input) return
    items = found; active = -1
    if (!found.length) return close()
    list.innerHTML = found.map((s, i) =>
      `<li role="option" id="${ID}-${i}" aria-selected="false"><span class="l">${esc(s.label)}</span>${s.detail ? `<span class="d">${esc(s.detail)}</span>` : ''}</li>`).join('')
    list.hidden = false
    input.setAttribute('aria-expanded', 'true')
  }
  const ask = () => {
    ctrl?.abort()
    const c = ctrl = new AbortController(), mine = ++seq, text = q
    Promise.resolve().then(() => suggest(text, c.signal))
      .then((r) => { if (mine === seq) show(cleanSuggestions(r, max)) }, () => { if (mine === seq) close() })
  }
  const pick = (s: NavSuggestion) => {
    const text = q
    close()
    const detail: NavPickDetail = { suggestion: s, q: text }
    if (nav.dispatchEvent(new CustomEvent('om-nav-pick', { detail, bubbles: true, composed: true, cancelable: true }))) location.assign(s.href)
  }

  // the field and the list of the bar as drawn now
  const wire = () => {
    off?.(); off = null
    const form = nav.shadowRoot?.querySelector('form')
    input = form?.querySelector('input') ?? null
    if (!form || !input) { list = null; return }
    const style = document.createElement('style')
    style.textContent = CSS
    const ul = list = document.createElement('ul')
    ul.className = 'sug'; ul.id = ID; ul.hidden = true
    ul.setAttribute('role', 'listbox'); ul.setAttribute('aria-label', 'Places')
    form.append(style, ul)
    const field = input
    field.setAttribute('role', 'combobox'); field.setAttribute('aria-autocomplete', 'list')
    field.setAttribute('aria-controls', ID); field.setAttribute('aria-expanded', 'false')
    const onInput = () => {
      clearTimeout(timer)
      q = field.value.trim()
      if (!asks(q, min)) return close()
      timer = setTimeout(ask, delay)
    }
    const onKey = (e: KeyboardEvent) => {
      const open = !ul.hidden && items.length > 0
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!open) return
        e.preventDefault(); active = moveActive(active, items.length, e.key === 'ArrowDown' ? 1 : -1); mark()
      } else if (e.key === 'Enter' && open && active >= 0) {
        e.preventDefault(); pick(items[active])
      } else if (e.key === 'Escape' && open) {
        e.stopPropagation(); close()
      }
    }
    // a press on the list keeps the focus in the field, so the click that follows is not lost to its blur
    const onDown = (e: Event) => e.preventDefault()
    const onClick = (e: Event) => {
      const li = (e.target as Element).closest('li')
      const i = li ? [...ul.children].indexOf(li) : -1
      if (i >= 0 && items[i]) pick(items[i])
    }
    field.addEventListener('input', onInput)
    field.addEventListener('keydown', onKey)
    field.addEventListener('blur', close)
    ul.addEventListener('pointerdown', onDown)
    ul.addEventListener('mousedown', onDown)
    ul.addEventListener('click', onClick)
    off = () => {
      field.removeEventListener('input', onInput); field.removeEventListener('keydown', onKey); field.removeEventListener('blur', close)
      for (const a of ['role', 'aria-autocomplete', 'aria-controls', 'aria-expanded', 'aria-activedescendant']) field.removeAttribute(a)
      style.remove(); ul.remove()
    }
  }

  const onRender = () => { close(); wire() }
  nav.addEventListener('om-nav-render', onRender)
  wire()
  return () => {
    nav.removeEventListener('om-nav-render', onRender)
    close(); off?.(); off = null; input = list = null
  }
}
