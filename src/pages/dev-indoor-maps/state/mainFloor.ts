/**
 * A floor of the main building, ready to draw. Working one out takes a phone up to a second and a half, so it is done
 * in slices of a few milliseconds. The map goes on moving meanwhile, with the last floor on it.
 */
import * as Effect from 'effect/Effect'
import { toolRuntime } from '@/lib/state/runtime'
import { runCooperatively } from '../../dev-forestry-roads/cooperative'
import type { Campus, Floor } from '../campus'
import { campusShells } from '../closedBuildings'
import { outsideNowSteps } from '../floorOutside'
import {
  exteriorWallSteps,
  mainFloorSteps,
  type DoorDisplay,
  type FloorScene,
  type Frame,
  type VestibuleMode,
} from '../mapFloors'
import { outsideOf } from '../outsideGroups'
import type { FloorDetails } from '../roomAreas'
import type { IndoorDrawing } from '@pgmaps/geo-toolkit/indoor'

type Drawing = IndoorDrawing & { details?: FloorDetails }
export interface FloorAsk {
  level: Floor
  drawing: Drawing
  directory: Campus['directory']
  frame: Frame
  dark: boolean
  doors: DoorDisplay
  vestibuleMode: VestibuleMode
  /** Puts it in its real materials (`indoorMaterials.ts`). Without it, the floor keeps the drawing's colours. */
  dress?: (scene: FloorScene, dark: boolean) => Generator<void, FloorScene>
}
export interface BuiltFloor {
  level: Floor
  scene: FloorScene
  /** What hides the ground under it (`exteriorWalls`). */
  walls: Float32Array<ArrayBuffer>
  /** Whether it has the drawing's dark colours. */
  night: boolean
}

/** With the outside as it is now. The last one is kept, for when only the doors change. */
let latest: { drawing: Drawing; real: boolean; plan: Awaited<ReturnType<typeof planOf>> } | undefined
const planOf = (drawing: Drawing, level: Floor, real: boolean, signal: AbortSignal) =>
  runCooperatively(
    outsideNowSteps(drawing, level, campusShells.main, outsideOf('main'), real ? 'real' : 'simple', true),
    { signal },
  )

function* sceneOf(
  { level, directory, frame, dark, doors, vestibuleMode, dress }: FloorAsk,
  { drawing, own }: Awaited<ReturnType<typeof planOf>>,
): Generator<void, BuiltFloor> {
  // The materials are found by the drawing's light colours, and have dark ones of their own.
  const night = dark && !dress
  const plain = yield* mainFloorSteps(level, drawing, directory, frame, night, doors, vestibuleMode, own)
  const scene = dress ? yield* dress(plain, dark) : plain
  return { level, scene, walls: yield* exteriorWallSteps(campusShells.main, frame, level, scene), night }
}

/** Works out one floor at a time: another ask stops the one that is going. */
export const mainFloorAtom = toolRuntime.fn((ask: FloorAsk) =>
  Effect.tryPromise({
    try: async (signal) => {
      const real = !!ask.dress
      if (latest?.drawing !== ask.drawing || latest.real !== real)
        latest = { drawing: ask.drawing, real, plan: await planOf(ask.drawing, ask.level, real, signal) }
      return runCooperatively(sceneOf(ask, latest.plan), { signal })
    },
    catch: (error) => (error instanceof Error ? error : new Error('The floor could not be drawn.')),
  }),
)
