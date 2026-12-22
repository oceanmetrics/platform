import { describe, expect, it } from 'vitest'
import { STALE_KEY, STALE_WINDOW, isStaleChunk, reloadOnStaleChunks, shouldReload } from '../src/fresh'

// a fake window: listeners by type, a reload counter, a storage map
function host(stored: Record<string, string> = {}) {
  const on = new Map<string, Set<(e: Event) => void>>()
  const h = {
    reloads: 0,
    stored,
    addEventListener: (t: string, f: (e: Event) => void) => { (on.get(t) ?? on.set(t, new Set()).get(t)!).add(f) },
    removeEventListener: (t: string, f: (e: Event) => void) => { on.get(t)?.delete(f) },
    location: { reload: () => { h.reloads++ } },
    sessionStorage: { getItem: (k: string) => stored[k] ?? null, setItem: (k: string, v: string) => { stored[k] = v } },
    fire(type: string, extra: Record<string, unknown>) {
      const e = Object.assign(new Event(type, { cancelable: true }), extra)
      for (const f of on.get(type) ?? []) f(e)
      return e
    },
    count: (t: string) => on.get(t)?.size ?? 0,
  }
  return h
}

describe('isStaleChunk: a module chunk that could not be fetched', () => {
  it('knows the words of Chrome, Safari, Firefox and Vite\'s CSS preload', () => {
    expect(isStaleChunk(new TypeError('Failed to fetch dynamically imported module: https://oceanmetrics.io/dashboards/assets/MapView-Cp4igPvv.js'))).toBe(true)
    expect(isStaleChunk(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isStaleChunk(new TypeError('error loading dynamically imported module: https://x/a.js'))).toBe(true)
    expect(isStaleChunk(new Error('Unable to preload CSS for /assets/a.css'))).toBe(true)
  })
  it('anything else is not', () => {
    expect(isStaleChunk(new TypeError('Failed to fetch'))).toBe(false)
    expect(isStaleChunk(new Error('x is undefined'))).toBe(false)
    expect(isStaleChunk(undefined)).toBe(false)
    expect(isStaleChunk({ message: 'Failed to fetch dynamically imported module' })).toBe(false)
  })
})

describe('shouldReload: once, never twice within the window', () => {
  it('reloads with no reload stored, or one older than the window', () => {
    expect(shouldReload(null, 1_000_000)).toBe(true)
    expect(shouldReload('', 1_000_000)).toBe(true)
    expect(shouldReload(String(1_000_000 - STALE_WINDOW), 1_000_000)).toBe(true)
    expect(shouldReload('junk', 1_000_000)).toBe(true)
  })
  it('does not reload within the window of the last one', () => {
    expect(shouldReload(String(1_000_000 - STALE_WINDOW + 1), 1_000_000)).toBe(false)
    expect(shouldReload('1000000', 1_000_000)).toBe(false)
  })
  it('a stored time in the future (a clock set back) does not block it', () => {
    expect(shouldReload('2000000', 1_000_000)).toBe(true)
  })
})

describe('reloadOnStaleChunks', () => {
  it('regression (2026-12-22): an old build\'s chunk 404 reloads the page once and stores the time', () => {
    const h = host()
    reloadOnStaleChunks(h, () => 5_000_000)
    const e = h.fire('unhandledrejection', { reason: new TypeError('Failed to fetch dynamically imported module: https://oceanmetrics.io/dashboards/assets/MapView-Cp4igPvv.js') })
    expect(h.reloads).toBe(1)
    expect(e.defaultPrevented).toBe(true)
    expect(h.stored[STALE_KEY]).toBe('5000000')
  })
  it('Vite\'s vite:preloadError reloads whatever its payload says, and is prevented so Vite does not throw', () => {
    const h = host()
    reloadOnStaleChunks(h, () => 5_000_000)
    const e = h.fire('vite:preloadError', { payload: new Error('anything') })
    expect(h.reloads).toBe(1)
    expect(e.defaultPrevented).toBe(true)
  })
  it('a second failure within the window does not reload again, so a missing chunk cannot loop', () => {
    const h = host({ [STALE_KEY]: '4990000' })
    reloadOnStaleChunks(h, () => 5_000_000)
    const e = h.fire('vite:preloadError', { payload: new Error('x') })
    expect(h.reloads).toBe(0)
    expect(e.defaultPrevented).toBe(false)
  })
  it('other rejections are left alone', () => {
    const h = host()
    reloadOnStaleChunks(h, () => 5_000_000)
    h.fire('unhandledrejection', { reason: new TypeError('Failed to fetch') })
    expect(h.reloads).toBe(0)
  })
  it('storage that throws still reloads', () => {
    const h = host()
    h.sessionStorage = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
    reloadOnStaleChunks(h, () => 5_000_000)
    h.fire('vite:preloadError', { payload: new Error('x') })
    expect(h.reloads).toBe(1)
  })
  it('the returned function removes both listeners', () => {
    const h = host()
    const off = reloadOnStaleChunks(h)
    expect([h.count('vite:preloadError'), h.count('unhandledrejection')]).toEqual([1, 1])
    off()
    expect([h.count('vite:preloadError'), h.count('unhandledrejection')]).toEqual([0, 0])
  })
})
