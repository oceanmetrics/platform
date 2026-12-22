// a page opened before a deploy keeps that build's entry, and its first visit to a lazy part asks for a chunk the deploy
// removed (GitHub Pages replaces every file and lets browsers keep the html up to 10 minutes): seen 2026-12-22, the
// Dashboards' Map stuck on "Loading the map..." with a 404 for the old MapView chunk. reload once, so the page takes the
// new build, and never twice within `STALE_WINDOW`, so a chunk that is really missing does not loop.

/** the sessionStorage key holding the time of the last reload made here */
export const STALE_KEY = 'om-stale-reload'
/** no second reload within this many ms of the last */
export const STALE_WINDOW = 60_000

// the browsers' words for a module chunk that could not be fetched: Chrome, Safari, Firefox, and Vite's CSS preload
const STALE_TEXT = /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i

/** true when `err` says a module chunk could not be fetched */
export function isStaleChunk(err: unknown): boolean {
  const m = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  return STALE_TEXT.test(m)
}

/** true unless a reload was made less than `win` ms before `now` (`last` is the stored time, or null) */
export function shouldReload(last: string | null, now: number, win = STALE_WINDOW): boolean {
  if (last === null || last === '') return true
  const t = Number(last)
  return !Number.isFinite(t) || now - t >= win || now < t
}

/** the slice of `window` it uses */
export interface FreshHost {
  addEventListener(type: string, fn: (e: Event) => void): void
  removeEventListener(type: string, fn: (e: Event) => void): void
  location: { reload(): void }
  sessionStorage?: Pick<Storage, 'getItem' | 'setItem'>
}

/**
 * reload the page once when a lazy chunk of an older build cannot be fetched: on Vite's `vite:preloadError` (its
 * `payload` is the error; any such error counts) and on an unhandled rejection whose error says a module could not be
 * fetched. call it once, first thing in the app's entry; it returns a function that removes the listeners.
 */
export function reloadOnStaleChunks(w: FreshHost = window, now: () => number = Date.now): () => void {
  const reload = (e: Event) => {
    let last: string | null = null
    try { last = w.sessionStorage?.getItem(STALE_KEY) ?? null } catch { /* storage refused: reload anyway */ }
    const t = now()
    if (!shouldReload(last, t)) return
    try { w.sessionStorage?.setItem(STALE_KEY, String(t)) } catch { /* storage refused */ }
    e.preventDefault()
    w.location.reload()
  }
  const onPreload = (e: Event) => reload(e)
  const onRejection = (e: Event) => { if (isStaleChunk((e as PromiseRejectionEvent).reason)) reload(e) }
  w.addEventListener('vite:preloadError', onPreload)
  w.addEventListener('unhandledrejection', onRejection)
  return () => {
    w.removeEventListener('vite:preloadError', onPreload)
    w.removeEventListener('unhandledrejection', onRejection)
  }
}
