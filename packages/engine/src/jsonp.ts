// a fetch over JSONP (engine 0.4.0), for an ERDDAP that sends no CORS header (coastwatch.pfeg.noaa.gov, measured 2026-12-22:
// info, griddap .json and .parquet all without `access-control-allow-origin`) but answers any `.json` request as JSONP
// (`&.jsonp=<callback>`, served as application/javascript). a `<script>` tag is not subject to CORS, so `jsonpFetch` is a
// drop-in `fetch` for the requests that read JSON (the info table, an axis, the time axis, a slab as `.json`): the
// engine's readers (`fetchAxis`, `fetchTimeExtent`, `fetchTimeAxis`, `lobeAxes`, `sliceSource`) take it as their `fetch`.
// browser only. every request has its own callback name, so requests in flight together never answer for each other.

let seq = 0

/** the url with `.jsonp=<callback>` in place of any it had (ERDDAP takes it as the last query parameter) */
export function jsonpUrl(url: string, callback: string): string {
  const [path, query = ''] = url.split(/\?(.*)/s, 2)
  const kept = query.split('&').filter((p) => p && !/^\.jsonp=/.test(p))
  return `${path}?${[...kept, `.jsonp=${encodeURIComponent(callback)}`].join('&')}`
}

/**
 * `fetch` over JSONP: loads `jsonpUrl(url, <a fresh callback>)` through a `<script>` tag and resolves a 200 `Response` whose
 * body is the JSON the server passed to the callback. a script that fails to load (the server's 404 or 500, no JSONP, no
 * network) rejects with a `TypeError`, as a fetch with no answer does, so `fetchRetry` and `patientFetch` treat it alike;
 * `init.signal` stops the wait (the script cannot be cancelled; its answer is dropped)
 */
export const jsonpFetch: typeof fetch = (input, init) => new Promise<Response>((resolve, reject) => {
  if (typeof document === 'undefined') return reject(new TypeError('jsonp needs a browser document'))
  const url = String(input instanceof Request ? input.url : input)
  const signal = init?.signal ?? undefined
  if (signal?.aborted) return reject(signal.reason ?? new DOMException('aborted', 'AbortError'))
  const cb = `omJsonp${Date.now().toString(36)}_${++seq}`
  const w = window as unknown as Record<string, unknown>
  const script = document.createElement('script')
  const done = (answered: boolean, fn: () => void) => {
    // answered: the callback is gone; else it stays a no-op, so a late answer after an abort does not throw
    if (answered) delete w[cb]
    else w[cb] = () => {}
    script.remove()
    signal?.removeEventListener('abort', onAbort)
    fn()
  }
  const onAbort = () => done(false, () => reject(signal!.reason ?? new DOMException('aborted', 'AbortError')))
  w[cb] = (data: unknown) => done(true, () => resolve(new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } })))
  signal?.addEventListener('abort', onAbort, { once: true })
  script.src = jsonpUrl(url, cb)
  script.onerror = () => done(true, () => reject(new TypeError(`no JSONP answer from ${new URL(url, 'https://x.invalid').host}`)))
  document.head.appendChild(script)
})
