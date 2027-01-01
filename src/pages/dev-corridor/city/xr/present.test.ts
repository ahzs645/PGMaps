import { describe, expect, it, vi } from 'vitest'
import { PerspectiveCamera, Quaternion, Scene, Vector2, Vector3, type WebGLRenderer } from 'three'
import type { XRHost } from '.'
import { DEFAULT_VIEW, home } from '../cityModel'
import { sceneUniforms } from '../terrain'
import { present } from './present'

describe('VR presentation handoff', () => {
  it('draws the existing layers with a separate camera, toggles the cutaway and restores the desktop', async () => {
    let frameLoop: XRFrameRequestCallback | null = null
    const reference = new EventTarget()
    const session = Object.assign(new EventTarget(), {
      inputSources: [],
      visibilityState: 'visible',
    }) as unknown as XRSession
    const xr = {
      enabled: false,
      isPresenting: false,
      setReferenceSpaceType: vi.fn(),
      setSession: vi.fn(async () => {}),
      getReferenceSpace: () => reference,
      getCamera: () => ({ cameras: [{ viewport: { z: 1300, w: 1100 } }] }),
      setAnimationLoop: (next: XRFrameRequestCallback | null) => {
        frameLoop = next
      },
    }
    const origin = { position: new Vector3(), orientation: new Quaternion() }
    const frame = { getViewerPose: () => ({ transform: origin }) } as unknown as XRFrame
    const draw = vi.fn()
    const element = { inert: false }
    const renderer = {
      xr,
      domElement: element,
      getPixelRatio: () => 1.5,
      getSize: (v: Vector2) => v.set(980, 640),
      setSize: vi.fn(),
      setPixelRatio: vi.fn(),
      setAnimationLoop: xr.setAnimationLoop,
      render: draw,
    } as unknown as WebGLRenderer
    const scene = new Scene()
    const matrix = scene.matrix.clone()
    const view = { ...DEFAULT_VIEW, mode: 'surface' as const }
    const desktopPose = structuredClone(home)
    const networks = { show: vi.fn(), resize: vi.fn() }
    const host: XRHost = {
      renderer,
      scene,
      networks,
      ground: {
        surface: () => 0,
        grid: { origin: [-122.746, 53.916], side: 3, spacing: 2000, elevations: Array(9).fill(0) },
      },
      controls: { pose: () => desktopPose, stop: vi.fn() },
      u: sceneUniforms(),
      drawing: () => ({ view, selected: null, focus: null }),
      lens: () => [67, -120],
      paint: vi.fn(),
    }
    const fail = vi.fn()
    const room = present(host, session, fail)
    await room.ready
    const render = (time: number) => frameLoop!(time, frame)
    expect(xr.enabled).toBe(true)
    expect(element.inert).toBe(true)
    render(0)
    expect(draw).toHaveBeenCalledWith(scene, expect.any(PerspectiveCamera))
    expect(scene.matrix.equals(matrix)).toBe(false)
    expect(networks.resize).toHaveBeenLastCalledWith(1300, 1100, 0.5)
    expect(networks.show).toHaveBeenLastCalledWith({ ...view, mode: 'lens' }, null, null)
    expect(host.u.cut.value).toBe(1)
    session.dispatchEvent(new Event('select'))
    render(16)
    expect(host.u.cut.value).toBe(2)
    expect(view.mode).toBe('surface')
    const board = scene.matrix.clone()
    origin.position.x = 2
    render(32)
    expect(scene.matrix.equals(board)).toBe(true)
    session.dispatchEvent(new Event('squeeze'))
    render(48)
    expect(scene.matrix.equals(board)).toBe(false)
    room.dispose()
    expect(frameLoop).toBeNull()
    expect(xr.enabled).toBe(false)
    expect(element.inert).toBe(false)
    expect(networks.resize).toHaveBeenLastCalledWith(980, 640, 1.5)
    expect(networks.show).toHaveBeenLastCalledWith(view, null, null)
    expect(scene.matrix.equals(matrix)).toBe(true)
    expect(scene.matrixAutoUpdate).toBe(true)
    expect(desktopPose).toEqual(home)
    expect(host.u.cut.value).toBe(0)
    expect(host.u.lens.value.toArray()).toEqual([67, -120])
    expect(fail).not.toHaveBeenCalled()
  })
})
