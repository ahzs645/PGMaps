import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { DataFiles } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import type { CampusStats } from '../campusStatsTypes'
import { campusAtom } from './web'

const failed = (error: unknown) =>
  error instanceof Error ? error : new Error('Unable to open the walking statistics.')

/** The walking statistics, read once when a person first opens them. Room fields are kept inside. */
export const campusStatsAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const files = yield* DataFiles
      const { manifest } = yield* get.result(campusAtom)
      return yield* Effect.tryPromise({
        try: async (signal): Promise<CampusStats> => {
          const [{ readCampusStats }, { default: url }] = await Promise.all([
            import('../campusStats'),
            import('../campus-stats.bin?url'),
          ])
          return readCampusStats(await files.bytes(url, signal), manifest)
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:stats'))
