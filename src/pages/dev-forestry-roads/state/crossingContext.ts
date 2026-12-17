/**
 * The stream panel's crossing read as atoms (`docs/state-atoms.md`): the FWA watershed and gradient
 * at a crossing and the recorded structures near it (`crossingContextService.ts`). One read per
 * request, keyed by it, so equal asks share one read; asked by the panel's button, never on its own.
 * Evidence for the reviewer for the visit: never in the project file, and it never sizes or places a
 * structure. Portable: the network is the `Fetch` service.
 */
import * as Effect from 'effect/Effect'
import { readFailure, readFamily } from '@/lib/state/reads'
import { Fetch } from '@/lib/state/services'
import { readCrossingContext, type CrossingContextRequest } from '../crossingContextService'

export const crossingContextReadAtom = readFamily('road-design:crossing-context', (request: CrossingContextRequest) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    return yield* Effect.tryPromise({
      try: (signal) => readCrossingContext(request, fetch, signal),
      catch: readFailure,
    })
  }),
)
