import {
  BufferGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PCFShadowMap,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShadowMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'
import { disposeParts, frameLoop, viewPoint, dragToMove } from '@/lib/three/stage'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { models, sampleAt, type NodeXY, type Profile } from './catalogue'
import { type Plate, nodePoint } from './model'
import { lightRoom } from './placement'
import { comparisons } from './comparisons'
import { haulFleet } from './haulFleet'
import type { Display, SiteMap } from './landmarks'
import type { TouchView } from './mappedPick'
import type { SurveyPair } from './surveys/pair'
import type { Bedrock } from './bedrock/grid'

export type Action = 'reset' | 'whole' | 'overhead' | 'in' | 'out' | 'left' | 'right' | 'up' | 'down'
export function viewer(
  canvas: HTMLCanvasElement,
  plate: Plate,
  pick: (p: NodeXY, touch?: TouchView) => void,
  stop: () => void,
  /** Told the metres of ground across a pixel, whenever the picture is drawn. */
  scale: (metresPerPixel: number) => void,
  site = false,
) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true })
  if (!context) return null
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.005, 6)
  const controls = new OrbitControls(camera, canvas)
  const { dimensions, subject, vertical } = plate
  const root = plate.root.clone()
  const size = dimensions.length()
  const centre = new Vector3(0, dimensions.y / 2, 0)
  const light = lightRoom(scene)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  light.castShadow = true
  Object.assign(light.shadow.camera, {
    left: -size / 2,
    right: size / 2,
    top: size / 2,
    bottom: -size / 2,
    near: 0.01,
    far: 3,
  })
  light.shadow.mapSize.set(1024, 1024)
  light.shadow.normalBias = 0.0006
  light.shadow.bias = -0.00015
  const shadow = new Mesh(new PlaneGeometry(size * 2, size * 2), new ShadowMaterial({ opacity: 0.36 }))
  shadow.rotation.x = -Math.PI / 2
  shadow.receiveShadow = true
  shadow.position.y = -0.0001
  root.traverse((part) => {
    if (part instanceof Mesh) {
      part.castShadow = true
      part.receiveShadow = true
    }
  })
  scene.add(root, shadow)
  const grid = subject.kind === 'mine' ? subject.grid : null
  const surface = root.getObjectByName('Terrain')
  // The inspection camera looks at the surveyed surface. The pedestal
  // remains on the physical model for AR and file exports.
  if (grid && site) {
    shadow.visible = false
    for (const mesh of root.children) mesh.visible = mesh === surface
  }
  const drape = grid && surface instanceof Mesh ? comparisons(grid, surface) : null
  let width = 0,
    height = 0,
    then = 0
  const pen = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: '#f9f5cf', depthTest: false }))
  pen.renderOrder = 1
  pen.visible = false
  const markers = ['#fe623e', '#f8cf4d', '#ffffff'].map((color) => {
    const mesh = new Mesh(new SphereGeometry(size * 0.011, 12, 8), new MeshBasicMaterial({ color, depthTest: false }))
    mesh.visible = false
    mesh.renderOrder = 2
    return mesh
  })
  scene.add(pen, ...markers)
  dragToMove(controls)
  controls.autoRotateSpeed = 0.9
  controls.minZoom = 0.55
  controls.maxZoom = subject.id === 'span' ? 15 : 6
  controls.minPolarAngle = 0.005
  controls.maxPolarAngle = Math.PI * 0.495
  const loop = frameLoop((time) => {
    for (const marker of markers) marker.scale.setScalar(1 / Math.max(1, camera.zoom))
    if (controls.autoRotate) {
      controls.update(Math.min(0.08, Math.max(0, (time - then) / 1000)))
      then = time
      wake()
    }
    if (width && height) {
      if (grid) {
        // In an orthographic view the horizontal axis stays parallel to the ground.
        const mpp = ((camera.right - camera.left) * models[grid.site].scale) / (width * camera.zoom)
        scale(mpp)
        if (fleet) {
          // Still, but there, for someone who has asked for less motion.
          if (moving) {
            clock += Math.min(0.1, Math.max(0, (time - moved) / 1000))
            // Half the frames are plenty for a truck, and leave the battery alone.
            waiting ||= window.setTimeout(() => {
              waiting = 0
              wake()
            }, 25)
          }
          moved = time
          fleet.show(clock, mpp)
        }
      }
      renderer.render(scene, camera)
    }
  })
  let fleet: ReturnType<typeof haulFleet> | null = null
  // Part way into the round, so the first picture has trucks on the road.
  let clock = 40,
    moved = 0,
    moving = true,
    waiting = 0
  function wake() {
    if (!document.hidden) loop.request()
  }
  let fitted: [NodeXY, NodeXY] | undefined
  function halt() {
    fitted = undefined
    controls.autoRotate = false
    stop()
  }
  function reset(view: 'reset' | 'whole' | 'overhead' = 'reset') {
    const top = view === 'overhead'
    const from = top
      ? new Vector3(0, 1, 0.005)
      : site && grid
        ? new Vector3(-0.12, 1.65, 0.83)
        : subject.id === 'span'
          ? new Vector3(1, 0.24, 0.45)
          : subject.id === 'tower'
            ? new Vector3(0.48, 0.25, 1)
            : new Vector3(-0.5, 0.82, 1)
    controls.target.copy(centre)
    camera.position.copy(centre).addScaledVector(from.normalize(), 2)
    // At 0.84× the smallest frustum dimension (0.9 × model diagonal)
    // includes the entire mine, with a margin even after rotation or resize.
    camera.zoom = view === 'whole' ? 0.84 : top && subject.id === 'span' ? 0.64 : !top && site && grid ? 1.85 : 1
    camera.updateProjectionMatrix()
    controls.update()
    wake()
  }
  reset()
  controls.addEventListener('change', wake)
  controls.addEventListener('start', halt)
  document.addEventListener('visibilitychange', wake)
  const ray = new Raycaster()
  const press = new Vector2()
  let dragged = false
  let touch = false
  const down = (e: PointerEvent) => {
    dragged = !e.isPrimary
    touch = e.pointerType === 'touch'
    press.set(e.clientX, e.clientY)
  }
  const dragging = (e: PointerEvent) => {
    if (e.buttons && Math.hypot(press.x - e.clientX, press.y - e.clientY) > (touch ? 8 : 5)) dragged = true
  }
  const click = (e: MouseEvent) => {
    if (!grid || !surface || dragged || e.button !== 0) return
    const rect = canvas.getBoundingClientRect()
    ray.setFromCamera(viewPoint(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height), camera)
    const hit = ray.intersectObject(surface, false)[0]
    if (!hit) return
    const k = models[grid.site].scale / grid.step
    const point: NodeXY = [hit.point.x * k + (grid.columns - 1) / 2, hit.point.z * k + (grid.rows - 1) / 2]
    pick(point, touch ? { camera, surface, width: rect.width, height: rect.height, vertical } : undefined)
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', dragging)
  canvas.addEventListener('click', click)
  function marker(i: number, p: NodeXY | undefined) {
    const m = markers[i]
    m.visible = false
    if (!p || !grid) return
    const z = sampleAt(grid, p)
    if (z !== null) {
      m.position.copy(nodePoint(grid, p[0], p[1], z, vertical))
      m.visible = true
    }
  }
  return {
    show(
      display: Display,
      map: SiteMap | null,
      image: HTMLImageElement | null,
      way?: number,
      part = 0,
      pair?: SurveyPair,
      geology?: Bedrock,
    ) {
      drape?.show(display, map, image, way, part, pair, geology)
      wake()
    },
    /** The haul trucks, over the surface and never part of the model that is saved or placed. */
    trucks(on: boolean, map: SiteMap | null, animate: boolean) {
      moving = animate
      if (fleet) {
        scene.remove(fleet.root)
        fleet.dispose()
        fleet = null
      }
      if (on && grid) {
        fleet = haulFleet(grid, map, vertical)
        scene.add(fleet.root)
      }
      wake()
    },
    fitLine([a, b]: [NodeXY, NodeXY]) {
      if (!grid) return
      halt()
      fitted = [a, b]
      const x = (a[0] + b[0]) / 2,
        y = (a[1] + b[1]) / 2
      const k = grid.step / models[grid.site].scale
      const xSpan = Math.max(k, Math.abs(b[0] - a[0]) * k)
      const zSpan = Math.max(k, Math.abs(b[1] - a[1]) * k)
      controls.target.copy(nodePoint(grid, x, y, grid.low, vertical))
      controls.target.y = centre.y
      camera.position.copy(controls.target).add(new Vector3(0, 2, 0.01))
      camera.zoom = Math.max(
        controls.minZoom,
        Math.min(controls.maxZoom, (1.42 * camera.right) / xSpan, (1.32 * camera.top) / zSpan),
      )
      camera.updateProjectionMatrix()
      controls.update()
      wake()
    },
    focus(at: NodeXY) {
      if (!grid) return
      const height = sampleAt(grid, at)
      halt()
      // When terrain is absent, centre horizontally without publishing a height.
      const p = nodePoint(grid, at[0], at[1], height ?? grid.low, vertical)
      if (height === null) p.y = centre.y
      controls.target.copy(p).lerp(centre, 0.18)
      camera.position.copy(controls.target).addScaledVector(new Vector3(-0.3, 1.3, 1).normalize(), 2)
      camera.zoom = 2.6
      camera.updateProjectionMatrix()
      controls.update()
      wake()
    },
    resize(w: number, h: number) {
      if (!w || !h) return
      width = w
      height = h
      renderer.setSize(w, h, false)
      const minimum = subject.id === 'tower' ? 0.52 : subject.id === 'span' ? 0.36 : 0.45
      const halfH = size * Math.max(minimum, (0.53 * h) / w)
      const halfW = (halfH * w) / h
      Object.assign(camera, { left: -halfW, right: halfW, top: halfH, bottom: -halfH })
      if (fitted) return this.fitLine(fitted)
      camera.updateProjectionMatrix()
      wake()
    },
    action(action: Action) {
      halt()
      switch (action) {
        case 'reset':
        case 'whole':
        case 'overhead':
          return reset(action)
        case 'in':
        case 'out':
          camera.zoom = Math.max(
            controls.minZoom,
            Math.min(controls.maxZoom, camera.zoom * (action === 'in' ? 1.3 : 1 / 1.3)),
          )
          camera.updateProjectionMatrix()
          break
        case 'left':
        case 'right':
          controls.rotateLeft(action === 'left' ? 0.16 : -0.16)
          break
        case 'up':
        case 'down':
          controls.rotateUp(action === 'up' ? 0.12 : -0.12)
          break
      }
      controls.update()
      wake()
    },
    orbit(on: boolean) {
      if (on) fitted = undefined
      controls.autoRotate = on
      then = performance.now()
      wake()
    },
    mark(ends: NodeXY[], profile: Profile | null) {
      if (!grid) return
      marker(0, ends[0])
      marker(1, ends[1])
      marker(2, undefined)
      pen.visible = false
      if (profile) {
        const segments: Vector3[] = []
        let last: Vector3 | null = null
        for (const { at, y } of profile.points) {
          const p = y === null ? null : nodePoint(grid, at[0], at[1], y, vertical)
          if (last && p) segments.push(last, p)
          last = p
        }
        pen.geometry.dispose()
        pen.geometry = new BufferGeometry().setFromPoints(segments)
        pen.visible = segments.length > 0
      }
      wake()
    },
    cursor(p: NodeXY | undefined) {
      marker(2, p)
      wake()
    },
    dispose() {
      document.removeEventListener('visibilitychange', wake)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', dragging)
      canvas.removeEventListener('click', click)
      controls.removeEventListener('start', halt)
      controls.removeEventListener('change', wake)
      controls.dispose()
      loop.stop()
      clearTimeout(waiting)
      disposeParts([shadow, pen, ...markers])
      light.shadow.dispose()
      drape?.dispose()
      fleet?.dispose()
      scene.remove(root)
      renderer.dispose()
    },
  }
}
export type Viewer = NonNullable<ReturnType<typeof viewer>>
