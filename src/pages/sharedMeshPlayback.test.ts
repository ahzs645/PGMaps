import { Group, MeshStandardMaterial, PerspectiveCamera, Scene, Vector3 } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { chooseEngine } from '@/lib/engines/chooseEngine'
import { drawnTrees } from '@/lib/engines/drawnTrees'
import * as channel from '@/lib/engines/engineChannel'
import { FRAME_LAMPS, LAMP_FIELDS, LIVE_FRAMES, SCENE_MESHES, type LiveMesh } from '@/lib/engines/engineSession'
import type { LiveScenePackage } from '@/lib/engines/liveScene'
import { MESH_ENGINES, MESH_OPTIONS, MESH_REQUIREMENTS, OWN_RENDERER } from '@/lib/engines/meshPlayback'
import { treeSet } from '@/lib/trees/treeRecord'
import {
  DEFAULT_ENGINE_ENVIRONMENT,
  engineCamera,
  engineEnvironment,
  roadRendererInfo,
  roadRendererUrl,
} from './dev-forestry/externalRenderers'
import { stages } from './dev-michael-simulator/core/route'
import { rideEngine } from './dev-michael-simulator/scene/engine'
import { disposeScene, Shapes } from './dev-michael-simulator/scene/shapes'
import { stageLight, weather } from './dev-michael-simulator/scene/weather'
import { rideConditions, rideEnvironment } from './dev-ski-hills/engineRide'
import { RIDE_ENGINES, RIDE_ENGINE_NEEDS, RIDE_OWN_PICTURE } from './dev-ski-hills/rideEngines'

const env = { BASE_URL: '/maps/' }
const device = { webGpu: true, coarsePointer: false }

/** Exercise the real adapter and session, substituting only the worker's channel. */
function openDrive() {
  const plan = chooseEngine({ engines: MESH_ENGINES, preference: 'auto', device, env })
  if (!plan.engine) throw new Error('Expected a live renderer')
  const sent: Record<string, unknown>[] = []
  const canvas = { style: {} } as HTMLCanvasElement
  const drawn = vi.fn()
  const fail = vi.fn()
  const dispose = vi.fn()
  let answer: (message: unknown) => void = () => {}
  vi.stubGlobal('window', { location: { href: 'https://example.invalid/maps/' } })
  vi.spyOn(channel, 'startEngineWorker').mockReturnValue({
    canvas,
    dispose,
    channel: {
      post: (message) => sent.push(message as Record<string, unknown>),
      listen: (handler) => {
        answer = handler
        return () => {}
      },
    },
  })
  const drive = rideEngine(plan, {} as HTMLElement, drawn, fail)
  return { drive, canvas, drawn, fail, dispose, sent, answer, plan }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('shared live playback', () => {
  it('offers the ride and drive the road view’s renderer names and worker addresses', () => {
    expect(RIDE_ENGINES).toBe(MESH_ENGINES)
    expect(RIDE_ENGINE_NEEDS).toBe(MESH_REQUIREMENTS)
    expect(RIDE_OWN_PICTURE).toBe(OWN_RENDERER)
    expect(OWN_RENDERER).toBe(roadRendererInfo('pgmaps').label)
    expect(MESH_OPTIONS).toEqual(RIDE_ENGINES.map((id) => ({ id, label: roadRendererInfo(id).label })))
    for (const { id, label } of MESH_OPTIONS) {
      const plan = chooseEngine({ engines: RIDE_ENGINES, preference: id, device, env })
      expect(plan).toMatchObject({ engine: id, label, url: roadRendererUrl(id, env) })
    }
  })

  it.each([LIVE_FRAMES, SCENE_MESHES])('refuses a drive when the ride’s worker lacks %s', (missing) => {
    const { drive, fail, drawn, answer, dispose } = openDrive()
    try {
      answer({ type: 'pgmaps-engine-hello', accepts: RIDE_ENGINE_NEEDS.filter((id) => id !== missing) })
      expect(fail).toHaveBeenCalledWith(expect.stringContaining(missing))
      expect(drawn).not.toHaveBeenCalled()
    } finally {
      drive.dispose()
    }
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('removes the outdoor scenery for the garage and restores it on a seek within the same stage', () => {
    const { drive, sent, answer } = openDrive()
    const stage = stages[stages.length - 1]
    const light = stageLight('morning', stage)
    const trees = drawnTrees(
      treeSet(1, stage.mid, (_, tree) => {
        tree.height = 4
      }),
      () => ({ species: 'spruce' }),
    )
    const land = new Group()
    const actors = new Group()
    const material = new MeshStandardMaterial({ vertexColors: true })
    const shape = new Shapes()
    shape.block(0xffffff, [0, 0, 0], [1, 1, 1])
    const road = shape.mesh('Road', land, material)
    const mower = shape.mesh('Mower', actors, material)
    const eye = new Vector3(1, 2, -stage.size + 4)
    const target = new Vector3(0, 1, -stage.size)
    try {
      answer({ type: 'pgmaps-engine-hello', accepts: RIDE_ENGINE_NEEDS })
      for (const outside of [true, false, false, true]) {
        land.visible = outside
        drive.render(stage, land, actors, eye, target, 48, light, trees)
      }
      const scenes = sent.filter((p) => p.type === 'pgmaps-scene').map((p) => p.scene as LiveScenePackage)
      const meshes = sent.filter((p) => p.type === 'pgmaps-meshes').map((p) => p.meshes as LiveMesh[])
      expect(scenes.map((s) => s.trees.data.length > 0)).toEqual([true, false, true])
      expect(meshes.map((set) => set.map((mesh) => !!mesh.moving))).toEqual([[false, true], [true], [false, true]])
    } finally {
      drive.dispose()
      mower.geometry.dispose()
      road.geometry.dispose()
      material.dispose()
    }
  })

  it('keeps the night lamp on the mower when the camera turns in the live scene', () => {
    const { drive, sent, answer } = openDrive()
    const stage = { ...stages[0], bearing: 90 }
    const scene = new Scene()
    const sun = weather(scene)
    const camera = new PerspectiveCamera()
    const station = stage.size / 2
    const target = new Vector3(2, 1, -station)
    const light = sun.apply('night', stage)
    try {
      answer({ type: 'pgmaps-engine-hello', accepts: [...RIDE_ENGINE_NEEDS, FRAME_LAMPS] })
      for (const side of [-6, 6]) {
        camera.position.set(side, 5, -station + 1)
        sun.update(camera, 2, 0, station, 0, null, 531, null)
        drive.render(stage, new Group(), new Group(), camera.position, target, 48, light, undefined, 0, sun.lamp)
      }
      const [lamps, other] = sent.filter((p) => p.type === 'pgmaps-frame').map((p) => p.lamps as Float32Array)
      expect(other).toEqual(lamps)
      expect(lamps).toHaveLength(LAMP_FIELDS)
      expect(lamps.slice(0, 3)).toEqual(Float32Array.of(1, -2, 0.96))
      expect(Math.hypot(...lamps.slice(3, 6))).toBeCloseTo(1, 6)
      expect(lamps[3]).toBeGreaterThan(0)
      expect(lamps[4]).toBeCloseTo(0)
      expect(lamps[5]).toBeLessThan(0)
    } finally {
      drive.dispose()
      disposeScene(scene)
    }
  })

  it('agrees on the site clock, sun and camera and moves parts without rebuilding the scene', () => {
    const { drive, canvas, drawn, fail, sent, answer, plan } = openDrive()
    // A northbound stretch, so the drive and hill share the same local axes.
    const stage = { ...stages[0], bearing: 0 }
    const z = -stage.size / 2
    const eye = new Vector3(0, 19, z)
    const target = new Vector3(-2, 17, z)
    const light = stageLight('snow', stage)
    const clock = { date: '2025-10-25', time: '16:45', timeZone: 'America/Los_Angeles' }
    const day = new Date('2025-10-25T18:00:00Z')
    const sky = { weather: 'snow', cloudCover: 1, visibilityKm: 1.2, ground: 'snow' } as const
    const road = engineEnvironment({ ...DEFAULT_ENGINE_ENVIRONMENT, ...clock, ...sky }, stage.mid, day, plan.engine)
    const ski = rideConditions({ ...sky, sun: { kind: 'clock', ...clock } }, stage.mid, day)
    const ride = rideEnvironment(ski, stage.mid, day, plan.engine)
    const land = new Group()
    const actors = new Group()
    const shape = new Shapes()
    shape.block(0xffffff, [0, 0, 0], [1, 1, 1])
    const material = new MeshStandardMaterial({ vertexColors: true })
    const fixed = shape.mesh('Static', land, material)
    const part = shape.mesh('Moving', actors, material)
    fixed.position.set(-4, 5, z + 6)
    part.position.set(2, 3, z - 4)
    const render = () => drive.render(stage, land, actors, eye, target, 48, light)
    try {
      render()
      expect(sent).toHaveLength(0)
      answer({ type: 'pgmaps-engine-hello', accepts: RIDE_ENGINE_NEEDS })
      expect(canvas.style.visibility).toBe('hidden')
      answer({ type: 'pgmaps-engine-ready' })
      expect(drawn).toHaveBeenCalledOnce()
      expect(canvas.style.visibility).toBe('visible')
      render()
      actors.visible = false
      render()
      expect(fail).not.toHaveBeenCalled()
      expect(sent.map((p) => p.type)).toEqual([
        'pgmaps-environment',
        'pgmaps-scene',
        'pgmaps-meshes',
        'pgmaps-frame',
        'pgmaps-frame',
      ])
      const { sunPosition, utc, dateTime, timeZone } = road
      const expected = { ...sky, sunPosition, utc, dateTime, timeZone }
      expect(ride).toMatchObject(expected)
      expect(sent[0]).toMatchObject(expected)
      const origin = { ...stage.mid, elevationMeters: 19 }
      const { position, bearingDegrees, pitchDegrees, verticalFovDegrees } = engineCamera(origin, origin, {
        bearingDegrees: -90,
        pitchDegrees: -45,
        verticalFovDegrees: 48,
      })
      const camera = { position, bearingDegrees, pitchDegrees, verticalFovDegrees }
      expect(sent[1].scene).toMatchObject({ camera })
      expect(sent[3].camera).toEqual(camera)
      const meshes = sent[2].meshes as LiveMesh[]
      expect(meshes).toHaveLength(2)
      expect(meshes[0].instances?.slice(12)).toEqual(Float32Array.of(-4, -6, 5, 1))
      expect(meshes[1].moving).toBe(true)
      expect((sent[3].transforms as Float32Array).slice(12)).toEqual(Float32Array.of(2, 4, 3, 1))
      expect(sent[4].transforms).toEqual(new Float32Array(16))
      // A new sky updates the same scene. The worker has not offered lamps.
      answer({ type: 'pgmaps-engine-frame', id: 2, ms: 15 })
      drive.render(stage, land, actors, eye, target, 48, stageLight('night', stage))
      expect(sent.slice(5).map((p) => p.type)).toEqual(['pgmaps-environment', 'pgmaps-frame'])
      expect(sent[5]).toMatchObject({ weather: 'clear', timeZone: clock.timeZone })
      expect(sent[5].utc).not.toBe(utc)
      expect(sent[6]).not.toHaveProperty('lamps')
    } finally {
      drive.dispose()
      fixed.geometry.dispose()
      part.geometry.dispose()
      material.dispose()
    }
  })
})
