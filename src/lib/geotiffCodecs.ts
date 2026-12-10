/**
 * Loads the encoders `writeGeoTiff` takes from outside (`TiffCodecs`): ZSTD is
 * `@bokuweb/zstd-wasm`, about 250 kB of WebAssembly, fetched only when a ZSTD format is chosen.
 * Works on the page and in a worker. The package finds its file with `new URL(…, import.meta.url)`,
 * so it is kept out of Vite's dependency pre-bundling (`optimizeDeps.exclude`); Node reads it from disk.
 */
import { usesZstd, type TiffCodecs, type TiffFormat } from '@/lib/geotiff/writeGeoTiff'

let zstd: Promise<NonNullable<TiffCodecs['zstd']>> | null = null

function loadZstd() {
  zstd ??= import('@bokuweb/zstd-wasm')
    .then(async (lib) => {
      await lib.init()
      return (bytes: Uint8Array, level: number) => lib.compress(bytes, level)
    })
    .catch((error: unknown) => {
      zstd = null
      throw error
    })
  return zstd
}

/** The encoders a format needs, loaded once per page or worker. */
export async function loadTiffCodecs(format: TiffFormat): Promise<TiffCodecs> {
  return usesZstd(format) ? { zstd: await loadZstd() } : {}
}
