import type { LineString } from 'geojson'
import proj4 from 'proj4'
import { gapWait, signalWait } from '../../src/lib/cityAccess/crossings'
import type { LonLat } from '../../src/lib/cityAccess/types'
import { along, PointIndex } from '../../src/lib/cityAccess/geo'
import { readFeatures, readJson, type CityConfig } from './inputs'

/** How far apart the city's street lines and the networks drawn from them, or from OpenStreetMap, can be. */
const SAME_STREET = 20
const SAME_JUNCTION = 30

/** What the city's own street data says at a point: how busy the street is and whether it is ploughed first. */
export function cityStreets({ inputs, crossings, winter }: CityConfig) {
  const spots: LonLat[] = []
  const found: { rank: number; cleared: boolean }[] = []
  const cleared = new Set(winter.clearedFirst)
  for (const { geometry, properties } of readFeatures(inputs.roads)) {
    const street = {
      rank: crossings.streets.findIndex(({ roadClass }) => roadClass === String(properties?.RoadClass)) + 1,
      cleared: cleared.has(String(properties?.RemovalPriority)),
    }
    for (const spot of along((geometry as LineString).coordinates as LonLat[], 10)) {
      spots.push(spot)
      found.push(street)
    }
  }
  const index = new PointIndex(spots)
  const nowhere = { rank: 0, cleared: false }
  return (point: LonLat) => {
    const nearest = index.within(point, SAME_STREET)[0]
    return nearest ? found[nearest.index] : nowhere
  }
}

/** Seconds waited to cross a street of each rank at a point, by what is there: a signal, a marked crossing or neither. */
export function crossingWaits({ inputs, crossings }: CityConfig) {
  const { signal, markedSeconds, mostSeconds } = crossings
  const spots = (keep: (properties: Record<string, unknown>) => boolean) =>
    new PointIndex(
      readFeatures(inputs.crossings).flatMap(({ geometry, properties }) =>
        geometry.type === 'Point' && keep(properties ?? {}) ? [geometry.coordinates as LonLat] : [],
      ),
    )
  const signals = spots(({ crossing_type }) => crossing_type === 'traffic_signals')
  const marked = spots(({ crossing_type }) => /^(uncontrolled|marked|zebra)$/.test(String(crossing_type)))
  const signalled = new PointIndex(
    readJson<{ geometry: { x: number; y: number } }[]>(inputs.signals.path).map(
      ({ geometry: { x, y } }) => proj4(inputs.signals.projection, 'WGS84', [x, y]) as LonLat,
    ),
  )
  const gaps = crossings.streets.map((street) => Math.min(gapWait(street), mostSeconds))
  const atSignal = signalWait(signal.cycleSeconds, signal.walkSeconds)
  return (point: LonLat, rank: number) => {
    const gap = gaps[rank - 1]
    if (marked.within(point, SAME_JUNCTION).length) return Math.min(gap, markedSeconds)
    const lights = signals.within(point, SAME_JUNCTION).length || signalled.within(point, SAME_JUNCTION).length
    return lights ? Math.min(gap, atSignal) : gap
  }
}
