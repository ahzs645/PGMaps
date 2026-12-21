import { floorMesh } from '@/pages/dev-indoor-maps/floorMesh'
import {
  drawOverlay,
  labelFades,
  pointed,
  type FloorHit,
  type Hits,
  type OverlayState,
} from '@/pages/dev-indoor-maps/floorOverlay'
import { floorColours, storeyElevation, type FloorScene, type Storey } from '@/pages/dev-indoor-maps/mapFloors'
import { drawingColours, drawnColour } from '@/pages/dev-indoor-maps/presentation'
import { mapScale } from '@/pages/dev-indoor-maps/roomLabels'
import type { JourneyFloors } from '@/pages/dev-indoor-maps/tripShape'
import type { XY } from './model'
import { floorMatrix, type FloorCamera } from './meshCamera'

export type MeshOptions = {
  enabled: boolean
  dark: boolean
  steps: boolean
  selected?: string
  following?: number
}

/** A transparent drawing, sharing the web cutaway's GPU buffers, labels and
 * hit tests. The map owns every gesture. No network access or map instance
 * is required here. The vector floor stays in place until the first draw. */
export function floorCanvas(
  canvas: HTMLCanvasElement,
  overlay: HTMLCanvasElement,
  ready: (storey?: Storey) => void,
  pick: (hit: FloorHit) => void,
) {
  let options: MeshOptions = { enabled: false, dark: false, steps: false }
  let camera: FloorCamera | null = null
  let scene: FloorScene | undefined
  let floors: JourneyFloors | undefined
  let gl: WebGL2RenderingContext | undefined
  let context: CanvasRenderingContext2D | undefined
  let uploaded: { scene: FloorScene; dark: boolean; layer: ReturnType<typeof floorMesh> } | undefined
  let visible: Storey | undefined
  let timer: number | undefined
  let disposed = false
  let hits: Hits = []
  let inspected: string | undefined
  let failed = false
  const fades = labelFades()
  const show = (level?: Storey) => {
    if (level === visible) return
    visible = level
    overlay.style.visibility = canvas.style.visibility = level ? 'visible' : 'hidden'
    ready(level)
  }
  function reset() {
    if (uploaded && gl && !gl.isContextLost()) uploaded.layer.dispose(gl)
    uploaded = undefined
    hits = []
    fades.alpha.clear()
  }
  function schedule() {
    if (disposed || failed || timer !== undefined || !options.enabled || !scene || !camera) return
    timer = requestAnimationFrame(draw)
  }
  function draw() {
    timer = undefined
    if (!options.enabled || !camera || !scene || disposed || failed) return
    try {
      const { clientWidth: width, clientHeight: height } = canvas
      if (!width || !height) return
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      for (const target of [canvas, overlay]) {
        const w = Math.round(width * ratio),
          h = Math.round(height * ratio)
        if (target.width !== w || target.height !== h) {
          target.width = w
          target.height = h
        }
      }
      gl ??= canvas.getContext('webgl2', { alpha: true, antialias: true, depth: true }) ?? undefined
      context ??= overlay.getContext('2d') ?? undefined
      if (!gl || !context || gl.isContextLost()) throw Error('Detailed floor graphics unavailable.')
      const { dark, steps, selected, following } = options
      const first = !uploaded || uploaded.scene !== scene || uploaded.dark !== dark
      if (first) {
        reset()
        const layer = floorMesh({ ...scene, colours: floorColours(scene.colours, dark) }, () => canvas)
        uploaded = { scene, dark, layer }
        layer.upload(gl)
      }
      const layer = uploaded!.layer
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      // Field's basemap and camera use the active floor as ground. Keep
      // the drawing's surveyed relief, including the split levels.
      layer.draw(gl, floorMatrix(camera, width, height), -storeyElevation(scene.storey), 1, steps)
      if (first && gl.getError() !== gl.NO_ERROR) throw Error('Floor upload failed.')
      context.setTransform(overlay.width / width, 0, 0, overlay.height / height, 0, 0)
      const state: OverlayState = {
        scene,
        layer,
        dark,
        inspected,
        scale: mapScale(camera.zoom, camera.center[1]) * camera.pixelRatio,
        selected:
          selected && scene.labels.some((l) => l.id === selected)
            ? { storey: scene.storey, id: selected, x: 0, z: 0 }
            : undefined,
        route: floors
          ? {
              floors,
              step: following,
              colour: drawnColour(drawingColours.route, dark),
              current: drawnColour(drawingColours.current, dark),
            }
          : undefined,
      }
      const labels = drawOverlay(context, width, height, [state], fades)
      hits = labels.hits
      show(scene.storey)
      if (labels.fading) schedule()
    } catch {
      // A lost, unavailable or memory-constrained WebGL context must never
      // turn the native map's working vector floor into an error screen.
      failed = true
      show()
      reset()
    }
  }
  function lost(event: Event) {
    event.preventDefault()
    failed = true
    reset()
    show()
  }
  function restored() {
    failed = false
    schedule()
  }
  canvas.addEventListener('webglcontextlost', lost)
  canvas.addEventListener('webglcontextrestored', restored)
  window.addEventListener('resize', schedule)
  const handle = {
    camera(value: FloorCamera | null) {
      camera = value
      if (!value) show()
      else schedule()
    },
    tap([x, y]: XY) {
      if (!visible || !uploaded || !options.enabled) return
      const hit = pointed(hits, [uploaded], { x, y })
      inspected = hit && 'room' in hit && hit.unlisted ? hit.room : undefined
      schedule()
      if (hit) pick(hit)
    },
  }
  return {
    ...handle,
    prepare(next: FloorScene) {
      scene = next
      inspected = undefined
      failed = false
      schedule()
    },
    route(value?: JourneyFloors) {
      floors = value
      inspected = undefined
      schedule()
    },
    update(value: MeshOptions) {
      if (value.selected !== options.selected) inspected = undefined
      if (value.enabled !== options.enabled) failed = false
      options = value
      if (!value.enabled) {
        show()
        reset()
      } else schedule()
    },
    dispose() {
      disposed = true
      if (timer !== undefined) cancelAnimationFrame(timer)
      reset()
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
      window.removeEventListener('resize', schedule)
    },
  }
}
