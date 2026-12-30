import * as T from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { freshRun } from '../core/drive'
import { natural } from '../core/habitat'
import { createView, replaySpeed, type RenderState } from './view'
import { rideEngine } from './engine'
import * as detail from './detail'

// Capture the camera and animated models that would actually go to WebGL.
// A single block stands in for the expensive static terrain on each stage.
let scene: T.Scene
let camera: T.PerspectiveCamera
vi.mock('three', async (original) => ({
  ...(await original<typeof import('three')>()),
  WebGLRenderer: class {
    domElement = { setAttribute() {}, addEventListener() {}, removeEventListener() {}, remove() {} }
    shadowMap = {}
    setPixelRatio() {}
    setSize() {}
    dispose() {}
    forceContextLoss() {}
    render(world: T.Scene, lens: T.PerspectiveCamera) {
      scene = world
      camera = lens
    }
  },
}))
vi.mock('./land', () => ({
  landscape(road: T.Group) {
    road.add(new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial()))
  },
}))
vi.mock('./landmarks', () => ({ landmarks: () => [], sightline: () => [8, 1] }))
vi.mock('./engine', () => ({ rideEngine: vi.fn() }))

const box = { clientWidth: 900, clientHeight: 620, prepend() {} } as unknown as HTMLElement
const settings: RenderState['settings'] = { camera: 'Chase', orbit: 0, pitch: 0, reduceMotion: false, habitat: natural }

function picture() {
  const parts = new Map<string, Float32Array>()
  scene.getObjectByName('Vehicles')!.traverseVisible((object) => {
    if (object instanceof T.Mesh) parts.set(object.uuid, Float32Array.from(object.matrixWorld.elements))
  })
  const particles = scene.children.filter((n): n is T.Points => n instanceof T.Points && n.visible)
  return {
    camera: [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.fov],
    actors: parts,
    particles: particles.map((cloud) => cloud.geometry.attributes.position.array.slice()),
  }
}

beforeEach(() => {
  vi.stubGlobal('window', { isSecureContext: true })
  vi.stubGlobal('navigator', { gpu: {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('devicePixelRatio', 1)
  vi.spyOn(detail, 'softwareGraphics').mockReturnValue(false)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('replay drawing', () => {
  it('takes speed from the detour and winch motion but ignores cuts and stops', () => {
    expect(replaySpeed(2274)).toBeCloseTo(15 / 3.31)
    expect(replaySpeed(2286)).toBeCloseTo(21 / 7.4)
    expect(replaySpeed(2091)).toBeCloseTo(0.3)
    for (const time of [2273.38, 2281.65, 2282, 2290, 2461]) expect(replaySpeed(time), String(time)).toBe(0)
  })

  it('restores both mowers, repair poses, camera and particles on pause and after seeking', () => {
    const run = freshRun()
    const view = createView(box, null, null, 'own', vi.fn())
    let now = 0
    function at(replay: number) {
      view.update({ run, replay, settings }, (now += 733))
      return picture()
    }
    try {
      for (const time of [159, 272.2, 389, 488, 517, 631, 972, 1740, 2091, 2286, 2405, 2463]) {
        const initial = at(time)
        expect(initial.actors.size).toBeGreaterThan(0)
        if ([488, 517, 2286].includes(time)) expect(initial.particles).toHaveLength(1)
        expect(at(time), 'paused at ' + time).toEqual(initial)
        if (time === 517) expect(at(time + 0.1).particles).not.toEqual(initial.particles)
        at(time === 2463 ? 159 : 2463)
        expect(at(time), 'seek to ' + time).toEqual(initial)
      }
    } finally {
      view.dispose()
    }
  })

  it('aims the software headlight at the mower target on bends and switches it off in daylight', () => {
    vi.mocked(detail.softwareGraphics).mockReturnValue(true)
    const view = createView(box, null, null, 'own', vi.fn())
    const run = freshRun()
    try {
      // Opposite bends on the summit and along the river, then back to daylight.
      for (const replay of [606, 846, 159]) {
        view.update({ run, settings, replay }, replay * 1000)
        const lamp = scene.children.find((n) => n instanceof T.SpotLight)!
        const road = scene.getObjectByName('Road')!.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
        const { uniforms } = road.material
        if (replay === 159) expect(uniforms.lamp.value.y).toBeLessThan(-500)
        else {
          expect(uniforms.lamp.value).toEqual(lamp.position)
          expect(uniforms.lampDirection.value).toEqual(lamp.target.position.clone().sub(lamp.position).normalize())
        }
      }
    } finally {
      view.dispose()
    }
  })

  it('converts the current road when the live renderer fails after a stage change', () => {
    vi.mocked(detail.softwareGraphics).mockReturnValue(true)
    vi.mocked(rideEngine).mockReturnValue({ render: vi.fn(), dispose: vi.fn() })
    const resolution = vi.spyOn(T.WebGLRenderer.prototype, 'setPixelRatio')
    const view = createView(box, null, null, 'auto', vi.fn())
    const run = freshRun()
    const road = () => (scene.getObjectByName('Road')!.children[0] as T.Mesh).material
    try {
      const [, , ready, fail] = vi.mocked(rideEngine).mock.calls[0]
      view.update({ run, settings, replay: 159 }, 0)
      expect(road()).toBeInstanceOf(T.ShaderMaterial)
      ready()
      view.update({ run, settings, replay: 517 }, 100)
      expect(road()).toBeInstanceOf(T.MeshStandardMaterial)
      fail('Worker stopped')
      view.update({ run, settings, replay: 517 }, 200)
      expect(road()).toBeInstanceOf(T.ShaderMaterial)
      // Linked media can report the same playhead on consecutive draws.
      resolution.mockClear()
      const film = { run, settings, replay: 2286 }
      view.update(film, 300, true)
      view.update(film, 320, true)
      expect(resolution).toHaveBeenCalledOnce()
      view.update(film, 340, false)
      expect(resolution).toHaveBeenLastCalledWith(1)
    } finally {
      view.dispose()
    }
  })
})
