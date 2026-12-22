import type { Hill } from '@hart-ski-hill/loader'
import { sunAngleAt, terrainAnalysisRgba } from '@pgmaps/geo-toolkit/terrain/analysis'
import { softenRounding } from '@pgmaps/geo-toolkit/terrain/relief'
import { DEFAULT_MAP_OPTIONS, shadeInstant, type MapOptions } from '@/lib/mapOptions/mapOptions'
import { encodePng } from '@/lib/offlinePacks/png'
import { skiMapDefaults, skiTerrainFilter } from '@/pages/dev-ski-hills/terrainOptions'
import { skiDestinations, type SkiId } from '@/pages/dev-ski-hills/skiDestinations'
import { WINTER_INTERVALS } from '@/pages/dev-ski-hills/winterStyle'
import type { Quad, ReliefGrid } from '../relief/picture'

export function hillOptions(id: SkiId): MapOptions {
  // Wait for a request before opening the planner’s elevation grid on a phone.
  return { ...DEFAULT_MAP_OPTIONS, ...skiMapDefaults(skiDestinations[id].terrainBand), contours: false }
}

/** The hill files keep heights to the nearest decimetre. */
const HEIGHT_STEP = 0.1

/** Keep the UTM grid's four projected corners, including the half-pixel margin.
 * A north-up bounding box would offset the runs from the contours at Revelstoke.
 * Limit work and bridge traffic on Hermes by averaging blocks on the larger hill. */
export function skiGrid({ terrain: t, projection }: Pick<Hill, 'terrain' | 'projection'>) {
  const stride = Math.ceil(Math.max(t.width, t.height) / 384)
  const width = Math.floor(t.width / stride),
    height = Math.floor(t.height / stride)
  const cellSizeMeters = stride * t.pixelSize
  let elevations = t.heights
  if (stride > 1) {
    elevations = new Float32Array(width * height)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        let sum = 0
        for (let j = 0; j < stride; j++) {
          const first = (y * stride + j) * t.width + x * stride
          for (let i = 0; i < stride; i++) sum += t.heights[first + i]
        }
        elevations[y * width + x] = sum / (stride * stride)
      }
  }
  const corner = (x: number, y: number): [number, number] => {
    const { lon, lat } = projection.toLngLat(x * cellSizeMeters - t.pixelSize / 2, y * cellSizeMeters - t.pixelSize / 2)
    return [lon, lat]
  }
  const coordinates: Quad = [corner(0, 0), corner(width, 0), corner(width, height), corner(0, height)]
  const raster = { width, height, cellSizeMeters, elevations }
  // Use the web map's close-up intervals on the small hill and its resort-scale intervals on the large hill.
  const intervals = WINTER_INTERVALS[cellSizeMeters <= 4 ? 16 : 13]
  const step = intervals[0]
  const first = Math.floor(t.minElevation / step)
  const count = Math.ceil(t.maxElevation / step) - first + 1
  const heights = Array.from({ length: count }, (_, i) => (first + i) * step)
  // Averaged blocks have no steps left in them.
  const heightStep = stride > 1 ? 0 : HEIGHT_STEP
  return { raster, coordinates, intervals, heights, heightStep, lowest: t.minElevation, highest: t.maxElevation }
}

type Grid = ReturnType<typeof skiGrid>

/** The hill for the relief views, which would draw the stored decimetre steps as terraces. */
export function skiReliefGrid({ raster, coordinates, heightStep }: Grid): ReliefGrid {
  return { ...raster, elevations: heightStep ? softenRounding(raster, heightStep) : raster.elevations, coordinates }
}

export function analysisPng({ raster }: Grid, options: MapOptions, place: { lng: number; lat: number }, now: Date) {
  const kind = options.terrainAnalysis
  if (!kind) throw Error('Choose a terrain layer.')
  const pixels = terrainAnalysisRgba(kind, raster, {
    filter: skiTerrainFilter(options),
    sun: kind === 'shade' ? sunAngleAt(shadeInstant(options, now), place.lat, place.lng) : undefined,
  })
  return encodePng(pixels, raster.width, raster.height)
}
