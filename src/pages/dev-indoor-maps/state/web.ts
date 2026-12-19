import { readDrawing, type DrawingPacket } from '../interiorDrawing'
import floorUrl from '../facility-floors.json?url'
import cellsUrl from '../facility-cells.json?url'
import { readDetails } from '../roomAreas'
import numberUrl from '../model-numbers.json?url'
import { modelRooms, type NumberPacket } from '../modelNumbers'
import { readVisitorFloors, type VisitorFloors } from '../visitorFloors'
import buildingsUrl from '../campus-buildings.json?url'
import type { LidarBuilding } from '../campusBuildings'
import groundUrl from '../campus-ground.bin?url'
import groundGrid from '../campus-ground.json'
import { groundReader, type GroundHeight } from '../campusGround'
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
import type { Campus, Floor } from '../campus'
import { journeyFloors } from '../tripShape'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { campusJourney, type Request } from '../campusJourney'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('Unable to open the campus map.'))

const campusUrl = () =>
  withBase(import.meta.env.DEV ? '/__indoor/campus.js' : '/unbc-visitor/' + visitor.sha256 + '/campus.js')

export const campusAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => {
          const [{ campus }, packet, paths, numbers] = await Promise.all([
            import(/* @vite-ignore */ campusUrl()) as Promise<{ campus: Campus }>,
            files.json<TrailPacket>(trailsUrl, signal),
            files.json<CampusPaths>(pathsUrl, signal),
            files.json<NumberPacket>(numberUrl, signal),
          ])
          if (
            campus?.version !== 2 ||
            typeof campus.directory?.pick !== 'function' ||
            typeof campus.selectIndoorJourney !== 'function'
          )
            throw new Error('Rebuild the indoor viewer with GeoToolkit support.')
          return {
            ...campus,
            network: createWalking(packet, paths),
            modelRooms: modelRooms(numbers, visitor.sha256, campus.directory),
          }
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:viewer'))

// The visitor draws its own floors. The campus map draws the same files itself, and their names carry
// a hash that only the module's own text gives.
const assetsAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => {
          const url = campusUrl()
          const source = new TextDecoder().decode(await files.bytes(url, signal))
          const named = (pattern: string) => {
            const path = new RegExp('assets/' + pattern).exec(source)?.[0]
            return path && new URL(path, new URL(url, location.href)).href
          }
          return {
            floor: (floor: Floor) => named(floor + '-[\\w-]+\\.bin'),
            routeWorker: named('route\\.worker-[\\w-]+\\.js'),
          }
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:assets'))

const detailUrls = import.meta.glob<string>('../floor-details-*.bin', {
  eager: true,
  query: '?url',
  import: 'default',
})

/** One floor of the main building, as drawn by the visitor. */
export const floorAtom = Atom.family((floor: Floor) =>
  toolRuntime
    .atom((get) =>
      Effect.gen(function* () {
        const files = yield* DataFiles
        const [assets, { manifest, modelRooms }] = yield* Effect.all([get.result(assetsAtom), get.result(campusAtom)])
        return yield* Effect.tryPromise({
          try: async (signal) => {
            const url = assets.floor(floor)
            const expected = manifest.floors?.find((f) => f.id === floor)?.sha256
            if (!url || !expected) throw Error('This floor is missing from the visitor.')
            const [bytes, extra] = await Promise.all([
              files.bytes(url, signal),
              files.bytes(detailUrls['../floor-details-' + floor + '.bin'], signal),
            ])
            const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
            if (Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') !== expected)
              throw Error('This floor does not match the visitor.')
            const details = readDetails(
              extra,
              expected,
              modelRooms.filter((room) => room.floor === floor),
            )
            const drawing = decodeOpenIndoorDrawing(bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes)
            return { ...drawing, details }
          },
          catch: failed,
        })
      }),
    )
    .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:floor-' + floor)),
)

// A new trip, changing either endpoint or leaving the page stops the previous worker.
export const routeAtom = toolRuntime
  .fn((req: Request, get) =>
    Effect.gen(function* () {
      const journey = yield* Effect.tryPromise({ try: (signal) => campusJourney(req, signal), catch: failed })
      // Without the worker the route is still drawn wherever one floor holds a whole leg.
      const worker = yield* get.result(assetsAtom).pipe(
        Effect.map((a) => a.routeWorker),
        Effect.orElseSucceed(() => undefined),
      )
      return yield* Effect.tryPromise({
        try: async (signal) => ({ ...journey, floors: await journeyFloors(journey, worker, signal) }),
        catch: failed,
      })
    }),
  )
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

/** Surveyed roof planes for the standalone Forestry Laboratory. */
export const buildingsAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: (signal) => files.json<LidarBuilding[]>(buildingsUrl, signal),
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:buildings'))

export const groundIdle = notAsked<GroundHeight, Error>('indoor-maps:ground-idle')
/** Reads the ground's height at a place, for slopes. Asked for only once a walk is shown. */
export const groundAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => groundReader(groundGrid, await files.bytes(groundUrl, signal)),
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:ground'))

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
            const [plans, cells] = await Promise.all([
              files.json<VisitorFloors>(floorUrl, signal),
              files.json<Record<string, number[][][]>>(cellsUrl, signal),
            ])
            const packet = readVisitorFloors(plans)
            for (const building of packet.buildings) for (const floor of building.floors) floor.cells = cells[floor.id]
            return packet
          },
          catch: failed,
        })
      }),
    )
    .pipe(Atom.withLabel(review ? 'indoor-maps:review' : 'indoor-maps:interiors'))
}
export const interiorAtom = drawingAtom(false)
export const reviewAtom = import.meta.env.DEV ? drawingAtom(true) : interiorAtom
