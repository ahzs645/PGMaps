import { describe, expect, it } from 'vitest'
import { buildLiveScene, fromPackage, groundPosts, toPackage } from '@/lib/engines/liveScene'
import { parseScenePackage } from '@/lib/engines/scenePackage'
import { loadHart } from '../../../vendor/hart-ski-hill/src/hill/hart.fixture'
import { groomingOf } from '../../../vendor/hart-ski-hill/src/hill/grooming'
import { loadPackage } from '../../../vendor/hart-ski-hill/src/hill/package.fixture'
import { buildRunField, groomedLines, RunFields } from '../../../vendor/hart-ski-hill/src/game/world/runField'
import { clearTrees } from '../../../vendor/hart-ski-hill/src/game/world/forest'
import {
  hillCentre,
  rideFrame,
  rideSceneInput,
  rideWindowShape,
  RIDE_WINDOW_HALF_M,
  snowRunsOf,
  treeSpecies,
  RIDE_FORESTS,
} from './rideScene'

const hill = loadHart()
const field = buildRunField(
  hill.runs.map((run) => ({ line: run.local, ...groomingOf(run) })),
  hill.terrain.localWidth,
  hill.terrain.localHeight,
)
const trees = clearTrees(hill)
const input = rideSceneInput({ hill, field, trees, forest: 'SBS', verticalFovDegrees: 58 })
const scene = buildLiveScene({ ...input, createdAt: new Date(0) })

describe('a ski hill as a live scene', () => {
  it('centres on one of the hill’s own posts and converts its frame both ways', () => {
    const centre = hillCentre(hill)
    expect(centre).toEqual({ x: 300, z: 278 })
    const frame = rideFrame(centre)
    expect(toPackage(frame, [310, 712, 250])).toEqual([10, 28, 712])
    expect(fromPackage(frame, toPackage(frame, [123.5, 701.25, 400.75]))).toEqual([123.5, 701.25, 400.75])
    const { lon, lat } = hill.projection.toLngLat(300, 278)
    expect(scene.origin.lng).toBeCloseTo(lon, 9)
    expect(scene.origin.lat).toBeCloseTo(lat, 9)
  })

  it('lays the hill’s own 2 m posts near and the land round it at 16 m beyond, inside what the engine takes', () => {
    const shape = rideWindowShape(hill, hillCentre(hill))
    expect(shape.near).toEqual({ spacing: 2, half: 368 })
    expect(shape.far).toEqual({ spacing: 16, half: 2848 })
    expect(groundPosts(shape)).toBeLessThanOrEqual(2049)
    // A near post lands on a post of the hill's own grid, at the hill's own height.
    const { terrain } = scene
    const column = (100 - terrain.west) / terrain.spacing
    const row = (-50 - terrain.south) / terrain.spacing
    expect(terrain.heights[row * terrain.columns + column]).toBeCloseTo(
      hill.terrain.heights[(328 / 2) * 300 + 400 / 2],
      2,
    )
    // And far out, the land round the hill.
    const far = scene.farTerrain!
    const edge = far.heights[178 * far.columns + 0]
    expect(edge).toBeCloseTo(hill.land.elevationAt(300 - 2848, 278), 2)
    expect(() => parseScenePackage(scene)).not.toThrow()
    expect(scene.terrain.canopy).toBeUndefined()
  })

  it('stands every tree clear of the runs, at the height and crown the survey found', () => {
    expect(scene.trees.count).toBe(trees.length)
    const fields = scene.trees.fields
    const tallest = trees.reduce((a, b) => (b.heightM > a.heightM ? b : a))
    const at = trees.indexOf(tallest) * fields.length
    expect(scene.trees.data[at + fields.indexOf('height')]).toBeCloseTo(tallest.heightM, 2)
    expect(scene.trees.data[at + fields.indexOf('crownWidth')]).toBeCloseTo(tallest.crownM * 2, 2)
    expect(scene.trees.data[at]).toBeCloseTo(tallest.x - 300, 2)
    expect(scene.trees.data[at + 1]).toBeCloseTo(278 - tallest.z, 2)
    expect(scene.trees.species.every((id) => id in scene.species)).toBe(true)
    expect(scene.trees.species).not.toContain('aspen')
  })

  it('draws species by size, the same tree always the same', () => {
    expect(treeSpecies('SBS', 3, 0.1)).toEqual({ species: 'fir', young: true })
    expect(treeSpecies('SBS', 3, 0.9)).toEqual({ species: 'spruce', young: true })
    expect(treeSpecies('SBS', 30, 0.97)).toEqual({ species: 'birch', young: false })
    for (const size of RIDE_FORESTS.SBS)
      expect(size.species.reduce((sum, [, share]) => sum + share, 0)).toBeCloseTo(1, 9)
    const again = buildLiveScene({ ...input, createdAt: new Date(0) })
    expect(again.trees.data).toEqual(scene.trees.data)
  })

  it('marks the groomed snow on a run and none off it, with the way across', () => {
    const snow = scene.snowRuns!
    expect(snow.spacing).toBe(1)
    const at = (x: number, z: number) => {
      const [east, north] = toPackage(input.frame, [x, 0, z])
      const i = Math.round((east - snow.west) / snow.spacing)
      const j = Math.round((north - snow.south) / snow.spacing)
      return j * snow.columns + i
    }
    // The middle of the longest run, and a point well off every run.
    const run = hill.runs.reduce((a, b) => (b.lengthM > a.lengthM ? b : a))
    const middle = run.local[Math.floor(run.local.length / 2)]
    const mx = Math.round(middle.x)
    const mz = Math.round(middle.z)
    expect(snow.groomed[at(mx, mz)]).toBe(1)
    const across = snow.across![at(mx, mz)]
    expect(across).toBeGreaterThanOrEqual(0)
    expect(across).toBeLessThan(360)
    // At right angles to the run's own line there.
    const next = run.local[Math.floor(run.local.length / 2) + 1]
    const along = (Math.atan2(next.x - middle.x, -(next.z - middle.z)) * 180) / Math.PI
    const turn = (((across - along) % 180) + 180) % 180
    expect(Math.abs(turn - 90)).toBeLessThan(30)
    expect(snow.groomed[at(2, 2)]).toBe(0)
    expect(snow.across![at(2, 2)]).toBeNaN()
    // The whole field, read every second cell from the south.
    expect(snow.columns).toBe(Math.floor((field.width - 1) / 2) + 1)
    expect(snow.south).toBe(278 - (snow.rows - 1))
    expect(snowRunsOf(field, input.frame, 0.5).spacing).toBe(0.5)
  })
})

describe('a hill larger than one window', () => {
  const large = loadPackage('revelstoke')
  const fields = new RunFields(groomedLines(large.runs), large.terrain.localWidth, large.terrain.localHeight)

  it('holds near ground of the window only, on the hill’s own posts, inside what the engine takes', () => {
    const centre = { x: 2000, z: 2400 }
    const shape = rideWindowShape(large, centre)
    expect(shape.near.half).toBeLessThanOrEqual(RIDE_WINDOW_HALF_M + large.terrain.pixelSize * 4)
    expect(shape.near.spacing).toBe(large.terrain.pixelSize)
    expect(groundPosts(shape)).toBeLessThanOrEqual(2049)
  })

  it('places a window’s groomed snow where it lies on the hill', () => {
    const centre = { x: 2000, z: 2400 }
    const half = rideWindowShape(large, centre).near.half
    const field = fields.fieldOver(centre.x - half, centre.z - half, half * 2, 1)
    const frame = rideFrame(centre)
    const runs = snowRunsOf(field, frame)
    expect(runs.west).toBeCloseTo(-half, 6)
    expect(runs.south).toBeCloseTo(-half, 6)
    // A groomed cell of the field is groomed in the scene's own frame at the same place.
    const k = field.data.findIndex((value, i) => i % 4 === 1 && value === 1)
    const cell = (k - 1) / 4
    const [x, z] = [
      field.x! + (cell % field.width) * field.cellM,
      field.z! + Math.floor(cell / field.width) * field.cellM,
    ]
    const [east, north] = toPackage(frame, [x, 0, z])
    const column = Math.round((east - runs.west) / runs.spacing)
    const row = Math.round((north - runs.south) / runs.spacing)
    expect(runs.groomed[row * runs.columns + column]).toBe(1)
  })
})
