/**
 * One area's streets as a file held in memory, for a browser: Explorer's field projects and trips.
 * Field writes the same transfer to disk (`apps/mobile/src/offline/files.ts`).
 */
import type { MapBounds } from '../mapApps/places'
import { checkProjectMap, type StreetMap } from './projectMaps'
import type { StreetPolygon } from './streetPolygon'
import { MAX_BYTES, type Detail } from './streetTiles'
import { fontRanges, transfer, type Progress } from './streetTransfer'

export async function downloadStreets(
  area: { bounds: MapBounds; polygon?: StreetPolygon; detail: Detail; name: string },
  fetcher: (input: string, init?: RequestInit) => Promise<Response>,
  signal: AbortSignal,
  onProgress: (progress: Progress) => void,
): Promise<StreetMap> {
  const fonts: Uint8Array[] = []
  const chunks: Uint8Array[] = []
  const { bounds, polygon, detail, name } = area
  const { bytes } = await transfer(
    { selection: { bounds, polygon, places: [] }, name, includeData: false, zoom: detail },
    {
      async get(url) {
        const response = await fetcher(url, { signal, credentials: 'omit' })
        if (!response.ok || Number(response.headers.get('content-length')) > MAX_BYTES)
          throw Error('Cannot download streets. Check your connection and try a smaller area.')
        return new Uint8Array(await response.arrayBuffer())
      },
      async append(data) {
        chunks.push(data)
      },
      async write(file, data) {
        fonts[fontRanges.indexOf(file.replace('.pbf', ''))] = data
      },
      async finish(prefix) {
        chunks[0] = prefix
      },
    },
    signal,
    onProgress,
  )
  const tiles = new Uint8Array(bytes - fonts.reduce((sum, font) => sum + font.length, 0))
  let offset = 0
  for (const chunk of chunks) {
    tiles.set(chunk, offset)
    offset += chunk.length
  }
  const map: StreetMap = { kind: 'streets', name, tiles, fonts }
  checkProjectMap(map)
  return map
}
