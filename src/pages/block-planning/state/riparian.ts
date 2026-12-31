/**
 * Step 2's mapped riparian overlap of a block's shape (`steps/BlocksStep.tsx`), measured off the
 * page's thread in `riparian.worker.ts` (`docs/state-atoms.md`, **Workers** and **What starts a
 * run**). One atom a block, read only while that block's step shows it. It measures again only
 * when the shape shown (the map's schedule picks it) or the plan's zones change, by identity, never
 * for any other edit; a newer measurement terminates the older worker, and the worker goes when
 * nobody reads the atom.
 *
 * Portable: the browser's worker is given by `state/web.ts`.
 */
import * as Effect from 'effect/Effect'
import { AsyncResult, Atom } from 'effect/reactivity'
import { noWorker, workerCall, WorkerFailure, type WorkerStarter } from '@/lib/state/worker'
import { entryOf, type Block, type Plan } from '../plan'
import { planAtom } from './plan'
import { shownAtom } from './shown'

/** How the measuring worker is started: `state/web.ts` gives the browser's, a test its own. */
export const riparianWorkerAtom = Atom.make<WorkerStarter>(noWorker('the riparian overlap')).pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:riparian-worker'),
)

/** What the step shows: nothing to measure, a measurement under way, or its answer. */
export type RiparianOverlap = null | { pending: true } | { ha?: number | null; error?: string }

interface OverlapInput {
  geometry: Block['shapes'][number]['geometry'] | undefined
  zones: Plan['zones']
}

/** The block's shape as the map's schedule shows it, and the plan's zones. */
const overlapInputAtom = Atom.family((blockId: string) =>
  Atom.make((get): OverlapInput => {
    const plan = get(planAtom)
    const { schedule } = get(shownAtom)
    const block = plan.blocks.find((b) => b.id === blockId)
    const shape = block
      ? (block.shapes.find((s) => s.id === entryOf(plan, schedule, block.id).shape) ?? block.shapes[0])
      : undefined
    return { geometry: shape?.geometry, zones: plan.zones }
  }).pipe(
    Atom.withEquality((a: OverlapInput, b: OverlapInput) => a.geometry === b.geometry && a.zones === b.zones),
    Atom.withLabel(`block-planning:riparian-input:${blockId}`),
  ),
)

const overlapRunAtom = Atom.family((blockId: string) =>
  Atom.make((get) => {
    const { geometry, zones } = get(overlapInputAtom(blockId))
    if (!geometry || !zones) return Effect.succeed(null)
    return workerCall<{ ha?: number | null; error?: string }>(get(riparianWorkerAtom).start, { geometry, zones }).pipe(
      Effect.scoped,
      Effect.catchTag('WorkerFailure', (failure: WorkerFailure) => Effect.succeed({ error: failure.message })),
    )
  }).pipe(Atom.withLabel(`block-planning:riparian-run:${blockId}`)),
)

/** The overlap of a block's shown shape with the mapped riparian zones, as the step shows it. */
export const riparianOverlapAtom = Atom.family((blockId: string) =>
  Atom.make((get): RiparianOverlap => {
    const run = get(overlapRunAtom(blockId))
    if (AsyncResult.isInitial(run) || run.waiting) {
      const { geometry, zones } = get(overlapInputAtom(blockId))
      return geometry && zones ? { pending: true } : null
    }
    return AsyncResult.isSuccess(run) ? run.value : { error: 'Riparian intersection failed.' }
  }).pipe(Atom.withLabel(`block-planning:riparian-overlap:${blockId}`)),
)
