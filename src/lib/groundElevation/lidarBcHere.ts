/**
 * The 1 m ground files LidarBC lists under a view. Its server does not let another website read them,
 * so they are links: the person downloads one and adds it. Only the view's box is sent.
 */
import { areaTilesRequest, parseAreaTiles } from '@/lib/lidar/lidarBcArea'
import { productById } from '@/lib/lidar/bcLidarIndex'

export interface LidarBcFile {
  name: string
  sheet: string
  year: number
  url: string
  /** Megabytes, about. */
  mb: number | null
}
/** More than this and the view is too wide to choose from. */
export const MOST_FILES = 12
const FILE_URL = /^https:\/\/nrs\.objectstore\.gov\.bc\.ca\/gdwuts\/.+\.tiff?$/i

export async function lidarBcHere(
  [west, south, east, north]: [number, number, number, number],
  fetcher: typeof fetch,
  signal?: AbortSignal,
): Promise<LidarBcFile[]> {
  const ring = [
    [west, north],
    [east, north],
    [east, south],
    [west, south],
    [west, north],
  ].map(([lng, lat]): [number, number] => [Number(lng.toFixed(5)), Number(lat.toFixed(5))])
  const lists = await Promise.all(
    (['dem2500', 'dem20000'] as const).map(async (id) => {
      const product = productById(id)!
      const { url, body } = areaTilesRequest(product, ring)
      const response = await fetcher(url, { method: 'POST', body, signal, credentials: 'omit' })
      if (!response.ok) throw Error(`HTTP ${response.status}`)
      return parseAreaTiles(await response.json()).tiles.flatMap(({ properties }) => {
        const { s3Url, filename, maptile, year } = properties as unknown as Record<string, unknown>
        if (typeof s3Url !== 'string' || !FILE_URL.test(s3Url)) return []
        return [
          {
            name: String(filename || s3Url.split('/').at(-1)),
            sheet: String(maptile ?? ''),
            year: Number(year),
            url: s3Url,
            mb: product.medianBytes ? Math.round(product.medianBytes / 1e6) : null,
          },
        ]
      })
    }),
  )
  return lists.flat().sort((a, b) => b.year - a.year)
}
