import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { localFitZoom } from '@pgmaps/geo-toolkit/local-scene'
import { dragToMove, frameLoop, pixelRatio, sizeRenderer, viewPoint } from '@/lib/three/stage'
import type { XY } from '../../city/sceneData'
import type { Pose, Project } from '../model'
import { degrees } from '../sun'
import { boundary } from '../site'
import { canvas2d } from './plan'
import { DiagramScene, type Frame } from './scene'
import { flatPlan } from './flat'

const fov = 31
const span = (w: number, h: number, r: number) => Math.min(w / 2.48, h / (w > h * 1.65 ? 2.2 : 1.98)) / r
const depth = (h: number, fit: number) => h / (2 * fit * Math.tan((fov * degrees) / 2))
const clamp = T.MathUtils.clamp
export type CameraAction = 'fit' | 'iso' | 'top' | 'front' | 'left' | 'right' | 'in' | 'out' | 'projection'
export type Capture = {
  width: number
  height: number
  p?: Project
  pose?: Pose
  hud?: boolean
  elapsed?: number
  animate?: boolean
  units?: number
  layer?: 'all' | 'scene' | 'overlay'
  suns?: number[]
}
export const overview = (p: Project): Pose => ({
  target: [0, p.style.elevation + p.radius * 0.14, 0],
  tilt: 53,
  azimuth: 148,
  zoom: p.style.footprint === 'circle' ? 1 : 0.78,
  perspective: false,
})

/** Own the GPU and controls once, even when changing site. CSS pixels describe the on-screen camera.
 * Captures use an independent projection so a print or a batch never mutates the user's saved view. */
export class DiagramViewer {
  readonly controls: OrbitControls
  readonly model = new DiagramScene()
  readonly flat: boolean
  width = 1
  height = 1
  private readonly renderer?: T.WebGLRenderer
  private readonly base?: CanvasRenderingContext2D
  private readonly overlay: CanvasRenderingContext2D
  private readonly loop: ReturnType<typeof frameLoop>
  private readonly orthographic = new T.OrthographicCamera()
  private readonly perspective = new T.PerspectiveCamera(fov, 1)
  private camera: T.OrthographicCamera | T.PerspectiveCamera = this.orthographic
  private ratio = 1
  private radius = 1
  private shadowVersion = -1
  private active = false
  private elapsed = 0
  private previous = 0
  private orbit = false
  private first?: Pose
  private readonly scale: (m: number) => void
  private readonly report: (message: string) => void
  private capturing = false
  private readonly setProjection: (perspective: boolean) => void
  constructor(
    canvas: HTMLCanvasElement,
    overlay: HTMLCanvasElement,
    scale: (m: number) => void,
    report: (message: string) => void,
    pose: Pose | null,
    setProjection: (perspective: boolean) => void,
  ) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' })
    this.flat = !gl
    if (gl) {
      this.renderer = new T.WebGLRenderer({ canvas, context: gl, antialias: true })
      this.renderer.localClippingEnabled = true
      this.renderer.shadowMap.enabled = true
      this.renderer.shadowMap.autoUpdate = false
      this.renderer.shadowMap.type = T.PCFShadowMap
    } else {
      this.base = canvas.getContext('2d')!
      if (!this.base) throw Error('The browser could not create a drawing surface.')
    }
    this.overlay = overlay.getContext('2d')!
    this.setProjection = setProjection
    this.report = report
    this.scale = scale
    this.first = pose ?? undefined
    this.camera.position.set(0, 1, 0.001)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.maxPolarAngle = Math.PI / 2 - 0.0005
    this.controls.maxTargetRadius = 10000
    this.controls.enableRotate = !this.flat
    dragToMove(this.controls)
    this.loop = frameLoop((time) => {
      try {
        this.draw(time)
      } catch (err) {
        this.report(err instanceof Error ? err.message : 'The diagram could not be drawn.')
      }
    })
    this.controls.addEventListener('change', this.loop.request)
  }
  private volume(camera: typeof this.camera, w: number, h: number, pose: Pose, radius: number) {
    const fit = span(w, h, radius)
    const orthographic = camera instanceof T.OrthographicCamera
    const distance = orthographic ? Math.max(10000, radius * 5) : depth(h, fit) / pose.zoom
    const direction = new T.Vector3().setFromSphericalCoords(
      distance,
      Math.max(0.0001, pose.tilt * degrees),
      pose.azimuth * degrees,
    )
    const target = new T.Vector3(...pose.target)
    camera.position.copy(target).add(direction)
    camera.lookAt(target)
    camera.near = orthographic ? 0.01 : Math.max(0.02, distance / 5000)
    camera.far = Math.max(30000, distance + 18000)
    if (orthographic) {
      camera.left = -w / 2
      camera.right = w / 2
      camera.top = h / 2
      camera.bottom = -h / 2
      camera.zoom = fit * pose.zoom
    } else camera.aspect = w / h
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
  getPose(): Pose {
    const fit = span(this.width, this.height, this.radius)
    const { camera, controls } = this
    const zoom =
      camera instanceof T.OrthographicCamera ? camera.zoom / fit : depth(this.height, fit) / controls.getDistance()
    return {
      target: controls.target.clone().clampScalar(-10000, 10000).toArray(),
      tilt: controls.getPolarAngle() / degrees,
      azimuth: controls.getAzimuthalAngle() / degrees,
      zoom: clamp(zoom, 0.04, 64),
      perspective: camera === this.perspective,
    }
  }
  setPose(pose: Pose) {
    const view = this.flat
      ? {
          ...pose,
          tilt: 0,
          azimuth: 0,
          perspective: false,
          target: [pose.target[0], 0, pose.target[2]] as Pose['target'],
        }
      : pose
    const next = view.perspective ? this.perspective : this.orthographic
    if (this.camera !== next) this.setProjection(view.perspective)
    this.camera = next
    this.controls.object = this.camera
    this.controls.target.set(...view.target)
    const fit = span(this.width, this.height, this.radius)
    this.controls.minZoom = fit * 0.04
    this.controls.maxZoom = fit * 64
    this.controls.minDistance = depth(this.height, fit) / 64
    this.controls.maxDistance = depth(this.height, fit) / 0.04
    this.volume(this.camera, this.width, this.height, { ...view, zoom: clamp(view.zoom, 0.04, 64) }, this.radius)
    this.controls.update()
    this.loop.request()
  }
  /** Frame the world-space bounds so a rotated north, lifted object or slope stays centred. */
  focus(ids: readonly string[]) {
    const bounds = new T.Box3()
    for (const id of ids) {
      const root = this.model.items.get(id)
      if (!root) continue
      bounds.expandByObject(root)
      bounds.expandByPoint(root.getWorldPosition(new T.Vector3()))
    }
    if (bounds.isEmpty()) return
    const diameter = Math.max(5, bounds.getSize(new T.Vector3()).length())
    const zoom = (Math.min(this.width, this.height) * 0.56) / diameter / span(this.width, this.height, this.radius)
    this.setPose({ ...this.getPose(), target: bounds.getCenter(new T.Vector3()).toArray(), zoom })
  }
  action(action: CameraAction) {
    const p = this.model.frame?.p
    if (!p) return
    const pose = this.getPose()
    switch (action) {
      case 'iso':
        this.setPose(overview(p))
        return
      case 'front':
        this.setPose({ ...overview(p), tilt: 88, azimuth: 0 })
        return
      case 'top':
        this.setPose({ ...overview(p), tilt: 0, azimuth: 0, target: [0, p.style.elevation, 0], zoom: 0.82 })
        return
      case 'fit': {
        const points = boundary(p.radius, p.style.footprint).map(([x, z]) =>
          new T.Vector3(x, 0, z).applyQuaternion(this.model.axis.quaternion),
        )
        const geometry = new T.BufferGeometry().setFromPoints(points)
        const ortho = this.orthographic
        ortho.position.copy(this.camera.position)
        ortho.quaternion.copy(this.camera.quaternion)
        const fit = localFitZoom(geometry, ortho, { width: this.width * 0.81, height: this.height * 0.78 })
        geometry.dispose()
        pose.zoom = Math.min(1.07, fit / span(this.width, this.height, p.radius))
        pose.target = [0, p.style.elevation + p.radius * 0.14 * Math.sin(pose.tilt * degrees), 0]
        break
      }
      case 'in':
        pose.zoom *= 1.32
        break
      case 'out':
        pose.zoom /= 1.32
        break
      case 'left':
        pose.azimuth -= 22.5
        break
      case 'right':
        pose.azimuth += 22.5
        break
      case 'projection':
        pose.perspective = !pose.perspective
        break
    }
    this.setPose(pose)
  }
  resize(width: number, height: number) {
    if (width < 1 || height < 1) return
    const pose = this.active ? this.getPose() : undefined
    this.width = width
    this.height = height
    this.restoreSize()
    if (pose) this.setPose(pose)
  }
  private restoreSize() {
    const { width, height } = this
    this.ratio = this.renderer
      ? sizeRenderer(this.renderer, width, height, 2, 6_000_000)
      : pixelRatio(width, height, 2, 6_000_000)
    for (const c of [this.overlay, this.base]) {
      if (!c) continue
      c.canvas.width = Math.floor(width * this.ratio)
      c.canvas.height = Math.floor(height * this.ratio)
      c.setTransform(this.ratio, 0, 0, this.ratio, 0, 0)
    }
  }
  set(frame: Frame, orbit: boolean) {
    const old = this.model.frame?.p
    const p = frame.p
    const next =
      !this.active || old?.site !== p.site
        ? (this.first ?? overview(p))
        : p.radius !== this.radius ||
            old.style.footprint !== p.style.footprint ||
            old.style.elevation !== p.style.elevation
          ? this.getPose()
          : null
    if (old && next && old.site === p.site) {
      next.target[1] += p.style.elevation - old.style.elevation
      if (old.style.footprint !== p.style.footprint) next.zoom *= p.style.footprint === 'square' ? 0.78 : 1 / 0.78
    }
    this.model.set(frame)
    this.radius = p.radius
    this.orbit = orbit && !this.flat
    this.active = true
    this.first = undefined
    if (next) this.setPose(next)
    this.loop.request()
  }
  pick(x: number, y: number) {
    if (!this.active) return { selection: null, at: undefined }
    return this.model.pick(this.camera, viewPoint(x, y, this.width, this.height), [x, y], this.projector())
  }
  projector() {
    return this.model.projector(this.camera, this.width, this.height)
  }
  projectGround(at: XY) {
    return this.projector()(this.model.ground(at))
  }
  private render(camera: T.Camera) {
    const renderer = this.renderer!
    if (this.shadowVersion !== this.model.shadowVersion) {
      renderer.shadowMap.needsUpdate = true
      this.shadowVersion = this.model.shadowVersion
    }
    renderer.render(this.model.scene, camera)
  }
  private draw(time: number) {
    if (!this.active || this.capturing) return
    const running = this.model.frame!.animate || this.orbit
    const delta = this.previous ? Math.min(80, time - this.previous) : 0
    this.previous = running ? time : 0
    if (running) this.elapsed += delta
    if (this.orbit) {
      const view = this.getPose()
      this.setPose({ ...view, azimuth: view.azimuth + delta * 0.009 })
    }
    const { camera, width, height, model, overlay } = this
    const project = this.projector()
    const animate = model.frame!.animate
    model.animate(this.elapsed, animate)
    if (this.renderer) this.render(camera)
    else flatPlan(this.base!, model, project, width, height)
    overlay.clearRect(0, 0, width, height)
    model.overlay(overlay, width, height, project, this.elapsed, 1)
    this.scale(1 / (span(width, height, this.radius) * this.getPose().zoom))
    if (running) this.loop.request()
  }
  /** Render a batch at a fixed resolution and release the output buffer as soon as it finishes. */
  batch() {
    if (!this.active || this.capturing) throw Error('Wait for the diagram to finish loading.')
    const { model, renderer } = this
    const original = model.frame!
    const base = this.getPose()
    let closed = false,
      w = 0,
      h = 0
    this.capturing = true
    const capture = ({
      width,
      height,
      p,
      pose = base,
      elapsed = this.elapsed,
      hud = true,
      animate = false,
      units,
      layer = 'all',
      suns,
    }: Capture) => {
      if (closed) throw Error('The export has ended.')
      const view = this.flat ? { ...pose, perspective: false, tilt: 0, azimuth: 0 } : pose
      const camera = view.perspective ? new T.PerspectiveCamera(fov, 1) : new T.OrthographicCamera()
      const project = p ?? original.p
      this.volume(camera, width, height, view, project.radius)
      model.set({ ...original, p: project, selected: null, animate })
      model.animate(elapsed, animate)
      const into = canvas2d(width, height)
      const toScreen = model.projector(camera, width, height)
      if (layer !== 'overlay') {
        if (renderer) {
          if (width !== w || height !== h) {
            renderer.setPixelRatio(1)
            renderer.setSize(width, height, false)
            w = width
            h = height
          }
          this.render(camera)
          into.drawImage(renderer.domElement, 0, 0)
        } else flatPlan(into, model, toScreen, width, height)
      }
      if (layer !== 'scene')
        model.overlay(
          into,
          width,
          height,
          toScreen,
          elapsed,
          units ?? Math.min(width / 930, height / 650),
          hud,
          false,
          suns,
        )
      return into.canvas
    }
    const close = () => {
      if (closed) return
      closed = true
      this.capturing = false
      model.set(original)
      this.restoreSize()
      this.loop.request()
    }
    return { capture, close, pose: base }
  }
  capture(options: Capture) {
    const session = this.batch()
    try {
      return session.capture(options)
    } finally {
      session.close()
    }
  }
  dispose() {
    this.loop.stop()
    this.controls.removeEventListener('change', this.loop.request)
    this.controls.dispose()
    this.model.dispose()
    this.renderer?.dispose()
  }
}
