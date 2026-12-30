/**
 * The same run again and again, to see how far an answer moves with what is not known. A spread of these is not a
 * margin of error on the creek: it only covers what was varied. Free of DOM access.
 */
import { seededRandom } from '@/lib/seededRandom'
import type { Network } from './network'
import { runStorage, type StorageOptions } from './storage'
import { runTransport, summarize, type Release, type TransportOptions } from './transport'
import { normalFlow } from './water'
import { outcomeOf, zonesOf, type Outcome } from './zones'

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

/** One of several runs set side by side: its name, and what sets it apart. */
export interface StorageCase {
  id: string
  label: string
  change: Partial<Pick<StorageOptions, 'bed' | 'kind' | 'viscosities'>>
}

/** The storage run in each case under the same seeds, so the cases differ and the luck of the draw does not. */
export function repeatStorage(
  options: StorageOptions,
  cases: readonly StorageCase[],
  seeds: number,
  first: number,
  second: number,
): Outcome[][] {
  return cases.map(({ change }) =>
    Array.from({ length: seeds }, (_, seed) =>
      outcomeOf(runStorage({ ...options, ...change, seed: options.seed + seed }), first, second),
    ),
  )
}

/** Repeats of a run counted in zones. */
export function zoneTrials(outcomes: readonly Outcome[], edges: readonly number[]): ZoneTrials[] {
  const zones: ZoneTrials[] = edges.slice(1).map((to, zone) => ({
    from: edges[zone],
    to,
    group: 0,
    stayed: 0,
    least: Infinity,
    most: 0,
    topThree: 0,
  }))
  for (const outcome of outcomes) {
    const found = zonesOf(outcome, edges)
    const third = found.map(({ stayed }) => stayed).sort((a, b) => b - a)[Math.min(2, found.length - 1)]
    found.forEach(({ group, stayed }, index) => {
      const zone = zones[index]
      zone.group += group / outcomes.length
      zone.stayed += stayed / outcomes.length
      zone.least = Math.min(zone.least, stayed)
      zone.most = Math.max(zone.most, stayed)
      if (stayed > 0 && stayed >= third) zone.topThree++
    })
  }
  return zones
}

/** A zone's place by what was left in it, 1 for the most, ties sharing the better one. Null where nothing was. */
export const rankOf = (zones: readonly { stayed: number }[], zone: number): number | null =>
  zones[zone]?.stayed > 0 ? 1 + zones.filter(({ stayed }) => stayed > zones[zone].stayed + 1e-9).length : null
