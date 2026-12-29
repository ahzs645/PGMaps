/**
 * The same run again and again, to see how far an answer moves with what is not known. A spread of these is not a
 * margin of error on the creek: it only covers what was varied. Free of DOM access.
 */
import { seededRandom } from '@/lib/seededRandom'
import type { Network } from './network'
import { runStorage, type StorageOptions } from './storage'
import { runTransport, summarize, type Release, type TransportOptions } from './transport'
import { normalFlow } from './water'
import { inventory, zonesBetween, ZONES } from './zones'

export interface Draw {
  discharge: number
  roughness: number
  meanTravel: number
  exited: number
}

/** Discharge and roughness each drawn evenly within ± `spread` of the run's own. */
export function drawTransport(
  network: Network,
  discharge: number,
  roughness: number,
  release: Release,
  options: TransportOptions,
  { draws, spread }: { draws: number; spread: number },
): Draw[] {
  const random = seededRandom(options.seed)
  const around = (value: number) => value * (1 + spread * (2 * random() - 1))
  return Array.from({ length: draws }, (_, draw) => {
    const [q, n] = [around(discharge), around(roughness)]
    const run = runTransport(network, normalFlow(network, q, n), release, {
      ...options,
      frames: 2,
      seed: options.seed + draw,
    })
    const { meanTravel, exited } = summarize(run)
    return { discharge: q, roughness: n, meanTravel, exited }
  })
}

export interface ZoneTrials {
  from: number
  to: number
  /** Means over the seeds, and the fewest and most that stayed. */
  group: number
  stayed: number
  least: number
  most: number
  /** Seeds in which it was among the three with most left. */
  topThree: number
}

/** The storage run under several seeds: how many stayed in each zone from `first` to `second`. */
export function repeatStorage(options: StorageOptions, seeds: number, first: number, second: number) {
  const zones: ZoneTrials[] = Array.from({ length: ZONES }, (_, zone) => ({
    from: (options.network.length * zone) / ZONES,
    to: (options.network.length * (zone + 1)) / ZONES,
    group: 0,
    stayed: 0,
    least: Infinity,
    most: 0,
    topThree: 0,
  }))
  const totals: number[] = []
  for (let seed = 0; seed < seeds; seed++) {
    const run = runStorage({ ...options, seed: options.seed + seed })
    const found = zonesBetween(run, options.network.length, first, second)
    const third = found.map(({ stayed }) => stayed).sort((a, b) => b - a)[2]
    found.forEach(({ group, stayed }, index) => {
      const zone = zones[index]
      zone.group += group / seeds
      zone.stayed += stayed / seeds
      zone.least = Math.min(zone.least, stayed)
      zone.most = Math.max(zone.most, stayed)
      if (stayed > 0 && stayed >= third) zone.topThree++
    })
    totals.push(inventory(run, first).stayed[second] ?? 0)
  }
  return { zones, totals }
}
