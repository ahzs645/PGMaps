import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { cityBuildings } from './buildings'
import { backdrop } from './backdrop'
import { cityGround } from './district'
import { groundAt } from './grid'
import type { CityRenderer, ViewCommand } from './scenario'
import { HALF } from './surface'
import type { CityGrid, CitySite } from './types'
import { cityLines } from './weatherLines'

/** Pan in screen directions along the ground. Moving the camera and its target
 * together keeps the viewing angle and zoom unchanged. */
export function moveCamera(camera: T.PerspectiveCamera, target: T.Vector3, action: ViewCommand, pan = false) {
  const offset = camera.position.clone().sub(target)
  const point = new T.Spherical().setFromVector3(offset)
  if (pan) {
    // Roughly 3.5% of the viewport height. At closest zoom, 2.5 m is less than one simulation cell.
    const step = Math.min(50, point.radius / 40)
    const right = action === 'right' ? step : action === 'left' ? -step : 0
    const up = action === 'up' ? step : action === 'down' ? -step : 0
    const c = Math.cos(point.theta)
    const s = Math.sin(point.theta)
    target.x = T.MathUtils.clamp(target.x + c * right - s * up, -HALF, HALF)
    target.z = T.MathUtils.clamp(target.z - s * right - c * up, -HALF, HALF)
    camera.position.copy(offset).add(target)
    return
  }
  if (action === 'in' || action === 'out') point.radius *= action === 'in' ? 0.8 : 1.25
  if (action === 'north') point.theta = 0
  if (action === 'left' || action === 'right') point.theta += action === 'right' ? 0.15 : -0.15
  if (action === 'up' || action === 'down') point.phi = Math.max(0.001, point.phi + (action === 'up' ? -0.1 : 0.1))
  camera.position.setFromSpherical(point).add(target)
}

export function createDistrict(
  canvas: HTMLCanvasElement,
  context: WebGL2RenderingContext,
  site: CitySite,
  grid: CityGrid,
): CityRenderer {
  // A dev remount can reuse the same WebGL context after a texture upload.
  // WebGL forbids these unpack flags on the 3D texture Three creates at startup.
  context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false)
  context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  const renderer = new T.WebGLRenderer({ canvas, context, preserveDrawingBuffer: true, antialias: true })
  renderer.autoClear = false
  const scene = new T.Scene()
  const effects = new T.Scene()
  const camera = new T.PerspectiveCamera(39, 1, 1, 6500)
  const controls = new OrbitControls(camera, canvas)
  controls.minPolarAngle = 0.001
  controls.maxPolarAngle = 1.39
  controls.minDistance = 100
  controls.maxDistance = 4400
  controls.maxTargetRadius = 570
  controls.screenSpacePanning = false
  controls.rotateSpeed = 0.7
  const datum = groundAt(site.terrain, 0, 0)
  const ground = cityGround(site, grid, datum)
  const skyline = cityBuildings(site, datum)
  const weather = cityLines(site, grid, datum)
  scene.add(ground.group, skyline.mesh)
  effects.add(ground.overlay, weather.lines)
  const ambient = new T.HemisphereLight(0xf0f9ff, 0xb9ccdf, 1.67)
  const sun = new T.DirectionalLight(0xfff5d9, 2.12)
  sun.position.set(-650, 980, 530)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.BasicShadowMap
  renderer.shadowMap.autoUpdate = false
  sun.castShadow = true
  sun.shadow.mapSize.set(1536, 1536)
  sun.shadow.bias = -0.00018
  sun.shadow.normalBias = 0.65
  Object.assign(sun.shadow.camera, { top: 810, bottom: -810, left: -810, right: 810, near: 10, far: 2500 })
  sun.shadow.camera.updateProjectionMatrix()
  scene.add(ambient, sun)
  const probe = new T.Mesh(
    new T.SphereGeometry(7, 16, 12),
    new T.MeshBasicMaterial({ color: 0xffe288, depthTest: false, depthWrite: false, transparent: true }),
  )
  probe.renderOrder = 4
  probe.visible = false
  effects.add(probe)
  const cached = backdrop(renderer, scene, camera)
  let moving = false
  const bounds = new T.Raycaster()
  let width = 1,
    height = 1
  let lighting: string | undefined
  let ready = false
  let customView = false
  function paint() {
    if (!ready) return
    if (moving) {
      renderer.clear()
      renderer.render(scene, camera)
    } else cached.draw()
    renderer.render(effects, camera)
  }
  function draw() {
    cached.invalidate()
    canvas.parentElement?.style.setProperty('--city-angle', controls.getAzimuthalAngle() + 'rad')
    paint()
  }
  function setCamera(plan: boolean) {
    controls.target.set(plan ? 0 : -42, 0, plan ? 0 : 85)
    const distance = (plan ? 1660 : 1625) * Math.max(1, (plan ? 1 : 1.26) / camera.aspect)
    camera.position
      .setFromSphericalCoords(Math.min(4200, distance), plan ? 0.001 : 0.85, plan ? 0 : -0.46)
      .add(controls.target)
    controls.update()
  }
  const moveByHand = () => {
    customView = true
  }
  controls.addEventListener('change', draw)
  controls.addEventListener('start', moveByHand)
  return {
    render(frame) {
      ground.update(frame)
      weather.update(frame)
      const dark = frame.night
      const sway = frame.simulation.mode === 'quake'
      const look = dark ? 'night' : frame.light ? 'pale' : 'day'
      if (moving !== sway || lighting !== look) cached.invalidate()
      moving = sway
      if (lighting !== look) {
        renderer.setClearColor(dark ? 0x060d1b : frame.light ? 0xdce7ef : 0x112335)
        ambient.intensity = dark ? 1.45 : 1.67
        sun.intensity = dark ? 0.7 : 2.12
        sun.color.setHex(dark ? 0x7ea9fa : 0xfff5d9)
        lighting = look
        // Bake a stationary shadow at the mapped footprint.
        renderer.shadowMap.needsUpdate = true
      }
      skyline.update(frame)
      probe.visible = !!frame.probe
      if (frame.probe) {
        const [x, y, part] = frame.probe
        const roof = part != null && part >= 0 ? skyline.onRoof(x, y, part) : null
        if (roof) probe.position.copy(roof)
        else probe.position.set(x, groundAt(site.terrain, x, y) - datum + 1, -y)
        probe.scale.setScalar(Math.max(0.35, controls.getDistance() / 1450))
      }
      ready = true
      paint()
    },
    resize(w, h) {
      width = Math.max(1, w)
      height = Math.max(1, h)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75, Math.sqrt(3000000 / (width * height))))
      renderer.setSize(width, height, false)
      if (!customView) setCamera(false)
      draw()
    },
    move(action, pan) {
      customView = action !== 'reset'
      if (action === 'reset' || action === 'plan') setCamera(action === 'plan')
      else {
        moveCamera(camera, controls.target, action, pan)
        controls.update()
      }
      draw()
    },
    pick(x, y) {
      bounds.setFromCamera(new T.Vector2((2 * x) / width - 1, 1 - (2 * y) / height), camera)
      const [hit] = bounds.intersectObjects([skyline.mesh, ground.surface], false)
      if (!hit) return null
      const p = hit.object === skyline.mesh ? skyline.footprint(hit) : hit.point
      const clamp = (v: number) => Math.min(HALF, Math.max(-HALF, v))
      return [clamp(p.x), clamp(-p.z), hit.object === skyline.mesh ? skyline.partAt(hit) : -1]
    },
    dispose() {
      ready = false
      controls.removeEventListener('change', draw)
      controls.removeEventListener('start', moveByHand)
      controls.dispose()
      probe.geometry.dispose()
      probe.material.dispose()
      skyline.dispose()
      ground.dispose()
      weather.dispose()
      cached.dispose()
      sun.shadow.dispose()
      renderer.dispose()
    },
  }
}
