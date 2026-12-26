/**
 * An open floor with the outside as it is drawn now. No DOM and no map.
 *
 * The drawings of Floors 2 to 4 have a copy of what stands beside their rooms, such as the glazed walk, the pyramids and
 * the railings: `prepare-exterior.py` took it from the first exterior. `outside/` draws those anew. Without this, both
 * show as soon as a floor is open. The groups marked `whole` take the place of their copy.
 */
import type { IndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import ground from './campus-ground.json'
import type { Floor, Outline } from './campus'
import { storeyElevation, type OwnMaterials } from './mapFloors'
import { cutTriangles, emptyShell, fromPlan, join, withOutside, type Look, type OutsideGroup } from './outside'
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

/** The drawing of a floor for `mainFloorScene`, and the materials of what it was given. */
export function withOutsideNow<T extends Drawing>(
  drawing: T,
  floor: Floor,
  exterior: Exterior,
  all: readonly OutsideGroup[],
  look: Look,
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
  // By number, as others count the drawing's own triangles.
  const plates: number[] = []
  for (let i = 0; i < drawing.indices.length; i += 3) if (isFoot(drawing, from, i)) plates.push(i)
  for (let i = 0; i < old.length; i += 3) {
    const rest = isFoot(mesh, 0, i) ? [] : cut.get(keyOf(mesh, i))
    if (rest) for (const shape of rest) put(shape, mesh.colors.subarray(3 * old[i], 3 * old[i] + 3), '')
    else kept.push(old[i], old[i + 1], old[i + 2])
    ends.forEach((end, k) => {
      if (i + 3 <= end) moved[k] = kept.length
    })
  }
  if (kept.length === old.length) return { drawing }

  const now = withOutside(emptyShell(), groups, look)
  for (let i = 0; i < now.indices.length; i += 3) {
    const corners = [0, 1, 2].map((k): Point => {
      const v = 3 * now.indices[i + k]
      return [now.positions[v], now.positions[v + 1], now.positions[v + 2]]
    })
    const [above] = split(corners, ([, y]) => y - from)
    if (above.length > 2)
      put(above, now.colors.subarray(3 * now.indices[i], 3 * now.indices[i] + 3), now.own.materials[now.indices[i]])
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
