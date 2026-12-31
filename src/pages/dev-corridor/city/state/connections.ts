import * as Effect from 'effect/Effect'
import { notAsked, readFailure, readFamily, type ReadFailure } from '@/lib/state/reads'
import { Fetch } from '@/lib/state/services'
import { readConnections, type ConnectionLines } from '../connections'
import type { ConnectionKey } from '../connections/kinds'
import type { CityData } from '../sceneData'

export const noConnections = notAsked<ConnectionLines, ReadFailure>('corridor:no-connections')

/** One row's lines, asked for when the reader switches it on. */
export const connectionRead = readFamily(
  'corridor:connections',
  ({ key, bounds, origin }: { key: ConnectionKey; bounds: CityData['bounds']; origin: CityData['origin'] }) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      return yield* Effect.tryPromise({
        try: (signal) =>
          readConnections(
            key,
            { bounds, origin },
            async (url, abort) => {
              const response = await fetch(url, { signal: abort, credentials: 'omit' })
              if (!response.ok) throw Error(`The map service answered ${response.status}.`)
              return response.json() as Promise<unknown>
            },
            signal,
          ),
        catch: readFailure,
      }).pipe(Effect.timeout('40 seconds'), Effect.mapError(readFailure))
    }),
)
