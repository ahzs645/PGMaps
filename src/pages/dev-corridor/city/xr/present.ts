import { PerspectiveCamera, Vector2 } from 'three'
import type { XRHost } from '.'
import { roomGuide } from './guide'
import { tabletop } from './table'

/** Give Three a dedicated head camera. The desktop orbit camera, target and view stay in
 * city coordinates. Only the shared scene root is transformed from city to room metres. */
export function present(host: XRHost, session: XRSession, fail: () => void) {
  const { renderer, scene, controls, networks, ground, u } = host
  const { xr, domElement } = renderer
  const initial = host.drawing()
  if (!initial || initial.view.split !== null) throw Error('Close the building comparison before entering VR.')
  const camera = new PerspectiveCamera(60, 1, 0.02, 40)
  const size = renderer.getSize(new Vector2())
  const dpr = renderer.getPixelRatio()
  const enabled = xr.enabled
  const desktop = scene.matrix.clone()
  const auto = scene.matrixAutoUpdate
  const inert = domElement.inert
  const { side, spacing } = ground.grid
  const { at, bearing } = controls.pose()
  const table = tabletop(initial.view.locked ?? at, ground.surface, (side - 1) * spacing, bearing)
  let lens = host.lens()
  let mode: 'lens' | 'overview' = initial.view.mode === 'overview' ? 'overview' : 'lens'
  let reference: XRReferenceSpace | null = null
  let preferred: XRInputSource | undefined
  let guide: ReturnType<typeof roomGuide>
  let released = false
  const trigger = (event: XRInputSourceEvent) => {
    preferred = event.inputSource
    mode = mode === 'lens' ? 'overview' : 'lens'
  }
  function aim(frame: XRFrame, space: XRReferenceSpace) {
    let pointer: XRInputSource | undefined
    for (const source of session.inputSources) {
      if (source.targetRayMode !== 'tracked-pointer') continue
      if (!pointer || source.handedness === 'right') pointer = source
      if (source === preferred) {
        pointer = source
        break
      }
    }
    const ray = pointer && frame.getPose(pointer.targetRaySpace, space)
    if (ray) lens = table.aim(ray.transform) ?? lens
  }
  function render(time: number, frame: XRFrame) {
    if (released || !reference) return
    try {
      const drawing = host.drawing()
      if (!drawing || drawing.view.split !== null) return fail()
      const pose = frame.getViewerPose(reference)
      if (!pose || session.visibilityState === 'hidden') {
        table.pause()
        return
      }
      const visible = session.visibilityState === 'visible'
      const fresh = table.update(time, pose.transform, visible ? session.inputSources : [])
      scene.matrix.copy(table.matrix)
      scene.matrixWorldNeedsUpdate = true
      guide?.update(time, pose.transform, table.forward, fresh)
      if (visible && mode === 'lens') aim(frame, reference)
      u.lens.value.set(...lens)
      u.cut.value = mode === 'lens' ? 1 : 2
      u.splitPx.value = 0
      u.distanceM.value = table.distance(pose.transform)
      const viewport = xr.getCamera().cameras[0]?.viewport
      if (viewport) networks.resize(viewport.z, viewport.w, 0.5)
      networks.show({ ...drawing.view, mode }, drawing.selected, drawing.focus)
      renderer.render(scene, camera)
    } catch {
      fail()
    }
  }

  async function start() {
    controls.stop()
    domElement.inert = true
    xr.enabled = true
    // 'local' gives tracked room motion without requiring a floor calibration or a boundary.
    xr.setReferenceSpaceType('local')
    await xr.setSession(session)
    if (released) return
    reference = xr.getReferenceSpace()
    if (!reference) throw Error('No room tracking space.')
    reference.addEventListener('reset', table.reset)
    session.addEventListener('select', trigger)
    session.addEventListener('squeeze', table.reset)
    scene.matrixAutoUpdate = false
    guide = roomGuide(scene)
    xr.setAnimationLoop(render)
  }
  return {
    ready: start(),
    dispose() {
      if (released) return
      released = true
      session.removeEventListener('select', trigger)
      session.removeEventListener('squeeze', table.reset)
      reference?.removeEventListener('reset', table.reset)
      guide?.dispose()
      // Three restarts its ordinary RAF on sessionend. The city renders on demand.
      renderer.setAnimationLoop(null)
      xr.enabled = enabled
      domElement.inert = inert
      scene.matrixAutoUpdate = auto
      scene.matrix.copy(desktop)
      scene.updateMatrixWorld(true)
      if (!xr.isPresenting) {
        renderer.setPixelRatio(dpr)
        renderer.setSize(size.x, size.y, false)
      }
      networks.resize(size.x, size.y, dpr)
      const drawing = host.drawing()
      if (drawing) {
        u.cut.value = drawing.view.mode === 'lens' ? 1 : drawing.view.mode === 'overview' ? 2 : 0
        u.lens.value.set(...host.lens())
        u.distanceM.value = controls.pose().distance
        networks.show(drawing.view, drawing.selected, drawing.focus)
      }
    },
  }
}
