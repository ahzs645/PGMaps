import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { notAsked } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import type { Floor } from '../campus'
import type { RouteGraph } from '../routeGraph'
import type { FloorDrawing } from '../walk/indoorFloor'
import { floorAtom, routeWorkerAtom } from './web'

/** What the inside of the main buildings is made from for someone who walks there. */
export interface IndoorFiles {
  drawings: Record<Floor, FloorDrawing>
  graph: RouteGraph
}
/** Every floor, as one is seen through the halls of another, and the network with their stairs and lifts. */
export const indoorFilesAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const floor = (name: Floor) => get.result(floorAtom(name))
      const [drawings, { graph }] = yield* Effect.all(
        [
          Effect.all(
            { B: floor('B'), '1': floor('1'), '2': floor('2'), '3': floor('3'), '4': floor('4') },
            { concurrency: 'unbounded' },
          ),
          get.result(routeWorkerAtom),
        ],
        { concurrency: 'unbounded' },
      )
      return { drawings, graph } as IndoorFiles
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:indoor-files'))
/** For the page: only someone who goes in needs them. */
export const indoorFilesIdle = notAsked<IndoorFiles, Error>('indoor-maps:indoor-files-idle')
