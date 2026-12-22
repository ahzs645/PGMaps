/**
 * A LiDAR survey drawn by SmartImposter over its native map: the shared engine session (`src/lib/engines/`), a live
 * scene from the shared tree record (`surveyPackage`) and a still view that follows the map. The native map stays
 * underneath and shows whenever the engine has nothing true to show: before it has drawn, and where it lacks what the
 * page has on (`SmartStatus.reason` says so).
 */
import type { Map as MapGL } from 'maplibre-gl'
import { chooseEngine } from '@/lib/engines/chooseEngine'
import { lightEnvironment, resolveLight } from '@/lib/engines/conditions'
import { CROWN_PROFILES, startEngineSession, type EngineSession } from '@/lib/engines/engineSession'
import { NEUTRAL_FOREST_LIGHT, NO_HAZE_KM } from '@/lib/engines/environment'
import { localFrame } from '@/lib/geo/sceneCamera'
import { FIXED_TREE_LIGHT } from '@/lib/trees/treeLight'
import { measuredPositions, surveyPackage, type SurveySource } from './forestScene'

/** In an engine's hello: it draws a survey's measured returns (`pgmaps-lidar`) against its own depth. */
export const LIDAR_RETURNS = 'lidar-returns-v1'
/** In an engine's hello: `generatedGroundCover: false` in a scene keeps its own undergrowth and grass off the ground. */
export const GROUND_COVER = 'ground-cover-v1'

/** Still scenes load their models first; a survey has waited this long for its first picture since it could be drawn. */
const DRAW_WAIT_MS = 90_000

/** The eye behind a survey map, which is centred with no padding. */
export function forestCamera(map: MapGL, source: Pick<SurveySource, 'centre' | 'datum'>) {
  const frame = localFrame(source.centre)
  const verticalFovDegrees = map.getVerticalFieldOfView()
  const bearingDegrees = map.getBearing()
  const pitchDegrees = map.getPitch() - 90
  const [east, north] = frame.offset(map.getCenter().toArray())
  const distance =
    map.getCanvas().clientHeight /
    (2 * Math.tan((verticalFovDegrees * Math.PI) / 360) * 512 * 2 ** map.getZoom() * frame.unit)
  const horizontal = distance * Math.cos((pitchDegrees * Math.PI) / 180)
  const altitude = source.datum + map.getCenterElevation() - distance * Math.sin((pitchDegrees * Math.PI) / 180)
  return {
    position: [
      east - horizontal * Math.sin((bearingDegrees * Math.PI) / 180),
      north - horizontal * Math.cos((bearingDegrees * Math.PI) / 180),
      altitude,
    ] as [number, number, number],
    bearingDegrees,
    pitchDegrees,
    verticalFovDegrees,
    rollDegrees: 0 as const,
  }
}

/** `ready`: the engine's picture is up. `native`: the map's own is, for `reason`. `unavailable`: no engine here. */
export type SmartStatus =
  | { state: 'loading' }
  | { state: 'ready'; note: string | null }
  | { state: 'native' | 'unavailable'; reason: string }

export type SurveyLook = {
  /** Whether the engine may grow grass and understory of its own. */
  groundCover: boolean
  dots: boolean
  /** Across a dot, CSS pixels. */
  dotDiameter: number
}

/** What an engine cannot show truly of this survey, in plain words, or null when it can draw it. */
export function surveyRefusal(
  accepts: (capability: string) => boolean,
  source: Pick<SurveySource, 'measuredCrowns'>,
  look: Pick<SurveyLook, 'dots'>,
): string | null {
  if (source.measuredCrowns && !accepts(CROWN_PROFILES)) return 'SmartImposter cannot draw measured crown shapes yet.'
  if (look.dots && !accepts(LIDAR_RETURNS)) return 'SmartImposter cannot draw the LiDAR dots yet.'
  return null
}

/** The page's trees keep one fixed light, so the engine's stand in the same. */
function surveyLight([lng, lat]: SurveySource['centre'], today: Date) {
  const place = { lng, lat }
  const light = resolveLight(
    { sun: { kind: 'page' }, weather: 'clear', cloudCover: 0, visibilityKm: NO_HAZE_KM },
    { place, today, page: FIXED_TREE_LIGHT },
  )
  return lightEnvironment(light, place, { forestLight: { ...NEUTRAL_FOREST_LIGHT } })
}

/**
 * Keeps one engine to the survey and look asked for. `pose` is the camera on a survey now, `visible` shows or hides the
 * engine's picture over the map's own. Nothing here touches the page.
 */
export function drawSurveys(
  session: EngineSession,
  {
    pose,
    visible,
    status,
  }: {
    pose: (source: SurveySource) => ReturnType<typeof forestCamera>
    visible: (shown: boolean) => void
    status: (state: SmartStatus) => void
  },
) {
  let source: SurveySource | null = null
  let look: SurveyLook = { groundCover: false, dots: false, dotDiameter: 1.25 }
  /** What the engine holds, and whether its dots are on. */
  let sent: { source: SurveySource; groundCover: boolean; requestId: number; snags: number } | null = null
  let dotsSent = false
  let drawn = false

  const camera = () => {
    if (sent) session.setCamera({ ...pose(sent.source), lidarDiameter: look.dotDiameter })
  }
  /** Brings the engine to what is asked for, or says why the map's own picture stands. */
  const show = () => {
    if (!session.accepted || session.failed || !source) return
    const refusal = surveyRefusal(session.accepts, source, look)
    if (refusal) {
      visible(false)
      status({ state: 'native', reason: refusal })
      return
    }
    // An engine that cannot leave its undergrowth out draws the same scene either way.
    const groundCover = look.groundCover || !session.accepts(GROUND_COVER)
    if (sent?.source !== source || sent.groundCover !== groundCover) {
      if (sent?.source !== source) session.setEnvironment(surveyLight(source.centre, new Date()))
      const requestId = (sent?.requestId ?? 0) + 1
      const scene = { ...surveyPackage(source, pose(source), groundCover), requestId }
      sent = { source, groundCover, requestId, snags: scene.treated?.count ?? 0 }
      drawn = false
      dotsSent = false
      session.setScene(scene)
    }
    camera()
    if (session.accepts(LIDAR_RETURNS) && dotsSent !== look.dots) {
      const positions = look.dots ? measuredPositions(source.survey.points, source.datum) : new Float32Array()
      dotsSent = look.dots
      session.post({ type: 'pgmaps-lidar', surveyId: source.survey.id, positions }, [positions.buffer])
    }
    visible(drawn)
    status(
      drawn
        ? { state: 'ready', note: groundCover && !look.groundCover ? 'With its own undergrowth, not surveyed.' : null }
        : { state: 'loading' },
    )
  }

  session.hello.then(show, () => undefined)
  session.onReady(({ requestId }) => {
    // An engine that repeats the scene's number is held to it: a slow picture of the last survey is not this one.
    if (!sent || (requestId !== undefined && requestId !== sent.requestId)) return
    drawn = true
    show()
  })
  return {
    camera,
    /** Dead trees in the scene the engine holds. */
    get snags() {
      return sent?.snags ?? 0
    },
    update(next: SurveySource, wanted: SurveyLook) {
      source = next
      look = wanted
      show()
    },
  }
}

/** SmartImposter's picture laid over a survey map. The map's own picture stays underneath. */
export function attachSmartForest(map: MapGL, status: (state: SmartStatus) => void) {
  status({ state: 'loading' })
  const { url, label, reason } = chooseEngine({
    engines: ['smartimposter'],
    preference: 'smartimposter',
    device: {
      webGpu: 'gpu' in navigator && 'transferControlToOffscreen' in HTMLCanvasElement.prototype,
      coarsePointer: false,
      secureContext: window.isSecureContext,
    },
    env: import.meta.env,
  })
  if (!url) {
    status({ state: 'unavailable', reason: reason ?? 'SmartImposter is not available here.' })
    return { update: () => undefined, stop: () => undefined }
  }
  const box = document.createElement('div')
  box.className = 'pointer-events-none absolute inset-0 size-full'
  box.style.visibility = 'hidden'
  map.getCanvasContainer().appendChild(box)
  const session = startEngineSession(url, box, { label, drawWaitMs: DRAW_WAIT_MS })
  const surveys = drawSurveys(session, {
    pose: (source) => forestCamera(map, source),
    visible: (shown) => {
      box.style.visibility = shown ? 'visible' : 'hidden'
    },
    status,
  })
  const stop = () => {
    map.off('move', surveys.camera)
    session.dispose()
    box.remove()
  }
  const { dataset } = session.canvas
  dataset.renderer = 'smartimposter'
  map.on('move', surveys.camera)
  session.onFailure((reason) => {
    stop()
    status({ state: 'unavailable', reason })
  })
  session.on('pgmaps-engine-stats', (stats) => {
    dataset.stems = String(stats.detailed ?? '')
    dataset.instances = String(stats.total ?? '')
    dataset.samples = String(stats.samples ?? '')
    dataset.snagCount = String(surveys.snags)
    dataset.profileCount = String(stats.profiles ?? 0)
    dataset.returnCount = String(stats.lidarCount ?? 0)
    dataset.survey = String(stats.surveyId ?? '')
  })
  return { update: surveys.update, stop }
}
