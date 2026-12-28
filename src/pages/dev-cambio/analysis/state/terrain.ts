// Browser capability. The toolkit owns Terrarium transport, cancellation, PNG decoding and tile reuse.
import * as Effect from 'effect/Effect'
import { readFamily, notAsked } from '@/lib/state/reads'
import {
  loadElevationGrid,
  demResolutionMeters,
  lngLatToWorldPixel,
  demTileRange,
  worldPixelToLngLat,
} from '@pgmaps/geo-toolkit/terrain'
import { assetLines, terrainCredits, type Study } from '../model'
import type { Drainage } from '@pgmaps/geo-toolkit/hydrology-analysis'

export function terrainWindow([lng, lat]: [number, number]) {
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lat) > 84 || Math.abs(lng) > 179.9)
    throw new Error('Move the map away from the date line and polar regions.')
  const zoom = 12,
    width = 224,
    height = 224
  const [x, y] = lngLatToWorldPixel(lng, lat, zoom)
  const pixelX = Math.floor(x) - width / 2,
    pixelY = Math.floor(y) - height / 2
  const [west, north] = worldPixelToLngLat(pixelX - 1, pixelY - 1, zoom)
  const [east, south] = worldPixelToLngLat(pixelX + width + 1, pixelY + height + 1, zoom)
  return {
    width,
    height,
    cellM: demResolutionMeters(lat, zoom),
    origin: { zoom, pixelX, pixelY },
    range: demTileRange([west, south, east, north], zoom),
  }
}

export async function terrainStudy(
  center: [number, number],
  signal: AbortSignal,
  load = loadElevationGrid,
): Promise<Study> {
  const { origin, width, height, cellM, range } = terrainWindow(center)
  const { grid, missingTileCount } = await load({ range, signal })
  if (missingTileCount) throw new Error('Incomplete terrain coverage. Move the map or retry.')
  const elevationM = Array.from({ length: width * height }, (_, i) =>
    grid.elevationAtWorldPixel(origin.pixelX + (i % width) + 0.5, origin.pixelY + Math.floor(i / width) + 0.5),
  )
  if (elevationM.some((v) => !Number.isFinite(v))) throw new Error('Incomplete terrain elevations.')
  return {
    name: 'Terrain · ' + center[1].toFixed(4) + ', ' + center[0].toFixed(4),
    origin,
    grid: { width, height, cellM, elevationM },
    thresholdM2: Math.round(300 * cellM * cellM),
    assets: [],
  }
}

export const idleTerrain = notAsked<Study, Error>('cambio:terrain-idle')
export const terrainAtom = readFamily('cambio:terrain', (center: [number, number]) =>
  Effect.tryPromise({
    try: (signal) => terrainStudy(center, signal),
    catch: (e) => (e instanceof Error ? e : new Error(String(e))),
  }).pipe(Effect.timeout('30 seconds')),
)

export function projectAssets(study: Study, text: string) {
  const origin = study.origin
  if (!origin) throw new Error('Choose a map terrain window first.')
  return assetLines(text, (lng, lat) => {
    const [x, y] = lngLatToWorldPixel(lng, lat, origin.zoom)
    return [(x - origin.pixelX) * study.grid.cellM, (y - origin.pixelY) * study.grid.cellM]
  })
}

export function streamsGeoJSON(
  study: Study,
  lines: { cells: number[]; order: number }[],
  flow: Pick<Drainage, 'areaM2' | 'edge'>,
) {
  const origin = study.origin
  if (!origin) throw new Error('A geographic origin is required.')
  const { width, cellM, elevationM } = study.grid
  const point = (i: number) => [
    ...worldPixelToLngLat(origin.pixelX + (i % width) + 0.5, origin.pixelY + Math.floor(i / width) + 0.5, origin.zoom),
    elevationM[i],
  ]
  return {
    type: 'FeatureCollection',
    source: 'Derived D8 lines · Terrarium terrain tiles from AWS Open Data. Screening only.',
    terrainCredits,
    features: lines.map(({ cells, order }) => {
      const start = cells[0],
        end = cells[cells.length - 1]
      const last = cells[cells.length - 2]
      const edgeAffected = Boolean(flow.edge[last])
      const inGridKm2 = flow.areaM2[last] / 1e6
      let lengthM = 0
      for (let i = 1; i < cells.length; i++)
        lengthM +=
          cellM *
          Math.hypot(
            (cells[i] % width) - (cells[i - 1] % width),
            Math.floor(cells[i] / width) - Math.floor(cells[i - 1] / width),
          )
      return {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: cells.map(point) },
        properties: {
          id: 'DEM-' + start,
          name: edgeAffected ? 'Derived channel · catchment may be clipped' : 'Derived channel',
          order,
          lengthM,
          gradientPct: (100 * (elevationM[start] - elevationM[end])) / lengthM,
          edgeAffected,
          inGridKm2,
          upstreamKm2: edgeAffected ? null : inGridKm2,
        },
      }
    }),
  }
}
