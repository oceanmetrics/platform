import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { jsonpFetch, jsonpUrl } from './jsonp.js'

// jsonpFetch against a stub document: a <script> whose src, once appended, calls the callback its url names with the
// answer the test gives for that url (or fails to load), on a later turn, as a browser does
type Answer = { data: unknown } | 'fail' | 'hang'
let answers: (url: string) => Answer
let appended: string[]
let inHead: number
const g = globalThis as unknown as { document?: unknown; window?: unknown }

beforeEach(() => {
  appended = []
  inHead = 0
  const win: Record<string, unknown> = {}
  g.window = win
  g.document = {
    createElement: () => {
      const s = { src: '', onerror: null as null | (() => void), remove: () => { inHead-- } }
      return s
    },
    head: {
      appendChild: (s: { src: string; onerror: null | (() => void) }) => {
        appended.push(s.src)
        inHead++
        const a = answers(s.src)
        const cb = new URL(s.src).searchParams.get('.jsonp')!
        setTimeout(() => {
          if (a === 'hang') return
          if (a === 'fail') return s.onerror?.()
          ;(win[cb] as (d: unknown) => void)(a.data)
        }, 0)
      },
    },
  }
})
afterEach(() => { delete g.document; delete g.window })

describe('jsonpUrl', () => {
  it('adds the callback as the last parameter, in place of one it had', () => {
    expect(jsonpUrl('https://e.org/erddap/info/x/index.json', 'cb1')).toBe('https://e.org/erddap/info/x/index.json?.jsonp=cb1')
    expect(jsonpUrl('https://e.org/erddap/griddap/x.json?latitude%5B0%5D', 'cb2')).toBe('https://e.org/erddap/griddap/x.json?latitude%5B0%5D&.jsonp=cb2')
    expect(jsonpUrl('https://e.org/erddap/griddap/x.json?sst%5B(last)%5D&.jsonp=erddapCb', 'cb3')).toBe('https://e.org/erddap/griddap/x.json?sst%5B(last)%5D&.jsonp=cb3')
  })
})

describe('jsonpFetch', () => {
  it('resolves a 200 Response with the JSON the server passed, and cleans up its script and callback', async () => {
    answers = () => ({ data: { table: { columnNames: ['latitude'], rows: [[24.5]] } } })
    const r = await jsonpFetch('https://e.org/erddap/griddap/x.json?latitude%5B0%5D')
    expect([r.status, r.ok, await r.json()]).toEqual([200, true, { table: { columnNames: ['latitude'], rows: [[24.5]] } }])
    expect(inHead).toBe(0)
    const cb = new URL(appended[0]).searchParams.get('.jsonp')!
    expect(cb in (g.window as object)).toBe(false)
  })
  it('requests in flight together each have their own callback', async () => {
    answers = (u) => ({ data: u.includes('latitude') ? 'lat' : 'lon' })
    const [a, b] = await Promise.all([jsonpFetch('https://e.org/x.json?latitude'), jsonpFetch('https://e.org/x.json?longitude')])
    expect([await a.json(), await b.json()]).toEqual(['lat', 'lon'])
    expect(new Set(appended.map((u) => new URL(u).searchParams.get('.jsonp'))).size).toBe(2)
  })
  it('a script that fails to load rejects with a TypeError naming the host, as a fetch with no answer does', async () => {
    answers = () => 'fail'
    await expect(jsonpFetch('https://e.org/erddap/info/nope/index.json')).rejects.toThrow(new TypeError('no JSONP answer from e.org'))
  })
  it('an abort stops the wait; a late answer then lands on a no-op', async () => {
    answers = () => 'hang'
    const ctrl = new AbortController()
    const p = jsonpFetch('https://e.org/x.json', { signal: ctrl.signal })
    ctrl.abort(new DOMException('stop', 'AbortError'))
    await expect(p).rejects.toMatchObject({ name: 'AbortError' })
    const cb = new URL(appended[0]).searchParams.get('.jsonp')!
    expect(() => (g.window as Record<string, (d: unknown) => void>)[cb]('late')).not.toThrow()
    await expect(jsonpFetch('https://e.org/x.json', { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' })
  })
})
