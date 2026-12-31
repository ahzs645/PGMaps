/**
 * One session with one engine (`docs/engine-live-scenes.md` and the road view's `pgmaps-engine` protocol in
 * `src/pages/dev-forestry/externalRenderers.ts`), for any page: a still scene drawn from a camera someone else moves,
 * as the road view does, or a live scene driven frame by frame.
 *
 * - **Over a channel that exists**: a worker's (`startEngineWorker`) or a framed page's (`connectFrame`), as
 *   `EngineSurface`'s `onConnect` hands it over (`createEngineSession`); `startEngineSession` starts a worker and
 *   returns a session over it.
 * - **The hello**: what it lists (`accepted`, `hello`); a hello without what the page cannot do without (`needs`)
 *   ends the session. An engine that says hello again has loaded again: it holds nothing, so everything kept is sent
 *   again. One that has not answered within `helloWaitMs` (20 s) is reported (`onSilent`) and, unless the page keeps
 *   waiting (`keepWaiting`), the session ends.
 * - **Kept and sent in order** on each hello: render options (only to an engine listing `render-options-v1`), the
 *   environment (kept across scenes), the scene, the meshes, the camera. Each may be set before the hello. A page that
 *   sends again for itself after a reload sets `resendOnHello: false`; one that works out each camera in the frame of
 *   the scene it follows sets `keepCamera: false`.
 * - **The scene** (`setScene`): through `packScene` when the hello lists `packed-arrays` (narrowed for
 *   `packed-arrays-v2`), with its content key; to an engine listing `scene-keys` that still holds that key, the key
 *   alone, and the whole package if it answers `pgmaps-engine-scene-needed`. A page that readies its next scene while
 *   the last is on screen packs it ahead a step at a time (`prepareScene`), and `setScene` then only hands it over.
 *   `snowRuns` goes only to `snow-runs-v1`, and measured crown shapes (`trees.profiles`) only to `crown-profiles-v1`,
 *   their tips only to `crown-tips-v1` and named drawings only to `tree-drawings-v1`.
 *   Each `pgmaps-engine-ready` reaches `onReady` with its message (a live-tile scene's `generation` in it); `nextReady`
 *   waits for one.
 * - **A still view**: `setCamera` posts `pgmaps-camera` as given (`viewingGap`, `projection` and all), and again after
 *   each new scene. A session that never calls `frame` sends nothing else.
 * - **A live view** (`live-frames-v1`): `frame` sends at most two frames the engine has not answered
 *   (`pgmaps-engine-frame`; an answer to a frame answers every frame before it); the answers' times give `frameMs`.
 *   `setMeshes` (`scene-meshes-v1`) are kept and sent again after each new scene.
 * - **Everything else** goes through the session, not round it: `post` and `on(type)` for the messages it does not
 *   model (tree tiles, captures, capture progress, traces), and `on` for stats and errors as they come.
 * - **Failure** (`onFailure`, once, in plain words): no hello in time, a hello without the needs, an error the page
 *   counts as the end (`endsOn`; by default any not marked `fatal: false`), a script that did not load.
 *
 * Nothing here knows what the page shows, and nothing here is React or a page's state.
 */

import { startEngineWorker, type EngineChannel } from './engineChannel'
import type { EngineEnvironment } from './environment'
import type { ScenePackage } from './scenePackage'
import { sceneForEngine } from './sceneComponents'
import {
  ACCEPTS_NARROW_ARRAYS,
  ACCEPTS_PACKED_ARRAYS,
  ACCEPTS_SCENE_KEYS,
  engineAccepts,
  packScene,
  packSceneSteps,
  type PackedScene,
} from './scenePosting'
import type { Steps } from './steps'
import { failedReason, helloReason, missingCapabilities, silentReason } from './chooseEngine'
import type { FrameCamera, LiveCamera, LiveScenePackage, LocalMesh } from './liveScene'

/** In an engine's hello: it takes `pgmaps-frame` and draws in step with it. */
export const LIVE_FRAMES = 'live-frames-v1'
/** In an engine's hello: it takes `pgmaps-meshes` and a frame's `transforms`. */
export const SCENE_MESHES = 'scene-meshes-v1'
/** In an engine's hello: it takes `snowRuns` in a scene package. */
export const SNOW_RUNS = 'snow-runs-v1'
/** In an engine's hello: it takes `trees.profiles` in a scene package, a measured crown's reach each way. */
export const CROWN_PROFILES = 'crown-profiles-v1'
/** In an engine's hello: it takes `trees.crownTips` beside them. */
export const CROWN_TIPS = 'crown-tips-v1'
/** In an engine's hello: it takes `trees.drawings`, trees drawn by name. */
export const TREE_DRAWINGS = 'tree-drawings-v1'
/** In an engine's hello: it takes a frame's `points`. */
export const FRAME_POINTS = 'frame-points-v1'
/** In an engine's hello: it takes `pgmaps-render-options` (`engineRenderOptions.ts`). */
export const RENDER_OPTIONS = 'render-options-v1'
/** In an engine's hello: it takes a frame's `marks` and `clearMarks`. */
export const GROUND_MARKS = 'ground-marks-v1'
/** In an engine's hello: it takes meshes declared `reshaped` and a frame's `shapes`. */
export const MESH_SHAPES = 'mesh-shapes-v1'
/** In an engine's hello: it takes a mesh's `patterns` and `picture`. */
export const MESH_SURFACES = 'mesh-surfaces-v1'
/** In an engine's hello: it takes `canopySnow` in `pgmaps-environment`. */
export const CANOPY_SNOW = 'canopy-snow-v1'
/** In an engine's hello: it takes `sunColour` and `skyColour` in `pgmaps-environment`. */
export const LIGHT_COLOUR = 'light-colour-v1'
/** In an engine's hello: it takes `exposure: 'auto'` in `pgmaps-environment`. */
export const AUTO_EXPOSURE = 'auto-exposure-v1'
/** In an engine's hello: it takes `nightLight` (the moon) in `pgmaps-environment`. */
export const NIGHT_LIGHT = 'night-light-v1'
/** In an engine's hello: it takes a frame's `lamps`. */
export const FRAME_LAMPS = 'frame-lamps-v1'
/** In an engine's hello: it takes `stars` in `pgmaps-environment`. */
export const SKY_STARS = 'sky-stars-v1'
/** In an engine's hello: it takes `rollDegrees` in a frame's `camera`. */
export const CAMERA_ROLL = 'camera-roll-v1'
/** In an engine's hello: it takes a frame's `bared`. */
export const BARED_CROWNS = 'bared-crowns-v1'
/** Numbers to a place in a frame's `bared`: east, north, reach (m), height it goes up to, share of the snow gone 0 to 1. */
export const BARED_FIELDS = 5
/** Places in one `bared`, at most: past it an engine leaves the rest. */
export const MAX_BARED = 32
/** Numbers to a lamp in a frame's `lamps`: place, way it points, colour, strength, reach (m), half angle (degrees). */
export const LAMP_FIELDS = 12
/** Numbers to a mark in a frame's `marks`: start east, north, end east, north, half width (m), depth 0 to 1. */
export const MARK_FIELDS = 6
/** Marks held for an engine that is not being sent frames, at most; past it the oldest go. */
export const MAX_HELD_MARKS = 50_000

/** At most this many frames sent and not yet answered. */
export const MAX_UNANSWERED = 2
/** An unanswered frame older than this is given up on, so one lost answer never stops the picture. */
export const ANSWER_GIVE_UP_MS = 1000
/**
 * The most silence one frame adds to an engine's count. A page that was hidden, asleep or busy for longer asked for
 * nothing meanwhile, so its gap says nothing about the engine.
 */
export const SILENCE_STEP_MS = 1000
/** How long an engine has to say hello, by default: its worker fetches and compiles its script first. */
export const HELLO_WAIT_MS = 20_000
/** How long a live page might give an engine to draw its first scene: it loads its assets first. */
export const DRAW_WAIT_MS = 60_000

/** A mesh in the package's frame (`meshToPackage`), or a moving part in its own coordinates. */
export type LiveMesh = LocalMesh

export type LiveFrame = {
  camera: FrameCamera
  near: number
  /** 16 numbers for each moving part, in the order the meshes declared them. Handed over: empty after the call. */
  transforms?: Float32Array
  /** x, y, z, size across, opacity for each puff. Handed over; sent only to an engine that takes `frame-points-v1`. */
  points?: Float32Array
  /**
   * Marks pressed into the ground since the last call, `MARK_FIELDS` numbers each, in the package's frame. Never lost:
   * marks given while no frame can go (before the hello, behind the engine) are held and go, in order, with the next
   * frame sent. Not handed over. Sent only to an engine that takes `ground-marks-v1`.
   */
  marks?: Float32Array
  /** Forget every mark pressed so far before this call's: drops the marks held and tells the engine. `ground-marks-v1`. */
  clearMarks?: true
  /**
   * New shapes for meshes declared `reshaped`. The newest shape of each mesh is held until a frame goes. Sent only to
   * an engine that takes `mesh-shapes-v1`; not handed over.
   */
  shapes?: ReadonlyArray<{ id: string; positions: Float32Array; normals?: Float32Array }>
  /**
   * Lamps lit in this frame, `LAMP_FIELDS` numbers each, in the package's frame: at most four. Handed over; sent only to
   * an engine that takes `frame-lamps-v1`.
   */
  lamps?: Float32Array
  /**
   * The trees whose snow has come off, `BARED_FIELDS` numbers each, in the package's frame: at most `MAX_BARED`. They
   * replace those given before and stay until a frame gives others; an empty one ends them. A new scene has none. Held
   * until a frame goes. Not handed over; sent only to an engine that takes `bared-crowns-v1`.
   */
  bared?: Float32Array
}

/** A still view's camera, as `pgmaps-camera` (`engineCamera`), with any fields an engine takes beside it. */
export type StillCamera = LiveCamera & { type?: 'pgmaps-camera'; [field: string]: unknown }

/** A message from the engine, as it came. */
export type EngineReply = { type: string; [field: string]: unknown }

export type EngineErrorMessage = { message: string | null; fatal: boolean | undefined }

export type EngineSessionOptions = {
  /** The engine's name, for reasons. */
  label: string
  /** Capabilities the page cannot do without: a hello without them ends the session. */
  needs?: readonly string[]
  helloWaitMs?: number
  /** Report a silent engine (`onSilent`) and keep waiting for its hello, rather than end the session. */
  keepWaiting?: boolean
  /** How long the engine has to draw the first scene once sent; no limit when absent. */
  drawWaitMs?: number
  /**
   * A live page's limit on an engine that stops answering frames (a worker that died without a word): past this many
   * milliseconds without an answer while the page asks for frames, the session ends. The time before the first picture
   * never counts, and an engine building a later scene has `drawWaitMs` if that is longer. No limit when absent.
   */
  answerWaitMs?: number
  /** Whether an engine's error ends the session. Default: any not marked `fatal: false`. */
  endsOn?: (error: EngineErrorMessage) => boolean
  /** Milliseconds, for the pacing and the give-up; `performance.now` by default. */
  now?: () => number
  /**
   * `false`: a hello after the first sends nothing on the session's own; the page sends again, through the setters,
   * what it wants the reloaded engine to have, in its own order. The first hello still sends what was set before it.
   * Default true: every hello sends everything kept.
   */
  resendOnHello?: boolean
  /**
   * `false`: a camera is sent once, now when a scene has gone, else after the next scene, and then forgotten: never sent
   * again after a later scene or a hello. For a page that works out each camera in the frame of the scene it follows.
   * Default true: kept and sent again after each new scene.
   */
  keepCamera?: boolean
}

/** How the last scene went: whole and plain, whole and packed (`packScene`), or as its key alone. */
export type SceneSentAs = 'plain' | 'packed' | 'key'

export interface EngineSession {
  /** What the engine's first hello listed; rejects with the reason if the session ends before one. */
  readonly hello: Promise<readonly string[]>
  /** The latest hello's list, or null before one. */
  readonly accepted: readonly string[] | null
  accepts: (capability: string) => boolean
  /** Sent only to an engine listing `render-options-v1`; kept and sent again on each hello. */
  setRenderOptions: (options: unknown) => void
  /**
   * Kept across scenes and sent again on each hello. `canopySnow` goes only to an engine listing `canopy-snow-v1`,
   * `sunColour` and `skyColour` only to one listing `light-colour-v1`, `exposure` only to one listing
   * `auto-exposure-v1`, `nightLight` only to one listing `night-light-v1`, `stars` only to one listing `sky-stars-v1`.
   */
  setEnvironment: (environment: EngineEnvironment) => void
  /**
   * A new scene: replaces the last, counts frames from 1 again, and is followed by the meshes and the camera. Meshes
   * placed in the new scene's frame are given with it, so the last scene's are not sent again first.
   */
  setScene: (scene: ScenePackage | LiveScenePackage, meshes?: readonly LiveMesh[]) => void
  /**
   * Packs a scene for the engine a step at a time, ahead of `setScene` with the same object, which then only hands it
   * over. For a page that readies its next scene while the last is on screen; the scene must not change in between.
   * Does nothing before the hello, or for an engine that takes no packed arrays.
   */
  prepareScene: (scene: ScenePackage | LiveScenePackage) => Steps<void>
  /** The content key of the scene last sent (`packScene`), or null when it went plain or not yet. */
  readonly sceneKey: string | null
  /**
   * How the scene last set went (`'packed'` once an engine sent its key alone asked for it whole), or null while it
   * waits for the hello or before any.
   */
  readonly sceneSentAs: SceneSentAs | null
  /** A still view's camera: sent now when a scene has gone, and again after each new scene. */
  setCamera: (camera: StillCamera) => void
  /**
   * Replaces every mesh. Kept, and sent again after each new scene; not handed over. A mesh's `reshaped` goes only to an
   * engine listing `mesh-shapes-v1`, its `patterns` and `picture` only to one listing `mesh-surfaces-v1`; to any other
   * the mesh is in its colours, as declared.
   */
  setMeshes: (meshes: readonly LiveMesh[]) => void
  /**
   * Sends a live frame unless two are unanswered or no scene has gone; true when it went. Its marks and shapes are held
   * when it does not go (`LiveFrame`).
   */
  frame: (frame: LiveFrame) => boolean
  /** Mean time the engine took for its last answered frames, milliseconds; null before any. */
  readonly frameMs: number | null
  /** The engine's last `pgmaps-engine-stats`, or null. */
  readonly stats: EngineReply | null
  /** Each `pgmaps-engine-ready`, as it came. Returns the unsubscribe. */
  onReady: (handler: (ready: EngineReply) => void) => () => void
  /** The next `pgmaps-engine-ready` (with `generation` equal to the one given, when given); rejects on failure. */
  nextReady: (generation?: unknown) => Promise<EngineReply>
  /** Whether the engine has drawn a scene of this session. */
  readonly drawn: boolean
  /** A message the session does not model, its buffers handed over. Dropped once the session has ended. */
  post: (message: { type: string; [field: string]: unknown }, transfer?: Transferable[]) => void
  /** Every message of one type from the engine, after the session has read it. Returns the unsubscribe. */
  on: (type: string, handler: (message: EngineReply) => void) => () => void
  /** Called when the hello wait passes with no hello. Returns the unsubscribe. */
  onSilent: (handler: (reason: string) => void) => () => void
  /** Called once if the session ends on a failure, with the reason in plain words. Returns the unsubscribe. */
  onFailure: (handler: (reason: string) => void) => () => void
  readonly failed: string | null
  /** Stops listening; a session `startEngineSession` started also stops its worker. */
  dispose: () => void
}

const isReply = (value: unknown): value is EngineReply =>
  typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string'

/** Handlers of one kind, called in turn; one that throws does not stop the others or the session. */
function handlers<T>() {
  const set = new Set<(value: T) => void>()
  return {
    add(handler: (value: T) => void) {
      set.add(handler)
      return () => {
        set.delete(handler)
      }
    },
    emit(value: T) {
      for (const handler of [...set]) {
        try {
          handler(value)
        } catch (error) {
          console.error(error)
        }
      }
    },
    clear: () => set.clear(),
  }
}

/**
 * A session over a channel that exists. `release` is called on `dispose` (a worker to stop); without it the channel's
 * owner (`EngineSurface`) lets it go.
 */
export function createEngineSession(
  channel: EngineChannel,
  options: EngineSessionOptions,
  release?: () => void,
): EngineSession {
  const { label } = options
  const needs = options.needs ?? []
  const now = options.now ?? (() => performance.now())
  const endsOn = options.endsOn ?? ((error: EngineErrorMessage) => error.fatal !== false)
  let accepted: readonly string[] | null = null
  let renderOptions: unknown = undefined
  let environment: EngineEnvironment | null = null
  let scene: ScenePackage | LiveScenePackage | null = null
  /** A scene packed ahead (`prepareScene`), for the hello it was packed for. Its buffers go once. */
  let prepared: { scene: ScenePackage | LiveScenePackage; accepted: readonly string[]; packed: PackedScene } | null =
    null
  let sceneSent = false
  let sceneKey: string | null = null
  let sceneSentAs: SceneSentAs | null = null
  /** The key of the package the engine holds since its last hello. */
  let heldKey: string | null = null
  /** The whole package, for an engine sent its key alone that answers it does not hold it. */
  let whole: { key: string; send: () => void } | null = null
  let camera: StillCamera | null = null
  let meshes: readonly LiveMesh[] | null = null
  let lastSent = 0
  let lastAnswered = 0
  /** Marks given while no frame could go, in order, and whether a clear came before them. */
  let heldMarks: Float32Array[] = []
  let heldMarkCount = 0
  let heldClear = false
  /** The newest shape of each reshaped mesh not yet sent. */
  const heldShapes = new Map<string, { id: string; positions: Float32Array; normals?: Float32Array }>()
  /** The bared trees not yet sent. */
  let heldBared: Float32Array | null = null
  const sentAt = new Map<number, number>()
  /** How long the page has asked for frames since the engine last answered one or drew a scene. */
  let silentMs = 0
  let lastFrameAt: number | null = null
  /** A scene has gone and the engine has neither drawn it nor answered a frame since. */
  let building = false
  const times: number[] = []
  let stats: EngineReply | null = null
  let drawn = false
  let failed: string | null = null
  let disposed = false
  const byType = new Map<string, ReturnType<typeof handlers<EngineReply>>>()
  const readyHandlers = handlers<EngineReply>()
  const failureHandlers = handlers<string>()
  const silentHandlers = handlers<string>()

  let settle: { resolve: (accepts: readonly string[]) => void; reject: (error: Error) => void } | null = null
  const hello = new Promise<readonly string[]>((resolve, reject) => {
    settle = { resolve, reject }
  })
  // A page that never waits on `hello` still hears of a failure through `onFailure`.
  hello.catch(() => undefined)

  let drawTimer: ReturnType<typeof setTimeout> | undefined
  const waitMs = options.helloWaitMs ?? HELLO_WAIT_MS
  const helloTimer = setTimeout(() => {
    const reason = silentReason(label, waitMs)
    silentHandlers.emit(reason)
    if (!options.keepWaiting) fail(reason)
  }, waitMs)
  const stopTimers = () => {
    clearTimeout(helloTimer)
    clearTimeout(drawTimer)
  }
  function fail(reason: string) {
    if (failed || disposed) return
    failed = reason
    stopTimers()
    settle?.reject(new Error(reason))
    settle = null
    failureHandlers.emit(reason)
  }

  const live = () => accepted !== null && !failed && !disposed
  const has = (capability: string) => accepted?.includes(capability) ?? false

  const postRenderOptions = () => {
    if (live() && renderOptions !== undefined && has(RENDER_OPTIONS))
      channel.post({ type: 'pgmaps-render-options', options: renderOptions })
  }
  const postEnvironment = () => {
    if (!live() || !environment) return
    const sent: EngineEnvironment = { ...environment }
    if (!has(CANOPY_SNOW)) delete sent.canopySnow
    if (!has(LIGHT_COLOUR)) {
      delete sent.sunColour
      delete sent.skyColour
    }
    if (!has(AUTO_EXPOSURE)) delete sent.exposure
    if (!has(NIGHT_LIGHT)) delete sent.nightLight
    if (!has(SKY_STARS)) delete sent.stars
    channel.post(sent)
  }
  const postMeshes = () => {
    if (!live() || !sceneSent || !meshes || !has(SCENE_MESHES)) return
    const [shaped, surfaced] = [has(MESH_SHAPES), has(MESH_SURFACES)]
    const sent = meshes.map((mesh) => {
      if ((shaped || !mesh.reshaped) && (surfaced || !(mesh.patterns || mesh.picture))) return mesh
      const plain = { ...mesh }
      if (!shaped) delete plain.reshaped
      if (!surfaced) {
        delete plain.patterns
        delete plain.picture
      }
      return plain
    })
    channel.post({ type: 'pgmaps-meshes', meshes: sent })
  }
  /** Holds a call's marks until a frame goes. */
  const holdMarks = (frame: LiveFrame) => {
    if (frame.clearMarks) {
      heldMarks = []
      heldMarkCount = 0
      heldClear = true
    }
    if (frame.marks?.length) {
      heldMarks.push(frame.marks.slice())
      heldMarkCount += frame.marks.length / MARK_FIELDS
      while (heldMarkCount > MAX_HELD_MARKS && heldMarks.length > 1) {
        heldMarkCount -= heldMarks.shift()!.length / MARK_FIELDS
      }
    }
  }
  const postCamera = () => {
    if (!live() || !sceneSent || !camera) return
    channel.post({ ...camera, type: 'pgmaps-camera' })
    if (options.keepCamera === false) camera = null
  }
  /** The scene without what the engine cannot take. */
  const compatibleWith = (from: ScenePackage | LiveScenePackage) => {
    let next = from as LiveScenePackage
    if (next.snowRuns && !has(SNOW_RUNS)) {
      next = { ...next }
      delete next.snowRuns
    }
    const trees = { ...next.trees }
    if (!has(CROWN_PROFILES)) delete trees.profiles
    if (!has(CROWN_PROFILES) || !has(CROWN_TIPS)) delete trees.crownTips
    if (!has(TREE_DRAWINGS)) {
      delete trees.drawings
      delete trees.drawingIds
    }
    if (Object.keys(trees).length < Object.keys(next.trees).length) next = { ...next, trees }
    return sceneForEngine(next, accepted)
  }
  const packing = () => ({ narrow: engineAccepts(accepted, ACCEPTS_NARROW_ARRAYS) })
  function* prepareScene(next: ScenePackage | LiveScenePackage): Steps<void> {
    if (!live() || !accepted || !engineAccepts(accepted, ACCEPTS_PACKED_ARRAYS)) return
    const packedFor = accepted
    const packed = yield* packSceneSteps(compatibleWith(next), packing())
    prepared = { scene: next, accepted: packedFor, packed }
  }
  const postScene = () => {
    if (!live() || !scene) return
    const ahead = prepared?.scene === scene && prepared.accepted === accepted ? prepared.packed : null
    prepared = null
    whole = null
    if (engineAccepts(accepted, ACCEPTS_PACKED_ARRAYS)) {
      const packed = ahead ?? packScene(compatibleWith(scene), packing())
      const sendWhole = () =>
        channel.post({ type: 'pgmaps-scene', scene: packed.scene, key: packed.key }, packed.transfer)
      sceneKey = packed.key
      if (has(ACCEPTS_SCENE_KEYS) && heldKey === packed.key) {
        whole = { key: packed.key, send: sendWhole }
        sceneSentAs = 'key'
        channel.post({ type: 'pgmaps-scene', key: packed.key })
      } else {
        sceneSentAs = 'packed'
        sendWhole()
      }
      heldKey = packed.key
    } else {
      sceneKey = null
      sceneSentAs = 'plain'
      channel.post({ type: 'pgmaps-scene', scene: compatibleWith(scene) })
    }
    sceneSent = true
    if (!drawn && drawTimer === undefined && options.drawWaitMs !== undefined) {
      const drawWaitMs = options.drawWaitMs
      drawTimer = setTimeout(
        () => fail(`${label} did not draw the scene within ${Math.round(drawWaitMs / 1000)} s.`),
        drawWaitMs,
      )
    }
    lastSent = 0
    lastAnswered = 0
    sentAt.clear()
    silentMs = 0
    building = true
    postMeshes()
    postCamera()
  }

  const read = (data: EngineReply) => {
    switch (data.type) {
      case 'pgmaps-engine-hello': {
        const listed = Array.isArray(data.accepts) ? data.accepts.filter((v): v is string => typeof v === 'string') : []
        clearTimeout(helloTimer)
        const missing = missingCapabilities(listed, needs)
        if (missing.length) {
          fail(helloReason(label, missing))
          return
        }
        const again = accepted !== null
        accepted = listed
        // A page saying hello again has loaded again and holds nothing.
        heldKey = null
        settle?.resolve(listed)
        settle = null
        if (again && options.resendOnHello === false) return
        postRenderOptions()
        postEnvironment()
        postScene()
        return
      }
      case 'pgmaps-engine-scene-needed':
        if (whole && data.key === whole.key) {
          const send = whole.send
          whole = null
          sceneSentAs = 'packed'
          send()
        }
        return
      case 'pgmaps-engine-ready':
        if (sceneSent && !drawn) {
          drawn = true
          clearTimeout(drawTimer)
        }
        silentMs = 0
        building = false
        readyHandlers.emit(data)
        return
      case 'pgmaps-engine-frame': {
        const id = typeof data.id === 'number' ? data.id : NaN
        if (!Number.isInteger(id) || !(id > lastAnswered && id <= lastSent)) return
        lastAnswered = id
        silentMs = 0
        building = false
        for (const sent of sentAt.keys()) if (sent <= id) sentAt.delete(sent)
        if (typeof data.ms === 'number' && Number.isFinite(data.ms)) {
          times.push(data.ms)
          if (times.length > 30) times.shift()
        }
        return
      }
      case 'pgmaps-engine-stats':
        stats = data
        return
      case 'pgmaps-engine-error': {
        const error = {
          message: typeof data.message === 'string' ? data.message : null,
          fatal: typeof data.fatal === 'boolean' ? data.fatal : undefined,
        }
        if (endsOn(error)) fail(failedReason(label, error.message))
        return
      }
      default:
    }
  }

  const unlisten = channel.listen((data) => {
    if (!isReply(data) || disposed) return
    if (!failed) read(data)
    // Every message reaches the page's own listeners for its type (errors and traces too, after a failure).
    byType.get(data.type)?.emit(data)
  })

  return {
    hello,
    get accepted() {
      return accepted
    },
    accepts: has,
    setRenderOptions(next) {
      renderOptions = next
      postRenderOptions()
    },
    setEnvironment(next) {
      environment = next
      postEnvironment()
    },
    setScene(next, placed) {
      scene = next
      if (placed) meshes = placed
      sceneSent = false
      sceneSentAs = null
      // A new scene clears the engine's marks: those held belonged to the scene before.
      heldMarks = []
      heldMarkCount = 0
      heldClear = false
      heldBared = null
      postScene()
    },
    prepareScene,
    get sceneKey() {
      return sceneKey
    },
    get sceneSentAs() {
      return sceneSentAs
    },
    setCamera(next) {
      camera = next
      postCamera()
    },
    setMeshes(next) {
      meshes = next
      postMeshes()
    },
    frame(frame) {
      const { camera: view, near, transforms, points, lamps } = frame
      // Marks and shapes wait for an engine that has not said hello yet; one that lacks the capability never gets them.
      const waiting = accepted === null && !failed && !disposed
      if (waiting || (live() && has(GROUND_MARKS))) holdMarks(frame)
      if (waiting || (live() && has(MESH_SHAPES)))
        for (const shape of frame.shapes ?? []) heldShapes.set(shape.id, shape)
      if (frame.bared && (waiting || (live() && has(BARED_CROWNS)))) heldBared = frame.bared.slice()
      if (!live() || !sceneSent || !has(LIVE_FRAMES)) return false
      const at = now()
      if (drawn && lastFrameAt !== null) silentMs += Math.min(at - lastFrameAt, SILENCE_STEP_MS)
      lastFrameAt = at
      if (options.answerWaitMs !== undefined) {
        const limit = building ? Math.max(options.answerWaitMs, options.drawWaitMs ?? 0) : options.answerWaitMs
        if (silentMs > limit) {
          fail(`${label} stopped answering.`)
          return false
        }
      }
      // Free slots without manufacturing a reply. A late answer still
      // proves the renderer is alive until a newer one arrives.
      for (const [id, time] of sentAt) {
        if (at - time < ANSWER_GIVE_UP_MS) break
        sentAt.delete(id)
      }
      if (sentAt.size >= MAX_UNANSWERED) return false
      lastSent += 1
      sentAt.set(lastSent, at)
      const camera = { ...view }
      if (!has(CAMERA_ROLL)) delete camera.rollDegrees
      const message: Record<string, unknown> = { type: 'pgmaps-frame', id: lastSent, camera, near }
      const transfer: ArrayBuffer[] = []
      if (transforms && has(SCENE_MESHES)) {
        message.transforms = transforms
        transfer.push(transforms.buffer as ArrayBuffer)
      }
      if (points && has(FRAME_POINTS)) {
        message.points = points
        transfer.push(points.buffer as ArrayBuffer)
      }
      if (lamps?.length && has(FRAME_LAMPS)) {
        message.lamps = lamps
        transfer.push(lamps.buffer as ArrayBuffer)
      }
      if (has(GROUND_MARKS)) {
        if (heldClear) message.clearMarks = true
        if (heldMarkCount) {
          const marks = new Float32Array(heldMarkCount * MARK_FIELDS)
          let at = 0
          for (const part of heldMarks) {
            marks.set(part, at)
            at += part.length
          }
          message.marks = marks
          transfer.push(marks.buffer as ArrayBuffer)
        }
      }
      heldMarks = []
      heldMarkCount = 0
      heldClear = false
      if (has(MESH_SHAPES) && heldShapes.size) {
        const shapes = [...heldShapes.values()].map(({ id, positions, normals }) => ({
          id,
          positions: positions.slice(),
          ...(normals ? { normals: normals.slice() } : {}),
        }))
        for (const shape of shapes) {
          transfer.push(shape.positions.buffer as ArrayBuffer)
          if (shape.normals) transfer.push(shape.normals.buffer as ArrayBuffer)
        }
        message.shapes = shapes
      }
      heldShapes.clear()
      if (heldBared && has(BARED_CROWNS)) {
        message.bared = heldBared
        transfer.push(heldBared.buffer as ArrayBuffer)
      }
      heldBared = null
      channel.post(message, transfer)
      return true
    },
    get frameMs() {
      return times.length ? times.reduce((sum, ms) => sum + ms, 0) / times.length : null
    },
    get stats() {
      return stats
    },
    onReady: (handler) => readyHandlers.add(handler),
    nextReady: (generation) =>
      new Promise<EngineReply>((resolve, reject) => {
        if (failed) {
          reject(new Error(failed))
          return
        }
        const stopReady = readyHandlers.add((ready) => {
          if (generation !== undefined && ready.generation !== generation) return
          stopReady()
          stopFailure()
          resolve(ready)
        })
        const stopFailure = failureHandlers.add((reason) => {
          stopReady()
          stopFailure()
          reject(new Error(reason))
        })
      }),
    get drawn() {
      return drawn
    },
    post(message, transfer = []) {
      if (!failed && !disposed) channel.post(message, transfer)
    },
    on(type, handler) {
      let set = byType.get(type)
      if (!set) byType.set(type, (set = handlers<EngineReply>()))
      return set.add(handler)
    },
    onSilent: (handler) => silentHandlers.add(handler),
    onFailure(handler) {
      if (failed) {
        handler(failed)
        return () => undefined
      }
      return failureHandlers.add(handler)
    },
    get failed() {
      return failed
    },
    dispose() {
      if (disposed) return
      stopTimers()
      settle?.reject(new Error(`${label} was closed.`))
      settle = null
      disposed = true
      readyHandlers.clear()
      failureHandlers.clear()
      silentHandlers.clear()
      byType.clear()
      unlisten()
      release?.()
    },
  }
}

/**
 * A session with an engine's worker drawing into a canvas laid over `box` (`startEngineWorker`), which takes no pointer
 * input: the page's own controls stay on top of it. Disposing the session stops the worker and removes the canvas.
 */
export function startEngineSession(
  url: string,
  box: HTMLElement,
  options: EngineSessionOptions,
): EngineSession & { canvas: HTMLCanvasElement } {
  const connection = startEngineWorker(new URL(url, window.location.href).href, box, options.label)
  connection.canvas.style.pointerEvents = 'none'
  return Object.assign(createEngineSession(connection.channel, options, connection.dispose), {
    canvas: connection.canvas,
  })
}
