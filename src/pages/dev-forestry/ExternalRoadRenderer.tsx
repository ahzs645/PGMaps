/**
 * Another engine drawing the road view (`externalRenderers.ts`): a worker drawing into a canvas over PGMaps' road
 * view, or its own page in a frame there (`EngineSurface`), fed the scene package and the drive camera. Neither takes
 * pointer input, so dragging to look round, driving and every control still go to PGMaps' map underneath, and the
 * engine follows it. Everything sent to the engine and heard from it goes through one `EngineSession`
 * (`src/lib/engines/engineSession.ts`); live tree tiles and captures go through its `post` and `on`.
 */

import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react'
import { Loader2 } from 'lucide-react'
import type { MapRef } from '@/components/ui/map'
import { EngineSurface } from '@/components/ui/engine-surface'
import { MapOverlay } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import type { EngineChannel } from '@/lib/engines/engineChannel'
import { createEngineSession } from '@/lib/engines/engineSession'
import { viewingGapFor, type ViewingGapTarget } from './forest'
import type { DrivePose } from './driveController'
import {
  engineCamera,
  engineEnvironment,
  type EngineEnvironmentChoice,
  engineStatsLine,
  isFigureRendererId,
  needsNewPackage,
  roadRendererInfo,
  type RoadRendererId,
} from './externalRenderers'
import type { RenderEngineId } from './renderEstimate'
import { captureTransfer, type EngineCaptureRequest } from './engineCapture'
import type { ScenePackage } from '@/lib/engines/scenePackage'
import { TREE_TILE_CAPABILITY, TREE_TILE_INTERVAL_MS, type createLiveTreeTiles } from './liveTreeTiles'
import { captureForEngine, withTimeLeft } from './engineRequests'
import { DEFAULT_ENGINE_RENDER_OPTIONS, type EngineRenderOptions } from './engineRenderOptions'

type Props = {
  renderer: Exclude<RoadRendererId, 'pgmaps'>
  url: string
  mapRef: RefObject<MapRef | null>
  poseRef: RefObject<DrivePose | null>
  viewingGapTarget: ViewingGapTarget | null
  /** The scene package round an eye (the drive's current one when null), or null while the road view cannot make one. */
  buildScene: (eye: { lng: number; lat: number } | null, tileGeneration?: number) => ScenePackage | null
  openTreeTiles: (scene: ScenePackage) => ReturnType<typeof createLiveTreeTiles>
  /** A new object when the stand itself changes (harvest phase, forest records, openings, terrain): a new package. */
  stand: object
  /** The light and weather to draw; sent on its own, so a change never rebuilds the stand. */
  environment: EngineEnvironmentChoice
  renderOptions?: EngineRenderOptions
  /** Back to PGMaps' own drawing. */
  onUsePgmaps: () => void
  /** Filled while the engine listens: asks it for an analysis sheet's frames (`engineCapture.ts`). */
  captureRef?: MutableRefObject<EngineCaptureHandle | null>
}

/** How the page asks the engine in the frame for a capture. */
export type EngineCaptureHandle = {
  renderer: RenderEngineId
  label: string
  /**
   * Has the engine draw `scene` (a package sized for the capture), waits until it is ready, then sends the request
   * made for that package and resolves with the engine's reply, raw (`readCaptureReply` checks it). The engine keeps
   * drawing `scene` afterwards. The request may be a promise: what it waits on (the frame's stand) is then built
   * while the engine builds the scene, not before the scene is sent.
   */
  capture: (
    scene: ScenePackage,
    request: (
      scene: ScenePackage,
      renderOptions?: EngineRenderOptions,
    ) => EngineCaptureRequest | Promise<EngineCaptureRequest>,
    renderOptions?: EngineRenderOptions,
  ) => Promise<unknown>
}

/** How often, and how long, the bridge retries a scene the road view cannot build yet (its terrain still loading). */
const SCENE_RETRY_MS = 1000
const SCENE_WAIT_MS = 120_000
const SLOW_TREE_TILES = 'Still preparing tree details. The coarse canopy is still visible.'

/** Longest an engine has to build a capture's scene and draw its frames. */
const CAPTURE_TIMEOUT_MS = 180_000
/** An engine that has not said hello by now (its server not running, a wrong address, a worker never built). */
const NO_ANSWER_MS = 20_000

type Phase = 'starting' | 'building' | 'ready' | 'error'

export function ExternalRoadRenderer({
  renderer,
  url,
  mapRef,
  poseRef,
  viewingGapTarget,
  buildScene,
  openTreeTiles,
  stand,
  environment,
  renderOptions = DEFAULT_ENGINE_RENDER_OPTIONS,
  onUsePgmaps,
  captureRef,
}: Props) {
  const info = roadRendererInfo(renderer)
  const [channel, setChannel] = useState<EngineChannel | null>(null)
  const [phase, setPhase] = useState<Phase>('starting')
  const [message, setMessage] = useState<string | null>(null)
  const [stats, setStats] = useState<Record<string, unknown> | null>(null)
  // The latest scene builder, for the bridge, which lives outside render.
  const gapTargetRef = useRef(viewingGapTarget)
  const buildRef = useRef(buildScene)
  const openTreeTilesRef = useRef(openTreeTiles)
  const environmentRef = useRef(environment)
  const renderOptionsRef = useRef(renderOptions)
  useLayoutEffect(() => {
    gapTargetRef.current = viewingGapTarget
    buildRef.current = buildScene
    openTreeTilesRef.current = openTreeTiles
    environmentRef.current = environment
    renderOptionsRef.current = renderOptions
  })
  // The bridge runs on every map move and must never re-render the page, so it is plain functions over refs.
  const bridgeRef = useRef<{
    sendScene: () => void
    sendEnvironment: () => void
    sendRenderOptions: () => void
    sendCamera: () => void
  } | null>(null)

  useEffect(() => {
    if (!channel) return
    // The page builds each scene only once the engine has said what it takes (a live-tile generation), and works out
    // each camera in the frame of the scene it follows; so the session sends what it is handed when it is handed it:
    // nothing again on its own when a reloaded engine says hello (`resendOnHello`), and no camera kept for the next
    // scene (`keepCamera`). An engine stops only on an error it marks fatal; one that is slow to answer is waited for.
    const session = createEngineSession(channel, {
      label: info.label,
      needs: [],
      helloWaitMs: NO_ANSWER_MS,
      keepWaiting: true,
      endsOn: (error) => error.fatal === true,
      resendOnHello: false,
      keepCamera: false,
    })
    let listening = false
    let current: ScenePackage | null = null
    let tiles: ReturnType<typeof createLiveTreeTiles> | null = null
    let generation = 0
    let tileReady = false
    let commitTiles: (() => void) | null = null
    let tileFailures = 0
    let tileTimer = 0
    let tileAckTimer = 0
    const pauseTiles = () => {
      tileReady = false
      commitTiles = null
      setMessage('Tree details paused. The coarse canopy is still visible.')
    }
    const sendCamera = () => {
      const map = mapRef.current
      if (!map || !current || !listening) return
      const pose = poseRef.current
      const canvas = map.getCanvas()
      if (!canvas.clientWidth || !canvas.clientHeight) return
      const eye = pose
        ? { lng: pose.lng, lat: pose.lat, elevationMeters: pose.eyeElevationMeters }
        : { lng: current.origin.lng, lat: current.origin.lat, elevationMeters: current.camera.position[2] }
      const gap = gapTargetRef.current
      const camera = engineCamera(current.origin, eye, {
        bearingDegrees: map.getBearing(),
        // MapLibre's pitch is 90° at the horizon.
        pitchDegrees: map.getPitch() - 90,
        verticalFovDegrees: map.getVerticalFieldOfView(),
        viewport: {
          width: canvas.clientWidth,
          height: canvas.clientHeight,
          pixelRatio: canvas.width / canvas.clientWidth,
        },
      })
      session.setCamera({
        ...camera,
        ...(session.accepts('viewing-gap-v1') ? { viewingGap: gap ? viewingGapFor(eye, gap) : null } : {}),
      })
      if (!tiles || !tileReady || commitTiles || tileTimer) return
      tileTimer = window.setTimeout(() => {
        tileTimer = 0
        sendCamera()
      }, TREE_TILE_INTERVAL_MS)
      const update = tiles.next(
        camera.position,
        camera.bearingDegrees,
        camera.projection?.horizontalFovDegrees ?? camera.verticalFovDegrees,
      )
      if (update) {
        commitTiles = update.commit
        // The first batch can include a model bake. Keep the pending commit:
        // it blocks a second batch and lets a late, same-generation reply resume streaming.
        tileAckTimer = window.setTimeout(() => setMessage(SLOW_TREE_TILES), 30000)
        session.post(update.message, update.transfer)
      } else {
        window.clearTimeout(tileTimer)
        tileTimer = 0
      }
    }
    const sendEnvironment = () => {
      if (!listening) return
      // Keep the site used by the scene's initial light. A drive moves the eye while the stand stays put.
      const place = current?.origin ?? poseRef.current
      if (place) session.setEnvironment(engineEnvironment(environmentRef.current, place, new Date(), renderer))
    }
    // Sent only to an engine that takes them (`render-options-v1`), which the session checks.
    const sendRenderOptions = () => {
      if (listening) session.setRenderOptions(renderOptionsRef.current)
    }
    // The road view's terrain may still be loading when an engine is chosen: wait for it, retrying, rather than
    // stopping with an error the engine never recovers from.
    let waitTimer = 0
    let waitedMs = 0
    const sendScene = () => {
      if (!listening || captureFailure || session.failed) return
      window.clearTimeout(waitTimer)
      const pose = poseRef.current
      let scene: ScenePackage | null = null
      try {
        scene = buildRef.current(
          pose ? { lng: pose.lng, lat: pose.lat } : null,
          session.accepts(TREE_TILE_CAPABILITY) ? ++generation : undefined,
        )
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error)
        if (waitedMs < SCENE_WAIT_MS) {
          setPhase('starting')
          setMessage(null)
          waitedMs += SCENE_RETRY_MS
          waitTimer = window.setTimeout(sendScene, SCENE_RETRY_MS)
          return
        }
        setPhase('error')
        setMessage(text)
        return
      }
      waitedMs = 0
      if (!scene) return
      current = scene
      tiles = scene.liveTreeTiles ? openTreeTilesRef.current(scene) : null
      tileReady = false
      commitTiles = null
      tileFailures = 0
      window.clearTimeout(tileTimer)
      window.clearTimeout(tileAckTimer)
      tileTimer = 0
      setPhase('building')
      sendEnvironment()
      session.setScene(scene)
      sendCamera()
    }
    bridgeRef.current = { sendScene, sendEnvironment, sendRenderOptions, sendCamera }

    // Captures: the next `ready` after a capture's scene, then the reply with the request's id.
    let readyWaiter: (() => void) | null = null
    let captureFailure: ((error: Error) => void) | null = null
    const replies = new Map<string, (data: unknown) => void>()
    const capture: EngineCaptureHandle['capture'] = (scene, makeRequest, options = { ...renderOptionsRef.current }) =>
      new Promise((resolve, reject) => {
        if (!listening) {
          reject(new Error(`${info.label} is not running yet.`))
          return
        }
        if (captureFailure) {
          reject(new Error(`${info.label} is already capturing a view.`))
          return
        }
        let id: string | null = null
        let finished = false
        // The capture's limit runs from here, the scene's build included; the request says how much of it is left.
        const startedAt = performance.now()
        const timer = window.setTimeout(() => {
          captureFailure?.(new Error(`${info.label} did not finish the capture in ${CAPTURE_TIMEOUT_MS / 1000} s.`))
        }, CAPTURE_TIMEOUT_MS)
        captureFailure = (error) => {
          finished = true
          window.clearTimeout(timer)
          readyWaiter = null
          captureFailure = null
          if (id) replies.delete(id)
          reject(error)
          if (session.accepts(TREE_TILE_CAPABILITY)) sendScene()
        }
        readyWaiter = () => {
          readyWaiter = null
          Promise.resolve()
            .then(() => makeRequest(scene, options))
            .then(
              (request) => {
                if (finished) return
                request = captureForEngine(request, session.accepted, options)
                request = withTimeLeft(request, session.accepted, CAPTURE_TIMEOUT_MS - (performance.now() - startedAt))
                id = request.id
                replies.set(request.id, (data) => {
                  window.clearTimeout(timer)
                  captureFailure = null
                  finished = true
                  resolve(data)
                  if (session.accepts(TREE_TILE_CAPABILITY)) sendScene()
                })
                session.post(request, captureTransfer(request))
              },
              (error: unknown) => {
                captureFailure?.(error instanceof Error ? error : new Error(String(error)))
              },
            )
        }
        current = scene
        tiles = null
        tileReady = false
        commitTiles = null
        window.clearTimeout(tileAckTimer)
        setPhase('building')
        sendEnvironment()
        session.setScene(scene)
        sendCamera()
      })
    if (captureRef && isFigureRendererId(renderer)) captureRef.current = { renderer, label: info.label, capture }

    // What the engine says, by type, through the session (`on`): it has read each message first.
    session.on('pgmaps-tree-tiles-applied', (raw) => {
      if (tiles && commitTiles && raw.generation === current?.liveTreeTiles?.generation) {
        window.clearTimeout(tileAckTimer)
        setMessage((previous) => (previous === SLOW_TREE_TILES ? null : previous))
        if (raw.error) {
          if (++tileFailures >= 2) {
            pauseTiles()
            return
          }
        } else {
          commitTiles()
          tileFailures = 0
        }
        commitTiles = null
        sendCamera()
      }
    })
    session.on('pgmaps-engine-capture', (raw) => {
      if (typeof raw.id !== 'string') return
      const reply = replies.get(raw.id)
      replies.delete(raw.id)
      reply?.(raw)
    })
    const connected = () => {
      listening = true
      sendRenderOptions()
      sendScene()
    }
    session.on('pgmaps-engine-hello', connected)
    session.on('pgmaps-engine-ready', (raw) => {
      if (raw.generation !== current?.liveTreeTiles?.generation) return
      tileReady = !!tiles
      setPhase('ready')
      setMessage(null)
      sendCamera()
      readyWaiter?.()
    })
    session.on('pgmaps-engine-stats', (data) => setStats(data))
    session.on('pgmaps-engine-error', (data) => {
      const said = (data.message as string | undefined) ?? 'The engine stopped.'
      window.clearTimeout(tileAckTimer)
      captureFailure?.(new Error(said))
      setPhase('error')
      setMessage(said)
    })
    // An engine that never answers (its server not running, a wrong address, a worker never built) says so rather
    // than spinning; a hello after that is still taken.
    session.onSilent(() => {
      setPhase('error')
      setMessage(`no answer from ${new URL(url, window.location.href).origin}. Is it running?`)
    })

    // A buffered hello or startup failure can precede these listeners.
    if (session.failed) {
      setPhase('error')
      setMessage(session.failed)
    } else if (session.accepted) connected()

    // The camera, once a frame at most; a new package once the eye has left the old one's stand.
    const map = mapRef.current
    let frame = 0
    const onMove = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const pose = poseRef.current
        if (
          current &&
          pose &&
          (tiles ? tiles.outside(pose) : needsNewPackage(current.origin, pose, current.treeRadiusMeters))
        )
          sendScene()
        else sendCamera()
      })
    }
    map?.on('move', onMove)
    map?.on('resize', onMove)

    return () => {
      bridgeRef.current = null
      listening = false
      captureFailure?.(new Error(`${info.label} closed during the capture.`))
      window.clearTimeout(waitTimer)
      window.clearTimeout(tileTimer)
      window.clearTimeout(tileAckTimer)
      if (captureRef?.current?.capture === capture) captureRef.current = null
      replies.clear()
      readyWaiter = null
      session.dispose()
      map?.off('move', onMove)
      map?.off('resize', onMove)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [channel, url, mapRef, poseRef, captureRef, renderer, info.label])

  // A new scene when the stand changes.
  useEffect(() => {
    bridgeRef.current?.sendScene()
  }, [stand])
  useEffect(() => {
    bridgeRef.current?.sendCamera()
  }, [viewingGapTarget])
  // The light and weather, on their own.
  useEffect(() => {
    bridgeRef.current?.sendEnvironment()
  }, [environment])
  useEffect(() => {
    bridgeRef.current?.sendRenderOptions()
  }, [renderOptions])

  return (
    <>
      <EngineSurface
        url={url}
        title={`Road view drawn by ${info.label}`}
        onConnect={setChannel}
        data-testid="road-view-engine"
        data-engine={renderer}
        data-engine-phase={phase}
        className={phase === 'error' ? 'invisible absolute inset-0 h-full w-full' : 'absolute inset-0 h-full w-full'}
      />
      <MapOverlay
        position="top-center"
        clearChrome
        role="status"
        className="flex max-w-[22rem] items-center gap-1.5 px-2.5 py-1.5 text-xs"
        data-testid="road-view-engine-status"
      >
        {phase === 'error' ? (
          <span className="text-warning">
            {info.label}: {message} <TextButton onClick={onUsePgmaps}>Use PGMaps</TextButton>
          </span>
        ) : phase === 'ready' ? (
          <span>{message ?? engineStatsLine(info, stats)} · display only; figures are PGMaps&apos; own</span>
        ) : (
          <>
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
            {phase === 'starting' ? `Starting ${info.label}…` : `${info.label} is building the stand…`}
          </>
        )}
      </MapOverlay>
    </>
  )
}
