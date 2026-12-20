/**
 * The upstream habitat page's read as atoms (`docs/state-atoms.md`): what is upstream of a clicked
 * point, keyed by the request, asked by the click, never on its own. Portable: the network is the
 * `Fetch` service, passed to `upstreamHabitatService.ts`.
 */
import * as Effect from 'effect/Effect'
import { readFailure, readFamily } from '@/lib/state/reads'
import { Fetch } from '@/lib/state/services'
import { readUpstream, type UpstreamRequest } from '@/lib/watershed/upstreamHabitatService'

export const upstreamReadAtom = readFamily('fish-habitat:upstream', (request: UpstreamRequest) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    return yield* Effect.tryPromise({ try: (signal) => readUpstream(request, fetch, signal), catch: readFailure })
  }),
)
