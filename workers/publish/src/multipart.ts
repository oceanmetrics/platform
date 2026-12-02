// a streaming multipart/form-data reader: the parts in order, each body as chunks, nothing held but the bytes that
// could still be the start of a boundary. request.formData() would hold the whole upload in the isolate's memory ----
import { HttpError } from './http.js'

const te = new TextEncoder()
const td = new TextDecoder()
const MAX_HEADER_BYTES = 16 * 1024
const CRLF2 = te.encode('\r\n\r\n')

export interface Part {
  /** the form field name (`item`, `asset:<key>`) */
  name: string
  /** the uploaded file's name, when the part has one */
  filename: string | null
  /** the part's own Content-Type header, lower case, when it has one */
  type: string | null
  /** the body, in order; read it to the end before asking for the next part (an unread rest is skipped) */
  chunks(): AsyncGenerator<Uint8Array>
}

/** the boundary of a `multipart/form-data; boundary=...` Content-Type, or null */
export function boundaryOf(contentType: string | null): string | null {
  if (!contentType || !/^multipart\/form-data\s*(;|$)/i.test(contentType.trim())) return null
  const m = /;\s*boundary=(?:"([^"]{1,70})"|([^;\s]{1,70}))/i.exec(contentType)
  return m ? (m[1] ?? m[2]) : null
}

/** the first index of `pat` in `buf` at or after `from`, or -1 */
export function find(buf: Uint8Array, pat: Uint8Array, from = 0): number {
  const last = buf.length - pat.length
  let i = from
  while (i <= last) {
    i = buf.indexOf(pat[0], i)
    if (i < 0 || i > last) return -1
    let j = 1
    while (j < pat.length && buf[i + j] === pat[j]) j++
    if (j === pat.length) return i
    i++
  }
  return -1
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (!a.length) return b
  const out = new Uint8Array(a.length + b.length)
  out.set(a)
  out.set(b, a.length)
  return out
}

const bad = (message: string) => new HttpError(400, 'bad_request', `multipart: ${message}`)

function param(header: string, name: string): string | null {
  const m = new RegExp(`;\\s*${name}=(?:"((?:[^"\\\\]|\\\\.)*)"|([^;\\s]*))`, 'i').exec(header)
  if (!m) return null
  return m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2]
}

/** the parts of a multipart/form-data body, in order */
export async function* readParts(body: ReadableStream<Uint8Array>, boundary: string): AsyncGenerator<Part> {
  const reader = body.getReader()
  const open = te.encode(`--${boundary}`)
  const delim = te.encode(`\r\n--${boundary}`)
  let buf: Uint8Array = new Uint8Array(0)
  let ended = false
  /** read more; false at the end of the stream */
  const fill = async (): Promise<boolean> => {
    if (ended) return false
    const { value, done } = await reader.read()
    if (done) { ended = true; return false }
    if (value?.length) buf = concat(buf, value)
    return true
  }
  /** make at least `n` bytes available */
  const need = async (n: number): Promise<boolean> => {
    while (buf.length < n) if (!(await fill())) return false
    return true
  }

  try {
    // the preamble, up to the first boundary
    for (;;) {
      const i = find(buf, open)
      if (i >= 0) { buf = buf.subarray(i + open.length); break }
      if (buf.length > open.length) buf = buf.subarray(buf.length - open.length + 1)
      if (!(await fill())) throw bad('no boundary found')
    }
    for (;;) {
      // after a boundary: `--` ends the form, CRLF starts a part
      if (!(await need(2))) throw bad('truncated after a boundary')
      if (buf[0] === 0x2d && buf[1] === 0x2d) return
      for (;;) {
        // optional padding, then CRLF
        if (buf[0] === 0x20 || buf[0] === 0x09) { buf = buf.subarray(1); if (!(await need(2))) throw bad('truncated after a boundary'); continue }
        break
      }
      if (buf[0] !== 0x0d || buf[1] !== 0x0a) throw bad('malformed boundary line')
      // the headers end at an empty line (the boundary's own CRLF is still in front, so an empty header block is found too)
      let h: number
      for (;;) {
        h = find(buf, CRLF2)
        if (h >= 0) break
        if (buf.length > MAX_HEADER_BYTES) throw bad('part headers over 16 kB')
        if (!(await fill())) throw bad('truncated part headers')
      }
      const head = td.decode(buf.subarray(0, h))
      buf = buf.subarray(h + CRLF2.length)
      let disposition = ''
      let type: string | null = null
      for (const line of head.split('\r\n')) {
        const c = line.indexOf(':')
        if (c < 0) continue
        const k = line.slice(0, c).trim().toLowerCase()
        if (k === 'content-disposition') disposition = line.slice(c + 1)
        if (k === 'content-type') type = line.slice(c + 1).trim().toLowerCase()
      }
      const name = param(disposition, 'name')
      if (name === null) throw bad('a part without a name')
      const filename = param(disposition, 'filename')

      let bodyDone = false
      async function* chunks(): AsyncGenerator<Uint8Array> {
        while (!bodyDone) {
          const i = find(buf, delim)
          if (i >= 0) {
            const out = buf.subarray(0, i)
            buf = buf.subarray(i + delim.length)
            bodyDone = true
            if (out.length) yield out
            return
          }
          // everything but the bytes that could begin a boundary can go
          const safe = buf.length - (delim.length - 1)
          if (safe > 0) {
            const out = buf.subarray(0, safe)
            buf = buf.subarray(safe)
            yield out
          }
          if (!(await fill())) throw bad('truncated part body')
        }
      }
      yield { name, filename: filename || null, type, chunks }
      // the consumer left the body unread: skip it
      if (!bodyDone) for await (const _ of chunks()) { /* skipped */ }
    }
  } finally {
    reader.releaseLock()
  }
}

/** a whole part body, refused over `max` bytes */
export async function readAll(part: Part, max: number, what = `part ${part.name}`): Promise<Uint8Array> {
  const got: Uint8Array[] = []
  let n = 0
  for await (const c of part.chunks()) {
    n += c.length
    if (n > max) throw new HttpError(413, 'too_large', `${what} is over ${max} bytes`)
    got.push(c)
  }
  const out = new Uint8Array(n)
  let o = 0
  for (const c of got) { out.set(c, o); o += c.length }
  return out
}
