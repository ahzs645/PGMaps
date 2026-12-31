import {
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  Path,
  PerspectiveCamera,
  Scene,
  Shape,
  ShapeGeometry,
  Vector3,
  WebGLRenderer,
} from 'three'
import type { Plate } from './model'

export function lightRoom(scene: Scene) {
  const key = new DirectionalLight(0xfff2dd, 2.2)
  key.position.set(-0.42, 0.65, -0.55)
  const rim = new DirectionalLight(0xc5e0ff, 0.85)
  rim.position.set(0.65, 0.45, 0.3)
  scene.add(new HemisphereLight(0xecf5ff, 0x899ba9, 1.25), key, rim)
  return key
}

/** A WebXR hit tests the centre only. Keep the guide level like the plate.
 * Reject inclines beyond 5° and require 200 ms of consecutive, steady hits. */
export function levelTarget() {
  const upright = Math.cos((5 * Math.PI) / 180)
  const start = new Vector3(),
    point = new Vector3(),
    smoothed = new Vector3()
  let since: number | undefined,
    last = 0
  return (time: number, matrix?: Float32Array) => {
    if (!matrix || !(matrix[5] >= upright) || ![matrix[12], matrix[13], matrix[14]].every(Number.isFinite)) {
      since = undefined
      return
    }
    point.fromArray(matrix, 12)
    if (
      since === undefined ||
      time - last > 125 ||
      time < last ||
      start.distanceTo(point) > 0.025 ||
      Math.abs(start.y - point.y) > 0.008
    ) {
      since = time
      start.copy(point)
      smoothed.copy(point)
    }
    last = time
    smoothed.lerp(point, 0.25)
    if (time - since >= 200) return smoothed
  }
}

/** The outer edge shows the full horizontal extent of this model in metres.
 * A centre ring alone cannot tell someone whether the corners fit their table. */
export function placementGuide({ x, z }: Vector3) {
  function rectangle(w: number, d: number) {
    const path = new Shape()
    path.moveTo(-w, -d)
    path.lineTo(w, -d)
    path.lineTo(w, d)
    path.lineTo(-w, d)
    path.closePath()
    return path
  }
  const stroke = Math.min(0.005, x / 12, z / 12)
  const box = rectangle(x / 2, z / 2)
  box.holes.push(rectangle(x / 2 - stroke, z / 2 - stroke))
  const radius = Math.min(0.025, x / 4, z / 4)
  const ring = new Shape(),
    inner = new Path()
  ring.absarc(0, 0, radius, 0, Math.PI * 2, false)
  inner.absarc(0, 0, radius - stroke, 0, Math.PI * 2, true)
  ring.holes.push(inner)
  return new ShapeGeometry([box, ring]).rotateX(-Math.PI / 2)
}

/** Only a tap starts the session. The existing orbit view survives denials and session end.
 * The browser owns camera imagery. No frame or hit-test position leaves the session. */
export function place(plate: Plate, panel: HTMLElement, done: (failed: boolean) => void) {
  const xr = navigator.xr!
  const request = xr.requestSession('immersive-ar', {
    requiredFeatures: ['hit-test'],
    optionalFeatures: ['dom-overlay'],
    domOverlay: { root: panel },
  })
  let finished = false
  let session: XRSession | undefined, renderer: WebGLRenderer | undefined, source: XRHitTestSource | undefined
  const target = levelTarget()
  const guide = new Mesh(placementGuide(plate.dimensions), new MeshBasicMaterial({ color: '#48edcc' }))
  function cleanup(failed = false) {
    if (finished) return
    finished = true
    delete panel.dataset.presenting
    session?.removeEventListener('end', ended)
    if (session) source?.cancel()
    renderer?.setAnimationLoop(null)
    renderer?.dispose()
    guide.geometry.dispose()
    guide.material.dispose()
    if (session) void session.end().catch(() => {})
    done(failed)
  }
  function ended() {
    session = undefined
    cleanup()
  }
  void request
    .then(async (next) => {
      if (finished) {
        await next.end()
        return
      }
      session = next
      // Only expose the overlay controls when the browser actually granted the optional feature.
      if (next.domOverlayState) panel.dataset.presenting = 'true'
      next.addEventListener('end', ended)
      const view = new WebGLRenderer({ alpha: true, antialias: true })
      renderer = view
      const camera = new PerspectiveCamera(50, 1, 0.01, 20)
      const scene = new Scene()
      lightRoom(scene)
      const placed = new Group()
      placed.add(plate.root.clone())
      placed.visible = false
      guide.visible = false
      scene.add(placed, guide)
      view.xr.enabled = true
      view.xr.setReferenceSpaceType('local')
      await view.xr.setSession(next)
      if (finished) return
      const viewer = await next.requestReferenceSpace('viewer')
      const hits = await next.requestHitTestSource?.({ space: viewer })
      if (!hits) throw new Error('Surface detection is unavailable.')
      if (finished) {
        hits.cancel()
        return
      }
      source = hits
      const message = panel.querySelector('span')
      const say = (text: string) => {
        if (message && message.textContent !== text) message.textContent = text
      }
      next.addEventListener('select', () => {
        if (!guide.visible || finished) return
        placed.position.copy(guide.position)
        placed.visible = true
      })
      view.setAnimationLoop((time, frame) => {
        if (finished || !frame) return
        const reference = view.xr.getReferenceSpace()
        const hit = frame.getHitTestResults(hits)[0]
        const pose = reference && hit?.getPose(reference)
        const position = target(time, pose?.transform.matrix)
        guide.visible = !!position
        if (position) guide.position.copy(position)
        say(
          position
            ? placed.visible
              ? 'Aim elsewhere and tap to move'
              : 'Check the outline fits, then tap to place'
            : 'Aim at a level surface and hold steady',
        )
        view.render(scene, camera)
      })
    })
    .catch(() => cleanup(true))
  return () => cleanup()
}
