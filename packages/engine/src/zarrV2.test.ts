// the Zarr v2 reader of cmems-arco: blosc frames numcodecs wrote (fixtures/arco/blosc, made by make_fixture.py) decode to
// the arrays they came from; what the reader does not hold is refused by name; the LZ4 block format and the unshuffle on
// hand-made bytes; the metadata rules
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { bloscDecompress, chunkKey, decodeChunk, itemSize, lz4Block, unshuffle, zarrArrays, type ZArray } from './zarrV2.js'

const BL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'arco', 'blosc')
const frame = (name: string) => new Uint8Array(readFileSync(path.join(BL, `${name}.blosc`)))
const frames = JSON.parse(readFileSync(path.join(BL, 'frames.json'), 'utf8')) as Record<string, { flags: number; typesize: number; nbytes: number; blocksize: number }>

describe('bloscDecompress: frames numcodecs wrote', () => {
  it('lz4 with the byte shuffle, two blocks of which the last is a leftover (as a Copernicus Marine chunk)', () => {
    expect(frames.i2_blocks).toMatchObject({ flags: 0x21, typesize: 2, nbytes: 300_000, blocksize: 262_144 })
    const got = new Int16Array(bloscDecompress(frame('i2_blocks')).buffer)
    expect(got.length).toBe(150_000)
    for (let i = 0; i < got.length; i++) if (got[i] !== ((i * 37) % 3001) - 1500) throw new Error(`item ${i}: ${got[i]}`)
  })
  it('lz4, the byte shuffle and four splits (float32)', () => {
    expect(frames.f4_splits.flags & 0x10).toBe(0)          // split: blosc's forward-compatible default
    const got = new Float32Array(bloscDecompress(frame('f4_splits')).buffer)
    expect(Array.from(got)).toEqual(Array.from({ length: 3000 }, (_, i) => (i % 97) * 0.25 - 12))
  })
  it('lz4 with no shuffle (int32)', () => {
    expect(frames.i4_noshuffle.flags & 0x01).toBe(0)
    expect(Array.from(new Int32Array(bloscDecompress(frame('i4_noshuffle')).buffer))).toEqual(Array.from({ length: 3000 }, (_, i) => (i % 50) - 25))
  })
  it('a plain copy (incompressible bytes)', () => {
    expect(frames.u1_memcpy.flags & 0x02).toBe(0x02)
    expect(Array.from(bloscDecompress(frame('u1_memcpy')))).toEqual(Array.from({ length: 1000 }, (_, i) => Math.imul(i, 2654435761) >>> 24))
  })
  it('refuses zstd and the bit shuffle by name', () => {
    expect(() => bloscDecompress(frame('zstd'))).toThrow('blosc: zstd is not read here (lz4 only)')
    expect(() => bloscDecompress(frame('bitshuffle'))).toThrow('blosc: the bit shuffle is not read here')
  })
  it('refuses a frame shorter than its header', () => {
    expect(() => bloscDecompress(new Uint8Array(8))).toThrow('blosc: a frame shorter than its header')
  })
})

describe('lz4Block: the raw block format', () => {
  it('literals only', () => {
    const out = new Uint8Array(3)
    expect(lz4Block(new Uint8Array([0x30, 1, 2, 3]), out)).toBe(3)
    expect(Array.from(out)).toEqual([1, 2, 3])
  })
  it('a match that overlaps its own output (a run)', () => {
    // 1 literal (7), then a match of 4 + 2 = 6 at offset 1: seven 7s, then the last literals 8, 9
    const src = new Uint8Array([0x12, 7, 1, 0, 0x20, 8, 9])
    const out = new Uint8Array(9)
    expect(lz4Block(src, out)).toBe(9)
    expect(Array.from(out)).toEqual([7, 7, 7, 7, 7, 7, 7, 8, 9])
  })
  it('a literal length past 15 (the 255-continued form)', () => {
    const lits = Array.from({ length: 20 }, (_, i) => i)
    const out = new Uint8Array(20)
    expect(lz4Block(new Uint8Array([0xf0, 5, ...lits]), out)).toBe(20)
    expect(Array.from(out)).toEqual(lits)
  })
  it('an offset before the start is an error, not garbage', () => {
    expect(() => lz4Block(new Uint8Array([0x10, 1, 5, 0, 0x00]), new Uint8Array(10))).toThrow('lz4: an offset before the start')
  })
})

describe('unshuffle', () => {
  it('byte j of item i is at j * items + i; a remainder is copied as it is', () => {
    const src = new Uint8Array([1, 3, 5, 2, 4, 6, 9])      // 3 items of 2 bytes, then 1 byte left over
    const dest = new Uint8Array(7)
    unshuffle(2, 7, src, dest)
    expect(Array.from(dest)).toEqual([1, 2, 3, 4, 5, 6, 9])
  })
})

describe('zarrArrays and decodeChunk', () => {
  const meta = (za: Record<string, unknown>, attrs: Record<string, unknown> = {}) =>
    ({ metadata: { '.zgroup': { zarr_format: 2 }, 'v/.zarray': { zarr_format: 2, shape: [4], chunks: [2], dtype: '<i2', fill_value: 'NaN', order: 'C', filters: null, compressor: null, ...za }, 'v/.zattrs': attrs } })
  it('reads the arrays of a consolidated store with their attributes and axis names', () => {
    const a = zarrArrays(meta({}, { _ARRAY_DIMENSIONS: ['time'], units: 'm' })).get('v')!
    expect(a).toMatchObject({ name: 'v', shape: [4], chunks: [2], dtype: '<i2', compressor: null, separator: '.', dims: ['time'] })
    expect(a.fill).toBeNaN()
    expect(chunkKey(a, [3, 0, 12])).toBe('3.0.12')
  })
  it('refuses Fortran order, filters and a v3 array by name', () => {
    expect(() => zarrArrays(meta({ order: 'F' }))).toThrow('v: order F is not read here (C order only)')
    expect(() => zarrArrays(meta({ filters: [{ id: 'delta' }] }))).toThrow('v: filters are not read here')
    expect(() => zarrArrays(meta({ zarr_format: 3 }))).toThrow('v: zarr_format 3, not 2')
    expect(() => zarrArrays({})).toThrow('not a consolidated Zarr v2 store')
  })
  it('decodes an uncompressed chunk, big-endian too, and refuses a chunk of the wrong length', () => {
    const a: ZArray = { name: 'v', shape: [2], chunks: [2], dtype: '>i2', fill: null, compressor: null, separator: '.', attrs: {}, dims: [] }
    expect(Array.from(decodeChunk(a, new Uint8Array([0x01, 0x02, 0xff, 0xfe])))).toEqual([258, -2])
    expect(Array.from(decodeChunk({ ...a, dtype: '<i2' }, new Uint8Array([0x01, 0x02, 0xff, 0xfe])))).toEqual([513, -257])
    expect(() => decodeChunk(a, new Uint8Array(3))).toThrow('v: a chunk of 3 bytes, expected 4')
    expect(() => decodeChunk({ ...a, compressor: { id: 'zlib' } }, new Uint8Array(4))).toThrow('v: compressor zlib is not read here (blosc or none)')
  })
  it('knows the item size of the dtypes it reads and refuses the rest', () => {
    expect(['|u1', '<i2', '<f4', '<i4', '<f8'].map(itemSize)).toEqual([1, 2, 4, 4, 8])
    expect(() => itemSize('<i8')).toThrow('dtype <i8 is not read here')
  })
})
