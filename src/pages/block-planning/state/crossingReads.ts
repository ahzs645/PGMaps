/**
 * Crossings read from the map for a block (`crossings/CrossingReads.tsx`), on the reviewer's click
 * (`docs/state-atoms.md`, **A read started by a click**). `readMappedCrossings` is unchanged and
 * takes `fetch`; its answer is kept in `Plan.crossingReads` by `saveCrossingRead`, which refuses an
 * answer for other ground. Each place it found stays a candidate until the reviewer adds it. The
 * panel owns the run: Stop, a second click or leaving the panel aborts the read.
 *
 * Portable.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { isoNow } from '@/lib/state/clock'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import type { PlanRoad } from '@/components/forestry/PlanBlockOffer'
import { readMappedCrossings, type Corridor } from '../crossings/mappedRead'
import { readPlanRoadStreams } from '../crossings/planRoadRead'
import { crossingFootprint } from '../crossings/record'
import { saveCrossingRead } from '../edits'
import type { Block, Plan } from '../plan'
import { planAtom } from './plan'
import { loaded, readFailure, readStates, readWithProgress } from '@/lib/state/reads'

export type CrossingReadState =
  | { status: 'idle' }
  | { status: 'reading'; stage: string }
  | { status: 'failed'; error: string }

/** The click: the roads in the stated corridor round the block shape as it stood when clicked. */
export const mappedCrossingReadAtom = toolRuntime
  .fn((ask: { plan: Plan; block: Block; schedule: string; corridor: Corridor }, get) =>
    readStates({
      first: { status: 'reading', stage: 'Starting the read…' } as CrossingReadState,
      read: Effect.gen(function* () {
        const { fetch } = yield* Fetch
        const readOn = (yield* isoNow).slice(0, 10)
        // JSTS loads with the overlays, on the first read only.
        const { crossingOverlay } = yield* loaded(() => import('../oldForest/oldForest'))
        const { shape, signature } = crossingFootprint(ask.plan, ask.block, ask.schedule)
        return readWithProgress(
          (signal, onProgress: (stage: string) => void) =>
            readMappedCrossings({
              footprint: shape.geometry,
              block: ask.block.id,
              schedule: ask.schedule,
              shape: shape.id,
              signature,
              corridor: ask.corridor,
              fetch,
              signal,
              overlay: crossingOverlay,
              readOn,
              onProgress,
            }),
          readFailure,
        )
      }),
      progress: (stage): CrossingReadState => ({ status: 'reading', stage }),
      done: (read): CrossingReadState => {
        // The block was redrawn during the read: `saveCrossingRead` refuses an answer for other ground.
        get.registry.update(planAtom, (p) => saveCrossingRead(p, read))
        return { status: 'idle' }
      },
      failed: (error): CrossingReadState => ({ status: 'failed', error }),
    }),
  )
  .pipe(Atom.withLabel('block-planning:mapped-crossing-read'))

/** The click: mapped streams along the project's designed roads. */
export const planRoadReadAtom = toolRuntime
  .fn((ask: { plan: Plan; block: Block; schedule: string; roads: PlanRoad[] }, get) =>
    readStates({
      first: { status: 'reading', stage: 'Reading streams…' } as CrossingReadState,
      read: Effect.gen(function* () {
        const { fetch } = yield* Fetch
        const readOn = (yield* isoNow).slice(0, 10)
        const { crossingOverlay } = yield* loaded(() => import('../oldForest/oldForest'))
        const { shape, signature } = crossingFootprint(ask.plan, ask.block, ask.schedule)
        return readWithProgress(
          (signal, onProgress: (stage: string) => void) =>
            readPlanRoadStreams({
              roads: ask.roads,
              footprint: shape.geometry,
              block: ask.block.id,
              schedule: ask.schedule,
              shape: shape.id,
              signature,
              fetch,
              signal,
              overlay: crossingOverlay,
              readOn,
              onProgress,
            }),
          readFailure,
        )
      }),
      progress: (stage): CrossingReadState => ({ status: 'reading', stage }),
      done: (read): CrossingReadState => {
        get.registry.update(planAtom, (p) => saveCrossingRead(p, read))
        return { status: 'idle' }
      },
      failed: (error): CrossingReadState => ({ status: 'failed', error }),
    }),
  )
  .pipe(Atom.withLabel('block-planning:plan-road-crossing-read'))
