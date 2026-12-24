import { indoorPaths, type IndoorPaths } from '../indoorPaths'
import type { WindowRequest, WindowComparison } from '@/lib/photoMatching/windowComparison'
import type { ProfilePoint } from '@/lib/photoMatching/skylineFit'
import type { checkHorizon, HorizonCheck, FacadeRequest, FacadeResult, WallRequest } from '@/lib/photoMatching/facade'
import type { WorkerFailure } from '@/lib/state/worker'
import type { OverlapRequest } from '../campusOverlap'
import { readCameraFile } from '@/lib/photoMatching/matchedCamera'
import { readDrawing, type DrawingPacket } from '../interiorDrawing'
import floorUrl from '../facility-floors.json?url'
import buildingUrl from '../building-plans.bin?url'
import fifthUrl from '../fifth-plans.bin?url'
import stairsUrl from '../fifth-stairs.bin?url'
import { registerFifth, type FifthPlan } from '../fifthFloor'
import cellsUrl from '../facility-cells.json?url'
import { readDetails, readFacilityFloors, type FacilityDetails } from '../roomAreas'
import marksUrl from '../campus-marks.json?url'
import siteUrl from '../campus-site.json?url'
import { readCampusSite } from '../campusSite'
import { readRoads, type SnowRoad } from '../snow'
import roadsUrl from '../unbc-roads.geojson?url'
import { readMarks } from '../campusMarks'
import officesUrl from '../campus-directory.json?url'
import { officeDirectory, type OfficePacket } from '../offices'
import numberUrl from '../model-numbers.json?url'
import { modelRooms, type NumberPacket } from '../modelNumbers'
import type { VisitorFloors } from '../visitorFloors'
import groundUrl from '../campus-ground.bin?url'
import groundGrid from '../campus-ground.json'
import { overBridges } from '../bridgeDecks'
import { groundReader, type GroundHeight } from '../campusGround'
import { notAsked, requestAtoms } from '@/lib/state/reads'
import visitor from '../visitor.json'
import type { GuidePacket } from '../guide'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { withBase } from '@/lib/dataUrl'
import { DataFiles, LocalFiles } from '@/lib/state/services'
import type { ApproachPacket } from '../entrances'
import approachesUrl from '../approaches.json?url'
import pathsUrl from '../campus-paths.json?url'
import type { CampusPaths } from '../campusPaths'
import pathEditsUrl from '../path-edits.json?url'
import type { PathEdits } from '../pathEditsFile'
import trailsUrl from '../trails.json?url'
import { createWalking, type TrailPacket, type Walking } from '../walking'
import { workerCall, type WorkerStarter } from '@/lib/state/worker'
import type { BuildingSearch, BuildingView } from '@/lib/photoMatching/buildingFit'
import { afterQuiet } from '@/lib/state/quiet'
import { toolRuntime } from '@/lib/state/runtime'
import { withLowerFloors } from '../lowerFloors'
import { withRoomNames } from '../roomNames'
import type { Campus, Floor } from '../campus'
import { otherWay, planTrip, type PlannedTrip, type TripRequest } from '../planTrip'
import { readGraph } from '../routeGraph'
import type { RouteWorker } from '../ruledRoute'
import { shippedRules } from '../shippedRules'
import { decodeOpenIndoorDrawing, runIndoorWorker } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('Unable to open the campus map.'))

const campusUrl = () =>
  withBase(import.meta.env.DEV ? '/__indoor/campus.js' : '/unbc-visitor/' + visitor.sha256 + '/campus.js')

export const campusAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => {
          const [{ campus }, packet, paths, approaches, edits, numbers] = await Promise.all([
            import(/* @vite-ignore */ campusUrl()) as Promise<{ campus: Campus }>,
            files.json<TrailPacket>(trailsUrl, signal),
            files.json<CampusPaths>(pathsUrl, signal),
            files.json<ApproachPacket>(approachesUrl, signal),
            files.json<PathEdits>(pathEditsUrl, signal),
            files.json<NumberPacket>(numberUrl, signal),
          ])
          if (
            campus?.version !== 2 ||
            typeof campus.directory?.pick !== 'function' ||
            typeof campus.selectIndoorJourney !== 'function'
          )
            throw new Error('Rebuild the indoor viewer with GeoToolkit support.')
          const connected = withRoomNames(withLowerFloors(campus))
          return {
            ...connected,
            network: createWalking(packet, paths, approaches, edits),
            modelRooms: modelRooms(numbers, visitor.sha256, connected.directory),
          }
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:viewer'))

/** The exits, pay stations and the like. A failure leaves the map working without them. */
export const marksAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => readMarks(await files.json<unknown>(marksUrl, signal)),
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:marks'))
/** The campus as lines: the parking stalls, and the coloured map to print. */
export const campusSiteAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => readCampusSite(await files.json<unknown>(siteUrl, signal)),
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:campus-site'))
/** The roads, for one that is cleared of snow. */
export const snowRoadsAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => readRoads(await files.json<GeoJSON.FeatureCollection>(roadsUrl, signal)),
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:snow-roads'))
export const snowRoadsIdle = notAsked<SnowRoad[], Error>('indoor-maps:snow-roads-idle')
/** The same with this browser's changes. */
export const editedMarksAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const { placesAtom } = yield* Effect.tryPromise({ try: () => import('./places'), catch: failed })
      const { marks } = yield* get.result(placesAtom)
      return marks
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:edited-marks'))

/** Who is where. It opens after the map and a failure leaves the map working. */
export const officesAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const files = yield* DataFiles
      const campus = yield* get.result(campusAtom)
      return yield* Effect.tryPromise({
        try: async (signal) => officeDirectory(await files.json<OfficePacket>(officesUrl, signal), campus),
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:offices'))
/** The same with this browser's changes. The editor's code and files load with the first read. */
export const editedOfficesAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const { organizationPreviewAtom } = yield* Effect.tryPromise({ try: () => import('./review'), catch: failed })
      const { offices } = yield* get.result(organizationPreviewAtom)
      // The whole page draws again with these, so typing goes first.
      return yield* afterQuiet(120, Effect.succeed(offices))
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:edited-offices'))

/** The walking paths with this browser's changes. */
export const editedNetworkAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const { pathPreviewAtom } = yield* Effect.tryPromise({ try: () => import('./paths'), catch: failed })
      const { network } = yield* get.result(pathPreviewAtom)
      return network
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:edited-paths'))
export const editedNetworkIdle = notAsked<Walking, Error>('indoor-maps:edited-paths-idle')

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

/** Room tops, cutaways and plain walls, by path. */
export const detailUrls = import.meta.glob<string>('../floor-details-*.bin', {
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

/** What lies round each hallway, for saying only the turns that need it. Read with the first directions. */
export const stepMapAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const files = yield* DataFiles
      const { manifest } = yield* get.result(campusAtom)
      return yield* Effect.tryPromise({
        try: async (signal) => {
          const [{ readStatsPacket }, { stepMap }, { default: url }, { default: obstacles }] = await Promise.all([
            import('../campusStats'),
            import('../stepMap'),
            import('../campus-stats.bin?url'),
            import('../route-obstacles.json'),
          ])
          return stepMap(readStatsPacket(await files.bytes(url, signal), manifest), obstacles)
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:step-map'))

/** The packaged route worker with its text, for asking a copy of it that has our own links and closures. */
export const routeWorkerAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const files = yield* DataFiles
      const { routeWorker: url } = yield* get.result(assetsAtom)
      return yield* Effect.tryPromise({
        try: async (signal): Promise<RouteWorker> => {
          if (!url) throw Error('The visitor has no route worker.')
          const text = new TextDecoder().decode(await files.bytes(url, signal))
          return {
            url,
            text,
            graph: readGraph(text),
            async run(copy, input, stop) {
              const script = URL.createObjectURL(new Blob([copy], { type: 'text/javascript' }))
              try {
                return await runIndoorWorker(() => new Worker(script, { type: 'module' }), input, stop)
              } finally {
                URL.revokeObjectURL(script)
              }
            },
          }
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:route-worker'))

/** Without `rules` a trip is under the ones the page ships with, and without `at` it is walked now. */
export type RouteAsk = Omit<TripRequest, 'worker' | 'stepMap'>

// A new trip, changing either endpoint or leaving the page stops the previous worker.
export const routeAtom = toolRuntime
  .fn((ask: RouteAsk, get) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      // Without the worker a trip is the visitor's own, drawn wherever one floor holds a whole leg.
      const worker = yield* get.result(routeWorkerAtom).pipe(Effect.orElseSucceed(() => undefined))
      // Without its map a trip keeps the visitor's own steps.
      const stepMap = yield* get.result(stepMapAtom).pipe(Effect.orElseSucceed(() => undefined))
      return yield* Effect.tryPromise({
        try: (signal) =>
          planTrip({ ...ask, rules: ask.rules ?? shippedRules, at: ask.at ?? new Date(now), worker, stepMap }, signal),
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:directions'))

/** What sent a trip another way than usual, for the editor's trial walk. */
export const otherWayAtom = toolRuntime
  .fn(({ ask, trip }: { ask: RouteAsk; trip?: PlannedTrip }, get) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const worker = yield* get.result(routeWorkerAtom).pipe(Effect.orElseSucceed(() => undefined))
      return yield* Effect.tryPromise({
        try: (signal) =>
          otherWay({ ...ask, rules: ask.rules ?? shippedRules, at: ask.at ?? new Date(now), worker }, trip, signal),
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:other-way'))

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

export const groundIdle = notAsked<GroundHeight, Error>('indoor-maps:ground-idle')
/** Reads the ground's height at a place, for slopes. Asked for only once a walk is shown. */
export const groundAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => overBridges(groundReader(groundGrid, await files.bytes(groundUrl, signal))),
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
              files.json<FacilityDetails>(cellsUrl, signal),
            ])
            return readFacilityFloors(plans, cells)
          },
          catch: failed,
        })
      }),
    )
    .pipe(Atom.withLabel(review ? 'indoor-maps:review' : 'indoor-maps:interiors'))
}
export const interiorAtom = drawingAtom(false)
export const reviewAtom = import.meta.env.DEV ? drawingAtom(true) : interiorAtom

const unpack = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(gunzipSync(bytes)))

function plansAtom(source: 'building-plans' | 'building-details' | 'fifth-plans') {
  return toolRuntime
    .atom(
      Effect.gen(function* () {
        const files = yield* DataFiles
        return yield* Effect.tryPromise({
          try: async (signal) => {
            if (import.meta.env.DEV && source === 'building-details')
              return readDrawing(await files.json<DrawingPacket>('/__indoor/building-details.json', signal))
            const bytes = await files.bytes(source === 'fifth-plans' ? fifthUrl : buildingUrl, signal)
            return readDrawing(unpack(bytes))
          },
          catch: failed,
        })
      }),
    )
    .pipe(Atom.withLabel('indoor-maps:' + source))
}
export const buildingPlansAtom = plansAtom('building-plans')
export const fifthPlansAtom = plansAtom('fifth-plans')
// The campus comparison is opt-in. Opening a standalone sheet needs no stair mesh.
export const fifthCampusIdle = notAsked<FifthPlan, Error>('indoor-maps:fifth-campus-idle')
export const fifthCampusAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => {
          // One cancellable read of the pair. A plan completing must not
          // invalidate an in-flight stair request or vice versa.
          const [sheet, stairs] = await Promise.all([files.bytes(fifthUrl, signal), files.bytes(stairsUrl, signal)])
          return registerFifth(readDrawing(unpack(sheet)), unpack(stairs))
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:fifth-campus'))

export const buildingDetailsAtom = import.meta.env.DEV ? plansAtom('building-details') : buildingPlansAtom

// One local read per file. No image or location goes into the visitor data or the URL.
export const campusPhotoAtom = requestAtoms((file: File) =>
  toolRuntime
    .atom(
      Effect.gen(function* () {
        if (file.size > 25_000_000) return yield* Effect.fail(new Error('Choose a photo smaller than 25 MB.'))
        const files = yield* LocalFiles
        const bytes = yield* files.bytes(file)
        return yield* Effect.tryPromise({
          try: async (signal) => {
            const [{ showablePhoto }, { readPhotoTags }, { readExif }] = await Promise.all([
              import('@/lib/heic/heicDecodeClient'),
              import('@/lib/photoMatching/readPhotoTags'),
              import('@/lib/photoMatching/exifPose'),
            ])
            const tags = await readPhotoTags(bytes)
            const { blob } = await showablePhoto(file, { signal })
            const bitmap = await createImageBitmap(blob)
            const { width, height } = bitmap
            try {
              const canvas = document.createElement('canvas')
              const scale = Math.min(1, 480 / Math.max(width, height))
              canvas.width = Math.max(1, Math.round(width * scale))
              canvas.height = Math.max(1, Math.round(height * scale))
              const context = canvas.getContext('2d', { willReadFrequently: true })
              if (!context) throw Error('Photo pixels are unavailable.')
              context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
              const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
              return { blob, width, height, pixels, exif: readExif(tags, { width, height }) }
            } finally {
              bitmap.close()
            }
          },
          catch: failed,
        })
      }),
    )
    .pipe(Atom.withLabel('indoor-maps:campus-photo')),
)

const matchWorkerAtom = Atom.make<WorkerStarter>({
  start: () => new Worker(new URL('@/lib/photoMatching/buildingFit.worker.ts', import.meta.url), { type: 'module' }),
}).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:match-worker'))

export const buildingSearchAtom = requestAtoms((request: BuildingSearch) =>
  toolRuntime
    .atom((get) => workerCall<BuildingView[]>(get(matchWorkerAtom).start, request))
    .pipe(Atom.withLabel('indoor-maps:match-buildings')),
)

export const savedCamerasAtom = requestAtoms((file: File) =>
  toolRuntime
    .atom(
      Effect.gen(function* () {
        if (file.size > 2_000_000) return yield* Effect.fail(new Error('Choose a camera file smaller than 2 MB.'))
        const files = yield* LocalFiles
        const bytes = yield* files.bytes(file)
        return yield* Effect.try({ try: () => readCameraFile(new TextDecoder().decode(bytes)), catch: failed })
      }),
    )
    .pipe(Atom.withLabel('indoor-maps:read-cameras')),
)

const facadeWorkerAtom = Atom.make<WorkerStarter>({
  start: () => new Worker(new URL('@/lib/photoMatching/facade.worker.ts', import.meta.url), { type: 'module' }),
}).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:facade-worker'))

export const facadeAtom = requestAtoms((request: FacadeRequest) =>
  toolRuntime
    .atom((get) => workerCall<FacadeResult>(get(facadeWorkerAtom).start, request).pipe(Effect.delay(150)))
    .pipe(Atom.withLabel('indoor-maps:facade')),
)
export const facadeIdle = notAsked<FacadeResult, WorkerFailure>('indoor-maps:facade-idle')
export const windowComparisonAtom = requestAtoms((request: WindowRequest) =>
  toolRuntime
    .atom((get) => workerCall<WindowComparison>(get(facadeWorkerAtom).start, request))
    .pipe(Atom.withLabel('indoor-maps:window-comparison')),
)
export const wallAtom = requestAtoms((request: WallRequest) =>
  toolRuntime
    .atom((get) => workerCall<number[]>(get(facadeWorkerAtom).start, request))
    .pipe(Atom.withLabel('indoor-maps:wall-photos')),
)
export const wallIdle = notAsked<number[], WorkerFailure>('indoor-maps:wall-idle')

export const neighboursAtom = requestAtoms((request: OverlapRequest) =>
  toolRuntime
    .atom(
      Effect.tryPromise({
        try: async (signal) => (await import('../campusOverlap')).matchNeighbours(request, signal),
        catch: failed,
      }),
    )
    .pipe(Atom.withLabel('indoor-maps:photo-overlap')),
)

// Load the same terrain rings and run the same horizon worker as Visual
// Quality. A drag changes the projection without moving the observer.
export const horizonAtom = requestAtoms((eye: { lng: number; lat: number; altitudeMeters: number }) =>
  toolRuntime
    .atom(
      Effect.tryPromise({
        try: async (signal) => {
          const [{ photoHorizon }, { photoTerrainSpec }, { PHOTO_TERRAIN_RINGS, WIDE_RADIUS_METERS }] =
            await Promise.all([
              import('@/pages/dev-forestry/photoWorkClient'),
              import('@/pages/dev-forestry/photoWork'),
              import('@/pages/dev-forestry/photoQueue'),
            ])
          const terrain = photoTerrainSpec(eye.lng, eye.lat, PHOTO_TERRAIN_RINGS)
          const profile = await photoHorizon({ eye, terrain, maxDistanceMeters: WIDE_RADIUS_METERS * 0.95 }, signal)
          if (profile.length < 2) throw Error('No terrain coverage at this position.')
          return profile
        },
        catch: failed,
      }).pipe(Effect.delay(150)),
    )
    .pipe(Atom.withLabel('indoor-maps:terrain-profile')),
)
export const horizonIdle = notAsked<ProfilePoint[], Error>('indoor-maps:no-profile')
export const horizonCheckAtom = requestAtoms((request: HorizonCheck) =>
  toolRuntime
    .atom((get) =>
      workerCall<ReturnType<typeof checkHorizon>>(get(facadeWorkerAtom).start, request).pipe(Effect.delay(100)),
    )
    .pipe(Atom.withLabel('indoor-maps:compare-terrain')),
)
export const horizonCheckIdle = notAsked<ReturnType<typeof checkHorizon>, WorkerFailure>('indoor-maps:no-terrain-check')

export const indoorPathsIdle = notAsked<IndoorPaths, Error>('indoor-maps:paths-idle')
export const indoorPathsAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const files = yield* DataFiles
      const { manifest, network } = yield* get.result(campusAtom)
      return yield* Effect.tryPromise({
        try: async (signal) => {
          const { default: url } = await import('../indoor-paths.bin?url')
          return indoorPaths(await files.bytes(url, signal), manifest, network)
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:paths'))
