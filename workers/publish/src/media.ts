// the files an Item may bring: an allow-list of media types and extensions, and the magic bytes each must show ----
import { isFileName } from './paths.js'

/** text kinds are read whole (they are checked as text), so they stay small */
export const TEXT_MAX_BYTES = 8 * 1024 * 1024
/** how many leading bytes the sniffers look at */
export const HEAD_BYTES = 16

export interface Kind {
  id: 'cog' | 'parquet' | 'pmtiles' | 'png' | 'pdf' | 'svg' | 'json' | 'csv'
  /** the media types (without parameters) an asset may declare for it; the first is canonical */
  types: string[]
  /** the file extensions, lower case, with the dot; the first is the default */
  ext: string[]
  /** read whole and checked as text (at most TEXT_MAX_BYTES) */
  text: boolean
  /** whether the first bytes are this format's */
  head: (b: Uint8Array) => boolean
  /** whether the last bytes are (Parquet ends with its magic too) */
  tail?: (b: Uint8Array) => boolean
  /** what the format's first bytes are, for the error message */
  magic: string
}

const starts = (b: Uint8Array, sig: number[]) => b.length >= sig.length && sig.every((x, i) => b[i] === x)
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
const PAR1 = ascii('PAR1')
/** the first byte that is not a BOM or whitespace */
function firstText(b: Uint8Array): number {
  let i = starts(b, [0xef, 0xbb, 0xbf]) ? 3 : 0
  while (i < b.length && (b[i] === 0x20 || b[i] === 0x09 || b[i] === 0x0a || b[i] === 0x0d)) i++
  return i < b.length ? b[i] : -1
}

export const KINDS: Kind[] = [
  {
    id: 'cog', types: ['image/tiff'], ext: ['.tif', '.tiff'], text: false, magic: 'TIFF (II*\\0, MM\\0*) or BigTIFF (II+\\0, MM\\0+)',
    head: (b) => starts(b, [0x49, 0x49, 0x2a, 0x00]) || starts(b, [0x4d, 0x4d, 0x00, 0x2a]) || starts(b, [0x49, 0x49, 0x2b, 0x00]) || starts(b, [0x4d, 0x4d, 0x00, 0x2b]),
  },
  {
    id: 'parquet', types: ['application/vnd.apache.parquet', 'application/x-parquet', 'application/parquet'], ext: ['.parquet', '.geoparquet'], text: false, magic: 'PAR1 at both ends',
    head: (b) => starts(b, PAR1), tail: (b) => b.length >= 4 && starts(b.subarray(b.length - 4), PAR1),
  },
  { id: 'pmtiles', types: ['application/vnd.pmtiles'], ext: ['.pmtiles'], text: false, magic: 'PMTiles', head: (b) => starts(b, ascii('PMTiles')) },
  { id: 'png', types: ['image/png'], ext: ['.png'], text: false, magic: '\\x89PNG', head: (b) => starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  { id: 'pdf', types: ['application/pdf'], ext: ['.pdf'], text: false, magic: '%PDF-', head: (b) => starts(b, ascii('%PDF-')) },
  { id: 'svg', types: ['image/svg+xml'], ext: ['.svg'], text: true, magic: 'an XML document (<)', head: (b) => firstText(b) === 0x3c },
  { id: 'json', types: ['application/json', 'application/geo+json'], ext: ['.json', '.geojson'], text: true, magic: 'a JSON object or array', head: (b) => firstText(b) === 0x7b || firstText(b) === 0x5b },
  { id: 'csv', types: ['text/csv'], ext: ['.csv'], text: true, magic: 'text', head: (b) => !b.subarray(0, HEAD_BYTES).includes(0) },
]

/** `image/tiff; application=geotiff; profile=cloud-optimized` -> `image/tiff` (lower case, no parameters); '' when malformed */
export function baseType(type: unknown): string {
  if (typeof type !== 'string' || type.length > 200) return ''
  const base = type.split(';')[0].trim().toLowerCase()
  return /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(base) ? base : ''
}

/** the kind an asset's declared media type belongs to, or null when the type is not on the list */
export function kindOf(type: unknown): Kind | null {
  const base = baseType(type)
  return base ? KINDS.find((k) => k.types.includes(base)) ?? null : null
}

/** the media types the API accepts, for the error message */
export const ALLOWED_TYPES = KINDS.map((k) => k.types[0])

/** the declared type as an HTTP Content-Type: printable ASCII only, the parameters kept */
export function contentType(type: string, kind: Kind): string {
  const t = type.trim()
  if (!/^[\x20-\x7e]{1,200}$/.test(t)) return kind.types[0]
  return kind.id === 'csv' && !/charset=/i.test(t) ? `${t}; charset=utf-8` : t
}

export const extOf = (name: string) => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i).toLowerCase() : '' }

/** the last path segment of an href or a file name, without query or fragment */
export function baseName(s: unknown): string {
  if (typeof s !== 'string') return ''
  const path = s.split(/[?#]/)[0].replace(/\\/g, '/')
  let name = path.slice(path.lastIndexOf('/') + 1)
  try { name = decodeURIComponent(name) } catch { /* kept as it is */ }
  return name
}

/**
 * the file name an asset is stored under in `items/<item>/`: the uploaded part's file name when it is safe and carries
 * one of the kind's extensions, else the base name of the Item's href under the same test, else `<asset key><ext>`.
 */
export function fileNameFor(key: string, kind: Kind, partFileName: string | null | undefined, href: unknown): string {
  for (const candidate of [baseName(partFileName), baseName(href)])
    if (candidate && isFileName(candidate) && kind.ext.includes(extOf(candidate))) return candidate
  return `${key.replace(/[^A-Za-z0-9_.-]/g, '_')}${kind.ext[0]}`
}

const ACTIVE_SVG = [/<script[\s>/]/i, /\son[a-z]+\s*=/i, /javascript:/i, /<foreignObject[\s>/]/i, /<(iframe|embed|object)[\s>/]/i]

/** the reason a whole text file is refused, or null: JSON must parse, an SVG must be one and carry no script, CSV must be UTF-8 */
export function textProblem(kind: Kind, bytes: Uint8Array): string | null {
  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes) } catch { return 'is not UTF-8 text' }
  if (text.includes('\u0000')) return 'holds NUL bytes'
  if (kind.id === 'json') {
    try { JSON.parse(text) } catch { return 'is not JSON' }
  }
  if (kind.id === 'svg') {
    if (!/<svg[\s>]/i.test(text)) return 'is not an SVG document'
    if (ACTIVE_SVG.some((re) => re.test(text))) return 'holds active content (script, event handlers, foreignObject or embedded documents), which is not hosted'
  }
  return null
}
