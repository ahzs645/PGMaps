import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { buildingParts, partAt, standsWhole } from './buildingParts'
import type { Campus, Floor } from './campus'
import ground from './campus-ground.json'
import buried from './buried-walls.json'
import { hideWalls, plainShell, type ShellWalls } from './exteriorShell'
import { GAPS_BEHIND } from './floorMesh'
import { withOutsideNow } from './floorOutside'
import { beside, besideWell, edgePoints, evened, floorSurround } from './floorSurround'
import { groundReader } from './campusGround'
import { gradedHeight, readGrade } from './groundLimits'
import {
  exteriorCut,
  exteriorWalls,
  fallbackGround,
  mainFloorScene,
  RAISED_FLOOR,
  storeyElevation,
  venueFrame,
} from './mapFloors'
import { outsideOf } from './outsideGroups'
import { readDetails } from './roomAreas'

/**
 * Goes round every open floor and looks at the outside wall under it from outside and above. The floor is drawn after
 * the ground, into a depth of its own, so whatever it has there that no wall hides shows in front of the wall or of the
 * ground: the fill under a raised floor, the side of a stairwell, the rim of a slab.
 */
const read = (name: string) => readFileSync(new URL('./' + name, import.meta.url))
const tiles = unzipSync(read('../../../scripts/indoor-maps/visitor.zip'), {
  filter: ({ name }) => /^assets\/[1-4]-.*\.bin$/.test(name),
})
const directory: Campus['directory'] = { count: 0, get: () => undefined, search: () => [], pick: () => undefined }
const shell = hideWalls(
  plainShell(
    decodeOpenIndoorDrawing(gunzipSync(read('campus-exterior.bin'))),
    JSON.parse(read('exterior-walls.json').toString()) as ShellWalls,
  ),
  buried,
)
/** How far down the walls go. */
const foot = fallbackGround.foot - ground.floor1
/** The plan's own metres, with the heights over Floor 1. */
const frame = {
  ...venueFrame('main', fitCampus(original)),
  metre: 1,
  put: (x: number, z: number, height: number): [number, number, number] => [x, z, height - ground.floor1],
  write(out: Float32Array | number[], at: number, x: number, z: number, height: number) {
    out[at] = x
    out[at + 1] = z
    out[at + 2] = height - ground.floor1
  },
}

const survey = groundReader(ground, new Uint8Array(read('campus-ground.bin')))
const grade = readGrade(read('campus-grade.bin'))
/** The ground as the map draws it, and none where nobody measured. */
const outdoors = (at: readonly [number, number]) => gradedHeight(grade, at[0], at[1], survey(at) ?? 0)

type Spot = readonly [x: number, z: number, height: number]
interface Face {
  corners: readonly [Spot, Spot, Spot]
  /** Drawn in colour, or only to hide what is behind it. */
  kind: 'floor' | 'fill' | 'hides' | 'wall' | 'earth'
}
/** The faces by square metre of the plan. */
function byPlace(faces: readonly Face[]) {
  const squares = new Map<number, Face[]>()
  const key = (x: number, z: number) => (Math.floor(x) + 500) * 2000 + Math.floor(z) + 1000
  for (const face of faces) {
    const [xs, zs] = [0, 1].map((k) => face.corners.map((c) => c[k]))
    for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++)
      for (let z = Math.floor(Math.min(...zs)); z <= Math.max(...zs); z++) {
        const at = key(x, z)
        const own = squares.get(at)
        if (own) own.push(face)
        else squares.set(at, [face])
      }
  }
  const near = (from: Spot, way: Spot, far: number) => {
    const found = new Set<Face>()
    for (let t = 0; t <= far; t += 0.25)
      for (const face of squares.get(key(from[0] + way[0] * t, from[1] + way[1] * t)) ?? []) found.add(face)
    return found
  }
  /** The first face on a line of sight that is no higher than `top`, and how far along it is. */
  const first = (from: Spot, way: Spot, far: number, top = Infinity) => {
    let [least, face]: [number, Face | undefined] = [far, undefined]
    let last: number | undefined
    for (let t = 0; t <= least + 0.25; t += 0.25) {
      const at = key(from[0] + way[0] * t, from[1] + way[1] * t)
      if (at === last) continue
      last = at
      for (const other of squares.get(at) ?? []) {
        const own = meets(other.corners, from, way)
        if (own !== undefined && own > 0 && own < least && from[2] + way[2] * own < top) [least, face] = [own, other]
      }
    }
    return { least, face }
  }
  return { near, first }
}
/** How far along a line of sight a face is. */
function meets([a, b, c]: Face['corners'], from: Spot, way: Spot) {
  const minus = (p: Spot, q: Spot) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]] as const
  const cross = (p: Spot, q: Spot) =>
    [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]] as const
  const dot = (p: Spot, q: Spot) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
  const [e, f, s] = [minus(b, a), minus(c, a), minus(from, a)]
  const p = cross(way, f)
  const size = dot(e, p)
  if (Math.abs(size) < 1e-9) return undefined
  const u = dot(s, p) / size
  const q = cross(s, e)
  const v = dot(way, q) / size
  if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) return undefined
  return dot(f, q) / size
}

function facesOf(floor: Floor) {
  const tile = tiles[Object.keys(tiles).find((path) => path.startsWith('assets/' + floor + '-'))!]
  const details = readDetails(
    read('floor-details-' + floor + '.bin'),
    createHash('sha256').update(tile).digest('hex'),
    [],
  )
  const { drawing } = withOutsideNow(
    { ...decodeOpenIndoorDrawing(gunzipSync(tile)), details },
    floor,
    shell,
    outsideOf('main'),
    'simple',
    true,
  )
  const scene = mainFloorScene(floor, drawing, directory, frame, false)
  const faces: Face[] = []
  const { positions: p, indices, depth = 0, plain } = scene
  const spot = (from: ArrayLike<number>, at: number): Spot => [from[at], from[at + 1], from[at + 2]]
  for (let i = 0; i < plain; i += 3) {
    const [a, b, d] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
    faces.push({ corners: [spot(p, a), spot(p, b), spot(p, d)], kind: i < depth ? 'hides' : 'floor' })
  }
  const walls = exteriorWalls(shell, frame, floor, scene)
  for (let i = 0; i < walls.length; i += 9)
    faces.push({ corners: [spot(walls, i), spot(walls, i + 3), spot(walls, i + 6)], kind: 'wall' })
  const pieces = edgePoints(floor)
  const heights = pieces.map((piece) => piece.map((point) => outdoors(frame.at(...beside(point)))) as [number, number])
  const { vertices, sides, hides } = floorSurround(
    frame,
    floor,
    false,
    pieces,
    evened(pieces, heights, (point) => besideWell(floor, point)),
  )
  for (let i = 0; i < vertices.length; i += 18)
    faces.push({
      corners: [spot(vertices, i), spot(vertices, i + 6), spot(vertices, i + 12)],
      kind: i < 6 * sides ? 'earth' : i < 6 * hides ? 'hides' : 'fill',
    })
  return faces
}

const PITCHES = [35, 60].map((d) => (d * Math.PI) / 180)
/** What shows under the floor, by building and kind, and how many of the lines of sight meet it. */
function look(floor: Floor) {
  const { near } = byPlace(facesOf(floor))
  const level = storeyElevation(floor) - ground.floor1
  const found: Record<string, number> = {}
  for (const [a, b] of edgePoints(floor)) {
    const { out, up = 0 } = a
    const top = level + up
    for (const along of [0.25, 0.75]) {
      const [x, z] = [a.x + (b.x - a.x) * along, a.z + (b.z - a.z) * along]
      const part = partAt(x - out[0], z - out[1])
      if (standsWhole(part, floor)) continue
      for (const pitch of PITCHES)
        for (let down = 0.05; down < 1.6; down += 0.15) {
          const [flat, fall] = [Math.cos(pitch), Math.sin(pitch)]
          const way: Spot = [-out[0] * flat, -out[1] * flat, -fall]
          const away = 2.5 / flat
          const from: Spot = [x - way[0] * away, z - way[1] * away, top - down - way[2] * away]
          let first: Face | undefined
          let least = Infinity
          for (const face of near(from, way, away + 1.5 / flat)) {
            const t = meets(face.corners, from, way)
            // The earth is seen from inside only.
            if (t === undefined || t < 0 || face.kind === 'earth') continue
            // What only hides is drawn a little nearer, and it wins where the two are in one plane.
            const own =
              face.kind === 'hides' || face.kind === 'wall'
                ? t - 0.004
                : face.kind === 'fill'
                  ? t + GAPS_BEHIND / 1000
                  : t
            if (own < least) [least, first] = [own, face]
          }
          if (!first || first.kind === 'hides' || first.kind === 'wall' || from[2] + way[2] * least > top - 0.1)
            continue
          const what = `${buildingParts[part].id} ${first.kind}`
          found[what] = (found[what] ?? 0) + 1
        }
    }
  }
  return found
}

/** More than the rise of a tread, in metres: the floor goes on at another height. */
const RISE = 0.3
/** Between two of the places looked at, in metres. */
const APART = 0.5
const cell = (x: number, z: number) => Math.floor(x) + ' ' + Math.floor(z)
/** Whether a place is inside the outline of a floor, which goes round it in closed lines. */
function inside(edges: ReturnType<typeof edgePoints>, x: number, z: number) {
  let odd = false
  for (const [a, b] of edges) if (a.z > z !== b.z > z && x < a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z)) odd = !odd
  return odd
}
/** The exterior, of which an open floor keeps what is lower than its slab. */
const outsideFaces = Array.from({ length: shell.indices.length / 3 }, (_, i): Face => {
  const at = [0, 1, 2].map((k) =>
    shell.positions.subarray(3 * shell.indices[3 * i + k], 3 * shell.indices[3 * i + k] + 3),
  )
  // A wall that ends at Floor 1 goes on down into the ground. A slab there does not.
  const wall = at.some(([, y]) => y !== at[0][1])
  const [a, c, d] = at.map(([x, y, z]): Spot => [x, z, wall ? y || foot : y])
  return { corners: [a, c, d], kind: 'wall' }
})
const exterior = byPlace(outsideFaces)

/** The stairwells, shafts and halls of a floor from above, all round: where nothing of the building is behind them, the grass shows. */
function lookDown(floor: Floor) {
  const floors = byPlace(facesOf(floor))
  const level = storeyElevation(floor) - ground.floor1
  const cut = exteriorCut(floor)! - ground.floor1
  /** From the eye to under Floor 1: the hall of 10 goes down through all the floors. */
  const deep = level + 9
  const edges = edgePoints(floor)
  const found: Record<string, number> = {}
  const spots: string[] = []
  const [xs, zs] = [edges.map(([a]) => a.x), edges.map(([a]) => a.z)]
  const [west, north] = [Math.min(...xs) + APART / 2, Math.min(...zs) + APART / 2]
  const [east, south] = [Math.max(...xs), Math.max(...zs)]
  const down: Spot = [0, 0, -1]
  /** By the outside walls a line of sight goes out over the ground. */
  const outline = edges.map(([{ x, z }]) => [x, z] as const)
  const close = new Set(
    outline.flatMap(([x, z]) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((k) => cell(x + i, z + k)))),
  )
  const rim = (x: number, z: number) =>
    close.has(cell(x, z)) && outline.some((o) => Math.hypot(x - o[0], z - o[1]) < 1.2)
  /** What is underfoot at each place indoors, and none where nothing is. */
  const under = new Map<string, number>()
  const places: { x: number; z: number; i: number; k: number; part: number; top: number }[] = []
  for (let k = 0; north + k * APART < south; k++) {
    const z = north + k * APART
    const row = edges.filter(([a, b]) => a.z > z !== b.z > z)
    for (let i = 0; west + i * APART < east; i++) {
      const x = west + i * APART
      if (!inside(row, x, z) || rim(x, z)) continue
      const part = partAt(x, z)
      if (standsWhole(part, floor)) continue
      const top = level + (floor === '1' && ['08', '10'].includes(buildingParts[part].id) ? RAISED_FLOOR : 0)
      const above: Spot = [x, z, top + 3]
      // A court or a terrace is open to the sky.
      if (![...exterior.near(above, down, 0)].some((f) => (meets(f.corners, above, down) ?? 0) < -0.2)) continue
      const depths = [...floors.near(above, down, 0)]
        .map((f) => meets(f.corners, above, down) ?? 0)
        .filter((t) => t > 2.9)
      under.set(i + ' ' + k, top + 3 - Math.min(...depths))
      places.push({ x, z, i, k, part, top })
    }
  }
  for (const { x, z, i, k, part, top } of places) {
    // Only where the floor ends, or goes on at another height.
    const own = under.get(i + ' ' + k)!
    const beside = [-1, 0, 1].flatMap((di) => [-1, 0, 1].map((dk) => under.get(i + di + ' ' + (k + dk)) ?? own))
    if (Number.isFinite(own) && beside.every((h) => Math.abs(h - own) < RISE)) continue
    let open = 0
    for (const angle of [90, 45])
      for (let turn = 0; turn < (angle === 90 ? 1 : 8); turn++) {
        const [pitch, round] = [(angle * Math.PI) / 180, (turn * Math.PI) / 4]
        const flat = Math.cos(pitch)
        const way: Spot = [flat * Math.cos(round), flat * Math.sin(round), -Math.sin(pitch)]
        const back = 3 / -way[2]
        const from: Spot = [x - way[0] * back, z - way[1] * back, top + 3]
        const { least, face } = floors.first(from, way, deep / -way[2])
        // Over the floor, what hides stands for the ground in front of the building.
        if (face && ((face.kind !== 'hides' && face.kind !== 'wall') || from[2] + way[2] * least > top - 0.3)) continue
        // Elsewhere the exterior shows, which was drawn before and is cut at the floor.
        if (!exterior.first(from, way, deep / -way[2], cut).face) open++
      }
    if (!open) continue
    const what = buildingParts[part].id
    found[what] = (found[what] ?? 0) + open
    spots.push([what, x.toFixed(1), z.toFixed(1), open].join(' '))
  }
  return { found, spots }
}

// Lines of sight that still meet something, of the tens of thousands on each floor. Most go through the few centimetres between a
// cut wall and the outside wall by a stair tower. Lower these when one is closed, and never raise them.
const LEFT = { '1': 7, '2': 7, '3': 133, '4': 117 }
// The same from above. Most are the stairs outdoors beside 07 and the bay windows of 04, where the grass is no fault.
const OPEN = { '1': 61, '2': 34, '3': 12, '4': 6 }
describe.each(['1', '2', '3', '4'] as const)('under open Floor %s', (floor) => {
  it('shows no part of the floor through or below the outside wall', () => {
    const found = look(floor)
    const all = Object.values(found).reduce((sum, count) => sum + count, 0)
    expect(all, JSON.stringify(found)).toBeLessThanOrEqual(LEFT[floor])
  }, 60_000)

  it('has something of the building behind every hole in it, seen from above', () => {
    const { found, spots } = lookDown(floor)
    const all = Object.values(found).reduce((sum, count) => sum + count, 0)
    // Each as building, x, z and how many of nine lines of sight meet nothing.
    expect(all, spots.join('\n')).toBeLessThanOrEqual(OPEN[floor])
  }, 60_000)
})
