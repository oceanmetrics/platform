// a fetch over fixtures/arco/ for the cmems-arco tests: the STAC and the store's urls read from their folders, as
// Copernicus Marine's hosts would answer them (a key the store does not hold: 403, as S3 does). every url asked is logged.
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ARCO_FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'fixtures', 'arco')
export const STAC = 'https://stac.example.org/metadata/'
export const STORE = 'https://store.example.org/arco/SYNTH_PRODUCT_000_001/synth_mod_glo_0.25deg_P1M-m_202411/geoChunked.zarr'

export interface FakeFetch {
  fetch: typeof fetch
  asked: string[]
}

/** `refuse(url)`: answer that url with this status instead (a closed store, a server error) */
export function arcoFetch(refuse: (url: string) => number | null = () => null): FakeFetch {
  const asked: string[] = []
  const fake = (async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input instanceof Request ? input.url : input)
    asked.push(url)
    const bare = url.split('?')[0]
    const status = refuse(bare)
    if (status) return new Response('<Error><Code>AccessDenied</Code></Error>', { status })
    const file = bare.startsWith(STAC) ? path.join(ARCO_FIX, 'stac', bare.slice(STAC.length))
      : bare.startsWith(STORE) ? path.join(ARCO_FIX, 'store', 'geoChunked.zarr', bare.slice(STORE.length))
      : null
    if (!file || !existsSync(file) || !statSync(file).isFile()) return new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 })
    const headers = bare.endsWith('.zmetadata') ? { 'last-modified': 'Mon, 14 Dec 2026 03:07:49 GMT' } : undefined
    return new Response(new Uint8Array(readFileSync(file)), { status: 200, headers })
  }) as typeof globalThis.fetch
  return { fetch: fake, asked }
}
