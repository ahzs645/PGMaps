/**
 * Heights along a line from the finest ground there is (Mapterhorn, about 1.4 m cells at Prince George),
 * for a cross-section of a bank or a ditch. DOM-free: the reader of ground windows is passed in.
 */
import { lngLatToMercator } from '@pgmaps/geo-toolkit/terrain'
import type { GroundWindow } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import { groundElevationAt } from '@pgmaps/geo-toolkit/terrain/ground-block'
import { distanceKm } from '@pgmaps/geo-toolkit/calculations/geo'
import type { ElevationSampler } from '@/lib/routeTools/elevation'

/** The longest line read, metres: past it the cells would be too coarse to call it a section. */
export const FINE_PROFILE_MAX_METRES = 4000

export type GroundReader = (
  center: readonly [lng: number, lat: number],
  radiusMeters: number,
  options: { signal?: AbortSignal; maxCells?: number },
) => Promise<GroundWindow | null>

/** The cell a place falls in, as a fraction: whole numbers are cell centres. */
export function groundCellAt(window: Pick<GroundWindow, 'bounds' | 'width' | 'height'>, lng: number, lat: number) {
  const [west, south, east, north] = window.bounds
  const [x0, y0] = lngLatToMercator(west, north)
  const [x1, y1] = lngLatToMercator(east, south)
  const [x, y] = lngLatToMercator(lng, lat)
  return [((x - x0) / (x1 - x0)) * window.width - 0.5, ((y - y0) / (y1 - y0)) * window.height - 0.5] as const
}

export function fineGroundSampler(read: GroundReader, credit: string): ElevationSampler {
  return {
    backend: 'dem-tiles',
    credit,
    resolutionMetres: 1.4,
    async sample(points, signal) {
      if (!points.length) return []
      const lngs = points.map(([lng]) => lng)
      const lats = points.map(([, lat]) => lat)
      const center: [number, number] = [
        (Math.min(...lngs) + Math.max(...lngs)) / 2,
        (Math.min(...lats) + Math.max(...lats)) / 2,
      ]
      const reach = Math.max(...points.map((point) => distanceKm(center, point as [number, number]))) * 1000
      if (reach * 2 > FINE_PROFILE_MAX_METRES * 1.05)
        throw Error(`Keep the line under ${FINE_PROFILE_MAX_METRES / 1000} km to read the fine ground.`)
      const window = await read(center, reach + 10, { signal, maxCells: 3000 })
      if (!window) throw Error('There is no ground to read here.')
      return points.map(([lng, lat]) => groundElevationAt(window, ...groundCellAt(window, lng, lat)))
    },
  }
}
