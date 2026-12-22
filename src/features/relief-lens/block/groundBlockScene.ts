/**
 * The three.js side of the ground block's viewer: the block, its light, the camera and the pictures
 * it draws. Loaded only when a block is opened (`GroundBlockView.tsx`).
 *
 * Nothing is drawn unless something changed: every change asks for one frame, and a turn that is
 * still easing out asks for the next. The scene is the block's own frame, metres with z up.
 *
 * Adapted from LiDAR Lens (MIT, © 2026 Tim Daw), see NOTICE-LIDAR-LENS.md: the three surfaces, the
 * light's strength, the opening view and the eye gap of the red-cyan picture.
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { AnaglyphEffect } from 'three/addons/effects/AnaglyphEffect.js'
import type { GroundBlock, GroundBlockMesh } from '@pgmaps/geo-toolkit/terrain/ground-block'
import { BLOCK_COLORS } from './groundBlockModel'

/** `picture`: the drape as it is. `lit`: the drape with the sun on it. `plain`: bare clay in the sun. */
export type BlockSurface = 'picture' | 'lit' | 'plain'

export interface BlockLook {
  surface: BlockSurface
  exaggeration: number
  /** Degrees clockwise from north, and above the horizon. */
  sun: { azimuth: number; altitude: number }
  shadows: boolean
  anaglyph: boolean
}

export interface GroundBlockSceneOptions {
  /** What the picture is, for a screen reader. */
  label: string
  /** Draw at most this many pixels per CSS pixel. */
  maxPixelRatio?: number
  /** Shadow map side, pixels. */
  shadowSize?: number
  /** The camera's heading in degrees, after a frame that changed it. */
  onHeading: (degrees: number) => void
  /** Whether the camera stands on the ground now. */
  onStand: (standing: boolean) => void
  /** Whether the browser has taken the drawing surface away (it may give it back). */
  onLost: (lost: boolean) => void
}

/** Metres above the ground a standing person sees from. */
export const EYE_HEIGHT_M = 1.7

const FOV = 35
const STAND_FOV = 60
/** The view a block opens on: from the south, looking down at this angle. */
const OPENING_TILT = 38
const SKY = 0xbfd3e4
const RAD = Math.PI / 180
/** The middle of the block's base. */
const BLOCK_FOOT = new THREE.Vector3()
const KEY_TURN = 5 * RAD
/** A press that moves further than this is a drag, CSS pixels. */
const CLICK_SLOP = 5

function meshGeometry({ positions, normals, indices }: GroundBlockMesh, uvs?: Float32Array): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  if (uvs) geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  return geometry
}

/** Throws where the browser has no WebGL 2. The host sizes the canvas, which goes with the scene. */
export function createGroundBlockScene(host: HTMLElement, options: GroundBlockSceneOptions) {
  // A canvas of its own: one whose context was released cannot be drawn on again.
  const canvas = document.createElement('canvas')
  canvas.tabIndex = 0
  // As the maps' canvases: a named place that takes the arrow keys.
  canvas.setAttribute('role', 'region')
  canvas.setAttribute('aria-label', options.label)
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', touchAction: 'none' })
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  host.append(canvas)
  renderer.setClearColor(0x000000, 0)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  // The shadows move only with the sun and the heights, not with the camera.
  renderer.shadowMap.autoUpdate = false
  const pixelRatio = Math.min(options.maxPixelRatio ?? 2, window.devicePixelRatio || 1)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1000)
  camera.up.set(0, 0, 1)
  const group = new THREE.Group()
  const skylight = new THREE.HemisphereLight(0xffffff, 0x6a6a6a, 0.45)
  skylight.position.set(0, 0, 1)
  const sun = new THREE.DirectionalLight(0xffffff, 2.9)
  const shadowSize = options.shadowSize ?? 2048
  sun.shadow.mapSize.set(shadowSize, shadowSize)
  sun.shadow.bias = -0.0004
  scene.add(group, skylight, sun, sun.target)

  const materials = {
    picture: new THREE.MeshBasicMaterial(),
    lit: new THREE.MeshLambertMaterial(),
    plain: new THREE.MeshLambertMaterial({ color: BLOCK_COLORS.ground }),
    // Some light of its own: the block opens seen from the south, where the sun rarely reaches the wall.
    sides: new THREE.MeshLambertMaterial({
      color: BLOCK_COLORS.sides,
      emissive: BLOCK_COLORS.sides,
      emissiveIntensity: 0.3,
    }),
  }
  const ground = new THREE.Mesh(new THREE.BufferGeometry(), materials.plain as THREE.Material)
  const sides = new THREE.Mesh(new THREE.BufferGeometry(), materials.sides)
  for (const mesh of [ground, sides]) mesh.castShadow = mesh.receiveShadow = true
  group.add(ground, sides)

  let block: GroundBlock | null = null
  let texture: THREE.Texture | null = null
  let effect: AnaglyphEffect | null = null
  let look: BlockLook = {
    surface: 'plain',
    exaggeration: 1,
    sun: { azimuth: 315, altitude: 45 },
    shadows: false,
    anaglyph: false,
  }

  const orbit = new OrbitControls(camera, canvas)
  orbit.enableDamping = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  orbit.dampingFactor = 0.12
  // Below the block's edge is only its base; a little under level still shows the walls.
  orbit.maxPolarAngle = 100 * RAD

  /** Standing: where the eye is, which way it looks, and the exaggeration to go back to. */
  let stand: { eye: THREE.Vector3; heading: number; pitch: number } | null = null
  let choosing = false

  let frame = 0,
    heading = NaN
  const invalidate = () => {
    if (!frame) frame = requestAnimationFrame(onFrame)
  }
  function onFrame() {
    frame = 0
    // Asks for the next frame itself (through `change`) while the turn eases out.
    if (!stand) orbit.update()
    draw()
  }

  /** Heights are true to the ground for a person standing on it. */
  const drawnExaggeration = () => (stand ? 1 : look.exaggeration)
  const relief = () => (block ? (block.maxElevation - block.baseElevation) * drawnExaggeration() : 0)
  /** The radius of a ball round the block, metres. */
  const reach = () =>
    block ? Math.hypot(block.radiusMeters * (block.shape === 'square' ? Math.SQRT2 : 1), relief() / 2) : 1

  function aim() {
    if (stand) {
      const { eye, heading: h, pitch } = stand
      camera.position.copy(eye)
      camera.lookAt(
        eye.x + Math.sin(h) * Math.cos(pitch),
        eye.y + Math.cos(h) * Math.cos(pitch),
        eye.z + Math.sin(pitch),
      )
      camera.near = 0.2
      camera.far = 3 * reach()
    } else {
      const distance = camera.position.distanceTo(BLOCK_FOOT) + relief() / 2
      camera.near = Math.max(reach() / 500, distance - 1.2 * reach() - relief())
      camera.far = distance + 1.2 * reach()
    }
    camera.updateProjectionMatrix()
  }

  function draw() {
    if (!block || !canvas.width || renderer.getContext().isContextLost()) return
    aim()
    if (look.anaglyph) {
      if (!effect) {
        effect = new AnaglyphEffect(renderer)
        resize()
      }
      // The eyes meet at the block's middle, so its near side stands out of the screen and its far
      // side behind it. A gap of 1/30 of the distance is a person's at arm's length, scaled up.
      effect.planeDistance = stand ? 20 : camera.position.distanceTo(orbit.target)
      effect.eyeSep = effect.planeDistance / 30
      effect.render(scene, camera)
    } else renderer.render(scene, camera)
    const next = stand ? stand.heading / RAD : -orbit.getAzimuthalAngle() / RAD
    if (next !== heading) options.onHeading((heading = next))
  }

  function resize() {
    const width = host.clientWidth,
      height = host.clientHeight
    if (!width || !height) return
    // The red-cyan pass has no smoothing of its own: draw it at twice the size where the screen is coarse.
    renderer.setPixelRatio(look.anaglyph ? Math.max(2, pixelRatio) : pixelRatio)
    renderer.setSize(width, height, false)
    if (effect && look.anaglyph) {
      effect.setSize(width, height)
      // It also writes the size into the canvas' style, which would stop it following the host.
      canvas.style.width = canvas.style.height = '100%'
    }
    camera.aspect = width / height
    invalidate()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)

  function applyLight() {
    if (!block) return
    const { azimuth, altitude } = look.sun
    const size = reach()
    const flat = Math.cos(altitude * RAD)
    const middle = relief() / 2
    sun.target.position.set(0, 0, middle)
    sun.position
      .set(Math.sin(azimuth * RAD) * flat, Math.cos(azimuth * RAD) * flat, Math.sin(altitude * RAD))
      .multiplyScalar(2 * size)
      .add(sun.target.position)
    const box = sun.shadow.camera
    box.left = box.bottom = -size
    box.right = box.top = size
    box.near = 0.9 * size
    box.far = 3.1 * size
    box.updateProjectionMatrix()
    // Two texels off the surface, so a slope does not shade itself in stripes.
    sun.shadow.normalBias = (4 * size) / shadowSize
    sun.castShadow = look.shadows
    renderer.shadowMap.needsUpdate = true
  }

  function applyLook() {
    const surface = texture ? look.surface : 'plain'
    ground.material = materials[surface]
    const before = group.scale.z
    group.scale.z = drawnExaggeration()
    if (block && !stand && before !== group.scale.z) {
      // Keep looking at the same part of the block as it grows taller.
      const lift = targetHeight() - orbit.target.z
      orbit.target.z += lift
      camera.position.z += lift
    }
    applyLight()
    invalidate()
  }
  /** The height the camera turns about: low in the block, where most of its ground is. */
  const targetHeight = () => relief() / 3

  /** How far back along a direction the camera sees the whole block, with a little room round it. */
  function fitDistance(target: THREE.Vector3, back: THREE.Vector3): number {
    const up = 0.95 * Math.tan((FOV / 2) * RAD),
      across = up * camera.aspect
    const right = new THREE.Vector3(0, 0, 1).cross(back).normalize(),
      over = back.clone().cross(right)
    const point = new THREE.Vector3()
    let distance = 0
    const { radiusMeters: width, shape } = block!
    for (let k = 0; k < 32; k++)
      for (const z of [0, relief()]) {
        const x = Math.cos((k * Math.PI) / 16),
          y = Math.sin((k * Math.PI) / 16)
        const out = shape === 'square' ? width / Math.max(Math.abs(x), Math.abs(y)) : width
        point.set(x * out, y * out, z).sub(target)
        // Seen from `distance`, the point is `distance − depth` away.
        const depth = point.dot(back)
        distance = Math.max(
          distance,
          depth + Math.abs(point.dot(right)) / across,
          depth + Math.abs(point.dot(over)) / up,
        )
      }
    return distance
  }

  /** From the south, far enough back for the whole block. */
  function reset() {
    leave()
    if (!block) return
    const target = new THREE.Vector3(0, 0, targetHeight())
    const back = new THREE.Vector3(0, -Math.cos(OPENING_TILT * RAD), Math.sin(OPENING_TILT * RAD))
    const distance = fitDistance(target, back)
    orbit.target.copy(target)
    camera.position.copy(target).addScaledVector(back, distance)
    orbit.minDistance = 0.1 * reach()
    orbit.maxDistance = Math.max(6 * reach(), 1.5 * distance)
    orbit.update()
    invalidate()
  }

  const ray = new THREE.Raycaster()
  /** The ground straight below a place in the block, or null outside it. */
  function groundBelow(x: number, y: number): THREE.Vector3 | null {
    group.updateMatrixWorld()
    ray.set(new THREE.Vector3(x, y, relief() + 1), new THREE.Vector3(0, 0, -1))
    return ray.intersectObject(ground, false)[0]?.point ?? null
  }

  /** Stands the camera at a place, metres east and north of the middle. False where the block has no ground. */
  function standAt(x: number, y: number, eyeHeight = EYE_HEIGHT_M): boolean {
    if (!block) return false
    // The foot is found on the block as drawn, then brought down to its true height.
    const foot = groundBelow(x, y)
    if (!foot) return false
    foot.z /= group.scale.z
    if (!stand) {
      stand = { eye: new THREE.Vector3(), heading: 0, pitch: 0 }
      saved = { position: camera.position.clone(), target: orbit.target.clone() }
      // Look across the most ground: to the middle, or north from the middle itself.
      stand.heading = Math.hypot(x, y) > 0.1 * block.radiusMeters ? Math.atan2(-x, -y) : 0
      stand.pitch = 0
    }
    stand.eye.copy(foot)
    stand.eye.z += eyeHeight
    orbit.enabled = false
    camera.fov = STAND_FOV
    renderer.setClearColor(SKY, 1)
    applyLook()
    options.onStand(true)
    return true
  }
  let saved: { position: THREE.Vector3; target: THREE.Vector3 } | null = null
  /** Back to turning the block, where it was left. */
  function leave() {
    if (!stand) return
    stand = null
    orbit.enabled = true
    camera.fov = FOV
    if (saved) {
      camera.position.copy(saved.position)
      orbit.target.copy(saved.target)
    }
    renderer.setClearColor(0x000000, 0)
    // The camera comes back as it was, so the height change is not followed.
    group.scale.z = look.exaggeration
    applyLook()
    options.onStand(false)
  }

  // ------------------------------------------------------------------------------------------
  // Hands: turning, pinching and moving the block is OrbitControls'; standing, a drag looks round.
  const pointers = new Map<number, { x: number; y: number }>()
  let press: { x: number; y: number } | null = null
  const turnLook = (dx: number, dy: number) => {
    if (!stand) return
    stand.heading -= dx
    stand.heading = Math.atan2(Math.sin(stand.heading), Math.cos(stand.heading))
    stand.pitch = THREE.MathUtils.clamp(stand.pitch + dy, -80 * RAD, 80 * RAD)
    invalidate()
  }
  const zoomLook = (factor: number) => {
    camera.fov = THREE.MathUtils.clamp(camera.fov * factor, 10, 90)
    invalidate()
  }
  const spread = () => {
    const [a, b] = [...pointers.values()]
    return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }
  const onDown = (event: PointerEvent) => {
    press = pointers.size ? null : { x: event.clientX, y: event.clientY }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (stand) canvas.setPointerCapture(event.pointerId)
  }
  const onMove = (event: PointerEvent) => {
    const last = pointers.get(event.pointerId)
    if (!last) return
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK_SLOP) press = null
    const apart = spread()
    const dx = event.clientX - last.x,
      dy = event.clientY - last.y
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (!stand) return
    if (pointers.size > 1) {
      if (apart > 0 && spread() > 0) zoomLook(apart / spread())
    } else {
      // The ground follows the finger.
      const perPixel = (camera.fov * RAD) / host.clientHeight
      turnLook(dx * perPixel, dy * perPixel)
    }
  }
  const onUp = (event: PointerEvent) => {
    pointers.delete(event.pointerId)
    if (!press || !choosing || event.type !== 'pointerup') return
    const rect = canvas.getBoundingClientRect()
    aim()
    ray.setFromCamera(
      new THREE.Vector2(
        (2 * (event.clientX - rect.left)) / rect.width - 1,
        1 - (2 * (event.clientY - rect.top)) / rect.height,
      ),
      camera,
    )
    const hit = ray.intersectObject(ground, false)[0]
    if (hit) standAt(hit.point.x, hit.point.y)
  }
  const onWheel = (event: WheelEvent) => {
    if (!stand) return
    event.preventDefault()
    zoomLook(Math.exp(event.deltaY * 0.001))
  }
  const zoomBy = (factor: number) => {
    if (stand) zoomLook(1 / factor)
    else if (factor > 1) orbit.dollyIn(factor)
    else orbit.dollyOut(1 / factor)
  }
  /** Arrow keys turn, with Shift they move; + and − zoom; N faces north; Home starts again; Escape stands down. */
  const onKey = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, 1],
      ArrowDown: [0, -1],
    }
    const arrow = arrows[event.key]
    if (arrow) {
      const [x, y] = arrow
      if (stand) turnLook(-x * KEY_TURN, y * KEY_TURN)
      else if (event.shiftKey) orbit.pan(-x * 40, y * 40)
      else {
        if (x) orbit.rotateLeft(x * KEY_TURN)
        if (y) orbit.rotateUp(y * KEY_TURN)
      }
    } else if (event.key === '+' || event.key === '=') zoomBy(1.15)
    else if (event.key === '-' || event.key === '_') zoomBy(1 / 1.15)
    else if (event.key === 'n' || event.key === 'N') faceNorth()
    else if (event.key === 'Home') reset()
    else if (event.key === 'Escape' && stand) {
      // Only the standing view closes, not a dialog the block is in.
      event.stopPropagation()
      leave()
    } else return
    event.preventDefault()
    invalidate()
  }

  function faceNorth() {
    if (stand) stand.heading = 0
    else {
      const offset = camera.position.clone().sub(orbit.target)
      const across = Math.hypot(offset.x, offset.y)
      camera.position.set(orbit.target.x, orbit.target.y - across, camera.position.z)
      orbit.update()
    }
    invalidate()
  }

  const onLost = (event: Event) => {
    event.preventDefault()
    options.onLost(true)
  }
  const onRestored = () => {
    options.onLost(false)
    renderer.shadowMap.needsUpdate = true
    invalidate()
  }
  orbit.addEventListener('change', invalidate)
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointercancel', onUp)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  canvas.addEventListener('keydown', onKey)
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)

  return {
    /** The block to draw, cut at its true heights (the exaggeration is the look's). Keeps the view when it is as wide as the last. */
    setBlock(next: GroundBlock) {
      const same = block && Math.abs(block.radiusMeters / next.radiusMeters - 1) < 0.05 && block.shape === next.shape
      leave()
      block = next
      ground.geometry.dispose()
      sides.geometry.dispose()
      ground.geometry = meshGeometry(next.top, next.top.uvs)
      sides.geometry = meshGeometry(next.sides)
      resize()
      applyLook()
      if (!same) reset()
    },
    /** A north-up picture of the whole window, or null for none. */
    setDrape(picture: HTMLCanvasElement | null) {
      texture?.dispose()
      texture = picture && new THREE.CanvasTexture(picture)
      if (texture) {
        texture.colorSpace = THREE.SRGBColorSpace
        // The block's picture coordinates run down from the north edge, as the picture's rows do.
        texture.flipY = false
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy()
      }
      for (const material of [materials.picture, materials.lit]) {
        if (!material.map !== !texture) material.needsUpdate = true
        material.map = texture
      }
      applyLook()
    },
    setLook(next: BlockLook) {
      const changed = next.anaglyph !== look.anaglyph
      look = next
      if (changed) {
        if (!next.anaglyph) {
          effect?.dispose()
          effect = null
        }
        resize()
      }
      applyLook()
    },
    /** While choosing, a click or tap on the ground stands the camera there. */
    setChoosing(next: boolean) {
      choosing = next
      canvas.style.cursor = next ? 'crosshair' : 'grab'
    },
    standAt,
    leave,
    reset,
    faceNorth,
    /** The picture on screen, drawn afresh: the canvas keeps nothing between frames. */
    copyTo(context: CanvasRenderingContext2D) {
      draw()
      context.drawImage(canvas, 0, 0, context.canvas.width, context.canvas.height)
    },
    size: () => ({ width: canvas.width, height: canvas.height }),
    dispose() {
      cancelAnimationFrame(frame)
      frame = -1 // Nothing that still arrives may ask for another.
      observer.disconnect()
      orbit.removeEventListener('change', invalidate)
      orbit.dispose()
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      ground.geometry.dispose()
      sides.geometry.dispose()
      for (const material of Object.values(materials)) material.dispose()
      texture?.dispose()
      effect?.dispose()
      sun.dispose()
      skylight.dispose()
      renderer.dispose()
      // Browsers allow only a few contexts, and drop the oldest (a map's) when a page forgets to give one back.
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}

export type GroundBlockScene = ReturnType<typeof createGroundBlockScene>
