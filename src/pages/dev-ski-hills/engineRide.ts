/**
 * The ride drawn by an engine (`docs/engine-live-scenes.md`): the game's `RideRenderer` over a session with the shared
 * engine host (`src/lib/engines/`), for any hill the game can load. The only place that knows both the game and the
 * engines.
 *
 * - On setup it builds the hill's live scene (`rideScene.ts`), the game's scenery and rider as meshes
 *   (`rideScenery`, `RiderFigure`), and starts the engine over a box laid on the ride's canvas, under its buttons.
 * - Each `draw` is one frame: the camera from the ride's eye and target, the rider's parts, the snow in the air, the
 *   marks pressed since the last frame (`ground-marks-v1`) and the wingsuit's cloth (`mesh-shapes-v1`). An engine
 *   without either draws no marks, and no cloth.
 * - The light and weather (`setConditions`) go to the engine as `pgmaps-environment` (`conditionsEnvironment`), from
 *   the same numbers the ride's own picture draws by (`rideConditions`).
 * - Should the engine fail (no hello, a hello without what the ride needs, an error, no first picture), the ride's own
 *   picture (`createRideStage`) takes over in place, with the gear, the rider, the route and the size it had, and the
 *   page is told why. The ride carries on where it was.
 * - Clips: the ride records the canvas it is given; under an engine that is the page's placeholder for the engine's
 *   OffscreenCanvas, which Chrome records as it records any canvas.
 *
 * Imported only by `SkiRide.tsx`, which is loaded on demand (the game brings three.js).
 */

import {
  clearTrees,
  createRideStage,
  RIDE_CONDITIONS,
  RIDE_LENS,
  rideScenery,
  RiderFigure,
  routeMesh,
  SprayPuffs,
  type Gear,
  type Point3,
  type RideConditions,
  type RideRenderer,
  type RideRendererFactory,
  type RideRendererSetup,
  type RiderPose,
  type RideViewpoint,
} from '@hart-ski-hill/ride'
import { MESH_SHAPES, startEngineSession, type EngineSession, type LiveMesh } from '@/lib/engines/engineSession'
import type { LiveEngineId } from '@/lib/engines/chooseEngine'
import { conditionsEnvironment, moonFor, resolveLight, type Conditions, type PageLight } from '@/lib/engines/conditions'
import {
  buildLiveScene,
  cameraFromEyeTarget,
  frameMatrix,
  meshToPackage,
  needsNewWindow,
  transformToPackage,
  windowCentre,
  windowSafeRadius,
  type LocalFrame,
} from '@/lib/engines/liveScene'
import type { EngineEnvironment } from '@/lib/engines/environment'
import type { RideEntry } from './hills'
import { RIDE_ENGINE_NEEDS } from './rideEngines'
import { hillCentre, rideSceneInput, rideWindowShape } from './rideScene'

/** How long the engine has to draw the hill once sent: it builds the forest and loads its tree drawings first. */
const FIRST_PICTURE_MS = 60_000
/** An engine that has drawn and then answers no frame for this long has died: the ride's own picture takes over. */
const SILENT_MS = 5000
/** Metres the rider may come within the fine ground's edge before the window moves (never, on a small hill). */
const WINDOW_MARGIN_M = 60
/**
 * The deepest mark the game presses (`pressTracks` in `rideView.ts`): 78 in powder, plus 46 at full lean. Its marks go
 * to an engine as that share, so the game's deepest scrape is an engine's deepest (1, about 6 cm).
 */
const DEEPEST_MARK = 78 + 46
/**
 * Snow on the trees under an engine: the ride's own trees carry snow on every tier with green between. Looked at on
 * SmartImposter on 16 December 2026: at 1 (heavy) its crowns are white all over; half gives white tiers on green.
 */
export const RIDE_CANOPY_SNOW = 0.5
/**
 * How far the ride's light colours are taken for an engine. Looked at side by side on 16 December 2026: at 0.55
 * SmartImposter stayed a cold daylight; the whole way gives its snow the ride's lilac shade and warm lit faces, the
 * nearest it comes (`docs/ski-hills.md`, Who draws the ride, says what still differs).
 */
export const ENGINE_COLOUR_SCALE = 1

/** The ride's own light (`RIDE_CONDITIONS`): what `{ kind: 'page' }` conditions stand for. */
export const RIDE_PAGE_LIGHT: PageLight = {
  ...RIDE_CONDITIONS.sun,
  sunColour: RIDE_CONDITIONS.sunColour,
  skyColour: RIDE_CONDITIONS.skyColour,
}

/** The game's conditions for the page's choice at a place: the same light whichever picture draws. */
export function rideConditions(
  conditions: Conditions,
  place: { lng: number; lat: number },
  today: Date,
): RideConditions {
  const light = resolveLight(conditions, { place, today, page: RIDE_PAGE_LIGHT })
  return {
    sun: { azimuthDegrees: light.azimuthDegrees, elevationDegrees: light.elevationDegrees },
    sunColour: light.sunColour,
    skyColour: light.skyColour,
    weather: light.weather,
    cloudCover: light.cloudCover,
    visibilityKm: light.visibilityKm,
    moon: { ...light.nightLight },
  }
}

export type EngineRideStatus =
  | { phase: 'starting'; label: string }
  | { phase: 'drawing'; label: string; frameMs: number | null }
  | { phase: 'fallback'; label: string; reason: string }

export type EngineRideOptions = {
  engine: LiveEngineId
  label: string
  url: string
  forest: RideEntry['forest']
  /** The day the engine's clock reads (the sun's place comes from the conditions). */
  today: Date
  onStatus: (status: EngineRideStatus) => void
}

/**
 * The engine's light for the ride's conditions: snow on the ground and on the trees, the sun where the conditions put
 * it (from the hill grid's north, as the ride's own picture), and its colours taken `ENGINE_COLOUR_SCALE` of the way.
 */
export function rideEnvironment(
  conditions: RideConditions,
  place: { lng: number; lat: number },
  today: Date,
  engine: LiveEngineId,
): EngineEnvironment {
  return conditionsEnvironment(
    {
      ...conditions,
      azimuthDegrees: conditions.sun.azimuthDegrees,
      elevationDegrees: conditions.sun.elevationDegrees,
      // A host's conditions without a moon get the shared stated one.
      nightLight: conditions.moon ?? moonFor(conditions.sun),
    },
    {
      place,
      today,
      renderer: engine,
      ground: 'snow',
      look: 'photo',
      canopySnow: RIDE_CANOPY_SNOW,
      colourScale: ENGINE_COLOUR_SCALE,
    },
  )
}

/** The ride's renderer, drawn by `options.engine`, with the ride's own picture as its fallback. */
export function engineRideRenderer(options: EngineRideOptions): RideRendererFactory {
  return (setup) => new EngineRide(setup, options)
}

class EngineRide implements RideRenderer {
  private readonly setup: RideRendererSetup
  private readonly options: EngineRideOptions
  private session: EngineSession | null
  private box: HTMLDivElement | null
  private fallback: RideRenderer | null = null
  private readonly figure = new RiderFigure()
  private readonly spray = new SprayPuffs()
  private readonly scenery: ReturnType<typeof rideScenery>
  private readonly trees: ReturnType<typeof clearTrees>
  private centre: { x: number; z: number }
  private frame!: LocalFrame
  private matrix!: Float64Array
  private safeRadius = 0
  private route: readonly Point3[] | null = null
  private gear: Gear = 'board'
  private shown = true
  private size: [number, number, number] | null = null
  private statusTimer = 0
  private conditions: RideConditions
  private origin: { lng: number; lat: number } = { lng: 0, lat: 0 }
  /** Marks pressed since the last frame, in the package's frame, and whether the marks were cleared first. */
  private marks: number[] = []
  private clearMarks = false

  constructor(setup: RideRendererSetup, options: EngineRideOptions) {
    this.setup = setup
    this.options = options
    this.conditions = setup.conditions
    this.scenery = rideScenery(setup.hill, setup.world)
    this.trees = clearTrees(setup.hill)
    this.centre = hillCentre(setup.hill)

    // Under the ride's buttons and panels (positioned after it), over its canvas, which stays without a context.
    const box = document.createElement('div')
    Object.assign(box.style, { position: 'absolute', inset: '0', zIndex: '1', pointerEvents: 'none' })
    box.dataset.engine = options.engine
    setup.canvas.after(box)
    this.box = box
    const session = startEngineSession(options.url, box, {
      label: options.label,
      needs: RIDE_ENGINE_NEEDS,
      drawWaitMs: FIRST_PICTURE_MS,
      answerWaitMs: SILENT_MS,
    })
    this.session = session
    options.onStatus({ phase: 'starting', label: options.label })
    session.onFailure((reason) => this.fallBack(reason))
    const stopReady = session.onReady(() => {
      if (!session.drawn) return
      stopReady()
      options.onStatus({ phase: 'drawing', label: options.label, frameMs: null })
      this.statusTimer = window.setInterval(() => {
        if (this.session) options.onStatus({ phase: 'drawing', label: options.label, frameMs: this.session.frameMs })
      }, 1000)
    })
    this.sendWindow(null)
  }

  /** The hill's scene about the current centre, then the meshes in its frame. */
  private sendWindow(view: RideViewpoint | null): void {
    const { hill, world } = this.setup
    const input = rideSceneInput({
      hill,
      field: world.field,
      trees: this.trees,
      forest: this.options.forest,
      centre: this.centre,
      verticalFovDegrees: RIDE_LENS.verticalFovDegrees,
      view: view ? { eye: view.eye, target: view.target } : null,
    })
    this.frame = input.frame
    this.matrix = frameMatrix(input.frame)
    this.safeRadius = windowSafeRadius(input.shape, WINDOW_MARGIN_M)
    this.origin = input.origin
    const session = this.session!
    const environment = rideEnvironment(this.conditions, input.origin, this.options.today, this.options.engine)
    session.setEnvironment(environment)
    session.setScene(buildLiveScene({ ...input, environment }))
    // A new scene clears the engine's marks: those not yet sent were the old window's.
    this.marks = []
    this.clearMarks = false
    this.sendMeshes()
  }

  private sendMeshes(): void {
    const route = routeMesh(this.route)
    const meshes: LiveMesh[] = [
      ...this.scenery.map((mesh) => meshToPackage(this.frame, mesh)),
      ...(route ? [meshToPackage(this.frame, route)] : []),
      ...this.figure.parts.map((part) => ({ ...part, moving: true as const })),
    ]
    this.session?.setMeshes(meshes)
  }

  private fallBack(reason: string): void {
    if (this.fallback) return
    window.clearInterval(this.statusTimer)
    this.session?.dispose()
    this.session = null
    this.box?.remove()
    this.box = null
    const stage = createRideStage({ ...this.setup, conditions: this.conditions })
    stage.setGear(this.gear)
    stage.showRider(this.shown)
    stage.setRoute(this.route)
    if (this.size) stage.resize(...this.size)
    this.fallback = stage
    this.options.onStatus({ phase: 'fallback', label: this.options.label, reason })
  }

  /** The canvas a clip is recorded from: the engine's placeholder while it draws, the ride's own after a fallback. */
  get canvas(): HTMLCanvasElement | null {
    if (this.fallback) return this.fallback.canvas
    return this.session && 'canvas' in this.session
      ? (this.session as EngineSession & { canvas: HTMLCanvasElement }).canvas
      : null
  }

  setConditions(conditions: RideConditions): void {
    this.conditions = conditions
    if (this.fallback) this.fallback.setConditions(conditions)
    else this.session?.setEnvironment(rideEnvironment(conditions, this.origin, this.options.today, this.options.engine))
  }

  setGear(gear: Gear): void {
    this.gear = gear
    this.figure.setGear(gear)
    this.fallback?.setGear(gear)
  }

  showRider(shown: boolean): void {
    this.shown = shown
    this.figure.show(shown)
    this.fallback?.showRider(shown)
  }

  setRoute(line: readonly Point3[] | null): void {
    this.route = line
    if (this.fallback) this.fallback.setRoute(line)
    else this.sendMeshes()
  }

  poseRider(pose: RiderPose, dt: number): void {
    if (this.fallback) this.fallback.poseRider(pose, dt)
    else this.figure.pose(pose, dt)
  }

  moveTracks(x: number, z: number): void {
    // An engine keeps the marks near the eye itself.
    this.fallback?.moveTracks(x, z)
  }

  pressTrack(ax: number, az: number, bx: number, bz: number, halfWidthM: number, depth: number): void {
    if (this.fallback) {
      this.fallback.pressTrack(ax, az, bx, bz, halfWidthM, depth)
      return
    }
    const m = this.matrix
    // East and north of the hill's x and z (the package's frame turns about the vertical only).
    this.marks.push(
      m[0] * ax + m[8] * az + m[12],
      m[1] * ax + m[9] * az + m[13],
      m[0] * bx + m[8] * bz + m[12],
      m[1] * bx + m[9] * bz + m[13],
      halfWidthM,
      Math.min(1, Math.max(0, depth / DEEPEST_MARK)),
    )
  }

  clearTracks(): void {
    if (this.fallback) {
      this.fallback.clearTracks()
      return
    }
    this.marks = []
    this.clearMarks = true
  }

  throwSnow(x: number, y: number, z: number, vx: number, vy: number, vz: number, sizeM: number): void {
    if (this.fallback) this.fallback.throwSnow(x, y, z, vx, vy, vz, sizeM)
    else this.spray.emit(x, y, z, vx, vy, vz, sizeM)
  }

  stepSnow(dt: number): void {
    if (this.fallback) this.fallback.stepSnow(dt)
    else this.spray.step(dt)
  }

  clearSnow(): void {
    if (this.fallback) this.fallback.clearSnow()
    else this.spray.clear()
  }

  draw(view: RideViewpoint): void {
    if (this.fallback) {
      this.fallback.draw(view)
      return
    }
    const session = this.session
    if (!session) return
    // A hill bigger than one window: a new one once the rider nears the fine ground's edge.
    const at: [number, number] = [view.rider.x, view.rider.z]
    if (needsNewWindow([this.centre.x, this.centre.z], at, this.safeRadius)) {
      const [x, z] = windowCentre(rideWindowShape(this.setup.hill, this.centre), at)
      this.centre = { x, z }
      this.sendWindow(view)
    }
    const m = this.matrix
    const place = (p: Point3): [number, number, number] => [
      m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12],
      m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13],
      m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14],
    ]
    const local = this.figure.transforms()
    // An engine that cannot reshape a mesh is not shown the cloth: its declared shape is the unposed one.
    const shapes = session.accepts(MESH_SHAPES) ? this.figure.shapes() : []
    if (!session.accepts(MESH_SHAPES)) {
      const cloth = this.figure.parts.findIndex((part) => part.reshaped)
      if (cloth >= 0) local.fill(0, cloth * 16, cloth * 16 + 16)
    }
    const transforms = new Float32Array(local.length)
    for (let i = 0; i < local.length; i += 16) transformToPackage(m, local.subarray(i, i + 16), transforms, i)
    const points = this.spray.live()
    for (let i = 0; i < points.length; i += 5) {
      const [e, n, u] = place({ x: points[i], y: points[i + 1], z: points[i + 2] })
      points[i] = e
      points[i + 1] = n
      points[i + 2] = u
    }
    const marks = this.marks.length ? Float32Array.from(this.marks) : undefined
    const clearMarks = this.clearMarks
    this.marks = []
    this.clearMarks = false
    // The session holds marks it cannot send yet: every mark the game pressed reaches the engine, in order.
    session.frame({
      camera: cameraFromEyeTarget(place(view.eye), place(view.target), RIDE_LENS.verticalFovDegrees),
      near: RIDE_LENS.nearM,
      transforms,
      points,
      ...(marks ? { marks } : {}),
      ...(clearMarks ? { clearMarks: true as const } : {}),
      ...(shapes.length ? { shapes } : {}),
    })
  }

  resize(width: number, height: number, pixelRatio: number): void {
    // The engine's box follows its own size (`startEngineWorker`); the fallback is given it when it starts.
    this.size = [width, height, pixelRatio]
    this.fallback?.resize(width, height, pixelRatio)
  }

  lighten(): boolean {
    return this.fallback?.lighten() ?? false
  }

  dispose(): void {
    window.clearInterval(this.statusTimer)
    this.session?.dispose()
    this.session = null
    this.box?.remove()
    this.box = null
    this.fallback?.dispose()
  }
}
