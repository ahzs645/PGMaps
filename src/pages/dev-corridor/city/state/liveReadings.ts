import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import { ReadFailure, readFailure, readFamily } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch, type FetchFn } from '@/lib/state/services'
import { OBSERVATION_MAX_AGE, readers, type Reading, type ReadingId } from '../live/readings'

/** Recheck age and the local permit day without polling any data provider. */
export const cityReadingTime = toolRuntime.atom(Clock.currentTimeMillis)

/** Apply the same request policy to the shared weather parsers and direct GIS queries.
 * On clients without HTTP cache controls, source timestamps still govern freshness. */
export function observationFetch(fetch: FetchFn): FetchFn {
  const policy = { credentials: 'omit', cache: 'no-store' } as const
  return (url, init) => fetch(url, { ...init, ...policy })
}

/** Separate requests per feed. Neither a slow source nor a light preview holds up the other rows. */
export const cityReadingAtom = readFamily('corridor:city-readings', (id: ReadingId) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    const now = yield* Clock.currentTimeMillis
    let stale: Extract<Reading, { kind: 'weather' }> | undefined
    for (const read of readers[id]) {
      const result = yield* Effect.tryPromise({
        try: (signal) => read(observationFetch(fetch), signal, now),
        catch: readFailure,
      }).pipe(Effect.timeout(read === readers[id][0] ? '25 seconds' : '10 seconds'), Effect.result)
      if (result._tag === 'Failure') continue
      const reading = result.success
      // Keep the newest dated value if none of our sources has current weather.
      if (reading.kind === 'weather' && now - reading.at > OBSERVATION_MAX_AGE) {
        if (!stale || stale.at < reading.at) stale = reading
        continue
      }
      return { reading, checked: yield* Clock.currentTimeMillis }
    }
    if (stale) return { reading: stale, checked: yield* Clock.currentTimeMillis }
    return yield* Effect.fail(new ReadFailure({ message: 'The source could not supply a complete reading.' }))
  }),
)
