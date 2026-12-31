import { PerspectiveCamera, Vector3, MathUtils } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { dragToMove } from '@/lib/three/stage'
import { clamp, VIEW_LIMITS as limits, type Pose } from './cityModel'
import type { Ground } from './terrain'
import type { XY } from './sceneData'

/** A flight is interrupted by the next user gesture. Keep the target on the local sheet. */
export function cityCamera(canvas: HTMLCanvasElement, ground: Ground, initial: Pose, paint: () => void) {
  const camera = new PerspectiveCamera(40, 1, 0.5, 30000)
  const orbit = new OrbitControls(camera, canvas)
  orbit.enableDamping = false
  dragToMove(orbit)
  orbit.minDistance = limits.minZoom
  orbit.maxDistance = limits.maxZoom
  orbit.maxPolarAngle = MathUtils.degToRad(limits.maxPitch)
  orbit.minPolarAngle = MathUtils.degToRad(limits.minPitch)
  orbit.rotateSpeed = 0.65
  const half = ((ground.grid.side - 1) * ground.grid.spacing) / 2
  const bound = (v: number) => clamp(v, -half, half)
  const up = (p: XY) => ground.surface(p) + 2
  let interacting = false
  let flight: { from: Pose; to: Pose; start: number; duration: number } | null = null

  function pose(): Pose {
    return {
      at: [orbit.target.x, orbit.target.z],
      distance: orbit.getDistance(),
      pitch: MathUtils.radToDeg(orbit.getPolarAngle()),
      bearing: (360 - MathUtils.radToDeg(orbit.getAzimuthalAngle())) % 360,
    }
  }
  function set({ at, distance, bearing, pitch }: Pose) {
    const target: XY = [bound(at[0]), bound(at[1])]
    orbit.target.set(target[0], up(target), target[1])
    camera.position
      .setFromSphericalCoords(
        clamp(distance, limits.minZoom, limits.maxZoom),
        MathUtils.degToRad(clamp(pitch, limits.minPitch, limits.maxPitch)),
        -MathUtils.degToRad(bearing),
      )
      .add(orbit.target)
    orbit.update()
  }
  function travel(to: Pose) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      flight = null
      set(to)
    } else {
      flight = { from: pose(), to, start: performance.now(), duration: 680 }
    }
    paint()
  }
  let previous: number | null = null
  function frame(now: number, rotating = false) {
    if (rotating && !flight && !interacting) {
      // Deliberately slow and frame-rate independent. A suspended tab cannot
      // skip the viewer across the city in the first frame after it resumes.
      const seconds = previous === null ? 0 : clamp((now - previous) / 1000, 0, 0.1)
      const here = pose()
      if (seconds) set({ ...here, bearing: (here.bearing + 4 * seconds) % 360 })
      previous = now
      paint()
    } else previous = null
    if (flight) {
      const { from, to, start, duration } = flight
      const t = clamp((now - start) / duration, 0, 1)
      const f = t * t * (3 - 2 * t)
      const between = (x: number, y: number) => x + f * (y - x)
      set({
        at: [between(from.at[0], to.at[0]), between(from.at[1], to.at[1])],
        pitch: between(from.pitch, to.pitch),
        distance: between(from.distance, to.distance),
        bearing: from.bearing + f * (((to.bearing - from.bearing + 540) % 360) - 180),
      })
      if (t === 1) flight = null
      else paint()
    }
    const at: XY = [bound(orbit.target.x), bound(orbit.target.z)]
    const correction = new Vector3(at[0], up(at), at[1]).sub(orbit.target)
    if (correction.lengthSq() > 0.00001) {
      camera.position.add(correction)
      orbit.target.add(correction)
      orbit.update()
    }
    const groundAtEye = ground.surface([camera.position.x, camera.position.z])
    if (camera.position.y < groundAtEye + 6) {
      camera.position.y = groundAtEye + 6
      orbit.update()
    }
    camera.updateMatrixWorld()
  }
  const start = () => {
    interacting = true
    flight = null
  }
  const end = () => {
    interacting = false
    paint()
  }
  orbit.addEventListener('start', start)
  orbit.addEventListener('change', paint)
  orbit.addEventListener('end', end)
  set(initial)
  return {
    camera,
    pose,
    frame,
    travel,
    busy: () => interacting || flight !== null,
    stop: () => {
      flight = null
    },
    resize(w: number, h: number, offset = 0) {
      camera.aspect = w / h
      camera.fov = w < 650 ? 52 : 40
      if (offset) camera.setViewOffset(w, h, 0, offset, w, h)
      else camera.clearViewOffset()
      camera.updateProjectionMatrix()
    },
    dispose() {
      orbit.removeEventListener('start', start)
      orbit.removeEventListener('change', paint)
      orbit.removeEventListener('end', end)
      orbit.dispose()
    },
  }
}
