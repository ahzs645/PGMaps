/**
 * Review → *Harvest restrictions*, as atoms (`docs/state-atoms.md`, **A read started by a click**).
 * The read is the reviewer's click; what it found is kept for the page's life in
 * `keptHarvestRestrictionsAtom`, shown only while it describes the block's footprint as it stands.
 * The read itself (`readHarvestRestrictions`, `src/lib/forestry/harvestRestrictions/read.ts`) takes
 * `fetch` as an argument. Nothing is written into the plan.
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { localDay } from '@/lib/state/clock'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import type { HarvestRestrictionRead } from '@/lib/forestry/harvestRestrictions/read'
import { groundFootprint } from '../ground/record'
import type { Block, Plan } from '../plan'

/** A read kept for the session, with the block, schedule and footprint it was made for. */
export interface KeptHarvestRestrictions {
  block: string
  schedule: string
  footprint: string
  read: HarvestRestrictionRead
}

export const keptHarvestRestrictionsAtom = Atom.make<KeptHarvestRestrictions | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:kept-harvest-restrictions'),
)

export class HarvestRestrictionsFailure extends Data.TaggedError('HarvestRestrictionsFailure')<{
  readonly message: string
}> {}

/** The click: the block shape as it stood when clicked. A second click supersedes the first. */
export const harvestRestrictionsReadAtom = toolRuntime
  .fn((request: { plan: Plan; block: Block; schedule: string }, get) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const { shape, signature } = groundFootprint(request.plan, request.block, request.schedule)
      const { readHarvestRestrictions } = yield* Effect.promise(() => import('@/lib/forestry/harvestRestrictions/read'))
      const readOn = yield* localDay
      const read = yield* Effect.tryPromise({
        try: (signal) => readHarvestRestrictions({ footprint: shape.geometry, fetch, signal, readOn }),
        catch: (e) => new HarvestRestrictionsFailure({ message: e instanceof Error ? e.message : 'The read failed.' }),
      })
      const kept: KeptHarvestRestrictions = {
        block: request.block.id,
        schedule: request.schedule,
        footprint: signature,
        read,
      }
      get.set(keptHarvestRestrictionsAtom, kept)
      return kept
    }),
  )
  .pipe(Atom.withLabel('block-planning:harvest-restrictions-read'))
