import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { decodeRoadNetwork, nearestRoadNode, roadRoutes } from '@pgmaps/geo-toolkit/calculations'
import { answerTrip } from './questions'
import {
  arcSeconds,
  gradeRating,
  lineBetween,
  planRoute,
  routeLabel,
  steepRoads,
  vehicleById,
  VEHICLES,
  type PlannedRoute,
} from './roads'
import { arrivalDates, EXAMPLE_TRIP, formatDrive, insertStop, removeStop, setNights, tripNights } from './trip'

const packed = gunzipSync(readFileSync('public/data/trip-planner/roads-bc.bin.gz'))
const network = decodeRoadNetwork(
  packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength) as ArrayBuffer,
)
const node = (index: number) => {
  const { longitude, latitude } = EXAMPLE_TRIP.stops[index]
  const found = nearestRoadNode(network, [longitude, latitude])
  if (!found) throw new Error('No road')
  return found
}

describe('the example trip on the BC network', () => {
  it('starts every leg beside a road', () => {
    for (let i = 0; i < EXAMPLE_TRIP.stops.length; i++)
      expect(node(i).distanceKm, EXAMPLE_TRIP.stops[i].name).toBeLessThan(3)
  })

  it('finds a believable way for every leg, and tells its alternatives apart', () => {
    const vehicle = vehicleById('motorhome')
    const seconds = arcSeconds(network, vehicle)
    let total = 0
    for (let i = 1; i < EXAMPLE_TRIP.stops.length; i++) {
      const { routes } = roadRoutes(network, node(i - 1).node, node(i).node, (arc) => seconds[arc])
      const planned = routes.map((route) => planRoute(network, route.arcs, seconds, vehicle))
      expect(planned.length).toBeGreaterThan(0)
      const best = planned[0]
      total += best.metres
      const speed = best.metres / 1000 / (best.seconds / 3600)
      expect(speed, EXAMPLE_TRIP.stops[i].name).toBeGreaterThan(45)
      expect(speed, EXAMPLE_TRIP.stops[i].name).toBeLessThan(98)
      // A numbered highway over a kilometre does not climb a cliff.
      expect(best.steepest, EXAMPLE_TRIP.stops[i].name).toBeLessThan(0.12)
      expect(best.stretches.reduce((sum, s) => sum + s.metres, 0)).toBeCloseTo(best.metres, -2)
      const labels = planned.map((route) => routeLabel(route, planned))
      expect(new Set(labels).size, labels.join(' | ')).toBe(labels.length)
    }
    // OSRM drives the same loop in 2,233 km.
    expect(total / 1000).toBeGreaterThan(2000)
    expect(total / 1000).toBeLessThan(2500)
  })

  it('finds the hills', () => {
    const steep = steepRoads(network, 0.06).features
    const coquihalla = steep.filter((f) => f.properties?.name === 'Hwy 5')
    expect(coquihalla.length).toBeGreaterThan(3)
    for (const feature of steep) expect(feature.geometry.coordinates.length).toBeGreaterThan(1)
  })
})

describe('ratings', () => {
  it('calls the same hill harder with a trailer than without, up or down', () => {
    const ratings = VEHICLES.map((vehicle) => gradeRating(-0.056, vehicle))
    expect(ratings).toEqual(['care', 'care', 'hard'])
    expect(gradeRating(0.02, VEHICLES[2])).toBe('easy')
    expect(gradeRating(0.1, VEHICLES[0])).toBe('severe')
  })

  it('cuts a line at distances along it', () => {
    expect(
      lineBetween(
        [
          [0, 0],
          [1, 0],
          [2, 0],
        ],
        [0, 100, 200],
        50,
        150,
      ),
    ).toEqual([
      [0.5, 0],
      [1, 0],
      [1.5, 0],
    ])
  })
})

describe('trips', () => {
  it('moves every later date when a stay changes', () => {
    const dates = arrivalDates(EXAMPLE_TRIP)
    expect(dates.slice(0, 3)).toEqual(['2027-07-03', '2027-07-03', '2027-07-04'])
    const longer = arrivalDates(setNights(EXAMPLE_TRIP, 'ten-mile', 3))
    expect(longer[1]).toBe(dates[1])
    expect(longer[2]).toBe('2027-07-06')
    expect(tripNights(EXAMPLE_TRIP)).toBe(10)
  })

  it('puts a new stop where it is least out of the way', () => {
    const quesnel = { id: 'q', name: 'Williams Lake', detail: '', longitude: -122.14, latitude: 52.13, nights: 1 }
    expect(insertStop(EXAMPLE_TRIP, quesnel).stops[2].id).toBe('q')
    expect(removeStop(insertStop(EXAMPLE_TRIP, quesnel), 'q')).toEqual(EXAMPLE_TRIP)
  })

  it('writes a drive as people say it', () => {
    expect([59 * 60, 3600, 7500].map(formatDrive)).toEqual(['59 min', '1 h', '2 h 5 min'])
  })
})

describe('questions about the trip', () => {
  const route = (metres: number, seconds: number, steepest: number, ferry = false) =>
    ({ metres, seconds, steepest, ferry, rating: 'hard' }) as unknown as PlannedRoute
  const trip = { ...EXAMPLE_TRIP, stops: EXAMPLE_TRIP.stops.slice(0, 4) }
  const routes = [route(100_000, 5400, 0.04), route(180_000, 9000, 0.09), route(150_000, 7200, 0.05, true)]

  it('answers from the plan and points at the leg', () => {
    expect(answerTrip('Which day is the longest?', trip, routes)).toMatchObject({ leg: 1 })
    expect(answerTrip('Where is it steepest?', trip, routes).text).toContain('9.0%')
    expect(answerTrip('Are there ferries?', trip, routes)).toMatchObject({ leg: 2 })
    expect(answerTrip('How long is the trip?', trip, routes).text).toContain('430 km')
    expect(answerTrip('When do we get to Monck?', trip, routes)).toMatchObject({ leg: 2 })
  })

  it('says what is missing, and what it cannot answer', () => {
    expect(answerTrip('How far is it?', trip, [routes[0], null, null]).text).toContain('2 legs are not worked out yet')
    expect(answerTrip('How long?', trip, [null, null, null]).text).toContain('No leg')
    expect(answerTrip('What should I cook?', trip, routes).text).toContain('not something the plan can answer')
  })
})
