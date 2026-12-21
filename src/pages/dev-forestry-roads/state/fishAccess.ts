/**
 * The stream panel's fish-access read as atoms (`docs/state-atoms.md`): bcfishpass at a crossing and
 * the modelled width beside it, falling back to the provincial model's compact copy
 * (`fishAccessService.ts`). One read per request, keyed by it, so equal asks share one read; asked by
 * the panel's button, never on its own. Context for the reviewer for the visit: never in the project
 * file, and it never writes a class or a fish status. Portable: the network is the `Fetch` service.
 */
import * as Effect from 'effect/Effect'
import { readFailure, readFamily } from '@/lib/state/reads'
import { Fetch } from '@/lib/state/services'
import { readFishAccess, type FishAccessRequest } from '../fishAccessService'

export const fishAccessReadAtom = readFamily('road-design:fish-access', (request: FishAccessRequest) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    return yield* Effect.tryPromise({ try: (signal) => readFishAccess(request, fetch, signal), catch: readFailure })
  }),
)
