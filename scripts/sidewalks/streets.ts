import type { MainStreets } from '../../src/lib/sidewalks/areaMeasures'
import { PointIndex } from '../../src/lib/cityAccess/geo'
import type { CityAccess } from '../../src/lib/cityAccess/types'
import { readFeatures } from '../city-access/inputs'
import type { Projection } from './ground'

type LonLat = [number, number]
export type Config = {
  id: string
  name: string
  release: string
  bbox: [number, number, number, number]
  utm: number
  sidewalks: string
  walkways: string
  roads: string
  roadClasses: number[]
  crossings: string
  stops: string
  openStreetMap: string
  people: string
  visits: string
  /** A survey on foot, where the city has one. */
  survey?: string
  surfaces: Record<string, string>
  /** People within 400 m for a street without a sidewalk to count. */
  lived: number
  labels: { sidewalks: string; crossings: string; census: string }
}
export const lines = ({ geometry }: GeoJSON.Feature): LonLat[][] => {
  const parts =
    geometry.type === 'LineString'
      ? [geometry.coordinates]
      : geometry.type === 'MultiLineString'
        ? geometry.coordinates
        : []
  return parts.map((line) => line.map(([lon, lat]) => [lon, lat] as LonLat)).filter((line) => line.length > 1)
}

/** A line's points every metre in UTM, and the unit vector across it at each. */
export function stations(line: LonLat[], { forward }: Projection) {
  const points = line.map((point) => forward(point) as LonLat)
  const at: { x: number; y: number; across: LonLat }[] = []
  let next = 0
  for (let i = 1; i < points.length; i++) {
    const [dx, dy] = [points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]]
    const length = Math.hypot(dx, dy)
    for (; next < length; next++)
      at.push({
        x: points[i - 1][0] + (dx * next) / length,
        y: points[i - 1][1] + (dy * next) / length,
        across: [-dy / length, dx / length],
      })
    next -= length
  }
  return at
}

const active = ({ properties }: GeoJSON.Feature) => properties?.LifeCycleStatus === 'ACT'

/**
 * Points every 10 m along each main street where people live. A street has a sidewalk there when one of the
 * listed ones runs within 25 m of its middle.
 */
export function mainStreets(
  config: Pick<Config, 'sidewalks' | 'roads' | 'roadClasses' | 'lived'>,
  blocks: Pick<CityAccess['blocks'], 'center' | 'people'>,
  projection: Projection,
): { name: string; points: MainStreets }[] {
  const every = (line: LonLat[], metres: number) =>
    stations(line, projection)
      .filter((_, i) => i % metres === 0)
      .map(({ x, y }) => projection.inverse([x, y]) as LonLat)
  const homes = new PointIndex(blocks.center)
  const lived = (point: LonLat) =>
    homes.within(point, 400).reduce((sum, { index }) => sum + blocks.people[index], 0) >= config.lived
  const listed = new PointIndex(
    readFeatures(config.sidewalks)
      .filter(active)
      .flatMap((feature) => lines(feature).flatMap((line) => every(line, 5))),
  )
  return readFeatures(config.roads)
    .filter((road) => active(road) && config.roadClasses.includes(road.properties?.RoadClass))
    .flatMap((road) =>
      lines(road).map((line) => ({
        name: String(road.properties?.FullName).trim(),
        // Country roads are left out: a place counts where enough people live within 400 m.
        points: every(line, 10)
          .filter(lived)
          .map((point) => ({ point, sidewalk: listed.within(point, 25).length > 0 })),
      })),
    )
}
