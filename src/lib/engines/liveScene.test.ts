import { describe, expect, it } from 'vitest'
import { parseScenePackage } from './scenePackage'
import { unpackScene, packScene } from './scenePosting'
import {
  buildLiveScene,
  cameraFromEyeTarget,
  ENGINE_GRID_POSTS,
  frameMatrix,
  fromPackage,
  groundPosts,
  meshToPackage,
  needsNewWindow,
  toPackage,
  transformToPackage,
  windowCentre,
  windowSafeRadius,
  windowShapeProblem,
  type LocalFrame,
  type WindowShape,
} from './liveScene'

/** A frame like a game's: x east, y up, z south, its origin 300 m east and 278 m south of the corner. */
const GAME: LocalFrame = { axes: ['east', 'up', 'south'], origin: [300, 0, 278] }
const SHAPE: WindowShape = { near: { spacing: 2, half: 400 }, far: { spacing: 16, half: 2848 } }
const camera = {
  position: [0, 0, 700] as [number, number, number],
  bearingDegrees: 0,
  pitchDegrees: -10,
  verticalFovDegrees: 58,
}

describe('frames of reference', () => {
  it('orients a whole local frame without changing the sun or the height axis', () => {
    const point: [number, number, number] = [300, 712, 268]
    const east = { ...GAME, bearingDegrees: 90 }
    const [e, n, u] = toPackage(east, point)
    expect(e).toBeCloseTo(10, 9)
    expect(n).toBeCloseTo(0, 9)
    expect(u).toBe(712)
    for (const bearingDegrees of [0, -15, 83.7, 291, 360, 445]) {
      const frame = { ...GAME, bearingDegrees }
      const back = fromPackage(frame, toPackage(frame, point))
      back.forEach((v, i) => expect(v).toBeCloseTo(point[i], 9))
    }
    expect(() => frameMatrix({ ...GAME, bearingDegrees: NaN })).toThrow(/finite/)
  })

  it('turns a local point into the package frame and back', () => {
    const local: [number, number, number] = [310.5, 712.25, 250]
    const pkg = toPackage(GAME, local)
    expect(pkg).toEqual([10.5, 28, 712.25])
    expect(fromPackage(GAME, pkg)).toEqual(local)
    for (const frame of [GAME, { axes: ['north', 'west', 'down'], origin: [5, -7, 100] } as LocalFrame]) {
      const p: [number, number, number] = [123.4, -56.7, 89]
      const back = fromPackage(frame, toPackage(frame, p))
      back.forEach((v, i) => expect(v).toBeCloseTo(p[i], 9))
    }
    expect(() => frameMatrix({ axes: ['east', 'west', 'up'], origin: [0, 0, 0] })).toThrow()
  })

  it('moves a part’s transform into the package frame, and keeps a hidden part hidden', () => {
    // A part standing at local (320, 700, 260), unturned.
    const local = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 320, 700, 260, 1]
    const out = new Float32Array(32)
    transformToPackage(frameMatrix(GAME), local, out, 16)
    expect(Array.from(out.subarray(28, 31))).toEqual([20, 18, 700])
    // Its own up (local y) is the package's up (z).
    expect(Array.from(out.subarray(20, 23))).toEqual([0, 0, 1])
    out.fill(7)
    transformToPackage(frameMatrix(GAME), new Float32Array(16), out, 0)
    expect(Array.from(out.subarray(0, 16)).every((v) => v === 0)).toBe(true)
  })

  it('moves a standing mesh, an instanced one by its instances, and leaves a moving part alone', () => {
    const mesh = {
      id: 'post',
      positions: Float32Array.of(300, 700, 278, 301, 701, 279),
      normals: Float32Array.of(0, 1, 0, 0, 0, 1),
      colors: new Float32Array(6),
      indices: Uint32Array.of(0, 1, 0),
    }
    const placed = meshToPackage(GAME, mesh)
    expect(Array.from(placed.positions)).toEqual([0, 0, 700, 1, -1, 701])
    expect(Array.from(placed.normals)).toEqual([0, 0, 1, 0, -1, 0])
    const instanced = meshToPackage(GAME, {
      ...mesh,
      instances: Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 300, 0, 278, 1),
    })
    expect(instanced.positions).toBe(mesh.positions)
    expect(Array.from(instanced.instances!.subarray(12, 15))).toEqual([0, 0, 0])
    const moving = { ...mesh, moving: true as const }
    expect(meshToPackage(GAME, moving)).toBe(moving)
  })

  it('aims a camera from an eye at a target', () => {
    const view = cameraFromEyeTarget([0, 0, 100], [10, 10, 100 - Math.hypot(10, 10)], 58)
    expect(view.bearingDegrees).toBeCloseTo(45, 9)
    expect(view.pitchDegrees).toBeCloseTo(-45, 9)
    expect(cameraFromEyeTarget([0, 0, 0], [-1, 0, 0], 50).bearingDegrees).toBeCloseTo(270, 9)
    expect(cameraFromEyeTarget([0, 0, 0], [0, -5, 0], 50).bearingDegrees).toBeCloseTo(180, 9)
    expect(cameraFromEyeTarget([0, 0, 0], [0, 0, 5], 50)).toMatchObject({ bearingDegrees: 0, pitchDegrees: 90 })
  })
})

describe('a window of ground', () => {
  it('fits the engines and refuses a shape they cannot draw', () => {
    expect(windowShapeProblem(SHAPE)).toBeNull()
    expect(groundPosts(SHAPE)).toBe(2 * (200 + 153) + 1)
    expect(windowShapeProblem({ near: { spacing: 2, half: 401 } })).toMatch(/posts/)
    expect(windowShapeProblem({ near: { spacing: 2, half: 400 }, far: { spacing: 16, half: 2850 } })).toMatch(/far/)
    expect(windowShapeProblem({ near: { spacing: 1, half: 1100 } })).toMatch(String(ENGINE_GRID_POSTS))
    expect(() =>
      buildLiveScene({
        origin: { lng: 0, lat: 0 },
        shape: { near: { spacing: 2, half: 3 } },
        groundAt: () => 0,
        trees: [],
        treeSource: 'measured',
        camera,
      }),
    ).toThrow()
  })

  it('lays its posts on the origin’s lattice, the near grid sharing posts with the far one', () => {
    const scene = buildLiveScene({
      origin: { lng: -122.79, lat: 53.98 },
      shape: SHAPE,
      groundAt: (east, north) => 700 + east * 0.01 - north * 0.02,
      trees: [],
      treeSource: 'measured',
      camera,
      createdAt: new Date(0),
    })
    const { terrain, farTerrain } = scene
    expect([terrain.west, terrain.south, terrain.columns, terrain.rows]).toEqual([-400, -400, 401, 401])
    expect([farTerrain!.west, farTerrain!.columns]).toEqual([-2848, 357])
    // The post at the origin, and one at (100, -50).
    expect(terrain.heights[200 * 401 + 200]).toBe(700)
    expect(terrain.heights[(200 - 25) * 401 + 200 + 50]).toBe(700 + 1 + 1)
    // Where the near grid ends, the far grid has a post of its own at the same place and height.
    const nearEdge = terrain.heights[200 * 401 + 400]
    expect(farTerrain!.heights[178 * 357 + 178 + 25]).toBe(nearEdge)
    expect(scene.origin.elevationMeters).toBe(700)
    expect(scene.terrain.canopy).toBeUndefined()
    expect(() => parseScenePackage(scene)).not.toThrow()
  })

  it('writes the cover a page knows at each near post, and says nothing of it otherwise', () => {
    const input = {
      origin: { lng: -121, lat: 40 },
      shape: { near: { spacing: 2, half: 400 } },
      groundAt: () => 0,
      trees: [],
      treeSource: 'measured' as const,
      camera,
    }
    const plain = buildLiveScene(input)
    expect(plain.terrain.cover).toBeUndefined()
    expect(plain.notes.join(' ')).toContain('No crown closure, cover or stand')
    const scene = buildLiveScene({ ...input, coverAt: (east, north) => (east > 0 ? 3 : north > 0 ? 4 : null) })
    const at = (east: number, north: number) => scene.terrain.cover![(north / 2 + 200) * 401 + east / 2 + 200]
    expect([at(2, 0), at(0, 2), at(-2, -2)]).toEqual([3, 4, null])
    expect(scene.notes.join(' ')).toContain('No crown closure or stand')
    expect(() => parseScenePackage(scene)).not.toThrow()
  })

  it('names the ground where no plant may grow as cuts of the package', () => {
    const ring: Array<[number, number]> = [
      [0, 0],
      [10, 0],
      [10, 5],
      [0, 5],
    ]
    const input = {
      origin: { lng: -121, lat: 40 },
      shape: { near: { spacing: 2, half: 400 } },
      groundAt: () => 0,
      trees: [],
      treeSource: 'measured' as const,
      camera,
    }
    expect(buildLiveScene(input).roadScars).toEqual([])
    const scene = buildLiveScene({ ...input, bareGround: [ring] })
    expect(scene.roadScars).toEqual([{ kind: 'cut', ring }])
    expect(() => parseScenePackage(scene)).not.toThrow()
  })

  it('keeps only the trees inside it, standing on its ground unless their foot is given', () => {
    const scene = buildLiveScene({
      origin: { lng: 0, lat: 0 },
      shape: SHAPE,
      groundAt: () => 500,
      trees: [
        { east: 10, north: 20, height: 18, crownWidth: 4, species: 'spruce' },
        { east: -30, north: 5, foot: 512.345, height: 9, crownWidth: 2.5, species: 'aspen', form: 'young' },
        { east: 3000, north: 0, height: 18, crownWidth: 4, species: 'fir' },
        { east: 0, north: 0, height: 0, crownWidth: 4, species: 'fir' },
      ],
      treeSource: 'measured',
      camera,
    })
    expect(scene.trees.count).toBe(2)
    expect(scene.trees.species).toEqual(['spruce', 'aspen'])
    const fields = scene.trees.fields
    const second = scene.trees.data.slice(fields.length, fields.length * 2)
    expect(second.slice(0, 6)).toEqual([-30, 5, 512.35, 1, 9, 2.5])
    expect(second[fields.indexOf('form')]).toBe(1)
    expect(second[fields.indexOf('source')]).toBe(2)
    expect(scene.trees.data[2]).toBe(500)
    expect(Object.keys(scene.species)).toEqual(['spruce', 'aspen'])
    expect(scene.species.aspen.broadleaf).toBe(true)
  })

  it('carries snowRuns through packing unchanged', () => {
    const groomed = Float32Array.of(0, 0.5, 1, 1)
    const scene = buildLiveScene({
      origin: { lng: 0, lat: 0 },
      shape: { near: { spacing: 4, half: 400 } },
      groundAt: () => 0,
      trees: [],
      treeSource: 'generated',
      camera,
      snowRuns: { west: 0, south: 0, spacing: 1, columns: 2, rows: 2, groomed },
    })
    const packed = packScene(scene)
    const back = unpackScene(packed.scene) as typeof scene
    expect(back.snowRuns?.groomed).toBe(groomed)
    expect(back.terrain.heights).toHaveLength(201 * 201)
  })
})

describe('moving through a place bigger than one window', () => {
  it('opens a new window only when the subject leaves the middle, and every window holds it with ground to spare', () => {
    const shape: WindowShape = { near: { spacing: 2, half: 800 }, far: { spacing: 32, half: 12_800 } }
    const safe = windowSafeRadius(shape)
    // A 40 km drive along a winding valley, sampled every 5 m.
    const path: Array<[number, number]> = []
    for (let s = 0; s <= 40_000; s += 5) path.push([s * 0.8, 3000 * Math.sin(s / 6000) + s * 0.3])
    let centre = windowCentre(shape, path[0])
    const centres = [centre]
    for (const at of path) {
      if (needsNewWindow(centre, at, safe)) {
        centre = windowCentre(shape, at)
        centres.push(centre)
      }
      // Never nearer the near ground's edge than the safe radius, less the snap to the lattice.
      expect(Math.max(Math.abs(at[0] - centre[0]), Math.abs(at[1] - centre[1]))).toBeLessThan(
        shape.near.half - safe + 32,
      )
    }
    expect(centres.length).toBeGreaterThan(40)
    expect(centres.length).toBeLessThan(140)
    // Every centre is on the far lattice, so the windows' posts coincide.
    for (const [x, y] of centres) {
      expect(x % 32).toBe(0)
      expect(y % 32).toBe(0)
    }
    expect(needsNewWindow([0, 0], [safe - 1, 0], safe)).toBe(false)
  })
})
