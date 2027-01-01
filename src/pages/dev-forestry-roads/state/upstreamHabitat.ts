/**
 * The stream panel's upstream-habitat read as atoms (`docs/state-atoms.md`): bcfishpass's habitat above
 * a crossing, summed as its crossings table does (`src/lib/watershed/upstreamHabitatService.ts`). Keyed
 * by the request, asked by the panel's button, never on its own; context for the visit, never in the
 * project file. Portable: the network is the `Fetch` service.
 */
import * as Effect from 'effect/Effect'
import { readFailure, readFamily } from '@/lib/state/reads'
import { Fetch } from '@/lib/state/services'
import { readUpstream, type UpstreamRequest } from '@/lib/watershed/upstreamHabitatService'

export const upstreamHabitatReadAtom = readFamily('road-design:upstream-habitat', (request: UpstreamRequest) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    return yield* Effect.tryPromise({ try: (signal) => readUpstream(request, fetch, signal), catch: readFailure })
  }),
)
