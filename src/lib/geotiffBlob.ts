/**
 * A GeoTIFF read from a local file through `Blob` slices, so geotiff reads it the way it reads a COG:
 * only the header and the strips or tiles a window crosses. A 618 MB LidarBC 1:20,000 sheet costs only
 * the rows asked for. geotiff's own `fromBlob` needs the browser's `FileReader`; `Blob.slice` works in a
 * worker, a page and the tests alike. Moved from the road designer's `localDemWindow.ts` so the LiDAR
 * coverage page measures downloaded files through the same reader.
 *
 * No DOM and no network: the file is passed in.
 */
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'

export async function blobTiff(file: Blob) {
  const { BaseClient, fromCustomClient } = await openGeoTiffModule()
  class BlobClient extends BaseClient {
    async request(options?: { headers?: HeadersInit }) {
      const range = /bytes=(\d+)-(\d+)/.exec(new Headers(options?.headers).get('Range') ?? '')
      const start = range ? Number(range[1]) : 0,
        end = Math.min(file.size - 1, range ? Number(range[2]) : file.size - 1)
      const data = await file.slice(start, end + 1).arrayBuffer()
      const headers: Record<string, string> = { 'content-range': `bytes ${start}-${end}/${file.size}` }
      // geotiff's BaseResponse declares its abstract status getter as void.
      return {
        ok: true,
        status: 206,
        getHeader: (name: string) => headers[name.toLowerCase()],
        getData: () => Promise.resolve(data),
      } as unknown as import('geotiff').BaseResponse
    }
  }
  return fromCustomClient(new BlobClient('local-file'), { allowFullFile: false, blockSize: 65536, cacheSize: 64 })
}
