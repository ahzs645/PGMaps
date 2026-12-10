/**
 * The browser's half of reading a raster source (`src/lib/rasterSources/read.ts`): `fetch` with no
 * credentials, remote GeoTIFFs opened by byte range with their headers kept (`RASTER_FILES_KEPT`),
 * a file that is not there (404, 403) answered once as missing, picked files read through `Blob`
 * slices, and LERC tiles decoded with `lerc`. A host that refuses the page (no CORS headers) is
 * named as that, not as a broken file.
 */
import { addDecoder, BaseDecoder, fromCustomClient, type BaseClient, type GeoTIFF } from 'geotiff'
import { registerGeoTiffDecoders, type GeoTiffRegistry } from '@/lib/geotiff/decoders'
import { blobTiff } from '@/lib/geotiffBlob'
import type { ReadDeps, TiffFile } from '@/lib/rasterSources/read'

// ZSTD, LERC's no-data mask and a plain refusal for LZMA, before any file is read.
registerGeoTiffDecoders({ addDecoder, BaseDecoder } as unknown as GeoTiffRegistry)

/** Remote GeoTIFF headers kept open: a view crosses a few files, a pan reaches their neighbours. */
export const RASTER_FILES_KEPT = 16

/** The host answered, but would not let this page read the file. */
export class RasterHostRefused extends Error {
  constructor(url: string) {
    const host = (() => {
      try {
        return new URL(url).host
      } catch {
        return url
      }
    })()
    super(
      `${host} did not let this page read the file: it sends no CORS headers, or it is offline. Download the file and load it from your computer instead.`,
    )
    this.name = 'RasterHostRefused'
  }
}

const files = new Map<string, Promise<GeoTIFF | null>>()

function client(url: string) {
  const state = { missing: false }
  const request = async ({ headers, signal }: { headers?: HeadersInit; signal?: AbortSignal } = {}) => {
    let response: Response
    try {
      response = await fetch(url, { headers, credentials: 'omit', signal })
    } catch (error) {
      if ((error as { name?: string })?.name === 'AbortError') throw error
      throw new RasterHostRefused(url)
    }
    if (response.status === 404 || response.status === 403) state.missing = true
    return {
      get ok() {
        return response.ok
      },
      get status() {
        return response.status
      },
      getHeader: (name: string) => response.headers.get(name) ?? '',
      getData: () => response.arrayBuffer(),
    }
  }
  return { url, state, request }
}

/** Opens a remote GeoTIFF, or resolves null where no file is there. */
function openUrl(url: string): Promise<TiffFile | null> {
  // A signed URL's token changes; the file does not.
  const key = url.split('?')[0]
  let file = files.get(key)
  if (file) {
    files.delete(key)
    files.set(key, file)
    return file as unknown as Promise<TiffFile | null>
  }
  const c = client(url)
  file = fromCustomClient(c as unknown as BaseClient, { allowFullFile: false, blockSize: 65536, cacheSize: 128 }).catch(
    (error) => {
      if (c.state.missing) return null
      if (files.get(key) === file) files.delete(key)
      throw error
    },
  )
  files.set(key, file)
  while (files.size > RASTER_FILES_KEPT) files.delete(files.keys().next().value!)
  return file as unknown as Promise<TiffFile | null>
}

export function rasterDeps(signal?: AbortSignal): ReadDeps {
  return {
    fetch: (input, init) => fetch(input, { credentials: 'omit', ...init }),
    openUrl: (url) => openUrl(url),
    openFile: async (file) => (await blobTiff(file)) as unknown as TiffFile,
    decodeLerc: async (bytes) => {
      const { default: Lerc } = await import('lerc')
      const decoded = Lerc.decode(bytes)
      return { pixels: decoded.pixels[0], mask: decoded.mask ?? null }
    },
    signal,
  }
}
