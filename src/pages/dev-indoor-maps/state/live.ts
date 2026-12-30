import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { DataFiles } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import type { StatsPacket } from '../campusStats'
import type { CampusStats } from '../campusStatsTypes'
import type { Incident } from '../live/incident'
import { campusAtom } from './web'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('Unable to open the walking network.'))

/** The walking network for the live view, with a way to ask for the same one with a place taken out of it. */
export interface LiveNetwork {
  stats: CampusStats
  around: (incident: Incident) => CampusStats
}
export const liveNetworkAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const files = yield* DataFiles
      const { manifest } = yield* get.result(campusAtom)
      return yield* Effect.tryPromise({
        try: async (signal): Promise<LiveNetwork> => {
          const [{ campusStats, readStatsPacket }, { withoutIncident }, { default: url }] = await Promise.all([
            import('../campusStats'),
            import('../live/incident'),
            import('../campus-stats.bin?url'),
          ])
          const packet: StatsPacket = readStatsPacket(await files.bytes(url, signal), manifest)
          return {
            stats: campusStats(packet),
            around: (incident) => campusStats(withoutIncident(packet, incident)),
          }
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:live-network'))
