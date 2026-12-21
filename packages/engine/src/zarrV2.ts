// a Zarr v2 reader, just enough for Copernicus Marine's ARCO stores (`@oceanmetrics/engine/cmems-arco`): the consolidated
// metadata (`.zmetadata`), C-order chunks of plain numbers, and blosc with lz4 (or a plain copy) and a byte shuffle (or
// none), or no compressor. every store of the four global monthly products is that (read 2026-12-21: blosc, lz4, shuffle 1,
// no filters, little-endian i2, i4, f4, f8). what it cannot read it refuses by name, never with a wrong number: zstd,
// zlib, blosclz, bit shuffle, filters, Fortran order.
//
// no dependency: zarrita with numcodecs' blosc WebAssembly was 208 kB gzip in the spike (2026-12-20); the decoder here is
// the part of c-blosc 1.21 (`blosc_d`, `unshuffle_generic`) and of the LZ4 block format those stores use.

/** one array of a store, from its `.zarray` and `.zattrs` */
export interface ZArray {
  name: string
  shape: number[]
  chunks: number[]
  /** numpy's dtype string: '<i2', '<f4', '|u1', '>f8' ... */
  dtype: string
  /** `fill_value` as a number (NaN for "NaN"); null when the array has none */
  fill: number | null
  compressor: { id: string; cname?: string; shuffle?: number } | null
  separator: '.' | '/'
  attrs: Record<string, unknown>
  /** `_ARRAY_DIMENSIONS` (xarray's names of the axes); [] when absent */
  dims: string[]
}

export type NumArray = Int8Array | Uint8Array | Int16Array | Uint16Array | Int32Array | Uint32Array | Float32Array | Float64Array

const num = (v: unknown): number | null =>
  v === null || v === undefined ? null : v === 'NaN' ? NaN : v === 'Infinity' ? Infinity : v === '-Infinity' ? -Infinity : Number(v)

/** every array of a consolidated store (`.zmetadata`), by its path */
export function zarrArrays(zmetadata: unknown): Map<string, ZArray> {
  const md = (zmetadata as { metadata?: Record<string, any> })?.metadata
  if (!md || typeof md !== 'object') throw new Error('not a consolidated Zarr v2 store: .zmetadata has no metadata')
  const out = new Map<string, ZArray>()
  for (const [k, za] of Object.entries(md)) {
    if (!k.endsWith('.zarray')) continue
    const name = k === '.zarray' ? '' : k.slice(0, -'/.zarray'.length)
    if (za.zarr_format !== 2) throw new Error(`${name}: zarr_format ${za.zarr_format}, not 2`)
    if (za.order && za.order !== 'C') throw new Error(`${name}: order ${za.order} is not read here (C order only)`)
    if (Array.isArray(za.filters) && za.filters.length) throw new Error(`${name}: filters are not read here`)
    const attrs = (md[name ? `${name}/.zattrs` : '.zattrs'] ?? {}) as Record<string, unknown>
    out.set(name, {
      name, shape: za.shape, chunks: za.chunks, dtype: za.dtype, fill: num(za.fill_value),
      compressor: za.compressor ?? null, separator: za.dimension_separator === '/' ? '/' : '.', attrs,
      dims: Array.isArray(attrs._ARRAY_DIMENSIONS) ? (attrs._ARRAY_DIMENSIONS as string[]) : [],
    })
  }
  return out
}

/** the key of a chunk by its index along each axis: "3.0.12.40" */
export const chunkKey = (a: Pick<ZArray, 'separator'>, idx: readonly number[]): string => idx.join(a.separator)

// ---- dtypes ----

const TYPES: Record<string, { size: number; make: (b: ArrayBuffer) => NumArray }> = {
  i1: { size: 1, make: (b) => new Int8Array(b) }, u1: { size: 1, make: (b) => new Uint8Array(b) },
  i2: { size: 2, make: (b) => new Int16Array(b) }, u2: { size: 2, make: (b) => new Uint16Array(b) },
  i4: { size: 4, make: (b) => new Int32Array(b) }, u4: { size: 4, make: (b) => new Uint32Array(b) },
  f4: { size: 4, make: (b) => new Float32Array(b) }, f8: { size: 8, make: (b) => new Float64Array(b) },
}
/** the bytes of one item of a dtype; throws for a dtype this reader does not hold (i8, u8, complex, strings) */
export function itemSize(dtype: string): number {
  const t = TYPES[dtype.slice(1)]
  if (!t || !'<>|'.includes(dtype[0])) throw new Error(`dtype ${dtype} is not read here`)
  return t.size
}

/** a chunk's bytes, decompressed, as numbers of the array's dtype (C order, the chunk's full shape: edge chunks are padded) */
export function decodeChunk(a: ZArray, bytes: Uint8Array): NumArray {
  const size = itemSize(a.dtype)
  const n = a.chunks.reduce((p, c) => p * c, 1)
  let raw: Uint8Array
  if (!a.compressor) raw = bytes
  else if (a.compressor.id === 'blosc') raw = bloscDecompress(bytes)
  else throw new Error(`${a.name}: compressor ${a.compressor.id} is not read here (blosc or none)`)
  if (raw.byteLength !== n * size) throw new Error(`${a.name}: a chunk of ${raw.byteLength} bytes, expected ${n * size}`)
  // a typed array needs its own aligned buffer
  const own = raw.byteOffset === 0 && raw.buffer.byteLength === raw.byteLength ? raw : raw.slice()
  if (a.dtype[0] === '>' && size > 1) {
    for (let i = 0; i < own.length; i += size) own.subarray(i, i + size).reverse()
  }
  return TYPES[a.dtype.slice(1)].make(own.buffer as ArrayBuffer)
}

// ---- blosc 1 (c-blosc 1.21 `blosc_d`) ----

const DOSHUFFLE = 0x1, MEMCPYED = 0x2, DOBITSHUFFLE = 0x4, DONT_SPLIT = 0x10
const MAX_SPLITS = 16, MIN_BUFFERSIZE = 128
const LZ4_FORMAT = 1
const FORMATS = ['blosclz', 'lz4', 'snappy', 'zlib', 'zstd']

/**
 * a blosc 1 frame (16-byte header, block starts, blocks of splits) decompressed. lz4 and a plain copy are read, with a
 * byte shuffle or none; every other codec and the bit shuffle throw with their name
 */
export function bloscDecompress(src: Uint8Array): Uint8Array {
  if (src.byteLength < 16) throw new Error('blosc: a frame shorter than its header')
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength)
  const version = src[0], flags = src[2], typesize = src[3]
  const nbytes = dv.getInt32(4, true), blocksize = dv.getInt32(8, true), cbytes = dv.getInt32(12, true)
  if (version !== 2 && version !== 1) throw new Error(`blosc: format version ${version} is not read here`)
  if (cbytes > src.byteLength) throw new Error(`blosc: a frame of ${src.byteLength} bytes says ${cbytes}`)
  const dest = new Uint8Array(nbytes)
  if (nbytes === 0) return dest
  if (flags & MEMCPYED) {
    if (nbytes + 16 !== cbytes) throw new Error('blosc: a plain copy of the wrong length')
    dest.set(src.subarray(16, 16 + nbytes))
    return dest
  }
  if (flags & DOBITSHUFFLE) throw new Error('blosc: the bit shuffle is not read here')
  const format = (flags & 0xe0) >> 5
  if (format !== LZ4_FORMAT) throw new Error(`blosc: ${FORMATS[format] ?? `codec ${format}`} is not read here (lz4 only)`)
  if (blocksize <= 0) throw new Error('blosc: a block size of 0')
  const nblocks = Math.ceil(nbytes / blocksize), leftover = nbytes % blocksize
  const shuffle = (flags & DOSHUFFLE) !== 0 && typesize > 1
  const tmp = shuffle ? new Uint8Array(blocksize) : null
  for (let b = 0; b < nblocks; b++) {
    const last = b === nblocks - 1 && leftover > 0
    const bsize = last ? leftover : blocksize
    const out = tmp ? tmp.subarray(0, bsize) : dest.subarray(b * blocksize, b * blocksize + bsize)
    let off = dv.getInt32(16 + 4 * b, true)
    const nsplits = !(flags & DONT_SPLIT) && typesize <= MAX_SPLITS && bsize / typesize >= MIN_BUFFERSIZE && !last ? typesize : 1
    const neblock = bsize / nsplits
    if (neblock * nsplits !== bsize) throw new Error('blosc: splits that do not cover the block')
    for (let s = 0; s < nsplits; s++) {
      const n = dv.getInt32(off, true)
      off += 4
      if (n < 0 || off + n > cbytes) throw new Error('blosc: a split past the end of the frame')
      const part = out.subarray(s * neblock, (s + 1) * neblock)
      if (n === neblock) part.set(src.subarray(off, off + n))
      else if (lz4Block(src.subarray(off, off + n), part) !== neblock) throw new Error('blosc: an lz4 split of the wrong length')
      off += n
    }
    if (tmp) unshuffle(typesize, bsize, tmp, dest.subarray(b * blocksize, b * blocksize + bsize))
  }
  return dest
}

/** blosc's byte unshuffle of one block (`unshuffle_generic`): byte j of item i was at j * items + i; a remainder is copied */
export function unshuffle(typesize: number, blocksize: number, src: Uint8Array, dest: Uint8Array): void {
  const items = Math.floor(blocksize / typesize), rem = blocksize % typesize
  for (let i = 0; i < items; i++) for (let j = 0; j < typesize; j++) dest[i * typesize + j] = src[j * items + i]
  if (rem) dest.set(src.subarray(blocksize - rem, blocksize), blocksize - rem)
}

/**
 * an LZ4 block (the raw block format, `LZ4_decompress_safe`) into `dest`; returns the bytes written. a sequence is a token
 * (literal length, match length), the literals, then a 2-byte offset back into the output and the match, which may overlap
 */
export function lz4Block(src: Uint8Array, dest: Uint8Array): number {
  let ip = 0, op = 0
  const end = src.length
  while (ip < end) {
    const token = src[ip++]
    let lit = token >> 4
    if (lit === 15) { let b: number; do { b = src[ip++]; lit += b } while (b === 255 && ip < end) }
    if (ip + lit > end || op + lit > dest.length) throw new Error('lz4: literals past the end')
    dest.set(src.subarray(ip, ip + lit), op)
    ip += lit; op += lit
    if (ip >= end) break                                  // the last sequence has literals only
    const offset = src[ip] | (src[ip + 1] << 8)
    ip += 2
    if (offset === 0 || offset > op) throw new Error('lz4: an offset before the start')
    let len = token & 15
    if (len === 15) { let b: number; do { b = src[ip++]; len += b } while (b === 255 && ip < end) }
    len += 4
    if (op + len > dest.length) throw new Error('lz4: a match past the end')
    for (let k = 0; k < len; k++, op++) dest[op] = dest[op - offset]
  }
  return op
}
