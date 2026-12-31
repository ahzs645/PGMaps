/** One floor drawn flat: for the floor plans to print, and on the campus maps from above. */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { runCooperatively } from '@/lib/cooperative'
import { notAsked } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { fitCampus, original } from '../alignment'
import type { Floor } from '../campus'
import type { FacilityLevel } from '../facilityRoutes'
import { readPlan } from '../floorPlan'
import { planExits } from '../floorPlanSource'
import { floorOnMap, type FloorOnMap } from '../floorOnMap'
import { facilityFloorScene, mainFloorSteps, venueFrame, venueOf, type Storey } from '../mapFloors'
import { campusAtom, floorAtom, interiorAtom } from './web'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('The floor could not be drawn.'))
const DOORS = { showRooms: true, framePassages: false }

export const storeyPlanAtom = Atom.family((storey: Storey) =>
  toolRuntime
    .atom((get) =>
      Effect.gen(function* () {
        const campus = yield* get.result(campusAtom)
        const venue = venueOf(storey)
        const frame = venueFrame(venue, fitCampus(original))
        const exits = planExits(campus.network)
        if (venue === 'main') {
          const drawing = yield* get.result(floorAtom(storey as Floor))
          return yield* Effect.tryPromise({
            try: async (signal) =>
              readPlan(
                await runCooperatively(
                  mainFloorSteps(storey as Floor, drawing, campus.directory, frame, false, DOORS),
                  { signal },
                ),
                exits,
              ),
            catch: failed,
          })
        }
        const { buildings } = yield* get.result(interiorAtom)
        const floor = buildings.flatMap((b) => b.floors).find((f) => f.id === storey)
        if (!floor) return yield* Effect.fail(new Error('This floor has no drawing.'))
        return readPlan(facilityFloorScene(storey as FacilityLevel, floor, frame, false, DOORS), exits)
      }),
    )
    .pipe(Atom.withLabel('indoor-maps:storey-plan')),
)

/** For someone outdoors, who is on no floor. */
export const floorOnMapIdle = notAsked<FloorOnMap, Error>('indoor-maps:floor-on-map-idle')
/** The same on the map. It is kept, as one goes from floor to floor and back. */
export const floorOnMapAtom = Atom.family((storey: Storey) =>
  toolRuntime
    .atom((get) =>
      Effect.gen(function* () {
        const plan = yield* get.result(storeyPlanAtom(storey))
        const frame = venueFrame(venueOf(storey), fitCampus(original))
        return floorOnMap(plan, (x, z) => frame.at(x, z) as [number, number])
      }),
    )
    .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:floor-on-map')),
)
