import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { notAsked } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import { readPlanDrawing, type PlanDrawing, type PlanDrawingMode } from '../drawing/planDrawing'
import { serverAt } from '../photos/photoServer'

/** The files lie with the pages of 3D views, which only the private server gives. The public gateway passes none on. */
const FOLDER = '/photo-library/unbc/views/plan-drawing/'

export const planDrawingModeAtom = Atom.make<PlanDrawingMode>('off').pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:plan-drawing-mode'),
)
/** Whether our own floor is paler under the drawing. */
export const paleFloorAtom = Atom.make(true).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:pale-floor'))

const failed = (error: unknown) =>
  error instanceof Error ? error : new Error('The floor plan drawing could not be loaded.')

const read = (name: string) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    return yield* Effect.tryPromise({
      try: async (signal): Promise<unknown> => {
        const response = await fetch(serverAt + FOLDER + name, { signal })
        if (response.status === 404) return
        if (!response.ok) throw Error('The floor plan drawing could not be loaded.')
        return response.json()
      },
      catch: failed,
    })
  })

/** The floors that the photo server has the drawing of. None without a server, or with one that has no drawing. */
const plannedFloorsAtom = toolRuntime
  .atom(
    read('index.json').pipe(
      Effect.map((index): readonly string[] => (index as { floors?: string[] } | undefined)?.floors ?? []),
    ),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:planned-floors'))
const noFloors = notAsked<readonly string[], Error>('indoor-maps:planned-floors-idle')
export const drawnFloorsAtom = serverAt ? plannedFloorsAtom : noFloors

export const planDrawingAtom = Atom.family((floor: string) =>
  toolRuntime
    .atom(
      read(floor + '.json').pipe(
        Effect.flatMap((value) => Effect.try({ try: () => readPlanDrawing(value), catch: failed })),
      ),
    ) // prettier-ignore
    .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:plan-drawing-' + floor)),
)
export const planDrawingIdle = notAsked<PlanDrawing, Error>('indoor-maps:plan-drawing-idle')
