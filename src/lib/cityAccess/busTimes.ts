import type { TransitData } from '@/pages/dev-transit/types'

/**
 * Arrival times at every stop for one departure, by connection scan. The same rules as the map at
 * `/dev/transit` (a minute to board, transfers on foot, no change of vehicle mid-trip) without the
 * journey it records, so a whole city can be run for every minute of a morning. `busTimes.test.ts`
 * holds the two to the same answers.
 */
export function busScanner(data: Pick<TransitData, 'connections' | 'trips' | 'transfers' | 'stops' | 'meta'>) {
  const { connections } = data
  for (let i = 1; i < connections.length; i++)
    if (connections[i][2] < connections[i - 1][2]) throw new Error('The timetable’s connections are not in time order.')
  // Columns, since a city's build reads them billions of times.
  const [froms, tos, leaving, reaching, trips] = [0, 1, 2, 3, 4].map((column) =>
    Int32Array.from(connections, (connection) => connection[column] as number),
  )
  const pickups = Uint8Array.from(connections, (connection) => Number(connection[6]))
  const dropoffs = Uint8Array.from(connections, (connection) => Number(connection[7]))
  const speed = data.meta.walkMetersPerSecond
  const transfers = data.transfers.map((list) => list.map(([stop, metres]) => [stop, metres / speed] as const))
  const boarded = new Int32Array(data.trips.length).fill(-1)
  const arrival = new Float64Array(data.stops.length)
  let run = 0

  const first = (departure: number) => {
    let low = 0
    let high = connections.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (leaving[middle] < departure) low = middle + 1
      else high = middle
    }
    return low
  }

  /** `access` is seconds on foot from the origin to each stop. The array returned is reused by the next call. */
  return (access: Float64Array, departure: number, horizon: number): Float64Array => {
    run++
    for (let i = 0; i < arrival.length; i++) arrival[i] = departure + access[i]
    for (let i = first(departure); i < connections.length; i++) {
      if (leaving[i] > departure + horizon) break
      if (boarded[trips[i]] !== run) {
        if (!pickups[i] || arrival[froms[i]] + 60 > leaving[i]) continue
        boarded[trips[i]] = run
      }
      const to = tos[i]
      const reaches = reaching[i]
      if (!dropoffs[i] || reaches >= arrival[to]) continue
      arrival[to] = reaches
      for (const [stop, seconds] of transfers[to])
        if (reaches + seconds < arrival[stop]) arrival[stop] = reaches + seconds
    }
    return arrival
  }
}
