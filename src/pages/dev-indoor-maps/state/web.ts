import { readDrawing, type DrawingPacket } from '../interiorDrawing'
import floorUrl from '../facility-floors.json?url'
import { readVisitorFloors, type VisitorFloors } from '../visitorFloors'
import roofUrl from '../sport-roof.json?url'
import type { Roof } from '../sportCentre'
import { notAsked } from '@/lib/state/reads'
import visitor from '../visitor.json'
import type { GuidePacket } from '../guide'
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { withBase } from '@/lib/dataUrl'
import { DataFiles } from '@/lib/state/services'
import pathsUrl from '../campus-paths.json?url'
import type { CampusPaths } from '../campusPaths'
import trailsUrl from '../trails.json?url'
import { createWalking, type TrailPacket } from '../walking'
import { toolRuntime } from '@/lib/state/runtime'
import type { Campus } from '../campus'
import { campusJourney, type Request } from '../campusJourney'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('Unable to open the campus map.'))

export const campusAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => {
          const url = withBase(
            import.meta.env.DEV ? '/__indoor/campus.js' : '/unbc-visitor/' + visitor.sha256 + '/campus.js',
          )
          const [{ campus }, packet, paths] = await Promise.all([
            import(/* @vite-ignore */ url) as Promise<{ campus: Campus }>,
            files.json<TrailPacket>(trailsUrl, signal),
            files.json<CampusPaths>(pathsUrl, signal),
          ])
          if (
            campus?.version !== 2 ||
            typeof campus.directory?.pick !== 'function' ||
            typeof campus.selectIndoorJourney !== 'function'
          )
            throw new Error('Rebuild the indoor viewer with GeoToolkit support.')
          return { ...campus, network: createWalking(packet, paths) }
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:viewer'))

// A new trip, changing either endpoint or leaving the page stops the previous worker.
export const routeAtom = toolRuntime
  .fn((req: Request) => Effect.tryPromise({ try: (signal) => campusJourney(req, signal), catch: failed }))
  .pipe(Atom.withLabel('indoor-maps:directions'))

export const guideIdle = notAsked<GuidePacket, Error>('indoor-maps:guide-idle')
export const guideAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => {
          if (!import.meta.env.DEV) throw Error('The reference sheets are for local review.')
          const { default: guideUrl } = await import('../guide.json?url')
          return files.json<GuidePacket>(guideUrl, signal)
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:guide'))

export const roofAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({ try: (signal) => files.json<Roof>(roofUrl, signal), catch: failed })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:roof'))

export type SportPlan = {
  name: string
  walls: string
  bounds: number[]
  labels: { number: string; name: string; at: number[] }[]
}
export const sportPlansAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      if (!import.meta.env.DEV) return yield* Effect.fail(new Error('Local drawing review only.'))
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: (signal) => files.json<SportPlan[]>('/__indoor/sport-plans.json', signal),
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:sport-plans'))

function drawingAtom(review: boolean) {
  return toolRuntime
    .atom(
      Effect.gen(function* () {
        const files = yield* DataFiles
        return yield* Effect.tryPromise({
          try: async (signal) => {
            if (import.meta.env.DEV && review)
              return readDrawing(await files.json<DrawingPacket>('/__indoor/campus-interiors.json', signal))
            return readVisitorFloors(await files.json<VisitorFloors>(floorUrl, signal))
          },
          catch: failed,
        })
      }),
    )
    .pipe(Atom.withLabel(review ? 'indoor-maps:review' : 'indoor-maps:interiors'))
}
export const interiorAtom = drawingAtom(false)
export const reviewAtom = import.meta.env.DEV ? drawingAtom(true) : interiorAtom
