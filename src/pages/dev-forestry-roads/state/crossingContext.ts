/**
 * The stream panel's crossing read as atoms (`docs/state-atoms.md`): the FWA watershed and gradient
 * at a crossing and the recorded structures near it (`crossingContextService.ts`). One read per
 * request, keyed by it, so equal asks share one read; asked by the panel or Compare roads, never on its own.
 * Evidence for the reviewer for the visit: never in the project file, and it never sizes or places a
 * structure. Portable: the network is the `Fetch` service.
 */
import { Atom } from 'effect/reactivity'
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

/** An intentional pick, independent of per-frame station hover and scoped to this open project. */
export interface CrossingPick {
  featureId: string
  chainage: number
}
type CrossingIntent = 'inspect' | 'assess' | 'read'
export type InspectCrossing = (pick: CrossingPick, roadId?: string, intent?: CrossingIntent) => void
export const crossingSelectionAtom = Atom.make<{
  opened: number
  roadId: string
  featureId: string
  chainage?: number
  intent: CrossingIntent
} | null>(null).pipe(Atom.keepAlive, Atom.withLabel('road-design:crossing-selection'))

/** Only the screening decision is needed by Compare roads. Never saved or used to size a structure. */
export interface StructureRead {
  kind: 'culvert' | 'bridge'
  incomplete: boolean
}
export const structureReadsAtom = Atom.make<ReadonlyMap<string, StructureRead>>(new Map()).pipe(
  Atom.keepAlive,
  Atom.withLabel('road-design:structure-reads'),
)
