/**
 * The ride drawn by an engine (`docs/engine-live-scenes.md`): the game's `RideRenderer` over a session with the shared
 * engine host (`src/lib/engines/`), for any hill the game can load. The only place that knows both the game and the
 * engines.
 *
 * - On setup it builds the hill's live scene (`rideScene.ts`), the game's scenery and rider as meshes
 *   (`rideScenery`, `RiderFigure`), and starts the engine over a box laid on the ride's canvas, under its buttons.
 * - Each `draw` is one frame: the camera from the ride's eye and target, the rider's parts, the snow in the air, the
 *   marks pressed since the last frame (`ground-marks-v1`) and the shapes of the rider's clothes and wingsuit
 *   (`mesh-shapes-v1`). An engine without the first draws no marks; one without the second is given the clothes in
 *   stiff pieces, and no wingsuit.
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
  createRideStage,
  lampShare,
  LiftCarriers,
  nearestLamps,
  NIGHT_LAMP,
  NightParts,
  OtherPeopleParts,
  RIDE_CONDITIONS,
  RIDE_LAMP,
  RIDE_LENS,
  rideScenery,
  RiderFigure,
  routeMesh,
  siderealDegrees,
  SprayPuffs,
  starsUp,
  type BareCrown,
  type Gear,
  type Point3,
  type RideConditions,
  type RideRenderer,
  type RideRendererFactory,
  type RideRendererSetup,
  type RiderPose,
  type RideViewpoint,
  type RideWorld,
} from '@hart-ski-hill/ride'
import {
  LAMP_FIELDS,
  MESH_SHAPES,
  startEngineSession,
  type EngineSession,
  type LiveMesh,
} from '@/lib/engines/engineSession'
import type { EnginePlan, LiveEngineId } from '@/lib/engines/chooseEngine'
import {
  conditionsEnvironment,
  momentOfSun,
  moonFor,
  resolveLight,
  type Conditions,
  type PageLight,
  type ResolvedLight,
} from '@/lib/engines/conditions'
import {
  cameraFromEyeTarget,
  frameMatrix,
  liveSceneSteps,
  meshToPackage,
  meshToPackageSteps,
  needsNewWindow,
  transformToPackage,
  windowCentre,
  windowSafeRadius,
  type LiveScenePackage,
  type LocalFrame,
} from '@/lib/engines/liveScene'
import { finishSteps, type Steps } from '@/lib/engines/steps'
import type { EngineEnvironment } from '@/lib/engines/environment'
import { RIDE_ENGINE_NEEDS, type RideProgress } from './rideEngines'
import {
  hillCentre,
  rideSceneInputSteps,
  rideWindowShape,
  windowTreesSteps,
  type RideRunField,
  type RideSceneInput,
} from './rideScene'

/** One window a hill is drawn in, worked out: its scene, frame and safe middle, and the scenery in its frame. */
type Window = {
  centre: { x: number; z: number }
  input: RideSceneInput
  scene: LiveScenePackage
  scenery: readonly LiveMesh[]
}

/**
 * A window's making, a step at a time: its snow a segment at a time, then its trees, its scene, the scene packed for
 * the engine and the scenery moved into its frame, so that showing it only hands it over.
 */
type Making = { centre: { x: number; z: number }; steps: Steps<Window>; started: number }

/** What a window change took, for `?measure` (README there, "Testing"). */
export type WindowChange = {
  at: number
  prepareMs: number
  slices: number
  swapMs: number
  sceneMs?: number
  ready?: number
  centre: [number, number]
}

/** How long the engine has to draw the hill once sent: it builds the forest and loads its tree drawings first. */
const FIRST_PICTURE_MS = 60_000
/** An engine that has drawn and then answers no frame for this long has died: the ride's own picture takes over. */
const SILENT_MS = 5000
/** The hill's own lamps an engine is given beside the headlamp: a frame takes four in all (`FRAME_LAMPS`). */
const HILL_LAMPS = 3
/** Their strength, on the scale where the headlamp is 1; one at a station is weaker, being nearer what it lights. */
const LAMP_STRENGTH = { post: 5, station: 0.9 } as const
/**
 * The glow about a lamp an engine lights: puffs before it, each so wide (metres) and so thick, that its own light shows.
 * An engine draws nothing else that is seen through.
 */
const LAMP_GLOW: ReadonlyArray<readonly [number, number]> = [
  [9, 0.22],
  [4.2, 0.4],
  [1.7, 0.9],
]
/** Metres the rider may come within the fine ground's edge before the window moves (never, on a small hill). */
const WINDOW_MARGIN_M = 60
/** Share of the way to a window's edge at which the next is made ready, a little each frame. */
const PREPARE_AT = 0.45
/** Time a frame may spend making the next window ready, ms. */
const PREPARE_BUDGET_MS = 3
/** The groomed snow an engine is given on a large hill, one value every 2 m (a whole hill that fits one window: every metre). */
const SNOW_CELL_M = 2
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

/**
 * The game's conditions with the moment they are of, which the game does not need and an engine is told. The game hands
 * a renderer the very object it was given, so the moment comes back with it.
 */
export type RideLight = RideConditions & Partial<Pick<ResolvedLight, 'moment'>>

/** The game's conditions for the page's choice at a place: the same light whichever picture draws. */
export function rideConditions(conditions: Conditions, place: { lng: number; lat: number }, today: Date): RideLight {
  const light = resolveLight(conditions, { place, today, page: RIDE_PAGE_LIGHT })
  return {
    sun: { azimuthDegrees: light.azimuthDegrees, elevationDegrees: light.elevationDegrees },
    sunColour: light.sunColour,
    skyColour: light.skyColour,
    weather: light.weather,
    cloudCover: light.cloudCover,
    visibilityKm: light.visibilityKm,
    moon: { ...light.nightLight },
    // From the sun as it is drawn, so a stated night has the stars of that midnight, on the day the light is of.
    stars: {
      siderealDegrees: siderealDegrees(light, place.lat, new Date(light.moment.instant)),
      latitudeDegrees: place.lat,
    },
    moment: light.moment,
  }
}

export type EngineRideStatus =
  | { phase: 'starting'; label: string; message: string; files?: RideProgress }
  | { phase: 'drawing'; label: string; frameMs: number | null }
  | { phase: 'fallback'; label: string; reason: string }

export type EngineRideOptions = {
  engine: LiveEngineId
  label: string
  url: string
  /** The day of a light that comes without its moment (the game's own conditions, when the page gives none). */
  today: Date
  onStatus: (status: EngineRideStatus) => void
}

/**
 * The engine's light for the ride's conditions: snow on the ground and on the trees, the sun where the conditions put
 * it (from the hill grid's north, as the ride's own picture), the moment that sun is of, and its colours taken
 * `ENGINE_COLOUR_SCALE` of the way.
 */
export function rideEnvironment(
  conditions: RideLight,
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
      moment: conditions.moment ?? momentOfSun(conditions.sun, place, today),
      // The ride is always on snow, in both pictures.
      ground: 'snow',
    },
    {
      place,
      renderer: engine,
      look: 'photo',
      canopySnow: RIDE_CANOPY_SNOW,
      colourScale: ENGINE_COLOUR_SCALE,
    },
  )
}

/** The ride's renderer, drawn by `options.engine`, with the ride's own picture as its fallback. */
export function engineRideRenderer(
  plan: EnginePlan,
  options: Pick<EngineRideOptions, 'today' | 'onStatus'>,
): RideRendererFactory | undefined {
  if (!plan.engine) return undefined
  return (setup) => new EngineRide(setup, { ...plan, ...options })
}

class EngineRide implements RideRenderer {
  private readonly setup: RideRendererSetup
  private readonly options: EngineRideOptions
  private session: EngineSession | null
  private box: HTMLDivElement | null
  private fallback: RideRenderer | null = null
  private readonly figure = new RiderFigure()
  private carriers: LiftCarriers
  private night: NightParts
  private people: OtherPeopleParts
  private readonly spray = new SprayPuffs()
  private readonly scenery: ReturnType<typeof rideScenery>
  private readonly trees: RideWorld['surveyedTrees']
  private centre: { x: number; z: number }
  private frame!: LocalFrame
  private matrix!: Float64Array
  private safeRadius = 0
  /** The scenery in the shown window's frame. */
  private placed: readonly LiveMesh[] = []
  private route: readonly Point3[] | null = null
  private gear: Gear = 'board'
  private shown = true
  /** Seen from the rider's own eyes, without what is round them. */
  private headless = false
  /** The trees whose snow has come off, and whether the engine has yet to be told. */
  private bare: readonly BareCrown[] = []
  private bareDue = false
  private size: Parameters<RideRenderer['resize']> | null = null
  private statusTimer = 0
  private conditions: RideLight
  private origin: { lng: number; lat: number } = { lng: 0, lat: 0 }
  /** Marks pressed since the last frame, in the package's frame, and whether the marks were cleared first. */
  private marks: number[] = []
  private clearMarks = false
  /** The next window, being made or made, on a hill larger than one. */
  private making: Making | null = null
  private made: Window | null = null
  private slices = 0
  private madeAt = 0
  private timing: { sceneMs: number } | null = null
  /** Each window change, kept only under `?measure`. */
  private readonly changes: WindowChange[] | null =
    typeof location !== 'undefined' && new URLSearchParams(location.search).has('measure') ? [] : null

  constructor(setup: RideRendererSetup, options: EngineRideOptions) {
    this.setup = setup
    this.options = options
    this.conditions = setup.conditions
    this.scenery = rideScenery(setup.hill, setup.world)
    this.carriers = new LiftCarriers(setup.world.lifts, setup.world.dress)
    this.night = new NightParts(setup.hill, setup.world)
    this.people = new OtherPeopleParts(setup.world.dress.others !== 'none')
    this.trees = setup.world.surveyedTrees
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
    const starting = (message: string, files?: RideProgress) =>
      options.onStatus({ phase: 'starting', label: options.label, message, files })
    starting(`Starting ${options.label}…`)
    session.on('pgmaps-engine-trace', ({ stage, detail }) => {
      if (session.drawn) return
      if (stage === 'prepare scene') starting('Preparing the forest…')
      if (stage === 'model files' && detail && typeof detail === 'object' && 'done' in detail && 'total' in detail) {
        const { done, total } = detail
        if (typeof done === 'number' && typeof total === 'number' && total > 0 && done >= 0 && done <= total)
          starting('Loading forest models…', { done, total })
      }
      if (stage === 'prepared scene') starting('Drawing the first view…')
    })
    session.onFailure((reason) => this.fallBack(reason))
    session.onReady(() => {
      const last = this.changes?.at(-1)
      if (last && last.ready === undefined) last.ready = performance.now() - last.at
    })
    if (this.changes) Object.assign(window, { rideWindows: this.changes })
    const stopReady = session.onReady(() => {
      if (!session.drawn) return
      stopReady()
      options.onStatus({ phase: 'drawing', label: options.label, frameMs: null })
      this.statusTimer = window.setInterval(() => {
        if (this.session) options.onStatus({ phase: 'drawing', label: options.label, frameMs: this.session.frameMs })
      }, 1000)
    })
  }

  /** An engine draws the trees as surveyed; the ride's own picture, once it has taken over, draws the tall ones lower. */
  get fullHeightTrees(): boolean {
    return !this.fallback
  }

  get waiting(): boolean {
    return !!this.session && !this.session.drawn
  }

  /**
   * The scene of a window about `centre`, a step at a time (`finishSteps` runs it through). A hill that fits one window is
   * given all its trees and its whole run field, as it always was; a larger one the trees and the groomed snow of the
   * window's fine ground only.
   */
  private *windowSteps(centre: { x: number; z: number }, view: RideViewpoint | null): Steps<Window> {
    const field = yield* this.fieldSteps(centre)
    yield
    const { hill, world } = this.setup
    const shape = rideWindowShape(hill, centre)
    const half = shape.near.half
    const trees = world.fields.whole ? this.trees : yield* windowTreesSteps(this.trees, centre, half)
    yield
    const input = yield* rideSceneInputSteps({
      hill,
      field,
      trees,
      centre,
      verticalFovDegrees: RIDE_LENS.verticalFovDegrees,
      view: view ? { eye: view.eye, target: view.target } : null,
    })
    yield
    const environment = rideEnvironment(this.conditions, input.origin, this.options.today, this.options.engine)
    const scene = yield* liveSceneSteps({ ...input, environment })
    yield
    if (this.session) yield* this.session.prepareScene(scene)
    const scenery: LiveMesh[] = []
    for (const mesh of this.scenery) {
      yield
      scenery.push(yield* meshToPackageSteps(input.frame, mesh))
    }
    return { centre, input, scene, scenery }
  }

  /** The groomed snow of the window about `centre`: the whole field on a hill that fits one window. */
  private *fieldSteps(centre: { x: number; z: number }): Steps<RideRunField> {
    const { hill, world } = this.setup
    if (world.fields.whole) return world.field
    const half = rideWindowShape(hill, centre).near.half
    return yield* world.fields.stepsOver(centre.x - half, centre.z - half, half * 2, SNOW_CELL_M)
  }

  /** Sends a window: its scene, with the meshes in its frame. */
  private show(window: Window): void {
    const { input, scene } = window
    this.placed = window.scenery
    this.centre = window.centre
    this.frame = input.frame
    this.matrix = frameMatrix(input.frame)
    // A large hill moves its window half-way to the fine ground's edge, so trees stand well ahead of the rider.
    this.safeRadius = this.setup.world.fields.whole
      ? windowSafeRadius(input.shape, WINDOW_MARGIN_M)
      : windowSafeRadius(input.shape)
    this.origin = input.origin
    const session = this.session!
    this.sendLight()
    const t0 = performance.now()
    session.setScene(scene, this.meshes())
    this.timing = { sceneMs: performance.now() - t0 }
    // A new scene clears the engine's marks: those not yet sent were the old window's.
    this.marks = []
    this.clearMarks = false
    // And its trees have all their snow.
    this.bareDue = this.bare.length > 0
  }

  /** The hill's scene about the current centre, made at once. */
  private sendWindow(view: RideViewpoint | null): void {
    this.show(finishSteps(this.windowSteps(this.centre, view)))
  }

  /**
   * On a hill larger than one window: once the rider is part-way to the edge, makes the window ahead ready, a little
   * each frame, and shows it when the rider leaves the safe middle; made at once only if it is not ready by then.
   */
  private followWindows(view: RideViewpoint): void {
    // Not before the ride has put the rider on the hill.
    if (this.setup.world.fields.whole || (view.rider.x === 0 && view.rider.z === 0)) return
    const at: [number, number] = [view.rider.x, view.rider.z]
    const away = Math.hypot(at[0] - this.centre.x, at[1] - this.centre.z)
    const shape = rideWindowShape(this.setup.hill, this.centre)
    if (!this.making && !this.made && away > this.safeRadius * PREPARE_AT) {
      // Ahead along the way the rider has come from the centre, as far as the safe middle reaches.
      const ahead: [number, number] = [
        this.centre.x + ((at[0] - this.centre.x) / away) * this.safeRadius,
        this.centre.z + ((at[1] - this.centre.z) / away) * this.safeRadius,
      ]
      const [x, z] = windowCentre(shape, ahead)
      this.making = { centre: { x, z }, steps: this.windowSteps({ x, z }, view), started: performance.now() }
      this.slices = 0
    }
    if (this.making) {
      const until = performance.now() + PREPARE_BUDGET_MS
      this.slices++
      let step = this.making.steps.next()
      while (!step.done && performance.now() < until) step = this.making.steps.next()
      if (step.done) {
        this.made = step.value
        this.madeAt = performance.now() - this.making.started
        this.making = null
      }
    }
    if (!needsNewWindow([this.centre.x, this.centre.z], at, this.safeRadius)) return
    const begun = performance.now()
    const prepared = this.made
    const fits = prepared && !needsNewWindow([prepared.centre.x, prepared.centre.z], at, this.safeRadius * 0.8)
    this.making = null
    this.made = null
    if (fits) this.show(prepared)
    else {
      const [x, z] = windowCentre(shape, at)
      this.centre = { x, z }
      this.sendWindow(view)
    }
    this.changes?.push({
      at: begun,
      prepareMs: fits ? this.madeAt : 0,
      slices: fits ? this.slices : 0,
      swapMs: performance.now() - begun,
      ...(this.timing ?? {}),
      centre: [this.centre.x, this.centre.z],
    })
  }

  /** Every mesh in the shown window's frame: the scenery, the route and the moving parts. */
  private meshes(): LiveMesh[] {
    const route = routeMesh(this.route)
    return [
      ...this.placed,
      ...(route ? [meshToPackage(this.frame, route)] : []),
      // The moving parts' transforms come in this order (`draw`).
      ...[...this.figure.parts, ...this.carriers.parts, ...this.night.parts, ...this.people.parts].map((part) => ({
        ...part,
        moving: true as const,
      })),
    ]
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
    stage.showRider(this.shown, this.headless)
    stage.setBare?.(this.bare)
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

  setConditions(conditions: RideLight): void {
    this.conditions = conditions
    if (this.fallback) this.fallback.setConditions(conditions)
    else if (this.frame) this.sendLight()
  }

  /** The light, and the stars turned into the package's frame. */
  private sendLight(): void {
    const { conditions, origin, matrix: m } = this
    const { today, engine } = this.options
    const stars = starsUp(conditions)
    for (let i = 0; i < stars.length; i += 5) {
      const [x, y, z] = [stars[i], stars[i + 1], stars[i + 2]]
      for (let k = 0; k < 3; k++) stars[i + k] = m[k] * x + m[4 + k] * y + m[8 + k] * z
    }
    this.session?.setEnvironment({
      ...rideEnvironment(conditions, origin, today, engine),
      ...(stars.length ? { stars } : {}),
    })
  }

  setGear(gear: Gear): void {
    this.gear = gear
    this.figure.setGear(gear)
    this.fallback?.setGear(gear)
  }

  showRider(shown: boolean, headless = false): void {
    this.shown = shown
    this.headless = headless
    this.figure.show(shown, headless)
    this.fallback?.showRider(shown, headless)
  }

  setBare(crowns: readonly BareCrown[]): void {
    this.bare = crowns
    this.bareDue = true
    this.fallback?.setBare?.(crowns)
  }

  /** New paint on the cabins or other runs lit: the meshes are sent again, the scene and the ride carry on. */
  setDress(): void {
    if (this.fallback) {
      this.fallback.setDress?.()
      return
    }
    const { hill, world } = this.setup
    this.carriers = new LiftCarriers(world.lifts, world.dress)
    this.night = new NightParts(hill, world)
    if ((world.dress.others !== 'none') !== this.people.parts.length > 0)
      this.people = new OtherPeopleParts(world.dress.others !== 'none')
    if (this.frame) this.session?.setMeshes(this.meshes())
  }

  setRoute(line: readonly Point3[] | null): void {
    this.route = line
    if (this.fallback) this.fallback.setRoute(line)
    else if (this.frame) this.session?.setMeshes(this.meshes())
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

  throwSnow(...snow: Parameters<RideRenderer['throwSnow']>): void {
    if (this.fallback) this.fallback.throwSnow(...snow)
    else this.spray.emit(...snow)
  }

  stepSnow(...step: Parameters<RideRenderer['stepSnow']>): void {
    if (this.fallback) this.fallback.stepSnow(...step)
    else this.spray.step(...step)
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
    // A hill bigger than one window: the next one made ready ahead, and shown once the rider nears the edge.
    if (!this.frame) {
      // Wait for the chosen start and route. A distant run otherwise makes
      // one expensive window at the hill centre and immediately discards it.
      if (!this.setup.world.fields.whole) {
        const shape = rideWindowShape(this.setup.hill, this.centre)
        const [x, z] = windowCentre(shape, [view.rider.x, view.rider.z])
        this.centre = { x, z }
      }
      try {
        this.sendWindow(view)
      } catch (error) {
        this.fallBack(error instanceof Error ? error.message : String(error))
        return
      }
    } else if (!this.waiting) this.followWindows(view)
    const m = this.matrix
    const place = (p: Point3): [number, number, number] => [
      m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12],
      m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13],
      m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14],
    ]
    // An engine that cannot reshape a mesh is shown the clothes in stiff pieces, and not the wingsuit's cloth.
    const reshapes = session.accepts(MESH_SHAPES)
    const rider = this.figure.parts.length * 16
    const carried = rider + this.carriers.parts.length * 16
    const lamps = carried + this.night.parts.length * 16
    const local = new Float32Array(lamps + this.people.parts.length * 16)
    const others = this.setup.world.others.shown(view, this.people.most)
    const share = lampShare(this.conditions)
    this.figure.transforms(local.subarray(0, rider), reshapes)
    this.carriers.transforms(view, local.subarray(rider, carried), share > 0, others.towed)
    this.night.transforms(share > 0, local.subarray(carried, lamps), view.eye)
    this.people.transforms(others, local.subarray(lamps))
    const shapes = reshapes ? this.figure.shapes() : []
    const transforms = new Float32Array(local.length)
    for (let i = 0; i < local.length; i += 16) transformToPackage(m, local.subarray(i, i + 16), transforms, i)
    const spray = this.spray.live()
    const glows = share > 0 ? this.glows(view, share) : []
    const points = new Float32Array(spray.length + glows.length)
    points.set(spray)
    points.set(glows, spray.length)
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
    const bared = this.bareDue
      ? Float32Array.from(
          this.bare.flatMap(({ x, z, reachM, topY, share }) => {
            const [east, north, up] = place({ x, y: topY, z })
            return [east, north, reachM, up, share]
          }),
        )
      : undefined
    this.bareDue = false
    // The session holds marks and bared trees it cannot send yet: every mark the game pressed reaches the engine, in order.
    session.frame({
      camera: {
        ...cameraFromEyeTarget(place(view.eye), place(view.target), view.fovDegrees ?? RIDE_LENS.verticalFovDegrees),
        ...(view.rollDegrees ? { rollDegrees: view.rollDegrees } : {}),
      },
      near: view.nearM ?? RIDE_LENS.nearM,
      ...(bared ? { bared } : {}),
      transforms,
      points,
      ...(marks ? { marks } : {}),
      ...(clearMarks ? { clearMarks: true as const } : {}),
      ...(shapes.length ? { shapes } : {}),
      ...this.lamps(view, share),
    })
  }

  /** The puffs of `LAMP_GLOW`, in the hill's frame, five numbers each. */
  private glows(view: RideViewpoint, share: number): number[] {
    return nearestLamps(this.setup.world.lamps, view.rider, HILL_LAMPS).lamps.flatMap(({ lamp, share: near }) => {
      if (lamp.kind !== 'post') return []
      const { at, toward } = lamp
      const [x, y, z] = [view.eye.x - at.x, view.eye.y - at.y, view.eye.z - at.z]
      const away = Math.hypot(x, y, z) || 1
      // On the eye's side of the lamps, so they do not stand dark against it, but always in the beam that lights it.
      const faced = (x * toward.x + y * toward.y + z * toward.z) / away
      const ahead = Math.max(0, 0.6 - faced) * 1.5
      const before = [x / away + toward.x * ahead, y / away + toward.y * ahead, z / away + toward.z * ahead]
      const far = Math.min(0.8, away * 0.2) / (Math.hypot(before[0], before[1], before[2]) || 1)
      return LAMP_GLOW.flatMap(([size, thick]) => [
        at.x + before[0] * far,
        at.y + before[1] * far,
        at.z + before[2] * far,
        size,
        thick * near * share,
      ])
    })
  }

  /** The headlamp and the hill's lamps nearest the rider, each fading in as it comes near. */
  private lamps(view: RideViewpoint, share: number): { lamps?: Float32Array } {
    const lit = view.lamp
      ? [this.lampNumbers(view.lamp, RIDE_LAMP.colour, 1, RIDE_LAMP.reachM, RIDE_LAMP.halfAngleDegrees)]
      : []
    if (share > 0)
      for (const near of nearestLamps(this.setup.world.lamps, view.rider, HILL_LAMPS).lamps)
        lit.push(
          this.lampNumbers(
            near.lamp,
            NIGHT_LAMP.colour,
            LAMP_STRENGTH[near.lamp.kind] * near.share * share,
            NIGHT_LAMP.reachM,
            NIGHT_LAMP.halfAngleDegrees,
          ),
        )
    if (!lit.length) return {}
    const lamps = new Float32Array(LAMP_FIELDS * lit.length)
    lit.forEach((numbers, i) => lamps.set(numbers, i * LAMP_FIELDS))
    return { lamps }
  }

  private lampNumbers(
    { at, toward }: { at: Point3; toward: Point3 },
    colour: readonly number[],
    strength: number,
    reachM: number,
    halfAngleDegrees: number,
  ): Float32Array {
    const m = this.matrix
    const out = new Float32Array(LAMP_FIELDS)
    for (let k = 0; k < 3; k++) {
      out[k] = m[k] * at.x + m[4 + k] * at.y + m[8 + k] * at.z + m[12 + k]
      out[3 + k] = m[k] * toward.x + m[4 + k] * toward.y + m[8 + k] * toward.z
    }
    out.set([...colour, strength, reachM, halfAngleDegrees], 6)
    return out
  }

  resize(...size: Parameters<RideRenderer['resize']>): void {
    // The engine's box follows its own size (`startEngineWorker`); the fallback is given it when it starts.
    this.size = size
    this.fallback?.resize(...size)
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
