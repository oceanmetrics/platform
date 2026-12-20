// the slice cache: the shared slices (the cases moved with it from the indicators viewer) and the prefetch, on a source
// that answers when told to. no network, no engine.
import { describe, expect, it } from 'vitest'
import type { SliceCell } from './preview.js'
import { sliceCache } from './sliceCache.js'
import { toTimeAxis } from './timeAxis.js'

const rows = (v: number): SliceCell[] => [{ lat: 0, lon: 0, value: v, weight: 1 }]
/** a source that answers when told to, and records what it was asked and what was aborted */
function slowSource() {
  const asked: (string | null)[] = []
  const aborted: (string | null)[] = []
  const pending = new Map<string, { ok: (r: SliceCell[]) => void; no: (e: unknown) => void }>()
  return {
    asked, aborted,
    answer(t: string | null, v: number) { const p = pending.get(t ?? 'latest'); pending.delete(t ?? 'latest'); p?.ok(rows(v)) },
    fail(t: string | null) { const p = pending.get(t ?? 'latest'); pending.delete(t ?? 'latest'); p?.no(new Error(`no data at ${t}`)) },
    waiting: () => [...pending.keys()],
    source: {
      slice(t: string | null, signal?: AbortSignal) {
        asked.push(t)
        return new Promise<SliceCell[]>((ok, no) => {
          pending.set(t ?? 'latest', { ok, no })
          signal?.addEventListener('abort', () => { aborted.push(t); pending.delete(t ?? 'latest'); no(new DOMException('aborted', 'AbortError')) })
        })
      },
    },
  }
}
const tick = async (n = 3) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)) }
// five daily steps at noon, the last on 5 Jan
const DAYS = ['2025-01-01', '2025-01-02', '2025-01-03', '2025-01-04', '2025-01-05']
const at = (d: string) => `${d}T12:00:00Z`
const axis = toTimeAxis(DAYS.map(at))

describe('one slice per step, shared (moved from the indicators viewer)', () => {
  it('a step asked twice at once is fetched once, and asked again later comes from memory', async () => {
    const s = slowSource()
    const c = sliceCache(s.source)
    const a = c.slice('2024-07-01'), b = c.slice('2024-07-01')
    s.answer('2024-07-01', 18)
    expect((await a)[0].value).toBe(18)
    expect(await b).toBe(await a)
    expect((await c.slice('2024-07-01'))[0].value).toBe(18)
    expect(s.asked).toEqual(['2024-07-01'])
  })
  it('one caller stopping does not cancel the fetch the other waits for (the anomaly keeps the slice at t)', async () => {
    const s = slowSource()
    const c = sliceCache(s.source)
    const ctl = new AbortController()
    const first = c.slice('2024-07-01', ctl.signal)
    const anomaly = c.slice('2024-07-01', new AbortController().signal)
    ctl.abort()
    await expect(first).rejects.toThrow(/aborted/)
    s.answer('2024-07-01', 18)
    expect((await anomaly)[0].value).toBe(18)
    expect(s.aborted).toEqual([])
  })
  it('when every caller has stopped, the request is aborted and not kept (a scrub that left the step)', async () => {
    const s = slowSource()
    const c = sliceCache(s.source)
    const ctl = new AbortController()
    const p = c.slice('2016-07-01', ctl.signal)
    ctl.abort()
    await expect(p).rejects.toThrow(/aborted/)
    await tick()
    expect(s.aborted).toEqual(['2016-07-01'])
    expect(c.held()).toEqual([])
    const q = c.slice('2016-07-01')
    s.answer('2016-07-01', 16)
    expect((await q)[0].value).toBe(16)
    expect(s.asked).toEqual(['2016-07-01', '2016-07-01'])
  })
  it('keeps the last steps drawn, the least recent dropped first; without an axis null is "latest"', async () => {
    const c = sliceCache({ slice: async (t) => rows(Number((t ?? '0').slice(0, 4))) }, { keep: 2 })
    await c.slice('2016-07-01'); await c.slice('2024-07-01'); await c.slice('2016-07-01'); await c.slice(null)
    expect(c.held()).toEqual(['2016-07-01', 'latest'])
  })
})

describe('on a time axis', () => {
  it('a day, its instant and null (the last step) share one slice, asked for by the step\'s own instant', async () => {
    const asked: (string | null)[] = []
    const c = sliceCache({ slice: async (t) => { asked.push(t); return rows(1) } }, { axis })
    await c.slice('2025-01-05'); await c.slice(at('2025-01-05')); await c.slice(null)
    await c.slice('2025-01-02'); await c.slice('2030-01-01')
    expect(asked).toEqual([at('2025-01-05'), at('2025-01-02')])
    expect(c.held()).toEqual([at('2025-01-02'), at('2025-01-05')])
  })
  it('setAxis changes how a t is read', async () => {
    const asked: (string | null)[] = []
    const c = sliceCache({ slice: async (t) => { asked.push(t); return rows(1) } })
    await c.slice('2025-01-03')
    c.setAxis(axis)
    await c.slice('2025-01-03')
    expect(asked).toEqual(['2025-01-03', at('2025-01-03')])
  })
})

describe('prefetch', () => {
  it('warms the steps next to t, the next one first, one request at a time; ◀ and ▶ then draw from memory', async () => {
    const s = slowSource()
    const c = sliceCache(s.source, { axis })
    const done = c.prefetch('2025-01-03')
    await tick()
    expect(s.waiting()).toEqual([at('2025-01-04')])
    s.answer(at('2025-01-04'), 4)
    await tick()
    expect(s.waiting()).toEqual([at('2025-01-02')])
    s.answer(at('2025-01-02'), 2)
    expect(await done).toEqual([at('2025-01-04'), at('2025-01-02')])
    expect((await c.slice('2025-01-04'))[0].value).toBe(4)
    expect((await c.slice('2025-01-02'))[0].value).toBe(2)
    expect(s.asked).toEqual([at('2025-01-04'), at('2025-01-02')])
  })
  it('never stands in the way of the slice on the map: it waits until no slice is in flight', async () => {
    const s = slowSource()
    const c = sliceCache(s.source, { axis })
    const shown = c.slice('2025-01-03')
    const done = c.prefetch('2025-01-03')
    await tick()
    expect(s.asked).toEqual([at('2025-01-03')])
    s.answer(at('2025-01-03'), 3)
    await shown
    await tick()
    expect(s.waiting()).toEqual([at('2025-01-04')])
    s.answer(at('2025-01-04'), 4)
    await tick()
    s.answer(at('2025-01-02'), 2)
    expect(await done).toEqual([at('2025-01-04'), at('2025-01-02')])
  })
  it('a slice of another step aborts the step the prefetch is fetching, which is asked again once the slice has landed', async () => {
    const s = slowSource()
    const c = sliceCache(s.source, { axis })
    const done = c.prefetch('2025-01-03')
    await tick()
    expect(s.waiting()).toEqual([at('2025-01-04')])
    const shown = c.slice('2025-01-01')
    await tick()
    expect(s.aborted).toEqual([at('2025-01-04')])
    expect(s.waiting()).toEqual([at('2025-01-01')])
    s.answer(at('2025-01-01'), 1)
    await shown
    await tick()
    expect(s.waiting()).toEqual([at('2025-01-04')])
    s.answer(at('2025-01-04'), 4)
    await tick()
    s.answer(at('2025-01-02'), 2)
    expect(await done).toEqual([at('2025-01-04'), at('2025-01-02')])
    expect(s.asked).toEqual([at('2025-01-04'), at('2025-01-01'), at('2025-01-04'), at('2025-01-02')])
  })
  it('a slice of the step the prefetch is fetching takes that request over: one request, not aborted', async () => {
    const s = slowSource()
    const c = sliceCache(s.source, { axis })
    void c.prefetch('2025-01-03')
    await tick()
    const shown = c.slice('2025-01-04')
    c.cancelPrefetch()
    s.answer(at('2025-01-04'), 4)
    expect((await shown)[0].value).toBe(4)
    expect(s.aborted).toEqual([])
    expect(s.asked).toEqual([at('2025-01-04')])
  })
  it('a newer prefetch ends the earlier one and aborts its request; so do cancelPrefetch() and its signal', async () => {
    const s = slowSource()
    const c = sliceCache(s.source, { axis })
    const one = c.prefetch('2025-01-03')
    await tick()
    const two = c.prefetch('2025-01-01')
    expect(await one).toEqual([])
    await tick()
    expect(s.aborted).toEqual([at('2025-01-04')])
    expect(s.waiting()).toEqual([at('2025-01-02')])
    c.cancelPrefetch()
    expect(await two).toEqual([])
    expect(s.aborted).toEqual([at('2025-01-04'), at('2025-01-02')])
    const ctl = new AbortController()
    const three = c.prefetch('2025-01-05', { signal: ctl.signal })
    await tick()
    expect(s.waiting()).toEqual([at('2025-01-04')])
    ctl.abort()
    expect(await three).toEqual([])
    expect(s.aborted).toEqual([at('2025-01-04'), at('2025-01-02'), at('2025-01-04')])
    expect(c.held()).toEqual([])
  })
  it('skips the steps held, leaves out a step that fails without rejecting, and asks nothing without an axis', async () => {
    const s = slowSource()
    const c = sliceCache(s.source, { axis })
    const shown = c.slice('2025-01-04')
    s.answer(at('2025-01-04'), 4)
    await shown
    const done = c.prefetch('2025-01-03', { before: 2, after: 1 })
    await tick()
    expect(s.waiting()).toEqual([at('2025-01-02')])
    s.fail(at('2025-01-02'))
    await tick()
    s.answer(at('2025-01-01'), 1)
    expect(await done).toEqual([at('2025-01-01')])
    const bare = sliceCache(s.source)
    expect(await bare.prefetch('2025-01-03')).toEqual([])
    expect(s.asked).toEqual([at('2025-01-04'), at('2025-01-02'), at('2025-01-01')])
  })
  it('is bounded: never more steps than the cache holds besides the one on the map', async () => {
    const asked: (string | null)[] = []
    const c = sliceCache({ slice: async (t) => { asked.push(t); return rows(1) } }, { axis, keep: 3 })
    await c.slice('2025-01-03')
    expect(await c.prefetch('2025-01-03', { before: 5, after: 5 })).toEqual([at('2025-01-04'), at('2025-01-02')])
    expect(c.held()).toEqual([at('2025-01-03'), at('2025-01-04'), at('2025-01-02')])
  })
  it('from the latest step it warms the steps before it', async () => {
    const asked: (string | null)[] = []
    const c = sliceCache({ slice: async (t) => { asked.push(t); return rows(1) } }, { axis })
    await c.slice(null)
    expect(await c.prefetch(null, { before: 2 })).toEqual([at('2025-01-04'), at('2025-01-03')])
    expect(asked).toEqual([at('2025-01-05'), at('2025-01-04'), at('2025-01-03')])
  })
})
