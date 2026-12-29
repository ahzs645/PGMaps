import { describe, expect, it } from 'vitest'
import { calculateTravel } from '@/pages/dev-transit/routing'
import type { Connection, Point, TransitData } from '@/pages/dev-transit/types'
import { busScanner } from './busTimes'
import { groupArcs, timesFrom, type Arc } from './network'

/** A repeatable stream of numbers in [0, 1). */
function dice(seed: number) {
  return () => {
    seed = (seed * 48271) % 2147483647
    return seed / 2147483647
  }
}

/** Streets on a grid with buses wandering over it at random. */
function town(seed: number): TransitData {
  const roll = dice(seed)
  const side = 8
  const walkNodes = Array.from(
    { length: side * side },
    (_, i): Point => [-122.8 + (i % side) * 0.006, 53.9 + Math.floor(i / side) * 0.004],
  )
  const walkEdges = walkNodes.map((_, i) =>
    [i % side ? i - 1 : -1, i % side < side - 1 ? i + 1 : -1, i - side, i + side]
      .filter((next) => next >= 0 && next < side * side)
      .map((next): [number, number] => [next, 440]),
  )
  const stops = Array.from({ length: 20 }, (_, i) => {
    const node = Math.floor(roll() * walkNodes.length)
    return { id: String(i), name: `Stop ${i}`, point: walkNodes[node], access: [node, 0] as [number, number] }
  })
  const trips = Array.from({ length: 30 }, (_, i) => ({ id: String(i), pattern: 0 }))
  const connections = trips.flatMap((_, trip) => {
    let time = 36_000 + Math.floor(roll() * 5400)
    let at = Math.floor(roll() * stops.length)
    return Array.from({ length: 6 }, (_, sequence): Connection => {
      const from = at
      const leaves = time
      at = (at + 1 + Math.floor(roll() * (stops.length - 1))) % stops.length
      time += 60 + Math.floor(roll() * 240)
      return [from, at, leaves, time, trip, sequence, roll() > 0.1, roll() > 0.1]
    })
  })
  return {
    schema: 'pg-travel-time-v1',
    meta: {
      referenceDate: '2026-10-07',
      feedStart: '',
      feedEnd: '',
      sourceUrl: '',
      walkMetersPerSecond: 1.25,
      bbox: [-122.81, 53.89, -122.74, 53.94],
    },
    routes: [{ id: '1', number: '1', name: 'One', color: '#000000' }],
    stops,
    patterns: [{ route: 0, headsign: '', points: stops.map((stop) => stop.point), stops: [], shapeIndices: [] }],
    trips,
    connections: connections.sort((a, b) => a[2] - b[2]),
    walkNodes,
    walkEdges,
    transfers: stops.map((stop, i) =>
      stops.flatMap((other, j): [number, number][] => (i !== j && stop.access[0] === other.access[0] ? [[j, 30]] : [])),
    ),
    grid: { cols: 1, rows: 1, cells: [null] },
  }
}

describe('busScanner', () => {
  it.each([1, 2, 3, 4, 5])('agrees with the transit page’s own router in made-up town %i', (seed) => {
    const data = town(seed)
    const streets = groupArcs(
      data.walkNodes.length,
      data.walkEdges.flatMap((edges, from) => edges.map(([to, metres]): Arc => [from, to, metres / 1.25])),
    )
    const scan = busScanner(data)
    for (const start of [0, 27, 63])
      for (const departure of [36_000, 38_000]) {
        const onFoot = timesFrom(streets, [[start, 0]])
        const access = Float64Array.from(data.stops, (stop) => onFoot[stop.access![0]])
        const { stopMinutes } = calculateTravel(data, {
          from: data.walkNodes[start],
          to: null,
          departure,
          bus: true,
          heatFrom: 'from',
        })
        const arrival = scan(access, departure, 86_400)
        // The page adds the walk from the last stop, so add it here too.
        const total = timesFrom(
          streets,
          data.stops.map((stop, i): [number, number] => [stop.access![0], arrival[i] - departure]),
        )
        stopMinutes.forEach((minutes, stop) =>
          expect(total[data.stops[stop].access![0]] / 60, `stop ${stop}`).toBeCloseTo(minutes ?? Infinity, 4),
        )
      }
  })
  it('refuses a timetable out of order', () => {
    const data = town(1)
    expect(() => busScanner({ ...data, connections: [...data.connections].reverse() })).toThrow('time order')
  })
})
