import type { Hill } from '@hart-ski-hill'
import type { CameraPose } from '@/lib/routeTools/flyAlong'
import { OrthographicCamera, TOUCH, Vector3, WebGLRenderer } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { drawCursor, drawRuns, drawTraces, nearest, type Project, type ViewData } from './drawing'
import { extentOf, landscape, relief } from './landscape'
import type { Trace } from './flow'
import type { Place } from './ribbon'

function rendererFor(canvas: HTMLCanvasElement) {
  try {
    const context = canvas.getContext('webgl2', { alpha: false })
    return context ? new WebGLRenderer({ canvas, context }) : null
  } catch {
    return null
  }
}

type Hit = NonNullable<ReturnType<typeof nearest>>

/**
 * The run model has its own metre axes and optical projection, independent of the geographic map.
 * One terrain drawing, one projected overlay for the measurements and one for changing readings.
 */
export function createView(
  el: HTMLDivElement,
  hill: Hill,
  pick: (hit: Hit) => void,
  interrupt: () => void,
  flat: () => void,
) {
  const extent = extentOf(hill)
  const paper = relief(hill, extent)
  const makeCanvas = () => {
    const canvas = document.createElement('canvas')
    canvas.className = 'absolute inset-0 size-full'
    el.append(canvas)
    return canvas
  }
  const background = makeCanvas()
  const lines = makeCanvas().getContext('2d')!
  const overlay = makeCanvas().getContext('2d')!
  const renderer = rendererFor(background)
  const model = renderer ? landscape(hill, paper) : null
  let detail: typeof paper | null = null
  let refine: ReturnType<typeof setTimeout> | undefined
  let use3D = !!renderer
  const radius = extent.size * 2
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, radius * 3)
  const controls = new OrbitControls(camera, overlay.canvas)
  controls.screenSpacePanning = true
  controls.maxPolarAngle = Math.PI * 0.425
  controls.maxZoom = 30
  let width = 0,
    height = 0,
    bottomInset = 0,
    ratio = 1
  let data: ViewData | undefined
  let index = 0,
    following: CameraPose | null = null
  let traces: Trace[] = [],
    start = 0
  let hits: ReturnType<typeof drawRuns> = []
  let frame = 0,
    dirty = false
  let dragging = false
  let settling = false
  let lastFlight = 0
  let slow = false
  const vec = new Vector3()
  const project: Project = ({ x, y, z }) => {
    vec.set(x, y, z).project(camera)
    return { x: ((1 + vec.x) * width) / 2, y: ((1 - vec.y) * height) / 2 }
  }

  function planView() {
    lines.fillStyle = '#dee8f1'
    lines.fillRect(0, 0, width, height)
    for (const layer of [paper, detail]) {
      if (!layer) continue
      const { x, z, size } = layer.extent
      const p = project({ x, y: 0, z })
      const w = size * camera.zoom
      lines.drawImage(layer.canvas, p.x, p.y, w, w)
    }
  }

  function render(time: number) {
    frame = 0
    if (!data || !width || !height) return
    if (dirty) {
      dirty = false
      camera.updateMatrixWorld()
      lines.clearRect(0, 0, width, height)
      if (use3D && model && renderer) {
        // Spend fewer pixels on the background in motion. On devices missing several
        // frames, thin the mesh and trees too. Measurements and labels keep full detail.
        if (following && lastFlight && time - lastFlight > 95) slow = true
        lastFlight = following ? time : 0
        const moving = dragging || !!following || settling
        const density = moving ? Math.min(1, (slow ? 420 : 1024) / Math.max(width, height)) : ratio
        if (renderer.getPixelRatio() !== density) renderer.setDrawingBufferSize(width, height, density)
        model.simplify(moving && slow)
        renderer.render(model.scene, camera)
      } else planView()
      hits = drawRuns(lines, data, project, width, height)
    }
    overlay.clearRect(0, 0, width, height)
    if (traces.length) {
      const distance = Math.min(100, Math.max(0, time - start) / 32)
      drawTraces(overlay, traces, project, distance)
      if (distance < 100) request()
    }
    drawCursor(overlay, data.ribbon, index, project)
  }
  function request(redraw = false) {
    dirty ||= redraw
    if (!frame) frame = requestAnimationFrame(render)
  }
  const refresh = () => request(true)
  function beginGesture() {
    clearTimeout(refine)
    dragging = true
    interrupt()
  }
  function endGesture() {
    dragging = false
    settling = true
    refineWhenStill()
  }

  // Draw the whole hill immediately. Once a gesture settles, spend the finer grid on
  // the selected area. Orbiting in place or scrubbing the strip reuses the same patch.
  function refineWhenStill() {
    clearTimeout(refine)
    refine = setTimeout(() => {
      if (!data || !width || !height || following || dragging) return
      if (settling) {
        settling = false
        refresh()
      }
      const size = Math.max(300, (1.7 * Math.max(width, height)) / camera.zoom)
      const { x, z } = controls.target
      if (size >= extent.size * 0.86 || extent.size < 1600) {
        if (!detail) return
        detail = null
      } else {
        const old = detail?.extent
        if (
          old &&
          old.size >= size * 0.8 &&
          old.size <= size * 2.2 &&
          Math.hypot(x - old.x - old.size / 2, z - old.z - old.size / 2) < old.size * 0.17
        )
          return
        detail = relief(hill, { x: x - size / 2, z: z - size / 2, size }, true)
      }
      model?.focus(detail)
      refresh()
    }, 120)
  }

  function face(centre: Place, yaw: number, tilt: number, zoom: number) {
    if (!use3D) {
      yaw = 0
      tilt = 0
    }
    controls.target.set(centre.x, centre.y, centre.z)
    camera.position.setFromSphericalCoords(radius, tilt, yaw).add(controls.target)
    camera.zoom = Math.min(controls.maxZoom, Math.max(controls.minZoom, zoom))
    camera.updateProjectionMatrix()
    controls.update()
    camera.updateMatrixWorld()
  }

  function reset() {
    if (!data || !width || !height) return
    const { runs, part, whole } = data
    const points = whole
      ? runs.flatMap((r) => r.parts.flatMap((p) => p.samples))
      : data.ribbon.flatMap((row) => [row.left, row.sample, row.right])
    const first = part.samples[0],
      last = part.samples[part.samples.length - 1]
    const yaw = whole ? -0.32 : Math.atan2(last.x - first.x, last.z - first.z) + (width < 500 ? 0.24 : 0.51)
    const tilt = whole ? 0.64 : 0.86
    const centre = points.reduce((p, s) => ({ x: p.x + s.x, y: p.y + s.y, z: p.z + s.z }), { x: 0, y: 0, z: 0 })
    face({ x: centre.x / points.length, y: centre.y / points.length, z: centre.z / points.length }, yaw, tilt, 1)
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity
    for (const place of points) {
      const p = project(place)
      minX = Math.min(minX, p.x)
      minY = Math.min(minY, p.y)
      maxX = Math.max(maxX, p.x)
      maxY = Math.max(maxY, p.y)
    }
    const shift = vec.set((minX + maxX - width) / 2, (height - minY - maxY) / 2, 0).applyQuaternion(camera.quaternion)
    const move = controls.target.clone().addScaledVector(shift, 1 / camera.zoom)
    const fitX = Math.max(width * 0.62, width - 166) / Math.max(52, (maxX - minX) / camera.zoom)
    const available = Math.max(1, height - bottomInset)
    const fitY = Math.max(available * 0.48, available - 134) / Math.max(52, (maxY - minY) / camera.zoom)
    const zoom = Math.min(fitX, fitY)
    move.add(vec.set(0, -bottomInset / (2 * zoom), 0).applyQuaternion(camera.quaternion))
    face(move, yaw, tilt, zoom)
    refresh()
    refineWhenStill()
  }

  function follow() {
    if (!data || !following) return
    const { center, bearing, pitch } = following
    const { x, z } = hill.projection.toLocal(...center)
    const y = hill.terrain.elevationAt(x, z)
    const span = Math.min(245, Math.max(85, data.part.length * 0.42))
    face({ x, y, z }, (-bearing * Math.PI) / 180, (pitch * Math.PI) / 180, Math.min(height, width * 1.25) / span)
    refresh()
  }

  const refit = () => (following ? follow() : reset())
  const fallback = () => {
    use3D = false
    background.hidden = true
    controls.enableRotate = false
    controls.mouseButtons.LEFT = controls.mouseButtons.RIGHT
    controls.touches.ONE = TOUCH.PAN
    flat()
    refit()
  }
  const contextLost = (event: Event) => {
    event.preventDefault()
    fallback()
  }
  background.addEventListener('webglcontextlost', contextLost)
  if (!use3D) fallback()
  controls.addEventListener('change', refresh)
  controls.addEventListener('start', beginGesture)
  controls.addEventListener('end', endGesture)

  const point = (event: PointerEvent) => {
    const rect = overlay.canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }
  let press: ReturnType<typeof point> | undefined
  overlay.canvas.onpointerdown = (e) => {
    press = e.isPrimary && e.button === 0 ? point(e) : undefined
  }
  overlay.canvas.onpointercancel = () => {
    press = undefined
  }
  overlay.canvas.onpointermove = (e) => {
    const { x, y } = point(e)
    if (press && Math.hypot(x - press.x, y - press.y) > 6) press = undefined
    if (e.buttons) return
    const hit = nearest(hits, x, y)
    overlay.canvas.title = hit?.title ?? ''
    overlay.canvas.style.cursor = hit ? 'pointer' : 'grab'
  }
  overlay.canvas.onpointerup = (e) => {
    if (!press) return
    const { x, y } = point(e)
    const hit = nearest(hits, x, y)
    if (hit && Math.hypot(x - press.x, y - press.y) <= 6) pick(hit)
    press = undefined
  }

  return {
    resize(w: number, h: number, inset: number) {
      if (!w || !h || (w === width && h === height && inset === bottomInset)) return
      bottomInset = inset
      width = w
      height = h
      ratio = Math.min(2, window.devicePixelRatio || 1)
      renderer?.setDrawingBufferSize(width, height, ratio)
      for (const ctx of [lines, overlay]) {
        ctx.canvas.width = Math.round(width * ratio)
        ctx.canvas.height = Math.round(height * ratio)
        ctx.scale(ratio, ratio)
      }
      camera.left = -width / 2
      camera.right = width / 2
      camera.top = height / 2
      camera.bottom = -height / 2
      controls.minZoom = (Math.min(width, height) / extent.size) * 0.68
      refit()
    },
    update(next: ViewData) {
      const changed = data?.part.way !== next.part.way || data.whole !== next.whole
      data = next
      if (changed) {
        index = 0
        following = null
        traces = []
        reset()
      } else refresh()
    },
    trees(show: boolean) {
      model?.showTrees(show)
      refresh()
    },
    balls(choices: Trace[], animate: boolean) {
      start = animate ? performance.now() : -Infinity
      traces = choices
      request()
    },
    at(value: number, moving: CameraPose | null) {
      if (following && !moving) {
        lastFlight = 0
        settling = true
        if (!dragging) refineWhenStill()
      }
      index = Math.max(0, Math.min(value, (data?.ribbon.length ?? 1) - 1))
      following = moving
      if (moving) follow()
      else request()
    },
    zoom(factor: number) {
      interrupt()
      camera.zoom = Math.max(controls.minZoom, Math.min(controls.maxZoom, camera.zoom * factor))
      camera.updateProjectionMatrix()
      refresh()
      refineWhenStill()
    },
    reset,
    dispose() {
      clearTimeout(refine)
      if (frame) cancelAnimationFrame(frame)
      controls.removeEventListener('change', refresh)
      controls.removeEventListener('start', beginGesture)
      controls.removeEventListener('end', endGesture)
      controls.dispose()
      background.removeEventListener('webglcontextlost', contextLost)
      model?.dispose()
      renderer?.dispose()
      renderer?.forceContextLoss()
      background.remove()
      lines.canvas.remove()
      overlay.canvas.remove()
    },
  }
}
