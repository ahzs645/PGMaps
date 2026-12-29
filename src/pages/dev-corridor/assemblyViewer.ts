import {
  Box3,
  BufferGeometry,
  LineBasicMaterial,
  LineSegments,
  DirectionalLight,
  GridHelper,
  HemisphereLight,
  Mesh,
  OrthographicCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { PowerAssembly, PowerStage } from '@pgmaps/geo-toolkit/calculations/power-assembly'
import { disposeModel, makeSolidModel } from './powerMesh'

/** Draw only when the view or part visibility changes. The map has its own GL context. */
export function assemblyViewer(
  canvas: HTMLCanvasElement,
  plan: PowerAssembly,
  pick: (role: PowerStage | null) => void,
) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
  const scene = new Scene()
  const model = makeSolidModel(plan)
  // A one-pixel centreline keeps subpixel wires continuous at full-span scale.
  // At close range the solid cables occlude it. It never enters the export.
  const wirePoints = plan.pieces
    .filter((p) => p.role === 'conductor')
    .flatMap((p) => [new Vector3(...p.a), new Vector3(...p.b)])
  const wires = new LineSegments(
    new BufferGeometry().setFromPoints(wirePoints),
    new LineBasicMaterial({ color: 0xf6ae4c }),
  )
  if (wirePoints.length) scene.add(wires)
  const sky = new HemisphereLight(0xf0f9ff, 0xbcb4aa, 1.75)
  const sun = new DirectionalLight(0xfff7da, 2.35)
  sun.position.set(4, 7, 5)
  const rim = new DirectionalLight(0xb7dfff, 1.6)
  rim.position.set(-3, 1, -4)
  scene.add(sky, sun, rim, model)
  const bounds = new Box3().setFromObject(model)
  const center = bounds.getCenter(new Vector3())
  const dimensions = bounds.getSize(new Vector3())
  const radius = dimensions.length()
  const grid = new GridHelper(plan.span ? Math.ceil(radius / 50) * 100 : 100, plan.span ? 48 : 50, 0x75939e, 0x597283)
  grid.material.transparent = true
  grid.material.opacity = 0.22
  grid.position.set(0, bounds.min.y - 0.01, center.z)
  scene.add(grid)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 10 * radius)
  const orbit = new OrbitControls(camera, canvas)
  orbit.minZoom = 0.4
  orbit.maxZoom = plan.span ? 50 : 10
  orbit.maxPolarAngle = Math.PI * 0.96
  orbit.target.copy(center)
  const draw = () => renderer.render(scene, camera)
  const direction = plan.span ? new Vector3(1, 0.24, 0.5) : new Vector3(0.42, 0.23, 1)
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    const half = plan.span
      ? Math.max((dimensions.z * h) / w, dimensions.y * 1.7) * 0.55
      : Math.max(dimensions.y, (dimensions.x * h) / w) * (h < 460 ? 0.72 : 0.64)
    camera.top = half
    camera.bottom = -half
    camera.left = (-half * w) / h
    camera.right = (half * w) / h
    camera.updateProjectionMatrix()
    draw()
  }
  function reset() {
    orbit.target.copy(center)
    camera.position.copy(center).addScaledVector(direction, radius * 2)
    camera.zoom = 1
    orbit.update()
    resize()
  }
  reset()
  orbit.addEventListener('change', draw)
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  const ray = new Raycaster()
  const press = new Vector2()
  const down = (e: PointerEvent) => press.set(e.clientX, e.clientY)
  const click = (e: MouseEvent) => {
    const rect = canvas.getBoundingClientRect()
    if (press.distanceTo(new Vector2(e.clientX, e.clientY)) > 5) return
    const targets = [...model.children, wires].filter((m) => m.visible)
    const point = new Vector2()
    // Check the exact hit first. Thin members can be only a pixel across,
    // so a tap inside a small truss opening also gets a nearby member.
    ray.params.Line.threshold = (camera.top - camera.bottom) / (rect.height * camera.zoom)
    for (const distance of [0, 3, 6]) {
      for (const [dx, dy] of [
        [0, -distance],
        [0, distance],
        [-distance, 0],
        [distance, 0],
      ]) {
        point.set(
          (2 * (e.clientX + dx - rect.left)) / rect.width - 1,
          1 - (2 * (e.clientY + dy - rect.top)) / rect.height,
        )
        ray.setFromCamera(point, camera)
        const hit = ray.intersectObjects(targets, false)[0]
        if (hit) return pick(hit.object === wires ? 'conductor' : hit.object.userData.role)
        if (!distance) break
      }
    }
    pick(null)
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('click', click)
  return {
    reset,
    display(visible: PowerStage[], selected: PowerStage | null) {
      wires.visible = visible.includes('conductor') && (!selected || selected === 'conductor')
      for (const mesh of model.children) {
        if (!(mesh instanceof Mesh)) continue
        const { role } = mesh.userData
        mesh.visible = visible.includes(role)
        const dim = selected !== null && selected !== role
        mesh.material.transparent = dim
        mesh.material.opacity = dim ? 0.11 : 1
        mesh.material.depthWrite = !dim
        mesh.material.emissive.setHex(selected === role ? 0x564320 : 0)
      }
      draw()
    },
    dispose() {
      observer.disconnect()
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('click', click)
      orbit.removeEventListener('change', draw)
      orbit.dispose()
      disposeModel(model)
      grid.dispose()
      wires.geometry.dispose()
      wires.material.dispose()
      renderer.dispose()
    },
  }
}
