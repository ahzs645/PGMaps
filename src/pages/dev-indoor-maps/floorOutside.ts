/**
 * An open floor with the outside as it is drawn now. No DOM and no map.
 *
 * The drawings of Floors 2 to 4 have a copy of what stands beside their rooms, such as the glazed walk, the pyramids and
 * the railings: `prepare-exterior.py` took it from the first exterior. `outside/` draws those anew. Without this, both
 * show as soon as a floor is open. The groups marked `whole` take the place of their copy.
 *
 * A building without that floor stays whole (`buildingParts.ts`), and the closed exterior draws all of it. The floor's
 * drawing then gives up what it has there.
 */
import type { IndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { runToCompletion } from '../dev-forestry-roads/cooperative'
import ground from './campus-ground.json'
import type { Floor, Outline } from './campus'
import { partAt, standsWhole } from './buildingParts'
import { storeyElevation, type OwnMaterials } from './mapFloors'
import {
  cutTriangleSteps,
  emptyShell,
  join,
  toPlan,
  withOutsideSteps,
  type Look,
  type OutsideGroup,
  type OwnFaces,
} from './outside'
import type { Shell } from './shellFaces'
import { PAUSE } from './pause'
import type { FloorDetails } from './roomAreas'
import { holds, split, type Point } from './shellSurfaces'

type Exterior = Outline & { common: number; solidEnd: number }
type Drawing = IndoorDrawing & { details?: FloorDetails }

/** Metres above Floor 1 of the walk outside Floor 2. */
const DECK = 4.4

/** A triangle by its three corners together, to the centimetre and in any order. One number, as a floor has 150,000. */
function keyOf({ positions: p, indices }: Pick<Outline, 'positions' | 'indices'>, i: number) {
  const [a, b, c] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
  const sum = (k: number) => Math.round(p[a + k] * 100) + Math.round(p[b + k] * 100) + Math.round(p[c + k] * 100)
  return ((sum(0) + 1e5) * 2e5 + sum(2) + 1e5) * 2e4 + sum(1) + 1e4
}

/** What was cut, by its corners. One exterior serves every floor. */
const known = new WeakMap<Outline, Map<Look, Map<number, Point[][]>>>()
function* cutOut(
  exterior: Exterior,
  groups: readonly OutsideGroup[],
  look: Look,
): Generator<void, Map<number, Point[][]>> {
  let looks = known.get(exterior)
  if (!looks) known.set(exterior, (looks = new Map()))
  let cut = looks.get(look)
  if (!cut) {
    cut = new Map([...(yield* cutTriangleSteps(exterior, groups, look))].map(([i, rest]) => [keyOf(exterior, i), rest]))
    looks.set(look, cut)
  }
  return cut
}

/** What `outside/` has in place of the copies. It is the same for every floor. */
type Redrawn = Shell & { own: OwnFaces }
const drawn = new WeakMap<readonly OutsideGroup[], Map<Look, Redrawn>>()
function* redrawn(all: readonly OutsideGroup[], groups: readonly OutsideGroup[], look: Look): Generator<void, Redrawn> {
  let looks = drawn.get(all)
  if (!looks) drawn.set(all, (looks = new Map()))
  let now = looks.get(look)
  if (!now) looks.set(look, (now = yield* withOutsideSteps(emptyShell(), groups, look)))
  return now
}

/** The drawing of a floor for `mainFloorScene`, and the materials of what it was given. */
export const withOutsideNow = <T extends Drawing>(
  drawing: T,
  floor: Floor,
  exterior: Exterior,
  all: readonly OutsideGroup[],
  look: Look,
  closed = false,
) => runToCompletion(outsideNowSteps(drawing, floor, exterior, all, look, closed))
export function* outsideNowSteps<T extends Drawing>(
  drawing: T,
  floor: Floor,
  exterior: Exterior,
  all: readonly OutsideGroup[],
  look: Look,
  /** Whether the closed exterior is drawn too, with the buildings without this floor. */
  closed = false,
): Generator<void, { drawing: T; own?: OwnMaterials }> {
  const { details } = drawing
  const mesh = details?.mesh
  const groups = all.filter(({ whole }) => whole)
  if (!mesh || !groups.length || floor === 'B' || floor === '1') return { drawing }
  const cut = yield* cutOut(exterior, groups, look)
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
  const feet = groups
    .filter((group) => group.feet)
    .map((group) => {
      const ring = group.feet!.map((at) => toPlan(group, at))
      const [xs, zs] = [ring.map(([x]) => x), ring.map(([, z]) => z)]
      return { ring, box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] }
    })
  /** Whether a triangle is one of theirs, `base` being the drawing's height. The closed exterior has the deck there. */
  const isFoot = ({ positions, indices }: Pick<Outline, 'positions' | 'indices'>, base: number, i: number) => {
    if (!feet.length) return false
    const [a, b, c] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
    if (Math.max(positions[a + 1], positions[b + 1], positions[c + 1]) + base < DECK - 0.005) return false
    const x = (positions[a] + positions[b] + positions[c]) / 3
    const z = (positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3
    return feet.some(({ ring, box }) => x > box[0] && x < box[1] && z > box[2] && z < box[3] && holds(ring, x, z))
  }
  const whole = (x: number, z: number) => closed && standsWhole(partAt(x, z), floor)
  const cornersOf = ({ positions, indices }: Pick<Outline, 'positions' | 'indices'>, i: number) =>
    [0, 1, 2].map((k): Point => {
      const v = 3 * indices[i + k]
      return [positions[v], positions[v + 1], positions[v + 2]]
    })
  /** Whether a triangle is where the closed exterior stays whole. */
  const isUnder = (own: Pick<Outline, 'positions' | 'indices'>, base: number, i: number) => {
    const [a, b, c] = [3 * own.indices[i], 3 * own.indices[i + 1], 3 * own.indices[i + 2]]
    const p = own.positions
    if (Math.max(p[a + 1], p[b + 1], p[c + 1]) + base < from - 0.005) return false
    return whole((p[a] + p[b] + p[c]) / 3, (p[a + 2] + p[b + 2] + p[c + 2]) / 3)
  }
  // By number, as others count the drawing's own triangles.
  const plates: number[] = []
  for (let i = 0; i < drawing.indices.length; i += 3) {
    if (i % PAUSE === 0) yield
    if (isFoot(drawing, from, i) || isUnder(drawing, from, i)) plates.push(i)
  }
  for (let i = 0; i < old.length; i += 3) {
    if (i % PAUSE === 0) yield
    const rest = isFoot(mesh, 0, i) || isUnder(mesh, 0, i) ? [] : cut.get(keyOf(mesh, i))
    if (rest) for (const shape of rest) put(shape, mesh.colors.subarray(3 * old[i], 3 * old[i] + 3), '')
    else kept.push(old[i], old[i + 1], old[i + 2])
    ends.forEach((end, k) => {
      if (i + 3 <= end) moved[k] = kept.length
    })
  }
  if (kept.length === old.length && !plates.length && !closed) return { drawing }

  const now = yield* redrawn(all, groups, look)
  const heights = now.positions
  for (let i = 0; i < now.indices.length; i += 3) {
    if (i % PAUSE === 0) yield
    const [a, b, c] = [3 * now.indices[i] + 1, 3 * now.indices[i + 1] + 1, 3 * now.indices[i + 2] + 1]
    if (Math.max(heights[a], heights[b], heights[c]) <= from + 1e-4) continue
    const [above] = split(cornersOf(now, i), ([, y]) => y - from)
    if (above.length < 3) continue
    const middle = [0, 1, 2].map((k) => above.reduce((sum, p) => sum + p[k], 0) / above.length) as Point
    // The closed exterior brings its own.
    if (whole(middle[0], middle[2])) continue
    put(above, now.colors.subarray(3 * now.indices[i], 3 * now.indices[i] + 3), now.own.materials[now.indices[i]])
  }
  yield
  const indices = new Uint32Array(kept.length + added.length)
  indices.set(kept)
  indices.copyWithin(moved[0] + added.length, moved[0], kept.length)
  indices.set(added, moved[0])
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
          indices,
          common: moved[0] + added.length,
          solidEnd: moved[1] + added.length,
        },
      },
    },
    own: { first: drawing.positions.length / 3 + first, materials },
  }
}
