// the slice cache: one slice per step, shared, and the steps next to the one on the map fetched before they are asked for.
//
// moved from the indicators viewer (`viewer/src/lib/map/sliceCache.ts` `sharedSlices`, 2026-10-23), where the slot at `t`
// and the compare slot ask the same source: a step asked twice is fetched once, a fetch runs while anyone still waits for
// it (each caller's own signal lets it stop waiting; when every caller has stopped the request is aborted), and the last
// `keep` steps drawn stay in memory, the least recently used dropped first.
//
// new here: the time axis (`fetchTimeAxis`) names the step a `t` stands on, so a day, the step's instant and its period
// share one slice, and `prefetch(t)` warms the steps next to `t` so ◀, ▶ and Play draw at once. the prefetch never stands
// in the way of the slice on the map: it asks one step at a time, only while no slice is being asked for; a slice asked
// for meanwhile aborts the step it is fetching (unless that is the step asked for: then the caller takes it over) and the
// prefetch asks it again once the map has its slice; a newer prefetch, `cancelPrefetch()` or the prefetch's own signal
// ends it. it is bounded: at most `keep - 1` steps, so it never pushes the slice on the map out of memory.
import type { SliceCell, SliceSource } from './preview.js'
import { neighbours, pickStep, type TimeAxis } from './timeAxis.js'

const abortError = (signal: AbortSignal) => signal.reason ?? new DOMException('aborted', 'AbortError')
/** `p`, or the abort of `signal`, whichever comes first */
const until = <T>(p: Promise<T>, signal: AbortSignal) => new Promise<T>((ok, no) => {
  if (signal.aborted) return no(abortError(signal))
  const stop = () => no(abortError(signal))
  signal.addEventListener('abort', stop, { once: true })
  p.then((v) => { signal.removeEventListener('abort', stop); ok(v) }, (e) => { signal.removeEventListener('abort', stop); no(e) })
})

export interface SliceCacheOptions {
  /** the steps held in memory, the least recently used dropped first (default 8) */
  keep?: number
  /** the dataset's time axis (`fetchTimeAxis`): a `t` is read as the step it stands on (`pickStep`: null is the last step,
   *  a `t` outside the record its first or last), and the source is asked for that step's own instant. Without one a `t`
   *  is its own key ("latest" for null) and `prefetch` has no neighbours to warm */
  axis?: TimeAxis | null
}

export interface PrefetchOptions {
  /** steps back from `t` (default 1) */
  before?: number
  /** steps on from `t` (default 1) */
  after ?: number
  /** ends this prefetch */
  signal?: AbortSignal
}

export interface SliceCache extends SliceSource {
  /** the keys held, least recently used first: a step's instant with an axis, else the `t` asked ("latest" for null) */
  held(): string[]
  /** the axis a `t` is read on, and that `prefetch` walks */
  setAxis(axis: TimeAxis | null): void
  /**
   * Fetch the steps next to `t` (null: the latest) into the cache, nearest first, the later of each pair first, one at a
   * time and only while no slice is being asked for. Resolves with the keys it fetched (not those already held); it never
   * rejects: a step that fails is left out. A newer `prefetch`, `cancelPrefetch()` or `signal` ends it.
   */
  prefetch(t: string | null, o?: PrefetchOptions): Promise<string[]>
  /** end the running prefetch, aborting its request unless a caller waits for that step */
  cancelPrefetch(): void
}

interface Flight {
  p    : Promise<SliceCell[]>
  ctl  : AbortController
  /** callers of `slice` waiting for it */
  users: number
  /** a prefetch is waiting for it */
  warm : boolean
}

/** a `SliceSource` that holds the last `keep` steps, shares a step asked twice, and warms the steps next to `t` */
export function sliceCache(source: SliceSource, opts: SliceCacheOptions = {}): SliceCache {
  const keep = Math.max(1, opts.keep ?? 8)
  let axis = opts.axis ?? null
  const done = new Map<string, SliceCell[]>()
  const flying = new Map<string, Flight>()

  /** the key of a `t` and what the source is asked for: the step's instant on an axis, else `t` itself */
  const resolve = (t: string | null): { key: string; ask: string | null } => {
    const pick = axis ? pickStep(axis, t) : null
    return pick ? { key: pick.at, ask: pick.at } : { key: t ?? 'latest', ask: t }
  }
  const hold = (k: string, rows: SliceCell[]) => {
    done.delete(k)
    done.set(k, rows)
    while (done.size > keep) done.delete(done.keys().next().value!)
  }

  // ---- the callers' slices: how many are in flight, and who waits for them all to land ----
  let busy = 0
  let idle: Array<() => void> = []
  const settle = () => { if (--busy === 0) { const w = idle; idle = []; for (const f of w) f() } }
  /** resolves when no caller's slice is in flight (now, or when the last one lands) */
  const whenIdle = (signal: AbortSignal) => new Promise<void>((ok, no) => {
    if (signal.aborted) return no(abortError(signal))
    if (busy === 0) return ok()
    const go = () => { signal.removeEventListener('abort', stop); ok() }
    const stop = () => { idle = idle.filter((f) => f !== go); no(abortError(signal)) }
    idle.push(go)
    signal.addEventListener('abort', stop, { once: true })
  })

  /** the flight of a key, started when there is none */
  function fly(key: string, ask: string | null): Flight {
    let f = flying.get(key)
    if (f) return f
    const ctl = new AbortController()
    const p = source.slice(ask, ctl.signal).then((rows) => {
      if (flying.get(key)?.p === p) flying.delete(key)
      if (!ctl.signal.aborted) hold(key, rows)
      return rows
    }, (e) => {
      if (flying.get(key)?.p === p) flying.delete(key)
      throw e
    })
    p.catch(() => {})
    f = { p, ctl, users: 0, warm: false }
    flying.set(key, f)
    return f
  }
  /** abort a flight nobody waits for any more */
  const drop = (key: string, f: Flight, why: unknown) => {
    if (f.users <= 0 && !f.warm && flying.get(key) === f) { flying.delete(key); f.ctl.abort(why) }
  }

  // ---- the prefetch run: one at a time ----
  let run: { ctl: AbortController; key: string | null } | null = null
  /** a caller's slice of another step: the prefetch's request in flight gives way (the prefetch asks it again later) */
  const yieldTo = (key: string) => {
    if (!run?.key || run.key === key) return
    const f = flying.get(run.key)
    if (f?.warm) { f.warm = false; drop(run.key, f, new DOMException('a slice was asked for', 'AbortError')) }
  }

  const cache: SliceCache = {
    held: () => [...done.keys()],
    setAxis(a) { axis = a },

    async slice(t, signal) {
      if (signal?.aborted) throw abortError(signal)
      const { key, ask } = resolve(t)
      const hit = done.get(key)
      if (hit) { hold(key, hit); return hit }
      yieldTo(key)
      const f = fly(key, ask)
      f.users++
      busy++
      const mine = f
      const finish = () => { mine.p.then(settle, settle) }
      if (!signal) { finish(); return mine.p }
      return new Promise<SliceCell[]>((ok, no) => {
        let out = false
        const stop = () => {
          if (out) return
          out = true
          mine.users--
          drop(key, mine, abortError(signal))
          settle()
          no(abortError(signal))
        }
        signal.addEventListener('abort', stop, { once: true })
        mine.p.then((r) => { if (out) return; out = true; signal.removeEventListener('abort', stop); settle(); ok(r) },
                    (e) => { if (out) return; out = true; signal.removeEventListener('abort', stop); settle(); no(e) })
      })
    },

    async prefetch(t, o = {}) {
      cache.cancelPrefetch()
      const ctl = new AbortController()
      const mine = { ctl, key: null as string | null }
      run = mine
      const outer = o.signal
      if (outer?.aborted) return []
      const onOuter = () => ctl.abort(abortError(outer!))
      outer?.addEventListener('abort', onOuter, { once: true })
      const warmed: string[] = []
      try {
        const a = axis
        const at = a ? pickStep(a, t) : null
        if (!a || !at) return warmed
        // bounded: never more steps than the cache holds besides the one on the map
        let before = Math.max(0, o.before ?? 1), after = Math.max(0, o.after ?? 1)
        while (before + after > keep - 1) { if (before >= after && before > 0) before--; else after-- }
        for (const i of neighbours(a, at.index, { before, after })) {
          const key = a.steps[i]
          for (;;) {
            if (done.has(key)) break
            do await whenIdle(ctl.signal); while (busy > 0)
            if (done.has(key)) break
            const f = fly(key, key)
            f.warm = true
            mine.key = key
            try {
              await until(f.p, ctl.signal)
              if (done.has(key)) warmed.push(key)
              break
            } catch (e) {
              if (ctl.signal.aborted) throw e
              if (f.ctl.signal.aborted && !flying.has(key)) continue     // gave way to a caller's slice: ask again when idle
              break                                                     // the step failed: left out
            } finally {
              // still in flight when the run ends (a newer prefetch, the signal): aborted unless a caller waits for it
              if (f.warm) { f.warm = false; drop(key, f, abortError(ctl.signal)) }
              mine.key = null
            }
          }
        }
      } catch { /* ended: by a newer prefetch, cancelPrefetch() or the signal */ }
      finally {
        outer?.removeEventListener('abort', onOuter)
        if (run === mine) run = null
      }
      return warmed
    },

    cancelPrefetch() {
      const r = run
      if (!r) return
      run = null
      r.ctl.abort(new DOMException('the prefetch was cancelled', 'AbortError'))
      if (r.key) {
        const f = flying.get(r.key)
        if (f?.warm) { f.warm = false; drop(r.key, f, new DOMException('the prefetch was cancelled', 'AbortError')) }
      }
    },
  }
  return cache
}
