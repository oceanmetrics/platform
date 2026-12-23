// the decompressors beyond hyparquet's own snappy (map 0.9.0: moved out of parquetFile.ts, unchanged, so a reader that only
// needs a footer, the colour scale's `./scale/read`, opens a range file without fzstd and loads this only when it reads columns)
import { decompress } from 'fzstd'
import type { Compressors } from 'hyparquet'

/** the decompressors the release needs beyond hyparquet's own snappy: ZSTD */
export const COMPRESSORS: Compressors = {
  ZSTD: (input: Uint8Array, outputLength: number) => decompress(input, new Uint8Array(outputLength)),
}
