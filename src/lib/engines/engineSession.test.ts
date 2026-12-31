import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EngineChannel } from './engineChannel'
import {
  BARED_CROWNS,
  CAMERA_ROLL,
  createEngineSession,
  AUTO_EXPOSURE,
  CANOPY_SNOW,
  FRAME_LAMPS,
  LAMP_FIELDS,
  SKY_STARS,
  GROUND_MARKS,
  LIGHT_COLOUR,
  LIVE_FRAMES,
  MESH_SHAPES,
  MESH_SURFACES,
  NIGHT_LIGHT,
  RENDER_OPTIONS,
  SCENE_MESHES,
  CROWN_PROFILES,
  CROWN_TIPS,
  TREE_DRAWINGS,
  SNOW_RUNS,
  type EngineSessionOptions,
  type LiveMesh,
} from './engineSession'
import { buildLiveScene } from './liveScene'
import { finishSteps } from './steps'

/** A channel the test plays the engine on: what the page posted, and a way to answer. */
function fakeEngine() {
  const posted: Array<{ data: Record<string, unknown>; transfer: Transferable[] }> = []
  let handler: ((data: unknown) => void) | null = null
  let released = false
  const channel: EngineChannel = {
    post: (data, transfer = []) => posted.push({ data: data as Record<string, unknown>, transfer }),
    listen: (h) => {
      handler = h
      return () => {
        handler = null
      }
    },
  }
  return {
    channel,
    release: () => {
      released = true
    },
    posted,
    types: () => posted.map((p) => p.data.type),
    say: (data: unknown) => handler?.(data),
    get released() {
      return released
    },
  }
}

const camera = {
  position: [0, 0, 10] as [number, number, number],
  bearingDegrees: 0,
  pitchDegrees: 0,
  verticalFovDegrees: 58,
}
const scene = (height = 700) =>
  buildLiveScene({
    origin: { lng: -122, lat: 54 },
    shape: { near: { spacing: 4, half: 200 } },
    groundAt: () => height,
    trees: [{ east: 1, north: 2, height: 10, crownWidth: 3, species: 'spruce' }],
    treeSource: 'measured',
    camera,
    createdAt: new Date(0),
    snowRuns: { west: 0, south: 0, spacing: 1, columns: 1, rows: 1, groomed: Float32Array.of(1) },
  })
const mesh: LiveMesh = {
  id: 'part',
  positions: new Float32Array(9),
  normals: new Float32Array(9),
  colors: new Float32Array(9),
  indices: Uint32Array.of(0, 1, 2),
  moving: true,
}
const environment = { type: 'pgmaps-environment' } as never
const NEEDS = [LIVE_FRAMES, SCENE_MESHES]

let clock = 0
beforeEach(() => {
  vi.useFakeTimers()
  clock = 0
})
afterEach(() => vi.useRealTimers())

const open = (options: Partial<EngineSessionOptions> = {}) => {
  const engine = fakeEngine()
  const session = createEngineSession(
    engine.channel,
    { label: 'Test engine', needs: NEEDS, helloWaitMs: 5000, now: () => clock, ...options },
    engine.release,
  )
  return { engine, session }
}

describe('a live session with an engine', () => {
  it('holds the options, light, scene and meshes until the hello, then sends them in that order', async () => {
    const { engine, session } = open()
    session.setRenderOptions({ resolutionScale: 1 })
    session.setEnvironment(environment)
    session.setScene(scene())
    session.setMeshes([mesh])
    expect(session.frame({ camera, near: 0.3 })).toBe(false)
    expect(engine.posted).toHaveLength(0)
    engine.say({ type: 'pgmaps-engine-hello', accepts: [...NEEDS, 'packed-arrays', RENDER_OPTIONS] })
    await expect(session.hello).resolves.toContain(LIVE_FRAMES)
    expect(engine.types()).toEqual(['pgmaps-render-options', 'pgmaps-environment', 'pgmaps-scene', 'pgmaps-meshes'])
    // Packed: the long arrays travel as buffers, and snowRuns is left out for an engine without snow-runs-v1.
    const sent = engine.posted[2]
    expect(sent.transfer.length).toBeGreaterThan(0)
    expect(sent.data.key).toBe(session.sceneKey)
    expect((sent.data.scene as Record<string, unknown>).snowRuns).toBeUndefined()
    expect(session.accepts(SNOW_RUNS)).toBe(false)
  })

  it('sends measured crown shapes only to an engine that takes them', () => {
    const shaped = scene()
    shaped.trees.profiles = new Float32Array(32).fill(1)
    for (const [accepts, sent] of [
      [[], undefined],
      [[CROWN_PROFILES], shaped.trees.profiles],
    ] as const) {
      const engine = fakeEngine()
      const session = createEngineSession(engine.channel, { label: 'Test engine' })
      engine.say({ type: 'pgmaps-engine-hello', accepts })
      session.setScene(shaped)
      const { trees } = engine.posted[0].data.scene as ReturnType<typeof scene>
      expect(trees.profiles).toEqual(sent)
      expect(trees.count).toBe(1)
    }
    expect(shaped.trees.profiles).toHaveLength(32)
  })

  it('sends crown tips and named drawings only to an engine that takes each', () => {
    const shaped = scene()
    Object.assign(shaped.trees, {
      profiles: new Float32Array(32).fill(1),
      crownTips: new Float32Array(8).fill(2),
      drawings: Uint8Array.of(1),
      drawingIds: ['nobleFir_80_21'],
    })
    const optional = ['profiles', 'crownTips', 'drawings', 'drawingIds']
    for (const [accepts, sent] of [
      [[CROWN_PROFILES], ['profiles']],
      [[CROWN_TIPS], []],
      [
        [CROWN_PROFILES, CROWN_TIPS],
        ['profiles', 'crownTips'],
      ],
      [[TREE_DRAWINGS], ['drawings', 'drawingIds']],
      [[CROWN_PROFILES, CROWN_TIPS, TREE_DRAWINGS], optional],
    ]) {
      const engine = fakeEngine()
      const session = createEngineSession(engine.channel, { label: 'Test engine' })
      engine.say({ type: 'pgmaps-engine-hello', accepts })
      session.setScene(shaped)
      const { trees } = engine.posted[0].data.scene as ReturnType<typeof scene>
      expect(optional.filter((field) => field in trees)).toEqual(sent)
    }
  })

  it('sends a new scene with the meshes given with it, and never the last scene’s', () => {
    const engine = fakeEngine()
    const session = createEngineSession(engine.channel, { label: 'Test engine' })
    engine.say({ type: 'pgmaps-engine-hello', accepts: [LIVE_FRAMES, SCENE_MESHES] })
    session.setScene(scene(), [mesh])
    const next = { ...mesh, id: 'moved' }
    session.setScene(scene(701), [next])
    const meshes = engine.posted.filter((p) => p.data.type === 'pgmaps-meshes').map((p) => p.data.meshes)
    expect(meshes).toEqual([[mesh], [next]])
    session.dispose()
  })

  it('packs a scene ahead a step at a time: the same message, handed over once', () => {
    const accepts = [LIVE_FRAMES, 'packed-arrays', 'packed-arrays-v2', SNOW_RUNS]
    const at = () => {
      const engine = fakeEngine()
      const session = createEngineSession(engine.channel, { label: 'Test engine' })
      const sent = () => engine.posted.filter((p) => p.data.type === 'pgmaps-scene')
      return { engine, session, sent }
    }
    const plain = at()
    plain.engine.say({ type: 'pgmaps-engine-hello', accepts })
    plain.session.setScene(scene())
    const { engine, session, sent } = at()
    const next = scene()
    // Before the hello there is nothing to pack for.
    expect([...session.prepareScene(next)]).toEqual([])
    engine.say({ type: 'pgmaps-engine-hello', accepts })
    expect([...session.prepareScene(next)].length).toBeGreaterThan(3)
    expect(sent()).toEqual([])
    session.setScene(next)
    expect(sent()).toEqual(plain.sent())
    // Its buffers have gone: an engine that loads again is sent the scene packed afresh.
    const first = sent()[0].transfer
    engine.say({ type: 'pgmaps-engine-hello', accepts })
    expect(sent()).toHaveLength(2)
    expect(sent()[1].data).toEqual(sent()[0].data)
    expect(sent()[1].transfer.some((buffer) => first.includes(buffer))).toBe(false)
    // Another scene than the one packed is packed as it is set.
    finishSteps(session.prepareScene(next))
    session.setScene(scene(701))
    expect(sent()[2].data.key).not.toBe(sent()[0].data.key)
    session.dispose()
    plain.session.dispose()
  })

  it('sends meshes again after a new scene, and counts frames from 1 again', () => {
    const { engine, session } = open()
    engine.say({ type: 'pgmaps-engine-hello', accepts: [...NEEDS, SNOW_RUNS] })
    session.setScene(scene())
    session.setMeshes([mesh])
    expect(session.frame({ camera, near: 0.3 })).toBe(true)
    session.setScene(scene())
    expect(engine.types().slice(-2)).toEqual(['pgmaps-scene', 'pgmaps-meshes'])
    expect((engine.posted[engine.posted.length - 2].data.scene as Record<string, unknown>).snowRuns).toBeDefined()
    session.frame({ camera, near: 0.3 })
    expect(engine.posted[engine.posted.length - 1].data).toMatchObject({ type: 'pgmaps-frame', id: 1 })
  })

  it('keeps at most two frames unanswered, an answer answering every frame before it', () => {
    const { engine, session } = open()
    engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    session.setScene(scene())
    const transforms = new Float32Array(16)
    expect(session.frame({ camera, near: 0.3, transforms, points: new Float32Array(5) })).toBe(true)
    const first = engine.posted[engine.posted.length - 1]
    expect(first.data.transforms).toBe(transforms)
    expect(first.transfer).toEqual([transforms.buffer])
    // Points go only to an engine that takes frame-points-v1.
    expect(first.data.points).toBeUndefined()
    expect(session.frame({ camera, near: 0.3 })).toBe(true)
    expect(session.frame({ camera, near: 0.3 })).toBe(false)
    engine.say({ type: 'pgmaps-engine-frame', id: 2, ms: 12 })
    expect(session.frame({ camera, near: 0.3 })).toBe(true)
    expect(session.frame({ camera, near: 0.3 })).toBe(true)
    expect(session.frame({ camera, near: 0.3 })).toBe(false)
    engine.say({ type: 'pgmaps-engine-frame', id: 3, ms: 20 })
    expect(session.frameMs).toBe(16)
    // An answer that never comes is given up on after a second.
    clock = 1500
    expect(session.frame({ camera, near: 0.3 })).toBe(true)
    expect(engine.posted.filter((p) => p.data.type === 'pgmaps-frame').map((p) => p.data.id)).toEqual([1, 2, 3, 4, 5])
  })

  it('counts a slow frame once even after freeing its slot, without dropping newer frames', () => {
    const { engine, session } = open({ answerWaitMs: 3000 })
    engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    session.setScene(scene())
    engine.say({ type: 'pgmaps-engine-ready' })
    const frame = () => session.frame({ camera, near: 0.3 })
    expect(frame()).toBe(true)
    expect(frame()).toBe(true)
    for (let i = 1; i <= 6; i++) {
      for (let j = 0; j < 12; j++) {
        clock += 100
        frame()
      }
      frame()
      engine.say({ type: 'pgmaps-engine-frame', id: 2 * i, ms: 1200 })
      engine.say({ type: 'pgmaps-engine-frame', id: 2 * i, ms: 0 })
      engine.say({ type: 'pgmaps-engine-frame', id: 2 * i + 0.5, ms: 0 })
      expect(frame()).toBe(false)
      expect(session.frameMs).toBe(1200)
      expect(session.failed).toBeNull()
    }
    for (let j = 0; j < 33; j++) {
      clock += 100
      engine.say({ type: 'pgmaps-engine-frame', id: 12, ms: 0 })
      frame()
    }
    expect(session.failed).toBe('Test engine stopped answering.')
  })

  it('fails once, in plain words, on a hello without what the page needs', async () => {
    const { engine, session } = open()
    const reasons: string[] = []
    session.onFailure((reason) => reasons.push(reason))
    engine.say({ type: 'pgmaps-engine-hello', accepts: [LIVE_FRAMES] })
    await expect(session.hello).rejects.toThrow('lacks scene-meshes-v1')
    engine.say({ type: 'pgmaps-engine-error', message: 'later' })
    expect(reasons).toEqual(['This build of Test engine cannot draw a live scene (it lacks scene-meshes-v1).'])
    session.setScene(scene())
    expect(engine.posted).toHaveLength(0)
  })

  it('fails when the engine is silent, or reports an error the page counts as the end', async () => {
    const silent = open()
    vi.advanceTimersByTime(5001)
    await expect(silent.session.hello).rejects.toThrow('did not start within 5 s')
    const broken = open()
    broken.engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    broken.engine.say({ type: 'pgmaps-engine-error', message: 'device lost', fatal: false })
    expect(broken.session.failed).toBeNull()
    broken.engine.say({ type: 'pgmaps-engine-error', message: 'device lost' })
    expect(broken.session.failed).toBe('Test engine stopped: device lost.')
    // Told after the fact, a late listener still hears it.
    const late: string[] = []
    broken.session.onFailure((reason) => late.push(reason))
    expect(late).toHaveLength(1)
  })

  it('says when the engine first draws, and fails when it never does within the wait given', () => {
    const { engine, session } = open()
    const ready: unknown[] = []
    session.onReady((message) => ready.push(message.generation))
    engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    engine.say({ type: 'pgmaps-engine-ready' })
    expect(session.drawn).toBe(false)
    session.setScene(scene())
    engine.say({ type: 'pgmaps-engine-ready', generation: 3 })
    expect(session.drawn).toBe(true)
    expect(ready).toEqual([undefined, 3])
    const waiting = open({ drawWaitMs: 3000 })
    waiting.engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    waiting.session.setScene(scene())
    vi.advanceTimersByTime(3001)
    expect(waiting.session.failed).toBe('Test engine did not draw the scene within 3 s.')
  })

  it('lets the engine go when disposed, and posts nothing after', () => {
    const { engine, session } = open()
    engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    session.dispose()
    expect(engine.released).toBe(true)
    session.setScene(scene())
    session.post({ type: 'pgmaps-tree-tiles' })
    expect(session.frame({ camera, near: 0.3 })).toBe(false)
    expect(engine.posted).toHaveLength(0)
  })
})

describe('a still view, as the road view drives one', () => {
  const road = () => open({ needs: [], keepWaiting: true, endsOn: (error) => error.fatal === true })

  it('sends the camera after each scene and on its own, and never a frame', () => {
    const { engine, session } = road()
    session.setCamera({ ...camera, viewingGap: null })
    engine.say({ type: 'pgmaps-engine-hello', accepts: ['packed-arrays'] })
    session.setScene(scene())
    expect(engine.types()).toEqual(['pgmaps-scene', 'pgmaps-camera'])
    expect(engine.posted[1].data).toMatchObject({ type: 'pgmaps-camera', viewingGap: null, verticalFovDegrees: 58 })
    session.setCamera({ ...camera, bearingDegrees: 90 })
    expect(engine.posted[engine.posted.length - 1].data).toMatchObject({ type: 'pgmaps-camera', bearingDegrees: 90 })
    expect(session.frame({ camera, near: 0.3 })).toBe(false)
  })

  it('sends a held package by its key alone, the whole package when the engine asks, and again after a new hello', () => {
    const { engine, session } = road()
    engine.say({ type: 'pgmaps-engine-hello', accepts: ['packed-arrays', 'scene-keys'] })
    session.setScene(scene())
    session.setScene(scene())
    expect(engine.posted[1].data).toEqual({ type: 'pgmaps-scene', key: session.sceneKey })
    engine.say({ type: 'pgmaps-engine-scene-needed', key: 'another' })
    expect(engine.posted).toHaveLength(2)
    engine.say({ type: 'pgmaps-engine-scene-needed', key: session.sceneKey })
    expect(engine.posted[2].data.scene).toBeDefined()
    // A changed package goes whole; an engine that says hello again holds nothing.
    session.setScene(scene(701))
    expect(engine.posted[3].data.scene).toBeDefined()
    engine.say({ type: 'pgmaps-engine-hello', accepts: ['packed-arrays', 'scene-keys'] })
    expect(engine.posted[4].data.scene).toBeDefined()
  })

  it('keeps waiting for a slow hello when asked, and keeps going after an error not marked fatal', async () => {
    const { engine, session } = road()
    const silent: string[] = []
    session.onSilent((reason) => silent.push(reason))
    vi.advanceTimersByTime(5001)
    expect(silent).toEqual(['Test engine did not start within 5 s.'])
    expect(session.failed).toBeNull()
    engine.say({ type: 'pgmaps-engine-hello', accepts: [] })
    await expect(session.hello).resolves.toEqual([])
    const errors: unknown[] = []
    session.on('pgmaps-engine-error', (message) => errors.push(message.message))
    engine.say({ type: 'pgmaps-engine-error', message: 'a tile failed' })
    expect(session.failed).toBeNull()
    engine.say({ type: 'pgmaps-engine-error', message: 'gone', fatal: true })
    expect(session.failed).toBe('Test engine stopped: gone.')
    expect(errors).toEqual(['a tile failed', 'gone'])
  })

  it('passes messages it does not model both ways, and waits for a ready of one generation', async () => {
    const { engine, session } = road()
    const applied: unknown[] = []
    session.on('pgmaps-tree-tiles-applied', (message) => applied.push(message.generation))
    engine.say({ type: 'pgmaps-engine-hello', accepts: [] })
    const buffer = new ArrayBuffer(8)
    session.post({ type: 'pgmaps-tree-tiles', generation: 2 }, [buffer])
    expect(engine.posted[engine.posted.length - 1]).toEqual({
      data: { type: 'pgmaps-tree-tiles', generation: 2 },
      transfer: [buffer],
    })
    engine.say({ type: 'pgmaps-tree-tiles-applied', generation: 2 })
    expect(applied).toEqual([2])
    session.setScene(scene())
    const next = session.nextReady(4)
    engine.say({ type: 'pgmaps-engine-ready', generation: 3 })
    engine.say({ type: 'pgmaps-engine-ready', generation: 4 })
    await expect(next).resolves.toMatchObject({ generation: 4 })
    engine.say({ type: 'pgmaps-engine-stats', drawn: 12 })
    expect(session.stats).toMatchObject({ drawn: 12 })
  })
})

describe('a page that sends again for itself', () => {
  const own = () =>
    open({
      needs: [],
      keepWaiting: true,
      endsOn: (error) => error.fatal === true,
      resendOnHello: false,
      keepCamera: false,
    })

  it('sends what was set before the first hello, and nothing on its own after a later one', () => {
    const { engine, session } = own()
    session.setRenderOptions({ resolutionScale: 1 })
    session.setEnvironment(environment)
    session.setScene(scene())
    session.setCamera(camera)
    engine.say({ type: 'pgmaps-engine-hello', accepts: ['packed-arrays', RENDER_OPTIONS] })
    expect(engine.types()).toEqual(['pgmaps-render-options', 'pgmaps-environment', 'pgmaps-scene', 'pgmaps-camera'])
    engine.say({ type: 'pgmaps-engine-hello', accepts: ['packed-arrays', RENDER_OPTIONS] })
    expect(engine.posted).toHaveLength(4)
    // What the page sends again goes in its own order, and the scene goes whole: the reloaded engine holds nothing.
    session.setRenderOptions({ resolutionScale: 0.5 })
    session.setScene(scene())
    expect(engine.types().slice(4)).toEqual(['pgmaps-render-options', 'pgmaps-scene'])
    expect(engine.posted[5].data.scene).toBeDefined()
  })

  it('sends a camera once, after its scene, and never again after the next', () => {
    const { engine, session } = own()
    engine.say({ type: 'pgmaps-engine-hello', accepts: [] })
    session.setCamera(camera)
    expect(engine.posted).toHaveLength(0)
    session.setScene(scene())
    expect(engine.types()).toEqual(['pgmaps-scene', 'pgmaps-camera'])
    // A new scene goes without the last camera, which was in the last scene's frame; the page sends the next itself.
    session.setScene(scene(701))
    expect(engine.types()).toEqual(['pgmaps-scene', 'pgmaps-camera', 'pgmaps-scene'])
    session.setCamera({ ...camera, bearingDegrees: 90 })
    expect(engine.posted[3].data).toMatchObject({ type: 'pgmaps-camera', bearingDegrees: 90 })
  })

  it('says how each scene went: plain, packed, by its key, and packed once asked for whole', () => {
    const plain = own()
    plain.engine.say({ type: 'pgmaps-engine-hello', accepts: [] })
    expect(plain.session.sceneSentAs).toBeNull()
    plain.session.setScene(scene())
    expect(plain.session.sceneSentAs).toBe('plain')
    const { engine, session } = own()
    session.setScene(scene())
    expect(session.sceneSentAs).toBeNull()
    engine.say({ type: 'pgmaps-engine-hello', accepts: ['packed-arrays', 'scene-keys'] })
    expect(session.sceneSentAs).toBe('packed')
    session.setScene(scene())
    expect(session.sceneSentAs).toBe('key')
    engine.say({ type: 'pgmaps-engine-scene-needed', key: session.sceneKey })
    expect(session.sceneSentAs).toBe('packed')
  })
})

describe('an engine that stops answering', () => {
  it('ends a live session once it has drawn and then answers nothing for the wait given', () => {
    const { engine, session } = open({ answerWaitMs: 3000 })
    engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    session.setScene(scene())
    engine.say({ type: 'pgmaps-engine-ready' })
    expect(session.frame({ camera, near: 0.3 })).toBe(true)
    engine.say({ type: 'pgmaps-engine-frame', id: 1 })
    clock = 2000
    expect(session.frame({ camera, near: 0.3 })).toBe(true)
    clock = 2900
    expect(session.frame({ camera, near: 0.3 })).toBe(true)
    expect(session.failed).toBeNull()
    for (clock = 3000; clock < 6000; clock += 100) session.frame({ camera, near: 0.3 })
    expect(session.frame({ camera, near: 0.3 })).toBe(false)
    expect(session.failed).toBe('Test engine stopped answering.')
    // Without the option, an engine that falls silent is only paced.
    const patient = open()
    patient.engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    patient.session.setScene(scene())
    patient.engine.say({ type: 'pgmaps-engine-ready' })
    patient.session.frame({ camera, near: 0.3 })
    clock = 60_000
    expect(patient.session.frame({ camera, near: 0.3 })).toBe(true)
  })

  /** Frames asked for every 100 ms up to `until`. */
  const ask = (session: ReturnType<typeof open>['session'], until: number) => {
    for (; clock < until; clock += 100) session.frame({ camera, near: 0.3 })
  }

  it('does not count the time a slow first picture took, though frames went meanwhile', () => {
    const { engine, session } = open({ answerWaitMs: 3000, drawWaitMs: 60_000 })
    engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    session.setScene(scene())
    ask(session, 9000)
    engine.say({ type: 'pgmaps-engine-ready' })
    expect(session.frame({ camera, near: 0.3 })).toBe(true)
    expect(session.failed).toBeNull()
    // An engine that dies right after its first picture is still noticed.
    ask(session, 13_000)
    expect(session.failed).toBe('Test engine stopped answering.')
  })

  it('does not count the time the page was hidden or stalled', () => {
    const { engine, session } = open({ answerWaitMs: 3000 })
    engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    session.setScene(scene())
    engine.say({ type: 'pgmaps-engine-ready' })
    session.frame({ camera, near: 0.3 })
    engine.say({ type: 'pgmaps-engine-frame', id: 1 })
    clock = 600_000
    expect(session.frame({ camera, near: 0.3 })).toBe(true)
    expect(session.failed).toBeNull()
  })

  it('gives an engine building a later scene as long as it had for the first', () => {
    const { engine, session } = open({ answerWaitMs: 3000, drawWaitMs: 20_000 })
    engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    session.setScene(scene())
    engine.say({ type: 'pgmaps-engine-ready' })
    session.setScene(scene())
    ask(session, 10_000)
    expect(session.failed).toBeNull()
    engine.say({ type: 'pgmaps-engine-ready' })
    ask(session, 14_000)
    expect(session.failed).toBe('Test engine stopped answering.')
  })
})

describe('marks, shapes and light for a live scene', () => {
  const mark = (east: number) => Float32Array.of(east, 0, east + 1, 0, 0.2, 0.5)
  const frames = (engine: ReturnType<typeof fakeEngine>) =>
    engine.posted.filter((p) => p.data.type === 'pgmaps-frame').map((p) => p.data)

  it('holds marks given before the hello and while the engine is behind, and sends them in order with the next frame', () => {
    const { engine, session } = open()
    session.setScene(scene())
    expect(session.frame({ camera, near: 0.3, marks: mark(1) })).toBe(false)
    engine.say({ type: 'pgmaps-engine-hello', accepts: [...NEEDS, GROUND_MARKS] })
    expect(session.frame({ camera, near: 0.3, marks: mark(2) })).toBe(true)
    expect(Array.from(frames(engine)[0].marks as Float32Array)).toEqual([...mark(1), ...mark(2)])
    session.frame({ camera, near: 0.3 })
    // Two unanswered: these wait.
    expect(session.frame({ camera, near: 0.3, marks: mark(3) })).toBe(false)
    expect(session.frame({ camera, near: 0.3, marks: mark(4) })).toBe(false)
    engine.say({ type: 'pgmaps-engine-frame', id: 2, ms: 10 })
    expect(session.frame({ camera, near: 0.3, marks: mark(5) })).toBe(true)
    const third = frames(engine)[2]
    expect(Array.from(third.marks as Float32Array)).toEqual([...mark(3), ...mark(4), ...mark(5)])
    expect(frames(engine)[1].marks).toBeUndefined()
  })

  it('sends a tilt and bared trees only to an engine that takes them, and holds the newest trees until a frame goes', () => {
    const bared = (east: number) => Float32Array.of(east, 0, 2, 710, 0.5)
    const tilted = { ...camera, rollDegrees: 6 }
    const plain = open()
    plain.engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    plain.session.setScene(scene())
    plain.session.frame({ camera: tilted, near: 0.1, bared: bared(1) })
    expect(frames(plain.engine)[0]).toMatchObject({ camera })
    expect(frames(plain.engine)[0].camera).not.toHaveProperty('rollDegrees')
    expect(frames(plain.engine)[0]).not.toHaveProperty('bared')

    const { engine, session } = open()
    session.setScene(scene())
    expect(session.frame({ camera: tilted, near: 0.1, bared: bared(1) })).toBe(false)
    engine.say({ type: 'pgmaps-engine-hello', accepts: [...NEEDS, CAMERA_ROLL, BARED_CROWNS] })
    const kept = bared(2)
    session.frame({ camera: tilted, near: 0.1, bared: kept })
    expect(frames(engine)[0].camera).toEqual(tilted)
    expect(Array.from(frames(engine)[0].bared as Float32Array)).toEqual([...bared(2)])
    expect(kept).toHaveLength(5)
    session.frame({ camera, near: 0.1 })
    expect(frames(engine)[1]).not.toHaveProperty('bared')
    // Two unanswered: these wait, and a new scene drops them.
    expect(session.frame({ camera, near: 0.1, bared: bared(3) })).toBe(false)
    engine.say({ type: 'pgmaps-engine-frame', id: 2 })
    session.frame({ camera, near: 0.1 })
    expect(Array.from(frames(engine)[2].bared as Float32Array)).toEqual([...bared(3)])
    session.frame({ camera, near: 0.1 })
    session.frame({ camera, near: 0.1, bared: bared(4) })
    session.setScene(scene())
    session.frame({ camera, near: 0.1 })
    expect(frames(engine).at(-1)).not.toHaveProperty('bared')
  })

  it('clears held marks when asked, says so to the engine, and drops them with a new scene', () => {
    const { engine, session } = open()
    engine.say({ type: 'pgmaps-engine-hello', accepts: [...NEEDS, GROUND_MARKS] })
    session.setScene(scene())
    session.frame({ camera, near: 0.3 })
    session.frame({ camera, near: 0.3 })
    session.frame({ camera, near: 0.3, marks: mark(1) })
    session.frame({ camera, near: 0.3, clearMarks: true, marks: mark(2) })
    engine.say({ type: 'pgmaps-engine-frame', id: 2 })
    session.frame({ camera, near: 0.3 })
    const sent = frames(engine)[2]
    expect(sent.clearMarks).toBe(true)
    expect(Array.from(sent.marks as Float32Array)).toEqual(Array.from(mark(2)))
    session.frame({ camera, near: 0.3, marks: mark(3) })
    session.setScene(scene())
    session.frame({ camera, near: 0.3 })
    const all = frames(engine)
    expect(all[all.length - 1].marks).toBeUndefined()
  })

  it('sends what a mesh is made of only to an engine that takes it', () => {
    const made: LiveMesh[] = [
      { ...mesh, id: 'wall', patterns: { places: new Float32Array(9), table: new Float32Array([1, 0.4, 0.2, 1]) } },
      { ...mesh, id: 'road', picture: { width: 1, height: 1, metres: 4, data: new Uint8Array(4) } },
    ]
    for (const takes of [false, true]) {
      const { engine, session } = open()
      engine.say({ type: 'pgmaps-engine-hello', accepts: takes ? [...NEEDS, MESH_SURFACES] : NEEDS })
      session.setScene(scene())
      session.setMeshes(made)
      const sent = engine.posted.find((p) => p.data.type === 'pgmaps-meshes')!.data.meshes as LiveMesh[]
      expect(sent.map(({ patterns, picture }) => [!!patterns, !!picture])).toEqual(
        takes
          ? [
              [true, false],
              [false, true],
            ]
          : [
              [false, false],
              [false, false],
            ],
      )
    }
    expect(made[0].patterns).toBeDefined()
  })

  it('sends marks and shapes only to an engine that takes them, and holds only the newest shape of each mesh', () => {
    const plain = open()
    plain.engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    plain.session.setScene(scene())
    const reshaped: LiveMesh = { ...mesh, id: 'cloth', reshaped: true }
    plain.session.setMeshes([mesh, reshaped])
    const shape = { id: 'cloth', positions: new Float32Array(9).fill(1) }
    plain.session.frame({ camera, near: 0.3, marks: mark(1), clearMarks: true, shapes: [shape] })
    const sentPlain = frames(plain.engine)[0]
    expect(sentPlain.marks).toBeUndefined()
    expect(sentPlain.clearMarks).toBeUndefined()
    expect(sentPlain.shapes).toBeUndefined()
    const meshes = plain.engine.posted.find((p) => p.data.type === 'pgmaps-meshes')!.data.meshes as LiveMesh[]
    expect(meshes[1].reshaped).toBeUndefined()
    expect(reshaped.reshaped).toBe(true)

    const shaped = open()
    shaped.engine.say({ type: 'pgmaps-engine-hello', accepts: [...NEEDS, MESH_SHAPES] })
    shaped.session.setScene(scene())
    shaped.session.setMeshes([reshaped])
    expect(
      (shaped.engine.posted.find((p) => p.data.type === 'pgmaps-meshes')!.data.meshes as LiveMesh[])[0].reshaped,
    ).toBe(true)
    shaped.session.frame({ camera, near: 0.3 })
    shaped.session.frame({ camera, near: 0.3 })
    shaped.session.frame({ camera, near: 0.3, shapes: [{ id: 'cloth', positions: new Float32Array(9).fill(2) }] })
    shaped.session.frame({ camera, near: 0.3, shapes: [{ id: 'cloth', positions: new Float32Array(9).fill(3) }] })
    shaped.engine.say({ type: 'pgmaps-engine-frame', id: 2 })
    shaped.session.frame({ camera, near: 0.3 })
    const sent = frames(shaped.engine)[2].shapes as Array<{ id: string; positions: Float32Array }>
    expect(sent).toHaveLength(1)
    expect(sent[0].positions[0]).toBe(3)
  })

  it('sends snow on the trees and the light’s colours only to an engine that lists them', () => {
    const light = {
      type: 'pgmaps-environment',
      weather: 'clear',
      canopySnow: 0.8,
      sunColour: [1, 0.8, 0.6],
      skyColour: [0.8, 0.8, 1],
      exposure: 'auto',
    } as never
    const old = open()
    old.session.setEnvironment(light)
    old.engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    const sentOld = old.engine.posted.find((p) => p.data.type === 'pgmaps-environment')!.data
    expect(sentOld).toEqual({ type: 'pgmaps-environment', weather: 'clear' })
    const both = open()
    both.engine.say({ type: 'pgmaps-engine-hello', accepts: [...NEEDS, CANOPY_SNOW, LIGHT_COLOUR, AUTO_EXPOSURE] })
    both.session.setEnvironment(light)
    expect(both.engine.posted[both.engine.posted.length - 1].data).toEqual(light)
  })
})

describe('lamps and stars for a live scene', () => {
  const frames = (engine: ReturnType<typeof fakeEngine>) =>
    engine.posted.filter((p) => p.data.type === 'pgmaps-frame').map((p) => p.data)

  it('go only to an engine that lists them', () => {
    const light = { type: 'pgmaps-environment', weather: 'clear', stars: new Float32Array(5) } as never
    const lamps = () => new Float32Array(LAMP_FIELDS).fill(1)
    const old = open()
    old.engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    old.session.setEnvironment(light)
    old.session.setScene(scene())
    old.session.frame({ camera, near: 0.3, lamps: lamps() })
    expect('stars' in old.engine.posted.find((p) => p.data.type === 'pgmaps-environment')!.data).toBe(false)
    expect('lamps' in frames(old.engine)[0]).toBe(false)
    const lit = open()
    lit.engine.say({ type: 'pgmaps-engine-hello', accepts: [...NEEDS, FRAME_LAMPS, SKY_STARS] })
    lit.session.setEnvironment(light)
    lit.session.setScene(scene())
    lit.session.frame({ camera, near: 0.3, lamps: lamps() })
    lit.session.frame({ camera, near: 0.3 })
    expect(lit.engine.posted.find((p) => p.data.type === 'pgmaps-environment')!.data).toEqual(light)
    expect(frames(lit.engine)[0].lamps).toEqual(lamps())
    expect('lamps' in frames(lit.engine)[1]).toBe(false)
  })
})

describe('the moon for a live scene', () => {
  it('goes only to an engine that lists night-light-v1', () => {
    const moon = { elevationDegrees: 44, azimuthDegrees: 180, strength: 0.85 }
    const light = { type: 'pgmaps-environment', weather: 'clear', nightLight: moon } as never
    const old = open()
    old.session.setEnvironment(light)
    old.engine.say({ type: 'pgmaps-engine-hello', accepts: NEEDS })
    expect(old.engine.posted.find((p) => p.data.type === 'pgmaps-environment')!.data).toEqual({
      type: 'pgmaps-environment',
      weather: 'clear',
    })
    const lit = open()
    lit.engine.say({ type: 'pgmaps-engine-hello', accepts: [...NEEDS, NIGHT_LIGHT] })
    lit.session.setEnvironment(light)
    expect(lit.engine.posted[lit.engine.posted.length - 1].data).toEqual(light)
  })
})
