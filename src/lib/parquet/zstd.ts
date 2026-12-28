/**
 * Parquet's decompressor for the browser: ZSTD through `zstddec` (MIT AND BSD-3-Clause, already the
 * GeoTIFF reader's), loaded on first use. Other codecs are refused with their number.
 */
import type { Decompress } from './parquetPages'
import { Codec } from './parquetMeta'

let decoder: Promise<{ decode(bytes: Uint8Array, size?: number): Uint8Array }> | null = null

export const decompressParquet: Decompress = async (codec, input, size) => {
  if (codec !== Codec.ZSTD) throw Error(`Parquet compression ${codec} is not supported (ZSTD is).`)
  decoder ??= import('zstddec').then(async ({ ZSTDDecoder }) => {
    const d = new ZSTDDecoder()
    await d.init()
    return d
  })
  return (await decoder).decode(input, size)
}
