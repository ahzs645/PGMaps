/**
 * An open floor with the outside as it is drawn now. No DOM and no map.
 *
 * The drawings of Floors 2 to 4 have a copy of what stands beside their rooms, such as the glazed walk, the pyramids and
 * the railings: `prepare-exterior.py` took it from the first exterior. `outside/` draws those anew. Without this, both
 * show as soon as a floor is open. The groups marked `whole` take the place of their copy.
 *
 * The closed exterior is cut at the open floor's height. A building without that floor can have a roof higher than
 * that. It stays whole: `withoutFloor` has where, and what of the closed exterior is over the cut there is drawn too.
 */
import type { IndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import ground from './campus-ground.json'
import type { Floor, Outline } from './campus'
import { storeyElevation, type OwnMaterials } from './mapFloors'
import { cutTriangles, emptyShell, fromPlan, join, withOutside, type Look, type OutsideGroup } from './outside'
import type { FloorDetails } from './roomAreas'
import { holds, split, turned, type Point } from './shellSurfaces'

type Exterior = Outline & { common: number; solidEnd: number }
type Drawing = IndoorDrawing & { details?: FloorDetails }

/** Metres above Floor 1 of the walk outside Floor 2. */
const DECK = 4.4

/** A flat convex area of the main plan. */
type Area = readonly (readonly [x: number, z: number])[]
const agora: Area = [
  [-33, 46.5],
  [-4, 40.8],
  [18, 55],
  [10.5, 93.9],
  [-17, 101.5],
]
const conferenceCentre: Area = [
  [-95, 104],
  [-17, 101.5],
  [10.5, 93.9],
  [24, 96],
  [24, 175],
  [-95, 175],
]
const teachingLearning: Area = [
  [25, -112],
  [95, -112],
  [95, -57],
  [41, -57],
  [25, -64],
]
const diningHall: Area = [
  [40, 60],
  [88, 60],
  [88, 97],
  [66, 100.8],
  [40, 104],
]
/** Where a building, or a wing of one, has nothing on a floor. No room of the floor may lie in one of these (a test). */
export const withoutFloor: Partial<Record<Floor, readonly Area[]>> = {
  '3': [
    agora,
    teachingLearning,
    diningHall,
    // The way from 08 to 10.
    [
      [-20.3, -148.3],
      [-12, -146.3],
      [-4, -140],
      [-4, -131.5],
      [-19, -133],
    ],
    [
      [-12.3, -132.4],
      [-9.4, -132.4],
      [-9.4, -127.5],
      [-10.7, -127.5],
    ],
    // The Library's lower roof, to the east.
    [
      [78.3, -16.5],
      [90, -13.5],
      [80, 26],
      [67.5, 22.5],
    ],
  ],
  '4': [
    agora,
    conferenceCentre,
    teachingLearning,
    diningHall,
    // The bridge from 04 to 08.
    [
      [-34.6, -68.3],
      [-10.8, -75],
      [-10, -71.2],
      [-33.3, -64.5],
    ],
    [
      [72.5, -26.5],
      [83, -23.5],
      [70, 24.5],
      [60, 21],
    ],
  ],
}
/** Each one's planes, positive inside it. */
const planesOf = (area: Area) => {
  const way = turned(area.map((p) => [...p]))
  return area.map(([ax, az], i) => {
    const [bx, bz] = area[(i + 1) % area.length]
    const run = Math.hypot(bx - ax, bz - az)
    return ([x, , z]: Point) => (way * ((bx - ax) * (z - az) - (bz - az) * (x - ax))) / run
  })
}
/** The part of a flat shape inside the planes. */
const inside = (shape: Point[], planes: ((p: Point) => number)[]) =>
  planes.reduce<Point[]>((rest, plane) => (rest.length > 2 ? split(rest, plane)[0] : rest), shape)

/** A triangle by its three corners together, to the centimetre and in any order. One number, as a floor has 150,000. */
function keyOf({ positions: p, indices }: Pick<Outline, 'positions' | 'indices'>, i: number) {
  const [a, b, c] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
  const sum = (k: number) => Math.round(p[a + k] * 100) + Math.round(p[b + k] * 100) + Math.round(p[c + k] * 100)
  return ((sum(0) + 1e5) * 2e5 + sum(2) + 1e5) * 2e4 + sum(1) + 1e4
}

/** What was cut, by its corners. One exterior serves every floor. */
const known = new WeakMap<Outline, Map<Look, Map<number, Point[][]>>>()
function cutOut(exterior: Exterior, groups: readonly OutsideGroup[], look: Look) {
  let looks = known.get(exterior)
  if (!looks) known.set(exterior, (looks = new Map()))
  let cut = looks.get(look)
  if (!cut) {
    cut = new Map([...cutTriangles(exterior, groups, look)].map(([i, rest]) => [keyOf(exterior, i), rest]))
    looks.set(look, cut)
  }
  return cut
}

/** The closed exterior, with the name of what each corner is made of where the look has materials. */
export type ClosedFaces = Pick<Outline, 'positions' | 'colors' | 'indices'> & { material?: (index: number) => string }

/** The drawing of a floor for `mainFloorScene`, and the materials of what it was given. */
export function withOutsideNow<T extends Drawing>(
  drawing: T,
  floor: Floor,
  exterior: Exterior,
  all: readonly OutsideGroup[],
  look: Look,
  /** The closed exterior as it is drawn, for the buildings without this floor. */
  closed?: ClosedFaces,
): { drawing: T; own?: OwnMaterials } {
  const { details } = drawing
  const mesh = details?.mesh
  const groups = all.filter(({ whole }) => whole)
  if (!mesh || !groups.length || floor === 'B' || floor === '1') return { drawing }
  const cut = cutOut(exterior, groups, look)
  /** The closed exterior is drawn up to here on this floor, and shows what is lower. */
  const from = storeyElevation(floor) - ground.floor1

  const { indices: old } = mesh
  const kept: number[] = []
  const points: number[] = []
  const tints: number[] = []
  const added: number[] = []
  const materials: string[] = []
  const first = mesh.positions.length / 3
  const put = (shape: readonly Point[], rgb: ArrayLike<number>, material: string) => {
    const start = first + points.length / 3
    for (const spot of shape) {
      points.push(...spot)
      tints.push(rgb[0], rgb[1], rgb[2])
      materials.push(material)
    }
    for (let k = 1; k + 1 < shape.length; k++) added.push(start, start + k, start + k + 1)
  }
  const ends = [mesh.common, mesh.solidEnd, details.depth ?? 0]
  const moved = [0, 0, 0]
  const feet = groups.filter((group) => group.feet)
  /** Whether a triangle is one of theirs, `base` being the drawing's height. The closed exterior has the deck there. */
  const isFoot = ({ positions, indices }: Pick<Outline, 'positions' | 'indices'>, base: number, i: number) => {
    const corners = [0, 1, 2].map((k) => 3 * indices[i + k])
    if (Math.max(...corners.map((v) => positions[v + 1])) + base < DECK - 0.005) return false
    const middle = [0, 2].map((c) => corners.reduce((sum, v) => sum + positions[v + c], 0) / 3)
    return feet.some((group) => holds(group.feet!, ...fromPlan(group, middle)))
  }
  const areas = closed ? (withoutFloor[floor] ?? []).map(planesOf) : []
  const cornersOf = ({ positions, indices }: Pick<Outline, 'positions' | 'indices'>, i: number) =>
    [0, 1, 2].map((k): Point => {
      const v = 3 * indices[i + k]
      return [positions[v], positions[v + 1], positions[v + 2]]
    })
  /** Whether a triangle is over the cut where the closed exterior stays whole. */
  const isUnder = (i: number) => {
    const corners = cornersOf(mesh, i)
    if (Math.max(...corners.map(([, y]) => y)) < from - 0.005) return false
    const middle = [0, 1, 2].map((k) => (corners[0][k] + corners[1][k] + corners[2][k]) / 3) as Point
    return areas.some((planes) => planes.every((plane) => plane(middle) > 0))
  }
  // By number, as others count the drawing's own triangles.
  const plates: number[] = []
  for (let i = 0; i < drawing.indices.length; i += 3) if (isFoot(drawing, from, i)) plates.push(i)
  for (let i = 0; i < old.length; i += 3) {
    const rest = isFoot(mesh, 0, i) || isUnder(i) ? [] : cut.get(keyOf(mesh, i))
    if (rest) for (const shape of rest) put(shape, mesh.colors.subarray(3 * old[i], 3 * old[i] + 3), '')
    else kept.push(old[i], old[i + 1], old[i + 2])
    ends.forEach((end, k) => {
      if (i + 3 <= end) moved[k] = kept.length
    })
  }
  if (kept.length === old.length && !areas.length) return { drawing }

  const now = withOutside(emptyShell(), groups, look)
  for (let i = 0; i < now.indices.length; i += 3) {
    let [above] = split(cornersOf(now, i), ([, y]) => y - from)
    if (above.length < 3) continue
    const middle = [0, 1, 2].map((k) => above.reduce((sum, p) => sum + p[k], 0) / above.length) as Point
    // The closed exterior brings its own.
    if (areas.some((planes) => planes.every((plane) => plane(middle) > 0))) above = []
    put(above, now.colors.subarray(3 * now.indices[i], 3 * now.indices[i] + 3), now.own.materials[now.indices[i]])
  }
  if (closed && areas.length)
    for (let i = 0; i < closed.indices.length; i += 3) {
      const corners = cornersOf(closed, i)
      if (Math.max(...corners.map(([, y]) => y)) <= from) continue
      const index = closed.indices[i]
      // The areas share no more than their sides.
      for (const planes of areas) {
        const shape = inside(corners, [([, y]) => y - from, ...planes])
        if (shape.length > 2)
          put(shape, closed.colors.subarray(3 * index, 3 * index + 3), closed.material?.(index) ?? '')
      }
    }
  return {
    drawing: {
      ...drawing,
      details: {
        ...details,
        overhead: [...details.overhead, ...plates],
        ...(details.depth === undefined ? {} : { depth: moved[2] }),
        mesh: {
          ...mesh,
          positions: join(mesh.positions, points),
          colors: join(mesh.colors, tints),
          // With the parts that every floor shows, before the seats and steps.
          indices: Uint32Array.from([...kept.slice(0, moved[0]), ...added, ...kept.slice(moved[0])]),
          common: moved[0] + added.length,
          solidEnd: moved[1] + added.length,
        },
      },
    },
    own: { first: drawing.positions.length / 3 + first, materials },
  }
}
