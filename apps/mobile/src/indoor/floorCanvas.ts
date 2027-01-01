import { markPath } from '@/pages/dev-indoor-maps/campusMarkIcons'
import { isLabelGroup, type CampusMark } from '@/pages/dev-indoor-maps/campusMarks'
import { floorMesh } from '@/pages/dev-indoor-maps/floorMesh'
import {
  drawOverlay,
  labelFades,
  pointed,
  type FloorHit,
  type Hits,
  type OverlayState,
} from '@/pages/dev-indoor-maps/floorOverlay'
import { dressFloor } from '@/pages/dev-indoor-maps/indoorMaterials'
import { floorColours, storeyElevation, type FloorScene, type Storey } from '@/pages/dev-indoor-maps/mapFloors'
import { drawingColours, drawnColour } from '@/pages/dev-indoor-maps/presentation'
import type { Theatre } from '@/pages/dev-indoor-maps/hallFrames'
import { mapScale, ranksWithout } from '@/pages/dev-indoor-maps/roomLabels'
import type { JourneyFloors } from '@/pages/dev-indoor-maps/tripShape'
import type { XY } from './model'
import { floorMatrix, type FloorCamera } from './meshCamera'

export type MeshOptions = {
  enabled: boolean
  /** The floors in what they are made of, in place of the plan's own colours. */
  real?: boolean
  dark: boolean
  /** What the lecture theatres show. */
  theatre: Theatre
  /** A room's number or a mark's id. */
  selected?: string
  following?: number
  /** Text, so that only another choice is another value once it has crossed the bridge: the marks to draw by id and the
   * labels left off, each apart by a space, and the fills by room number as JSON. */
  marks?: string
  labelsOff?: string
  fills?: string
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
  let options: MeshOptions = { enabled: false, dark: false, theatre: 'flat' }
  let camera: FloorCamera | null = null
  let scene: FloorScene | undefined
  let floors: JourneyFloors | undefined
  let gl: WebGL2RenderingContext | undefined
  let context: CanvasRenderingContext2D | undefined
  /** `from` is the scene as it was prepared, `scene` the one drawn. */
  let uploaded:
    | { from: FloorScene; scene: FloorScene; dark: boolean; real: boolean; layer: ReturnType<typeof floorMesh> }
    | undefined
  /** Kept when the graphics are let go, for the way back from outdoors. */
  let dressed: { from: FloorScene; dark: boolean; scene: FloorScene } | undefined
  let known: readonly CampusMark[] = []
  let shown: readonly CampusMark[] = []
  let fills: ReadonlyMap<string, string> | undefined
  let without = ranksWithout(new Set())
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
  function dress(from: FloorScene, dark: boolean) {
    if (dressed?.from !== from || dressed.dark !== dark) dressed = { from, dark, scene: dressFloor(from, dark) }
    return dressed.scene
  }
  const chooseMarks = () => {
    const ids = new Set(options.marks?.split(' '))
    shown = known.filter(({ id }) => ids.has(id))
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
      const { dark, theatre, selected, following } = options
      const real = !!options.real
      const first = !uploaded || uploaded.from !== scene || uploaded.dark !== dark || uploaded.real !== real
      if (first) {
        reset()
        // The materials are found by the drawing's light colours, and have dark ones of their own.
        const drawn = real ? dress(scene, dark) : { ...scene, colours: floorColours(scene.colours, dark) }
        const layer = floorMesh(drawn, () => canvas)
        uploaded = { from: scene, scene: drawn, dark, real, layer }
        layer.upload(gl)
      }
      const { layer, scene: drawn } = uploaded!
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      // Field's basemap and camera use the active floor as ground. Keep
      // the drawing's surveyed relief, including the split levels.
      layer.draw(
        gl,
        floorMatrix(camera, width, height),
        -storeyElevation(scene.storey),
        1,
        { theatre, gates: 1 },
        camera.pitch > 0,
        undefined,
        // The tall halls rise as the map's middle comes to them.
        drawn.look?.halls && { at: drawn.frame.locate(camera.center, 0), zoom: camera.zoom },
      )
      if (first && gl.getError() !== gl.NO_ERROR) throw Error('Floor upload failed.')
      context.setTransform(overlay.width / width, 0, 0, overlay.height / height, 0, 0)
      const mark = shown.find(({ id, floor }) => id === selected && floor === drawn.storey)
      const state: OverlayState = {
        scene: drawn,
        layer,
        dark,
        tint: fills,
        without,
        marks: { all: shown, icon: markPath },
        inspected,
        scale: mapScale(camera.zoom, camera.center[1]) * camera.pixelRatio,
        selected:
          mark || (selected && scene.labels.some((l) => l.id === selected))
            ? {
                storey: scene.storey,
                id: selected!,
                x: mark?.at[0] ?? 0,
                z: mark?.at[1] ?? 0,
                name: mark?.name,
              }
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
    /** Every mark there is, of which the options name those to draw. */
    places(marks: readonly CampusMark[]) {
      known = marks
      chooseMarks()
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
      const last = options
      options = value
      if (value.marks !== last.marks) chooseMarks()
      if (value.fills !== last.fills)
        fills = value.fills ? new Map(JSON.parse(value.fills) as [string, string][]) : undefined
      if (value.labelsOff !== last.labelsOff)
        without = ranksWithout(new Set((value.labelsOff ?? '').split(' ').filter(isLabelGroup)))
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
