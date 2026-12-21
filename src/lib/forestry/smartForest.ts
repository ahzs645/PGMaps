import { startEngineWorker, type EngineConnection } from '@/lib/engines/engineChannel'
import type { Map as MapGL } from 'maplibre-gl'
import { withBase } from '@/lib/dataUrl'
import { localFrame } from '@/lib/geo/sceneCamera'
import { measuredPositions, workerScene, type ForestSource } from './forestScene'
import type { ViewingGap } from './treeModel'

export type ForestEye = { lng: number; lat: number; eyeElevationMeters: number; viewingGap?: ViewingGap | null }

/** Survey maps are centred with no padding. A drive supplies the actual road station. */
export function forestCamera(map: MapGL, source: ForestSource, eye?: ForestEye) {
  const frame = localFrame(source.centre)
  const verticalFovDegrees = map.getVerticalFieldOfView()
  const bearingDegrees = map.getBearing()
  const pitchDegrees = map.getPitch() - 90
  const [east, north] = frame.offset(eye ? [eye.lng, eye.lat] : map.getCenter().toArray())
  const distance = eye
    ? 0
    : map.getCanvas().clientHeight /
      (2 * Math.tan((verticalFovDegrees * Math.PI) / 360) * 512 * 2 ** map.getZoom() * frame.unit)
  const horizontal = distance * Math.cos((pitchDegrees * Math.PI) / 180)
  const altitude =
    eye?.eyeElevationMeters ??
    source.datum + map.getCenterElevation() - distance * Math.sin((pitchDegrees * Math.PI) / 180)
  return {
    position: [
      east - horizontal * Math.sin((bearingDegrees * Math.PI) / 180),
      north - horizontal * Math.cos((bearingDegrees * Math.PI) / 180),
      altitude,
    ],
    bearingDegrees,
    pitchDegrees,
    verticalFovDegrees,
    rollDegrees: 0,
    viewingGap: eye?.viewingGap,
  }
}

export type SmartStatus = 'loading' | 'ready' | 'unavailable'

/** The WebGPU worker owns its depth buffer. Leave native drawing in place until a new frame is ready. */
export function attachSmartForest(map: MapGL, status: (state: SmartStatus) => void, eye?: () => ForestEye | undefined) {
  const box = document.createElement('div')
  box.className = 'pointer-events-none absolute inset-0 size-full'
  box.style.visibility = 'hidden'
  let worker: EngineConnection | undefined
  let source: ForestSource | undefined
  let supportsProfiles = false
  let hello = false,
    disposed = false,
    dots = false,
    cover = false,
    lidarDiameter = 1.25
  let generation = 0
  let timeout: number | undefined
  const camera = () => {
    if (hello && source)
      worker?.channel.post({ type: 'pgmaps-camera', lidarDiameter, ...forestCamera(map, source, eye?.()) })
  }
  function stop() {
    disposed = true
    window.clearTimeout(timeout)
    map.off('move', camera)
    worker?.dispose()
    worker = undefined
    box.remove()
  }
  function fail() {
    if (disposed) return
    stop()
    status('unavailable')
  }
  function loading() {
    box.style.visibility = 'hidden'
    status('loading')
    window.clearTimeout(timeout)
    timeout = window.setTimeout(fail, 90000)
  }
  function overlay() {
    if (!source?.survey || !hello) return
    const positions = dots ? measuredPositions(source.survey.points, source.datum) : new Float32Array()
    worker?.channel.post({ type: 'pgmaps-lidar', surveyId: source.survey.id, positions }, [positions.buffer])
  }
  function send() {
    if (!hello || !source || disposed) return
    if (source.trees.profiles && !supportsProfiles) return fail()
    loading()
    worker?.channel.post({
      type: 'pgmaps-scene',
      scene: {
        ...workerScene(source, cover),
        camera: { ...forestCamera(map, source, eye?.()), lidarDiameter },
        requestId: ++generation,
      },
    })
    if (dots) overlay()
  }
  try {
    loading()
    if (!('gpu' in navigator) || !HTMLCanvasElement.prototype.transferControlToOffscreen)
      throw Error('WebGPU unavailable')
    map.getCanvasContainer().appendChild(box)
    const connection = startEngineWorker(
      withBase('/engines/smartimposter-survey/pgmaps-engine.js'),
      box,
      'SmartImposter survey',
    )
    worker = connection
    const { canvas } = connection
    canvas.dataset.renderer = 'smartimposter'
    map.on('move', camera)
    worker.channel.listen((message) => {
      const data = message as {
        type: string
        accepts?: string[]
        requestId?: number
        profiles?: number
        lidarCount?: number
        snags?: number
        treegenRevision?: string
        detailed?: number
        total?: number
        samples?: number
        surveyId?: string
      }
      if (disposed) return
      if (data.type === 'pgmaps-engine-error') fail()
      if (data.type === 'pgmaps-engine-hello') {
        if (!data.accepts?.includes('lidar-returns-v1') || !data.accepts.includes('ground-cover-v1')) return fail()
        supportsProfiles = data.accepts.includes('crown-profiles-v1')
        hello = true
        send()
      }
      if (data.requestId !== generation) return
      if (data.type === 'pgmaps-engine-ready') {
        window.clearTimeout(timeout)
        box.style.visibility = 'visible'
        status('ready')
      }
      if (data.type === 'pgmaps-engine-stats') {
        canvas.dataset.profileCount = String(data.profiles ?? 0)
        canvas.dataset.returnCount = String(data.lidarCount)
        canvas.dataset.snagCount = String(data.snags)
        canvas.dataset.treegen = data.treegenRevision ?? ''
        canvas.dataset.stems = String(data.detailed)
        canvas.dataset.instances = String(data.total)
        canvas.dataset.samples = String(data.samples)
        canvas.dataset.survey = data.surveyId ?? ''
      }
    })
  } catch {
    fail()
  }
  return {
    update(value: ForestSource, generatedGroundCover: boolean, showDots = false, diameter = 1.25) {
      if (disposed) return
      const changed = source !== value || cover !== generatedGroundCover
      const resized = diameter !== lidarDiameter
      lidarDiameter = diameter
      const previous = dots
      source = value
      cover = generatedGroundCover
      dots = showDots
      if (changed) send()
      else {
        if (previous !== dots) overlay()
        if (resized) camera()
      }
    },
    camera,
    stop,
  }
}
