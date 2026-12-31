import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import * as maplibregl from 'maplibre-gl'
import { describe, expect, it } from 'vitest'
import { fitCampus, modelMetres, original, pixel, TO_SURVEY } from './alignment'
import grid from './campus-ground.json'
import { photoWallBases } from './campusPhoto'
import placement from './floor-placement.json'
import { deckWalk, walkStrip } from './deckWalk'
import { destinations } from './facilityRoutes'
import { indoorPaths } from './indoorPaths'
import raisedWalls from './raised-walls.json'
import { exteriorWalls, floorPaint, RAISED_FLOOR, storeyElevation, venueFrame, venueOf, type Storey } from './mapFloors'
import { readDetails } from './roomAreas'
import {
  FLOOR_AGREES,
  floorOffset,
  groundReader,
  joinProfiles,
  networkSlopes,
  slopeClass,
  slopeLegend,
  slopeRuns,
  walkingMinutes,
  walkProfile,
  type GroundHeight,
} from './campusGround'
import { createWalking, type XY } from './walking'
import { tileBase, type WallShape } from './wallLabels'
import { SPORT_SKIRT } from './sportCentre'

const read = (name: string) => readFileSync(new URL('./' + name, import.meta.url))
const json = (name: string) => JSON.parse(read(name).toString('utf8'))
/** The walls and glazed screens that plan_fixes.py takes from the campus floor plan. */
const planWalls = () =>
  (
    json('../../../scripts/indoor-maps/plan-fixes.json') as {
      floor: WallShape['floor']
      kind: 'wall' | 'floor' | 'rail' | 'gone' | 'screen' | 'door' | 'face'
      rings: number[][]
    }[]
  ).flatMap(({ floor, kind, rings: [ring] }) => (kind === 'wall' || kind === 'screen' ? [{ floor, ring }] : []))
const bytes = new Uint8Array(read('campus-ground.bin'))
const heightAt = groundReader(grid, bytes)
const network = createWalking(json('trails.json'), json('campus-paths.json'))

const metre = 1 / 111_320
/** A straight walk north with a point every 10 m. */
const north = (metres: number): XY[] =>
  Array.from({ length: metres / 10 + 1 }, (_, i): XY => [-122.81, 53.89 + i * 10 * metre])
const along = ([, lat]: readonly number[]) => (lat - 53.89) / metre

describe('campus ground file', () => {
  it('is the file its description names, for the trails and the placement in use', () => {
    const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
    expect(digest(bytes)).toBe(grid.sha256)
    expect(grid.trails).toBe(network.walks.sourceSha256)
    expect(grid.paths).toBe(digest(read('campus-paths.json')))
    expect(() => groundReader(grid, bytes.subarray(2))).toThrow()
    // The door samples use the placement in use, and the 03 canopy the City's outline before it moved to the survey.
    const [east, north] = [TO_SURVEY[0] / 65_600, TO_SURVEY[1] / 111_250]
    const unmoved = original.points.map((p) => {
      const [lng, lat] = p.coordinate
      return { ...p, coordinate: [lng - east, lat - north] as [number, number] }
    })
    for (const [name, project] of [
      ['prepare-ground.py', original],
      ['prepare-exterior.py', { ...original, points: unmoved }],
    ] as const) {
      const script = readFileSync(new URL('../../../scripts/indoor-maps/' + name, import.meta.url), 'utf8')
      const near = [...script.matchAll(/-?\d+\.\d{6,}/g)].map((m) => Number(m[0]))
      for (const value of fitCampus(project).matrix3857!.flat())
        expect(near.some((n) => Math.abs(n - value) <= Math.abs(value) * 1e-9)).toBe(true)
    }
  })
  it('puts three of the four doors on their own floor and 07-211 a storey off', () => {
    const offsets = Object.fromEntries(grid.doors.map((d) => [d.room, floorOffset(d, grid.floor1)]))
    expect(Object.keys(offsets)).toHaveLength(4)
    for (const room of ['06-201', '04-238', '10-1314']) expect(Math.abs(offsets[room])).toBeLessThan(FLOOR_AGREES)
    expect(offsets['07-211']).toBeCloseTo(4.6, 1)
  })
  it('has no height away from the campus', () => {
    expect(heightAt([-122.9, 53.89])).toBeNull()
    expect(heightAt(network.anchor('P01').coordinate)).toBeGreaterThan(750)
  })
})

function exteriorHits(file: string) {
  return drawingHits(decodeOpenIndoorDrawing(gunzipSync(read(file))))
}

function drawingHits(drawing: ReturnType<typeof decodeOpenIndoorDrawing>) {
  const { positions, colors, indices, common, solidEnd } = drawing
  // The triangles over each metre of x, in their drawn order, listed the first time a sample falls there.
  const columns = new Map<number, number[]>()
  function trianglesNear(x: number) {
    const at = Math.floor(x)
    let near = columns.get(at)
    if (near) return near
    near = []
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [positions[indices[i] * 3], positions[indices[i + 1] * 3], positions[indices[i + 2] * 3]]
      if (Math.max(a, b, c) >= at && Math.min(a, b, c) <= at + 1) near.push(i)
    }
    columns.set(at, near)
    return near
  }

  // Look down from a cut height, or horizontally from Agora or the parking area.
  // Interpolate on the projected triangle to pick the first visible face.
  function hit(x: number, v: number, view: 'above' | 'agora' | 'parking', detailsOnly = false, cut = Infinity) {
    const front = view !== 'above'
    const axis = front ? 1 : 2
    const depth = front ? 2 : 1
    let nearest: { distance: number; color: number } | undefined
    const side = (a: number, b: number) =>
      (positions[b] - positions[a]) * (v - positions[a + axis]) -
      (positions[b + axis] - positions[a + axis]) * (x - positions[a])
    for (const i of trianglesNear(x)) {
      if (detailsOnly && (i < common || i >= solidEnd)) continue
      const a = indices[i] * 3
      const b = indices[i + 1] * 3
      const c = indices[i + 2] * 3
      if (
        x < Math.min(positions[a], positions[b], positions[c]) ||
        x > Math.max(positions[a], positions[b], positions[c])
      )
        continue
      const ab = side(a, b)
      const bc = side(b, c)
      const ca = side(c, a)
      const area = ab + bc + ca
      if (Math.abs(area) < 1e-8 || (Math.min(ab, bc, ca) < 0 && Math.max(ab, bc, ca) > 0)) continue
      const origin = positions[a + depth]
      const distance = origin + (ca * (positions[b + depth] - origin) + ab * (positions[c + depth] - origin)) / area
      if (front ? distance < (view === 'agora' ? 75 : 123) : distance > cut) continue
      if (!nearest || (front ? distance < nearest.distance : distance > nearest.distance)) {
        nearest = { distance, color: (colors[a] << 16) | (colors[a + 1] << 8) | colors[a + 2] }
      }
    }
    return nearest
  }
  return { drawing, hit }
}

const files = unzipSync(read('../../../scripts/indoor-maps/visitor.zip'), {
  filter: ({ name }) => /^assets\/[B1-4]-.*\.bin$/.test(name),
})

describe('Building 07 cutaways', () => {
  /** `posts` reads the detailed cutaway, before wall_posts.py draws plain walls over its columns. */
  function cutaway(floor: 'B' | '1' | '2' | '3' | '4', options?: { posts: boolean }) {
    const tile = files[Object.keys(files).find((path) => path.startsWith('assets/' + floor + '-'))!]
    const {
      mesh,
      depth = 0,
      overhead,
    } = readDetails(
      read('floor-details-' + floor + '.bin'),
      createHash('sha256').update(tile).digest('hex'),
      [],
      options,
    )
    if (!mesh) throw Error('Missing cutaway')
    const sample = (start: number, end: number) => {
      const { hit } = drawingHits({ ...mesh, indices: mesh.indices.subarray(start, end) })
      return (x: number, z: number, cut?: number) => hit(x, z, 'above', false, cut)?.distance
    }
    return {
      retainedSurface() {
        const drawing = decodeOpenIndoorDrawing(gunzipSync(tile))
        for (const start of overhead) drawing.indices.fill(0, start, start + 3)
        const { hit } = drawingHits(drawing)
        return (x: number, z: number) => hit(x, z, 'above')?.distance
      },
      mask: sample(0, depth),
      permanent: sample(depth, mesh.common),
      flat: sample(mesh.common, mesh.solidEnd),
      seating: sample(mesh.solidEnd, mesh.indices.length),
    }
  }

  it('closes the three 07-203A plinths and preserves the gaps between them', () => {
    const { permanent, retainedSurface } = cutaway('1')
    const visitor = retainedSurface()
    for (const [x, z] of [
      [16.6, 25.43],
      [18.9, 27],
      [24, 27.5],
      [25.9, 27.85],
    ]) {
      expect(permanent(x, z)).toBeCloseTo(0.61)
      expect(visitor(x, z) ?? 0).toBeLessThan(1.61)
    }
    expect(permanent(20.8, 26.5)).toBeUndefined()
  })

  it('encloses Lift 03 on all four stops and leaves the entrance open', () => {
    for (const [level, top] of [
      ['1', 0.61],
      ['2', 5.01],
      ['3', 8.01],
      ['4', 11.01],
    ] as const) {
      const { permanent } = cutaway(level)
      expect(permanent(58.416, 126.38)).toBeCloseTo(top)
      expect(permanent(56.35, 126.95)).toBeUndefined()
    }
  })

  it('finishes the slab at 05-126 and shows the same 09-S301 landing from both floors', () => {
    const first = cutaway('1')
    // The restored stair enclosure sits on the finished slab. Sample
    // both the visible wall cap and the floor finish under it.
    for (const [x, z] of [
      [54.6, -43.81],
      [56.38, -41.98],
    ]) {
      expect(first.permanent(x, z)).toBeCloseTo(0.61, 4)
      expect(first.permanent(x, z, 0.1)).toBeCloseTo(0.026, 4)
    }
    for (const floor of [first, cutaway('2')]) {
      expect(floor.permanent(38.4, -65.1)).toBeCloseTo(3)
    }
  })

  it('keeps the Printing Office walls above its shared top and the doors open on Floor 1', () => {
    const { permanent } = cutaway('1')
    expect(permanent(42.94, 101.4)).toBeCloseTo(0.61)
    expect(permanent(41.25, 103.6)).toBeCloseTo(0.61)
    expect(permanent(36.54, 104.62)).toBeCloseTo(0.61)
    expect(permanent(28.0, 103.35)).toBeCloseTo(0.61)
    expect(permanent(42.69, 103.04)).toBeCloseTo(0.026, 4) // blue floor beneath the 07-252 side door
    expect(permanent(28.19, 109.95)).toBeUndefined() // 07-253 double door
    expect(permanent(40.1, 102.2)).toBeCloseTo(0.6) // 07-252 to 07-249
    expect(permanent(37.835, 106.05)).toBeCloseTo(0.6) // 07-249 to 07-253
  })

  it('draws plain walls through the columns without closing a room, a door or the hall', () => {
    const before = cutaway('1', { posts: true }).permanent
    const { permanent } = cutaway('1')
    // The four hollow posts in the Multi Purpose Hall, on one side of each.
    for (const [x, z] of [
      [-2.006, 64.22],
      [-7.76, 65.894],
      [0.228, 71.892],
      [-5.528, 73.567],
    ]) {
      expect(before(x, z)).toBeCloseTo(0.61)
      expect(permanent(x, z)).toBeLessThan(0.05)
    }
    // A boxed column on the Agora front: the wall still passes, its outer end is gone.
    expect(permanent(6.48, 55.7)).toBeCloseTo(0.61)
    expect(before(7.186, 55.952)).toBeCloseTo(0.61)
    expect(permanent(7.186, 55.952) ?? 0).toBeLessThan(0.05)
  })

  it('opens 07-239 under the outdoor stairs, with its ramps, stage and bench round one centre', () => {
    const { permanent, retainedSurface } = cutaway('1')
    const visitor = retainedSurface()
    // Nothing of the visitor's sunken floor or solid stairs is left over the room.
    for (const [x, z] of [
      [24.9, 82.5],
      [26, 85],
      [26, 80.2],
      [22.8, 83.2],
    ])
      expect(visitor(x, z)).toBeUndefined()
    expect(permanent(24.9, 82.5)).toBeCloseTo(-0.275)
    expect(permanent(26, 85)).toBeCloseTo(0.15)
    expect(permanent(26, 79.95)).toBeCloseTo(0.15)
    // By the centre of the stairs, and along the walls beside the ramps.
    const at = (along: number, north: number): [number, number] => [
      25.978 + 0.962 * along + 0.274 * north,
      83.46 + 0.274 * along - 0.962 * north,
    ]
    // The stage is as far out on both sides, and the bench as deep all round.
    for (const side of [1, -1]) {
      expect(permanent(...at(1.5 * side, -1.3))).toBeCloseTo(0.15)
      expect(permanent(...at(1.2 * side, -0.55))).toBeLessThan(0)
      expect(permanent(...at(3.5 * side, 0.6))).toBeCloseTo(0.15)
      expect(permanent(...at(3.1 * side, 0.6))).toBeLessThan(0)
    }
    // The ramp starts level with the hall and falls evenly to the room.
    const ramp = [0.8, 2.4, 3.4, 4.2].map((along) => permanent(19.67 + 0.966 * along, 82.45 + 0.257 * along)!)
    expect(ramp[0]).toBeCloseTo(0.025)
    expect(ramp[1]).toBeGreaterThan(ramp[2])
    expect(ramp[2]).toBeGreaterThan(ramp[3])
    expect(ramp[3]).toBeGreaterThan(-0.28)
    // The stairs end in one level face as high as the walls, with the lowest steps whole outside it.
    for (const turn of [-75, -45, -15, 15, 45, 75].map((degrees) => (degrees * Math.PI) / 180)) {
      const out = (radius: number) => permanent(...at(radius * Math.sin(turn), radius * Math.cos(turn)))
      expect(out(2.5)).toBeCloseTo(-0.275)
      for (const radius of [3.9, 4.5, 5.2, 5.9]) expect(out(radius)).toBeCloseTo(0.61)
      expect(out(6.9)).toBeLessThan(0.55)
      expect(out(6.9)).toBeGreaterThan(0.2)
    }
    // The free-standing column beside Student Life.
    expect(permanent(11.5, 85.7)).toBeCloseTo(0.61)
  })

  it('smooths the outside walls of the exterior it was made from', () => {
    // Both name triangles by position. A shell rebuilt alone loses pieces of roof and wall.
    const shell = createHash('sha256')
      .update(gunzipSync(read('campus-exterior.bin')))
      .digest('hex')
    expect(json('exterior-walls.json').shell).toBe(shell)
  })

  it('carries the wall of 07-702 past both round columns, the drawn one and the missing one', () => {
    const before = cutaway('1', { posts: true }).permanent
    const { permanent } = cutaway('1')
    expect(before(32.07, 26.7)).toBeCloseTo(0.61) // the column stood out into the corridor
    expect(permanent(32.07, 26.7)).toBeLessThan(0.05)
    expect(before(35.33, 26.45)).toBeLessThan(0.05) // UNBC's drawing leaves a hole here
    for (const [x, z] of [
      [32.07, 26.5],
      [33.7, 26.49],
      [35.33, 26.45],
    ])
      expect(permanent(x, z)).toBeCloseTo(0.61)
  })

  it('ends each room at its outer wall, with no post or strip of its colour outside', () => {
    // The column at the corner of 03-3066 once became a purple block standing outside the building.
    const { permanent } = cutaway('4')
    expect(permanent(54.65, 156.6) ?? 0).toBeLessThan(10.5)
    expect(permanent(52.31, 5.486) ?? 0).toBeLessThan(10.5)
    // 05-483 and its neighbours reached 50 mm past the wall towards the hall below.
    const mesh = readDetails(
      read('floor-details-4.bin'),
      createHash('sha256')
        .update(files[Object.keys(files).find((path) => path.startsWith('assets/4-'))!])
        .digest('hex'),
      [],
    ).mesh!
    const { hit } = drawingHits(mesh)
    for (const [x, z] of [
      [53.689, 1.433],
      [55.873, -6.307],
    ])
      expect(hit(x, z, 'above')).toMatchObject({ distance: expect.closeTo(11.01), color: 0xdeded9 })
  })

  it('leaves out the window piers that stand alone over the hall beside 03-3046C', () => {
    const { permanent } = cutaway('4')
    for (const [x, z] of [
      [42.641, 122.393],
      [42.959, 123.486],
      [43.068, 123.86],
    ])
      expect(permanent(x, z) ?? 0, String([x, z])).toBeLessThan(10.5)
  })

  it('puts no new wall across a walking path', () => {
    const doors = json('entrances.json') as { graph: string; outline: string }
    const manifest = { schemaVersion: 1 as const, id: 'unbc', revision: doors.graph, outline: doors.outline }
    const walks = createWalking(json('trails.json'), json('campus-paths.json'), json('approaches.json'))
    const paths = indoorPaths(read('indoor-paths.bin'), manifest, walks)
    const shapes: Pick<WallShape, 'floor' | 'ring'>[] = [...(json('wall-posts.json') as WallShape[]), ...planWalls()]
    let checked = 0
    const blocked = new Set<string>()
    for (const floor of ['B', '1', '2', '3', '4'] as const) {
      const surface = ({ permanent, retainedSurface }: ReturnType<typeof cutaway>) => {
        const visitor = retainedSurface()
        return (x: number, z: number) =>
          Math.max(permanent(x, z) ?? -99, (visitor(x, z) ?? -99) + tileBase[floor] - tileBase['1'] - 1)
      }
      const before = surface(cutaway(floor, { posts: true }))
      const after = surface(cutaway(floor))
      const near = shapes
        .filter((s) => s.floor === floor)
        .map(({ ring }) => [ring.filter((_, i) => !(i % 2)), ring.filter((_, i) => i % 2)])
        .map(([x, z]) => [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)].map((mm) => mm / 1000))
      for (const { points } of paths.get(floor)!)
        for (let i = 1; i < points.length; i++) {
          const [[ax, az], [bx, bz]] = [points[i - 1], points[i]]
          const box = [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)]
          const here = near.filter(([l, t, r, b]) => box[0] < r && box[2] > l && box[1] < b && box[3] > t)
          if (!here.length) continue
          const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.06)
          for (let k = 1; k < steps; k++) {
            const [x, z] = [ax + ((bx - ax) * k) / steps, az + ((bz - az) * k) / steps]
            if (!here.some(([l, t, r, b]) => x > l && x < r && z > t && z < b)) continue
            checked++
            if (after(x, z) - before(x, z) > 0.3) blocked.add(`Floor ${floor} at ${x.toFixed(1)}, ${z.toFixed(1)}`)
          }
        }
    }
    expect([...blocked]).toEqual([])
    // Paths keep clear of columns, so few of their points fall in a changed place.
    expect(checked).toBeGreaterThan(5)
  }, 30_000)

  it('closes the room beside the landing of 08-S101 and sends no path into it', () => {
    const doors = json('entrances.json') as { graph: string; outline: string }
    const manifest = { schemaVersion: 1 as const, id: 'unbc', revision: doors.graph, outline: doors.outline }
    const walks = createWalking(json('trails.json'), json('campus-paths.json'), json('approaches.json'))
    const paths = indoorPaths(read('indoor-paths.bin'), manifest, walks).get('1')!
    const { permanent } = cutaway('1')
    expect(permanent(12.5, -59.8)).toBeCloseTo(0.027) // its floor, at the height of the hall
    expect(permanent(13.935, -60.804)).toBeCloseTo(0.6) // its outside door
    expect(permanent(10.704, -57.67)).toBeCloseTo(0.6) // the double door that the directions go through
    const inside = (x: number, z: number) => x > 11.4 && x < 13.7 && z > -60.4 && z < -58.9
    for (const { points } of paths)
      for (let i = 1; i < points.length; i++)
        for (let k = 0; k <= 40; k++) {
          const [x, z] = [0, 1].map((n) => points[i - 1][n] + ((points[i][n] - points[i - 1][n]) * k) / 40)
          if (inside(x, z)) throw Error(`A path enters the room at ${x}, ${z}`)
        }
  })

  it('changes nothing outside the shapes listed for review', () => {
    const shapes = [...(json('wall-posts.json') as { floor: string; ring: number[] }[]), ...planWalls()]
      .filter((s) => s.floor === '4')
      .map(({ ring }) => ({ x: ring.filter((_, i) => !(i % 2)), z: ring.filter((_, i) => i % 2) }))
      .map(({ x, z }) => [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)].map((mm) => mm / 1000))
    // A wall belongs to the visitor's drawing, on its own datum, or to the cutaway over it.
    const walls4 = ({ permanent, retainedSurface }: ReturnType<typeof cutaway>) => {
      const visitor = retainedSurface()
      return (x: number, z: number) => (permanent(x, z) ?? 0) > 10.9 || (visitor(x, z) ?? 0) > 0.605
    }
    const before = walls4(cutaway('4', { posts: true }))
    const after = walls4(cutaway('4'))
    let walls = 0
    let added = 0
    for (let x = -60; x < 90; x += 2.9)
      for (let z = -230; z < 90; z += 2.9) {
        if (shapes.some(([l, t, r, b]) => x > l - 0.05 && x < r + 0.05 && z > t - 0.05 && z < b + 0.05)) continue
        const was = before(x, z)
        const now = after(x, z)
        if (was) walls++
        if (was && !now) throw Error(`A wall is missing at ${x}, ${z}`)
        if (now && !was) added++
      }
    // Cracks a few millimetres wide close where a new wall meets the old one.
    expect(added).toBeLessThan(3)
    expect(walls).toBeGreaterThan(60)
  }, 20_000)

  it('joins both sides of the projecting walls on Plaza Street and the upper floors', () => {
    const { permanent } = cutaway('1', { posts: true })
    for (const [x, z] of [
      [19.969, 37.149],
      [19.201, 37.372],
      [24.763, 35.753],
      [23.997, 35.976],
      [29.559, 34.357],
      [28.792, 34.581],
      [5.58, 50.436],
      [5.804, 51.204],
      // At the north doors of 07-217 the 1C drawing has 100 mm post
      // walls. The old visitor wall centrelines fall on their outer edges.
      [6.99, 55.28],
      [7.186, 55.952],
      // The two ends beside the curved steps have different offsets.
      [38.045, 83.17],
      [37.279, 83.392],
      [42.879, 81.654],
      [42.069, 81.976],
      // Straight wall under the same native section on both sides.
      [31.01, 84.48],
      [31.74, 84.69],
    ])
      expect(permanent(x, z)).toBeCloseTo(0.61)
    // The inside of the projection stays open to the hall.
    expect(permanent(24.38, 35.865)).toBeUndefined()
    for (const [level, top] of [
      ['2', 5.01],
      ['3', 8.01],
      ['4', 11.01],
    ] as const) {
      const upper = cutaway(level, { posts: true })
      expect(upper.permanent(-15.518, 13.791)).toBeCloseTo(top)
      expect(upper.permanent(-15.355, 14.347)).toBeCloseTo(top)
    }
  })

  it('turns the Agora wall behind the first tread and keeps both steps visible', () => {
    const { permanent, retainedSurface } = cutaway('1')
    const surface = retainedSurface()
    expect(permanent(19.117, 80.512)).toBeCloseTo(0.61)
    expect(permanent(19.365, 80.667)).toBeCloseTo(0.61)
    expect(permanent(19.37, 80.774)).toBeCloseTo(0.61)
    // The exposed ends of the first two Revit treads reach the new wall.
    expect(permanent(19.027, 80.366)).toBeCloseTo(0.126)
    expect(permanent(19.287, 80.44)).toBeCloseTo(0.251)
    // The steps beside it are redrawn with room 07-239, at the same heights.
    expect(permanent(19.172, 80.317)).toBeCloseTo(0.126)
    expect(permanent(19.489, 80.635)).toBeCloseTo(0.377)
    // Only the floor under them is left in the visitor's drawing, on a base 1 m below the datum.
    expect(surface(19.172, 80.317)).toBeCloseTo(1)
    expect(surface(19.489, 80.635) ?? 1).toBeLessThan(1.03)
  })

  it('connects the three Building 09 sill breaks without intruding into the room tops', () => {
    const { permanent, retainedSurface } = cutaway('2')
    const surface = retainedSurface()
    // The approved joins redraw the shared 09-330/340 block in the cutaway.
    // Its top is 600 mm above the 4.4 m datum, 10 mm below the wall.
    for (const [x, z, roomX, roomZ] of [
      [72.685, -75.528, 72.443, -75.612],
      [76.105, -76.523, 75.863, -76.607],
    ]) {
      expect(permanent(x, z)).toBeCloseTo(5.01)
      expect(surface(roomX, roomZ)).toBeCloseTo(0.025, 3)
      expect(permanent(roomX, roomZ)).toBeCloseTo(5)
    }
    // The third sill borders 09-354, still in the original visitor tile.
    expect(permanent(78.954, -77.353)).toBeCloseTo(5.01)
    expect(surface(78.712, -77.437)).toBeCloseTo(0.6)
    expect(permanent(78.712, -77.437)).toBeUndefined()
  })

  it('follows local Revit elevations in the basement and on split floors', () => {
    expect(cutaway('B').permanent(43.175, -151.168)).toBeCloseTo(-1.59)
    const first = cutaway('1')
    expect(first.permanent(72.107, -83.521)).toBeCloseTo(-0.39)
    expect(first.permanent(-19.038, -19.758)).toBeCloseTo(1.61)
    expect(cutaway('3').permanent(-76.346, 126.369)).toBeCloseTo(9.71)
  })

  it('switches the lecture theatre aisles between the entrance height and the actual slopes', () => {
    const { permanent, flat, seating } = cutaway('1')
    for (const [x, z] of [
      [-13.181, -1.269],
      [-7.297, 19.07],
      [-6.261, 22.742],
    ]) {
      expect(permanent(x, z)).toBeUndefined()
      expect(flat(x, z)).toBeCloseTo(0.6)
      expect(seating(x, z)).toBeCloseTo(-0.475, 1)
    }
  })

  it('hides covered seating and keeps real stairs separate from the optional theatre rows on Floor 2', () => {
    const { mask, permanent, flat, seating } = cutaway('2')
    for (const [x, z] of [
      [-5.06, 26.91],
      [-8.52, 14.94],
      [-12, 2.9],
    ]) {
      expect(mask(x, z)).toBeCloseTo(4.39)
      expect(permanent(x, z)).toBeUndefined()
      expect(seating(x, z)).toBeUndefined()
    }
    for (const [x, z] of [
      [-12.68, 53.4],
      [-2.8, 87.35],
    ]) {
      expect(mask(x, z)).toBeUndefined()
      expect(permanent(x, z)).toBe(0)
      expect(flat(x, z)).toBe(3)
      expect(seating(x, z)).toBeCloseTo(1.125)
    }
    expect(permanent(-10.63, 68.32)).toBeCloseTo(1.5)
    expect(flat(-10.63, 68.32)).toBeUndefined()
    expect(permanent(-12, 63)).toBeCloseTo(3)
    expect(permanent(-3.91, 55.37)).toBeCloseTo(3.817)
  })
})

describe('walls below the floor cut', () => {
  const walls = (level: Storey) => {
    const venue = venueOf(level)
    const file = { main: 'campus', '14': 'sport', '11': 'lab' }[venue] + '-exterior.bin'
    const shell = exteriorHits(file).drawing
    // Keep the depth pass in local metres for the ray through 03-3077.
    const positions = exteriorWalls(
      shell,
      {
        ...venueFrame(venue, fitCampus(original)),
        write(out, offset, x, z, height) {
          out.set([x, height - grid.floor1, z], offset)
        },
      },
      level,
    )
    return drawingHits({
      ...shell,
      positions,
      indices: Uint32Array.from({ length: positions.length / 3 }, (_, i) => i),
    })
  }

  it('hides the bottom of the 03-3077 flight from outside and leaves the top exposed', () => {
    const { hit } = walls('4')
    // Look from the south at 60° pitch. At the facade the ray to the
    // first tread is still below the cut, the ray to the top clears it.
    const y = 7.525 + (179.523 - 178.562) / Math.tan(Math.PI / 3)
    expect(hit(52.468, y, 'parking')?.distance).toBeCloseTo(179.523, 2)
    expect(hit(51.064, 10.025 + (179.93 - 177.929) / Math.tan(Math.PI / 3), 'parking')).toBeUndefined()
    expect(walls('3').hit(52.468, y, 'parking')).toBeUndefined()
  })

  it('continues a cut wall below the slab without extending the adjacent door or lower wall', () => {
    const frame = venueFrame('main', fitCampus(original))
    const top = storeyElevation('4')
    const side = (x: number, y: number) =>
      [frame.put(x, 0, y), frame.put(x + 1, 0, y), frame.put(x, 0, y + 0.61)].flat()
    const paint = (rgb: number[]) => [...rgb, ...rgb, ...rgb]
    const wall = paint([0xa3, 0xa3, 0xa0])
    const colours = Uint8Array.from([...wall, ...paint([0x84, 0xab, 0xcb]), ...wall])
    const shell = { positions: new Float32Array(), colors: new Uint8Array(), indices: new Uint32Array(), labels: [] }
    for (const storey of ['4', '5'] as const)
      for (const dark of [true, false]) {
        const edges = exteriorWalls(shell, frame, storey, {
          ...floorPaint(colours, dark),
          positions: Float32Array.from([...side(0, top), ...side(1, top), ...side(2, top - 3)]),
          indices: Uint32Array.from({ length: 9 }, (_, i) => i),
          common: 9,
        })
        expect(edges).toHaveLength(9)
        expect(edges[2] / frame.metre).toBeCloseTo(top - 0.2, 3)
        expect(edges[8] / frame.metre).toBeCloseTo(top, 3)
      }
  })

  it('closes the edge below the glazing between posts beside 03-3077', () => {
    const frame = venueFrame('main', fitCampus(original))
    const level = storeyElevation('4')
    const sill = level - 0.005
    const plate = Float32Array.from([
      ...frame.put(52.3, 179.144, sill),
      ...frame.put(48.866, 180.143, sill),
      ...frame.put(48.922, 180.335, sill),
      ...frame.put(52.356, 179.336, sill),
    ])
    const edges = exteriorWalls(
      { positions: new Float32Array(), colors: new Uint8Array(), indices: new Uint32Array(), labels: [] },
      frame,
      '4',
      { positions: plate, indices: Uint32Array.of(0, 1, 2, 2, 3, 0), common: 6, depthOrder: new Int8Array(4) },
    )
    expect(edges).toHaveLength(36)
    expect(edges.slice(0, 6)).toEqual(plate.slice(0, 6))
    expect(edges.slice(18, 24)).toEqual(plate.slice(6, 12))
    expect(edges[8] / frame.metre).toBeCloseTo(level - 0.2, 3)
  })

  it('uses vertical walls only and stops below every slab, including the split Floor 1', () => {
    expect(walls('B').drawing.positions).toHaveLength(0)
    for (const level of ['1', '2', '3', '4', '11-1', '11-2', '14-1', '14-2', '14-3'] as const) {
      const {
        drawing: { positions: p },
      } = walls(level)
      expect(p.length, level).toBeGreaterThan(0)
      let max = -Infinity
      for (let i = 0; i < p.length; i += 3) max = Math.max(max, p[i + 1])
      // Under the raised part of Floor 1 they go on up to it, but nowhere else.
      expect(max + grid.floor1).toBeLessThan(level === '1' ? grid.floor1 + RAISED_FLOOR : storeyElevation(level))
      if (level === '1') {
        let over = 0
        for (let i = 0; i < p.length; i += 3) over += Number(p[i + 1] + grid.floor1 >= storeyElevation(level))
        // The three upper corners of the two triangles of each. The others are below the lowest slab.
        expect(over).toBe(raisedWalls.length * 3)
      }
      const upright = (i: number, j: number) => p[i] === p[j] && p[i + 2] === p[j + 2]
      for (let i = 0; i < p.length; i += 9)
        if (!upright(i, i + 3) && !upright(i, i + 6) && !upright(i + 3, i + 6))
          throw Error('Nonvertical wall in ' + level)
    }
  })
})

describe('Revit campus exterior', () => {
  const { drawing, hit } = exteriorHits('campus-exterior.bin')

  it('keeps the courtyard, 08–09 walk and Library terrace guards in the exterior', () => {
    // Inside the top rails of 1856525, 2487911, 2487297 and 1896481.
    for (const [x, z] of [
      [28.882, -45.409],
      [19.129, -60.878],
      [35.708, -58.17],
      [85.945, -4.31],
    ]) {
      expect(hit(x, z, 'above', true)).toMatchObject({ distance: 5.5, color: 0x274654 })
    }
    expect(hit(22, -56, 'above')?.distance).toBeCloseTo(4.4)
  })

  it('carries the native deck to the 08 wall, court posts and 09 landing without capping the stairs', () => {
    for (const [x, z] of [
      [11.7, -60.5],
      [12.91, -59.59],
      [13.75, -58.64],
      [14.5, -58.9],
      [29.0915, -42.745],
      [24.9256, -41.982],
      [-1.5007, -36.5975],
      [-0.1035, -31.797],
      [1.294, -26.996],
      [36.5973, -38.5265],
      [36.5725, -55.1195],
    ]) {
      const slab = hit(x, z, 'above', true, 4.405)
      expect(slab?.distance, String([x, z])).toBeCloseTo(4.4)
      expect(slab?.color).toBe(0xd5dedf)
    }
    expect(hit(11.55, 38.75, 'above', true, 4.405)?.distance).toBeCloseTo(3)
    expect(hit(39, -52, 'above', true, 4.405)?.distance).toBeCloseTo(3.32)
  })

  const { indices, common, solidEnd, positions } = drawing
  const roofAt = (x: number, z: number, detailsOnly = false) => hit(x, z, 'above', detailsOnly)?.distance

  it('draws the floor below under each hall that is open to it', () => {
    for (const [x, z, floor] of [
      [10.3, -162.6, 1], // 10, whose ground floor is a metre above the entry
      [55, -88, -1], // 09, whose ground floor is a metre below it
      [51.9, -8.3, 4.4], // beside the Archives
      [55.6, 150, 4.4], // 03
    ] as const)
      expect(hit(x, z, 'above', true, 4.405), String([x, z])).toMatchObject({
        distance: expect.closeTo(floor),
        color: 0xa9c3ce,
      })
  })

  it('glazes both ends of the walk beside 04 down to the low corner', () => {
    const { positions: p, colors } = drawing
    // The low corner and the foot of the frame it closes, at the south and north ends.
    for (const [corner, foot] of [
      [
        [10.565, 4.45, 33.084],
        [11.601, 4.45, 32.783],
      ],
      [
        [-0.705, 4.45, -5.635],
        [0.378, 4.45, -5.951],
      ],
    ]) {
      const at = (vertex: number, point: number[]) =>
        point.every((v, k) => Math.abs(p[vertex * 3 + k] - v) < 0.0015) &&
        colors.subarray(vertex * 3, vertex * 3 + 3).join() === '131,180,191'
      const panes = Array.from({ length: indices.length / 3 }, (_, i) => indices.subarray(i * 3, i * 3 + 3)).filter(
        (t) => t.some((v) => at(v, corner)) && t.some((v) => at(v, foot)),
      )
      expect(panes, String(corner)).toHaveLength(1)
    }
  })

  it('exposes measured ground through Agora to Campus Ring Road and beside 08', () => {
    const fit = fitCampus(original)
    for (const [x, z] of [
      [20, 60],
      [30, 60],
      [70, 55],
      [5, 140],
      [-40, -100],
      [-18, -61.6],
    ]) {
      expect(heightAt(fit.forward(pixel(x, z)))).not.toBeNull()
      expect(roofAt(x, z)).toBeUndefined()
    }
  })

  it('covers the labelled spaces on every public floor, including the stair towers', () => {
    const missing: string[] = []
    for (const [key, { elevation }] of Object.entries(placement.main)) {
      const name = Object.keys(files).find((path) => path.startsWith('assets/' + key + '-'))!
      const { labels } = decodeOpenIndoorDrawing(gunzipSync(files[name]))
      expect(labels.length).toBeGreaterThan(0)
      for (const [id, x, , z] of labels) {
        const roof = roofAt(x / 1000, z / 1000)
        if (roof === undefined || roof <= elevation - grid.floor1) missing.push(key + '/' + id)
      }
    }
    expect(missing).toEqual([])
  })

  it('keeps the 04 vestibule and Bookstore under the walk and turns at the 04 landing', () => {
    expect(roofAt(-11.4, -10.8)).toBeCloseTo(4.4)
    expect(roofAt(20.6, 94.6)).toBeCloseTo(4.4)
    expect(roofAt(12, 100)).toBeCloseTo(4.4)
    // The first flight reaches a 3 m landing. The second turns left up to 4.4 m.
    expect(roofAt(12.1, 49.33)).toBeUndefined()
    for (let i = 0; i < 13; i++) {
      expect(roofAt(12.131 - 0.112 * i, 49.109 - 0.384 * i)).toBeCloseTo(((i + 1) * 3) / 14, 2)
    }
    expect(roofAt(10.73, 44.1)).toBeCloseTo(3)
    for (let i = 0; i < 7; i++) {
      expect(roofAt(7.25 - 0.64 * i, 42.89 + 0.18 * i, true)).toBeCloseTo(3 + (i + 1) * 0.175)
    }
    expect(roofAt(2.42, 44.05)).toBeCloseTo(4.4)
    expect(hit(16.5, 29.6, 'above', true, 4.405)?.distance).toBeCloseTo(4.4)
    expect(hit(10.1, 30.5, 'above', true, 4.405)?.distance).toBeCloseTo(4.4)
  })

  it('opens the 05 wall over Revit run 1821222, its wide landing and the court-side railing', () => {
    // Sample the centre of the 400 mm treads from the court to the landing.
    for (let i = 0; i < 16; i++) {
      expect(roofAt(63.962 - 0.385 * i, 28.714 - 0.109 * i, true)).toBeCloseTo(((i + 1) * 4.4) / 32, 2)
    }
    for (const [x, z, step] of [
      [56.426, 28.39, 17],
      [55.135, 28.026, 18],
      [52.826, 27.373, 24],
      [50.281, 27.513, 29],
      [49.161, 28.086, 31],
    ]) {
      expect(roofAt(x, z)).toBeCloseTo((step * 4.4) / 32, 2)
    }
    expect(roofAt(48.1, 28.1)).toBeCloseTo(4.4)
    // Top of the sloping rail on assembly 1824743.
    expect(roofAt(56.71, 30.588, true)).toBeCloseTo(3.19, 2)
    expect(roofAt(61.76, 32.012, true)).toBeCloseTo(1.654, 2)
  })

  it('exposes the paired 07 terrace flights and the return below the 09 landing', () => {
    for (const [x, z, height] of [
      [9.83, 62.19, 3.233],
      [8.57, 62.02, 4.167],
      [11.49, 67.91, 3.233],
      [10.53, 68.74, 4.167],
      [14, 65, 3],
      [37.2, -55.15, 4.4],
      [39, -52, 3.32],
      [39.18, -54.63, 1.7],
    ])
      expect(roofAt(x, z, true), String([x, z])).toBeCloseTo(height, 2)
  })

  it('keeps the native slope and curtain panels of Revit roof 1848155 beside 04', () => {
    // The rectangular roof ends at the glazing. The deck and stairs
    // beyond it stay exposed, including the former survey overhangs.
    for (const [x, z, height] of [
      [5.833, 12.883, 6.44],
      [7.753, 12.324, 7.04],
      [9.674, 11.765, 7.65],
      [10.54, 11.51, 7.92],
    ]) {
      expect(roofAt(x, z, true)).toBeCloseTo(height, 2)
    }
    expect(hit(10.1, 30.5, 'above')?.color).toBe(0x83b4bf)
    expect(hit(16.5, 29.6, 'above')?.color).toBe(0x83b4bf)
    expect(roofAt(0, 0)).toBeCloseTo(4.4)
    expect(roofAt(-4.472, -15.362)).toBeCloseTo(4.4)
    expect(roofAt(10.62, 36.486)).toBeCloseTo(4.4)
    expect(roofAt(13, 45.7)).toBeCloseTo(1.929)
  })

  it('keeps both levels of the 04–08 link and the open strip beside it', () => {
    for (const cut of [4.4, 7.4, 10.4]) {
      expect(hit(-22, -69.8, 'above', true, cut + 0.005)?.distance).toBeCloseTo(cut)
    }
    expect(roofAt(-12.6, -65.1)).toBeUndefined()
    expect(roofAt(-20, -67)).toBeUndefined()
    expect(roofAt(-7.5, -28)).toBeCloseTo(4.4)
  })

  it.each([
    ['L11 bus loop', 0, 'n0246', 765],
    ['L18 beside 07', 1, 'n0315', 765.5],
    ['L18 beside 06', 2, 'n0329', 765.3],
  ] as const)(
    'joins %s to the deck and keeps every raised segment on exposed grey paving',
    (_name, index, node, altitude) => {
      const walk = deckWalk(network)!.approaches[index]
      const frame = venueFrame('main', fitCampus(original))
      expect(walk.start).toEqual(network.point(node))
      const strip = walkStrip(frame, walk, 765.5, altitude)
      const ground = maplibregl.MercatorCoordinate.fromLngLat(walk.start, altitude)
      expect(Math.abs(strip[2] - ground.z) / frame.metre).toBeLessThan(0.03)
      for (let i = 36; i < strip.length; i += 36) {
        // Both triangles at a join must share exactly the same two positions.
        expect(strip.slice(i, i + 6)).toEqual(strip.slice(i - 18, i - 12))
        expect(strip.slice(i + 6, i + 12)).toEqual(strip.slice(i - 6, i))
      }
      for (let i = 1; i < walk.points.length; i++) {
        const [x, z] = walk.points[i - 1],
          [u, v] = walk.points[i]
        const samples = Math.ceil(Math.hypot(u - x, v - z) / 0.25)
        for (let j = 1; j <= samples; j++) {
          const face = hit(x + ((u - x) * j) / samples, z + ((v - z) * j) / samples, 'above')
          expect(face?.color).toBe(0xd5dedf)
          expect(face?.distance).toBeCloseTo(4.4)
        }
      }
    },
  )

  it('ties both L18 ends to their L11 junctions and keeps the outdoor part on the map', () => {
    const { approaches, segments } = deckWalk(network)!
    const [main, north, south] = approaches
    expect(segments.size).toBe(65)
    expect(north.points.at(-1)).toEqual(main.points[6])
    expect(south.points.at(-1)).toEqual(main.points[2])
    expect(segments.get('e0299')![0]).toEqual(segments.get('e0242')![0])
    expect(segments.get('e0318')!.at(-1)).toEqual(segments.get('e0238')![0])
    expect(segments.has('e0302')).toBe(false)
    expect(segments.has('e0303')).toBe(false)
    expect(segments.has('e0315')).toBe(false)
    expect(network.walkBetween(network.busLoopEntry, network.anchor('L11'), true)).toBeNull()
  })

  it.each([
    ['round', 3, 'n4401', 'n0249'],
    ['straight', 4, 'n4403', 'n0252'],
  ] as const)(
    'keeps the %s stair path above each tread and joins the terrace at its actual height',
    (_, index, foot, top) => {
      const stair = deckWalk(network)!.approaches[index]
      const frame = venueFrame('main', fitCampus(original))
      const strip = walkStrip(frame, stair, 4.41, 0)
      const height = (i: number) => strip[i * 36 + 14] / frame.metre
      expect(stair.start).toEqual(network.point(foot))
      expect(stair.points.at(-1)).toEqual(modelMetres(fitCampus(original).inverse(network.point(top))!))
      expect(height(stair.points.length - 1)).toBeCloseTo(4.41)
      for (let i = 1; i < stair.points.length; i++) {
        const [x, z] = stair.points[i - 1]
        const [u, v] = stair.points[i]
        for (let j = 1; j <= 60; j++) {
          const t = j / 60
          const tread = hit(x + t * (u - x), z + t * (v - z), 'above')!.distance
          const clearance = height(i - 1) * (1 - t) + height(i) * t - tread
          expect(clearance).toBeGreaterThan(0)
          expect(clearance).toBeLessThan(0.24)
        }
      }
    },
  )

  it.each(['e0248', 'e0299', 'e0300', 'e0301', 'e0316', 'e0318', 'e4602', 'e4705', 'e8824', 'e8830', 'e8839'])(
    'round trips taps on every displayed part of %s through the original routing edge',
    (id) => {
      const walk = deckWalk(network)!
      const line = walk.segments.get(id)!
      let last = 0
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1],
          b = line[i]
        const midway: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
        const stop = walk.pick(id, midway)
        expect(stop.split?.edge.id).toBe(id)
        expect(stop.split!.t).toBeGreaterThan(last)
        last = stop.split!.t
        if (line.length === 2) expect(last).toBeCloseTo(0.5)
        expect(walk.pin(stop)[0]).toBeCloseTo(midway[0], 8)
        expect(walk.pin(stop)[1]).toBeCloseTo(midway[1], 8)
      }
      expect(walk.pin(network.anchor('P01'))).toEqual(network.anchor('P01').coordinate)
    },
  )

  it('keeps the terraces and closes the covered stair and atrium openings in the main wings', () => {
    expect(roofAt(-8, 71)).toBeCloseTo(12.32)
    expect(roofAt(65, 88)).toBeCloseTo(4.4)
    // 03, 04, 05 and 08 stand at their photographed heights. The vault of 05 and
    // the penthouse of 08 were read from LiDAR (lidar_roofs.py).
    expect(roofAt(52, -3)).toBeCloseTo(20.41)
    expect(roofAt(-3, -85)).toBeCloseTo(21.91)
    expect(roofAt(-15.9, 38.2)).toBeCloseTo(19.2)
    expect(roofAt(50.2, 178.3)).toBeCloseTo(17.1)
    expect(roofAt(77, 2)).toBeCloseTo(9.2)
    expect(roofAt(51.6, 81.3)).toBeCloseTo(14.69)
  })

  it('slopes the Dining Hall roof up to the tower, a step at each facet', () => {
    const eaves = [
      [50, 69.5],
      [57, 67.5],
      [64, 69],
      [70, 72.5],
    ].map(([x, z]) => roofAt(x, z)!)
    const inner = [
      [51.5, 76],
      [54, 76],
      [57, 77],
      [60, 78],
    ].map(([x, z]) => roofAt(x, z)!)
    for (let i = 0; i < 4; i++) {
      expect(inner[i]).toBeGreaterThan(eaves[i] + 1)
      if (i) expect(inner[i]).toBeGreaterThan(inner[i - 1])
    }
    expect(eaves[0]).toBeLessThan(4.4)
    // The hall behind it and the tower keep the model's own roofs.
    expect(roofAt(60, 84)).toBeCloseTo(7.4)
    expect(roofAt(52, 81.2)).toBeGreaterThan(14.2)
    // No scrap of the old flat roof is left outside the lower walls.
    expect(roofAt(52.93, 66.6)).toBeUndefined()
  })

  it('carries the 06 roof across the enclosed stairs and the curved theatre', () => {
    for (const [x, z] of [
      [-51.3, 123.9],
      [-27.6, 124.8],
      [-7.6, 116.8],
      [9.9, 105.4],
    ])
      expect(roofAt(x, z)).toBeCloseTo(13.85)
    expect(roofAt(-18.9, 117.7)).toBeCloseTo(14.92)
    // A slight change of light on the theatre slope keeps the slab's hue.
    const flat = hit(-27.6, 124.8, 'above')!.color
    const pitched = hit(-18.9, 117.7, 'above')!.color
    expect(pitched).toBe(flat - 0x010101)
  })

  it('shows both pitched skylights above the walk, with a level ridge away from the stairs', () => {
    for (const [x, z] of [
      [18.656, 92.287],
      [27.248, 94.783],
    ]) {
      for (const d of [-1.4, 0, 1.4]) {
        expect(roofAt(x - 0.272 * d, z + 0.962 * d, true)).toBeCloseTo(7.2, 2)
      }
      for (const side of [-1, 1]) {
        const slope = roofAt(x + side * 0.87, z + side * 0.246)
        expect(slope).toBeGreaterThan(5.6)
        expect(slope).toBeLessThan(5.9)
      }
    }
    expect(roofAt(23.2, 92.9)).toBeCloseTo(4.4)
  })

  it('shows the courtyard glazing, door and transom in front of their walls', () => {
    expect(hit(16.7, 1, 'agora')).toEqual({ distance: expect.closeTo(80.57, 2), color: 0x83b4bf })
    expect(hit(39.5, 1, 'agora')).toEqual({ distance: expect.closeTo(83.35, 2), color: 0x4e8794 })
    expect(hit(39.5, 3.2, 'agora')).toEqual({ distance: expect.closeTo(83.35, 2), color: 0x9ccbd2 })
  })

  it('retains the low canopy, door, tall opening and upper glazing on the parking side of 03', () => {
    expect(roofAt(70.812, 125.199)).toBeCloseTo(4.4)
    expect(roofAt(74, 124.2)).toBeUndefined()
    expect(roofAt(73, 130.68)).toBeUndefined()
    expect(hit(67.44, 1, 'parking')).toEqual({ distance: expect.closeTo(126.059, 2), color: 0x4e8794 })
    expect(hit(68.11, 1, 'parking')?.distance).toBeCloseTo(128.362, 2)
    for (const [x, y] of [
      [78.6, 5],
      [77.4, 9.5],
      [77.4, 14],
    ]) {
      expect(hit(x, y, 'parking')?.color).toBe(0x83b4bf)
    }
  })

  it('shows the lower slab through the 03 atrium while the surrounding floors rise', () => {
    for (const cut of [4.4, 7.4, 10.4]) {
      expect(hit(65, 150, 'above', true, cut + 0.005)?.distance).toBeCloseTo(cut)
      expect(hit(58.596, 154.792, 'above', true, cut + 0.005)?.distance).toBeCloseTo(4.4)
      expect(hit(70.812, 125.199, 'above', true, cut + 0.005)?.distance).toBeCloseTo(4.4)
    }
  })

  it('follows both 04 flights and the open guards either side of the Agora stairs', () => {
    expect(roofAt(13.94, 46.21, true)).toBeCloseTo(2.642, 2)
    expect(roofAt(5.98, 45.66, true)).toBeCloseTo(4.891, 2)
    expect(roofAt(22, 81.99, true)).toBeCloseTo(5.5)
    expect(roofAt(30, 84.273, true)).toBeCloseTo(5.5)
    // The apron must leave both short slab returns under the guards intact.
    expect(roofAt(19.1, 81)).toBeCloseTo(4.4)
    expect(roofAt(33.5, 85.1)).toBeCloseTo(4.4)
    expect(hit(22, 5, 'agora')?.distance).toBeCloseTo(82, 2)
    expect(hit(22.07, 5, 'agora')?.distance ?? Infinity).toBeGreaterThan(83)
  })

  it('shows the two curved flights, landing and frontage above the smoothed terrain without filling the circle', () => {
    expect(roofAt(26, 70)).toBeUndefined()
    // Walk the centreline from the court to the Bookstore. Both the depth
    // pass and the visible model must follow each step, without a roof above.
    const heights = new Set<number>()
    for (let i = 0; i <= 48; i++) {
      const d = 7.7 - 0.3 * i
      const x = 25.97 + 0.267 * d
      const z = 83.44 - 0.9637 * d
      const height = roofAt(x, z)
      if (i < 48) {
        expect(roofAt(x, z, true)).toBe(height)
        if (height !== undefined) heights.add(height)
      } else expect(height).toBeCloseTo(4.4)
    }
    expect([...heights]).toEqual(Array.from({ length: 34 }, (_, i) => expect.closeTo(((i + 1) * 4.4) / 35, 2)))
    expect(roofAt(26, 83.4, true)).toBeCloseTo(2.514)
    expect(indices.subarray(common, solidEnd).some((index) => positions[index * 3 + 1] === 0)).toBe(false)
  })
})

describe('slope of a walk', () => {
  it('reads an even grade, its climb and its direction', () => {
    const ramp: GroundHeight = (at) => 700 + along(at) * 0.08
    const up = walkProfile(north(100), ramp)
    expect(up.metres).toBeCloseTo(100, 0)
    expect(up.climb).toBeGreaterThan(7.4)
    expect(up.descent).toBe(0)
    expect(up.steepest?.grade).toBeCloseTo(8, 0)
    const down = walkProfile([...north(100)].reverse(), ramp)
    expect(down.climb).toBe(0)
    expect(down.steepest?.grade).toBeCloseTo(-8, 0)
  })
  it('does not add up the LiDAR’s own noise', () => {
    const noisy: GroundHeight = (at) => 700 + 0.04 * Math.sin(along(at))
    const flat = walkProfile(north(400), noisy)
    expect(flat.climb).toBe(0)
    expect(flat.points.every((p) => slopeClass(p.grade) === 'gentle')).toBe(true)
  })
  it('leaves an unmeasured stretch empty instead of bridging it', () => {
    const roofed: GroundHeight = (at) => (along(at) > 40 && along(at) < 60 ? null : 700)
    const { points, measured, metres } = walkProfile(north(100), roofed)
    expect(metres - measured).toBeGreaterThan(18)
    expect(slopeRuns(points).map((r) => r.slope)).toEqual(['gentle', 'unmeasured', 'gentle'])
  })
  it('keeps two legs of a trip on one axis', () => {
    const leg = walkProfile(north(50), (at) => 700 + along(at) * 0.1)
    const both = joinProfiles([leg, leg])
    expect(both.metres).toBeCloseTo(leg.metres * 2)
    expect(both.climb).toBeCloseTo(leg.climb * 2)
    expect(both.points.at(-1)!.distance).toBeCloseTo(both.metres)
    expect(joinProfiles([]).points).toEqual([])
  })
  it('classes grades at the accessible-design breaks and keys every class', () => {
    expect([0, -4.9, 5, 8.4, -13, null].map(slopeClass)).toEqual([
      'gentle',
      'gentle',
      'ramp',
      'steep',
      'very-steep',
      'unmeasured',
    ])
    expect(slopeLegend()).toHaveLength(4)
    expect([10, 72 * 5].map(walkingMinutes)).toEqual([1, 5])
  })
  it('covers the whole walking network', () => {
    const { lines, metres, steepest } = networkSlopes(network, heightAt)
    const original = networkSlopes({ walks: network.walks }, heightAt)
    expect(metres).toEqual(original.metres)
    expect(steepest).toEqual(original.steepest)
    const bend = network.curves.get('e0102')!
    const coloured = lines.features.filter((f) => f.properties.id === 'L07').flatMap((f) => f.geometry.coordinates)
    for (const point of bend) expect(coloured).toContainEqual(point)
    const drawn = Object.values(metres).reduce((a, b) => a + b, 0)
    const mapped = network.walks.edges.reduce((sum, e) => sum + (e.sourceRoute ? e.lengthMetres : 0), 0)
    expect(drawn / mapped).toBeCloseTo(1, 2)
    expect(metres.unmeasured / drawn).toBeLessThan(0.08)
    expect(new Set(lines.features.map((f) => f.properties.id))).toEqual(
      new Set(network.choices.filter((id) => id !== 'P01')),
    )
    expect(steepest.get('L12')).toBeLessThan(12)
  })
})

describe('Forestry Laboratory CAD exterior', () => {
  const { drawing, hit } = exteriorHits('lab-exterior.bin')

  it('covers both floor plans, including every visitor stop, and steps down beyond the offices', () => {
    const base = storeyElevation('11-1')
    for (const { at, level, id } of destinations.filter((d) => d.level.startsWith('11-'))) {
      expect(hit(...at, 'above')?.distance, id).toBeGreaterThan(storeyElevation(level) - base)
    }
    expect(hit(2, -12, 'above')?.distance).toBeCloseTo(7.09)
    // The lab roof falls away from the greenhouse, over the flat top that Level 2 shows.
    expect(hit(-4, 5, 'above')?.distance).toBeCloseTo(7.03, 1)
    expect(hit(9, 5, 'above')?.distance).toBeCloseTo(4.87, 1)
    expect(hit(2, 5, 'above', false, 4)?.distance).toBeCloseTo(3.88)
    expect(hit(2, -12, 'above')?.color).toBe(0xc6dbe1)
    expect(hit(2, 5, 'above')?.color).toBe(0xb6cfd9)
    expect(hit(-9, -15, 'above')).toBeUndefined()
    expect(hit(-10, 5, 'above')!.distance).toBeGreaterThan(hit(-14, 5, 'above')!.distance)
    expect(hit(-10, 5, 'above', false, 4)?.distance).toBeCloseTo(3.88)
    expect(drawing.indices.subarray(drawing.common).some((i) => drawing.positions[i * 3 + 1] === 0)).toBe(false)
  })
})

describe('Northern Sport Centre CAD exterior', () => {
  const { drawing, hit } = exteriorHits('sport-exterior.bin')
  const base = storeyElevation('14-1')

  it('uses the campus roof palette on the central spine and curved hall crowns', () => {
    expect(hit(0, 7, 'above')?.color).toBe(0xc6dbe1)
    for (const x of [-40, 25]) expect(hit(x, 7, 'above')?.color).toBe(0xb6cfd9)
  })

  it('covers the named stops on each floor and both projecting stair bays', () => {
    const stops = destinations.filter((stop) => stop.level.startsWith('14-'))
    expect(stops.some((stop) => stop.id === '14-304')).toBe(true)
    for (const { at, level, id } of stops) {
      const roof = hit(at[0], at[1], 'above')
      expect(roof?.distance, id).toBeGreaterThan(storeyElevation(level) - base)
    }
    for (const x of [-71, 46]) expect(hit(x, 7, 'above')?.distance).toBeCloseTo(12)
    expect(hit(-23, 62, 'above')?.distance).toBeCloseTo(7.8)
    expect(hit(-23, 62, 'above', false, 7)).toBeUndefined()
  })

  it('keeps both halls open below the roof and the wall skirt below terrain', () => {
    const { indices, common, solidEnd, positions } = drawing
    const visible = indices.subarray(common, solidEnd)
    expect(visible.some((index) => positions[index * 3 + 1] === 0)).toBe(false)
    // Without the buried part of the end walls in the depth mask, a strip
    // of terrain runs between the visible wall and the court in 3D.
    for (const end of [-72.22, 47.4]) {
      expect(visible.some((i) => Math.abs(positions[i * 3] - end) < 0.01 && positions[i * 3 + 1] === 4)).toBe(true)
    }
    for (const x of [-40, 25]) {
      expect(hit(x, 7, 'above')?.distance).toBeGreaterThan(hit(x, 30, 'above')!.distance)
      for (const level of ['14-2', '14-3'] as const)
        expect(hit(x, 7, 'above', false, storeyElevation(level) - base)?.distance).toBeCloseTo(-0.12)
    }
    expect(hit(0, 7, 'above', false, storeyElevation('14-3') - base)?.distance).toBeCloseTo(3.88)
  })

  it('shows the muted court markings on Lower through both upper cutaways', () => {
    for (const level of ['14-2', '14-3'] as const) {
      const cut = storeyElevation(level) - base
      for (const [x, z, color] of [
        [-41, 6.2, 0xeaf2f1],
        [-41, 7.1, 0xe0b868],
        [-41, 10, 0x8eb9ad],
        [27, 7, 0xeaf2f1],
        [25, 9, 0xcdbd9b],
      ]) {
        const floor = hit(x, z, 'above', false, cut)
        expect(floor?.distance).toBeCloseTo(-0.12)
        expect(floor?.color).toBe(color)
      }
    }
  })

  it('gives the Sport Centre walls that reach the ground round it', () => {
    const { geometry } = json('unbc-187677.geojson') as GeoJSON.Feature<GeoJSON.Polygon>
    const ground = geometry.coordinates[0].map(heightAt).filter((h) => h !== null)
    expect(ground.length).toBeGreaterThan(10)
    expect(Math.min(...ground)).toBeGreaterThan(base - SPORT_SKIRT)
  })
})

it('follows measured downhill grade only at the feet of full campus walls in the photo model', () => {
  const shell = decodeOpenIndoorDrawing(gunzipSync(read('campus-exterior.bin')))
  const { positions, indices, common } = shell
  const frame = venueFrame('main', fitCampus(original))
  const grades = (ground: GroundHeight) => photoWallBases(shell, frame.at, ground, grid.floor1, storeyElevation('2'))
  expect(grades(() => null).size).toBe(0)
  expect(grades(() => grid.floor1 + 1).size).toBe(0)
  const low = grades(heightAt)
  const exterior = new Set(indices.subarray(0, common))
  let front = 0
  for (const [index, height] of low) {
    const i = index * 3
    expect(exterior.has(index)).toBe(true)
    expect(positions[i + 1]).toBe(0)
    expect(height).toBeLessThan(grid.floor1)
    if (positions[i + 2] < -70 && positions[i] > 35 && height < grid.floor1 - 2) front++
  }
  expect(front).toBeGreaterThan(0)
  const all = grades(() => grid.floor1 - 2)
  for (let i = 0; i < common; i += 3) {
    const face = indices.subarray(i, i + 3)
    if (face.every((index) => positions[index * 3 + 1] < 1)) expect(face.some((index) => all.has(index))).toBe(false)
  }
})
