/**
 * The roofs over a floor from below. Those of the closed buildings get a plain ceiling. A hall that has a roof of its
 * own in `indoor-halls.json`, with boards or a skylight, keeps that one, and theirs goes. No DOM, no map.
 */
import { fromHall, hallFaces, toHall, within } from '../hallFrames'
import { halls } from './halls'
import type { Storey } from '../mapFloors'
import type { Point } from '../shellSurfaces'
import type { Spot } from './indoorFaces'
import { isGlass, isSheet, without, type Face } from './indoorShell'
import { heightGrid, SLAB, slabOf, type HeightGrid } from './storeys'

/** How far under a roof its ceiling is: just over the soffits that the closed buildings have. */
const UNDER = SLAB - 0.02
/** A closed roof this little over a hall's own one, or under it, goes, as its ceiling would hang under that. */
const OVER = UNDER + 0.05
/** The eaves of a closed roof are at most this far under the lowest of a hall's own. */
const EAVES = 1
/** A step's height, and a little. */
const RISER = 0.18
/** Whatever lies level over a hall higher than this over its floor is a closed roof or terrace, and is not there inside. */
const HEAD = 2.2
/** A hall's own roof is this high over a floor at least at its highest. */
const HIGH = 5

/** The boards and skylights right under the roofs of the halls, as the insides of planes. */
export function hallRoofs(floor: Storey) {
  return halls.flatMap((hall) => {
    const shift = hall.floors[floor]
    if (shift === undefined) return []
    const flat = { ...hall, parts: hall.parts.filter(({ shape }) => shape === 'face') }
    const own = hallFaces(flat, floor).flatMap(({ corners, normal }) => {
      // Sloping, and looking down.
      if (normal[2] > -0.3 || normal[2] < -0.995) return []
      const shape = corners.map(([t, u, h]): Point => {
        const [x, z] = fromHall(hall, t, u)
        return [x, h + shift, z]
      })
      const heights = shape.map(([, y]) => y)
      if (Math.max(...heights) < slabOf(floor) + HIGH) return []
      const area = shape.reduce((sum, a, i) => {
        const b = shape[(i + 1) % shape.length]
        return sum + (a[0] * b[2] - b[0] * a[2]) / 2
      }, 0)
      if (Math.abs(area) < 0.1) return []
      const [a, b, c] = shape
      const size = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])
      const slopeX = ((b[1] - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (b[2] - a[2])) / size
      const slopeZ = ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / size
      const planes = shape.map((from, i) => {
        const to = shape[(i + 1) % shape.length]
        const run = Math.hypot(to[0] - from[0], to[2] - from[2]) * Math.sign(area)
        return ([x, , z]: Point) => ((to[0] - from[0]) * (z - from[2]) - (to[2] - from[2]) * (x - from[0])) / run
      })
      planes.push(([x, y, z]) => a[1] + slopeX * (x - a[0]) + slopeZ * (z - a[2]) + OVER - y)
      const box = [0, 2].flatMap((k) => {
        const along = shape.map((p) => p[k])
        return [Math.min(...along), Math.max(...along)]
      })
      return [{ shape, planes, box, low: Math.min(...heights), top: Math.max(...heights) + OVER }]
    })
    const eaves = Math.min(...own.map(({ low }) => low)) - EAVES
    // A terrace at an upper floor's height that closes the hall over a lower one goes for both. The floors are drawn.
    const plates = Math.min(...Object.keys(hall.floors).map((name) => slabOf(name as Storey))) + HEAD
    return own.map((roof) => ({ ...roof, low: eaves, plates }))
  })
}

/**
 * Whether a place is right under a hall's own roof. The drawings of the upper floors have the first exterior's roofs over
 * the halls, such as the glass of the Student Street's skylight, which hung there in front of the measured one.
 */
export const underRoofs = (roofs: ReturnType<typeof hallRoofs>) => (at: Point) =>
  roofs.some(
    ({ box, planes, low }) =>
      at[1] > low &&
      at[0] > box[0] &&
      at[0] < box[1] &&
      at[2] > box[2] &&
      at[2] < box[3] &&
      planes.every((plane) => plane(at) > 0),
  )

/** How high the measured ceilings of a floor's halls are, which lie level over it. */
export function hallCeilings(floor: Storey) {
  const heights = heightGrid()
  for (const hall of halls) {
    const shift = hall.floors[floor]
    if (shift === undefined) continue
    const flat = { ...hall, parts: hall.parts.filter(({ shape }) => shape === 'face') }
    for (const { corners, normal } of hallFaces(flat, floor)) {
      const over = corners[0][2] + shift - slabOf(floor)
      if (normal[2] > -0.995 || over < HEAD || over > HIGH) continue
      const [a, ...rest] = corners.map(([t, u, h]): Spot => {
        const [x, z] = fromHall(hall, t, u)
        return [x, h + shift, z]
      })
      for (const [i, c] of rest.slice(1).entries()) heights.add([a, rest[i], c], 'high')
    }
  }
  return heights
}

/** What is left of a face, from the shapes that are. */
export function leftOf(face: Face, rest: Point[][]): Face[] {
  if (rest.length === 1 && rest[0] === face.shape) return [face]
  return rest.flatMap((shape) =>
    shape.slice(2).map((c, i): Face => {
      const corners = [shape[0], shape[i + 1], c]
      const heights = corners.map(([, y]) => y)
      const { way } = face
      const along = way ? corners.map(([x, , z]) => x * way[0] + z * way[1]) : [0]
      const [low, high, from, to] = [heights, along].flatMap((list) => [Math.min(...list), Math.max(...list)])
      return { ...face, shape: corners, low, high, from, to }
    }),
  )
}

/** The closed buildings without what is under the halls' own roofs, and what a hall `clears` on its floors. */
export function clearOfHalls(faces: Face[], roofs: ReturnType<typeof hallRoofs>, floor: Storey): Face[] {
  const open = halls.flatMap((hall) => (hall.gallery && roofs.length ? [{ hall, area: hall.gallery.open }] : []))
  const clears = halls.flatMap((hall) => {
    const shift = hall.floors[floor]
    if (shift === undefined) return []
    return (hall.clears ?? []).map(([t0, t1, u0, u1, h0, h1]) => {
      const corners = [t0, t1].flatMap((t) => [u0, u1].map((u) => fromHall(hall, t, u)))
      const [xs, zs] = [corners.map(([x]) => x), corners.map(([, z]) => z)]
      const at = (p: Point) => toHall(hall, p[0], p[2])
      return {
        box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs), h0 + shift, h1 + shift],
        planes: [
          (p: Point) => at(p)[0] - t0,
          (p: Point) => t1 - at(p)[0],
          (p: Point) => at(p)[1] - u0,
          (p: Point) => u1 - at(p)[1],
          (p: Point) => p[1] - h0 - shift,
          (p: Point) => h1 + shift - p[1],
        ],
      }
    })
  })
  for (const hall of halls) {
    const shift = hall.floors[floor]
    if (shift === undefined) continue
    for (const { outline, from, to } of hall.hollow ?? []) {
      const round = outline.map(([t, u]) => fromHall(hall, t, u))
      const [xs, zs] = [round.map(([x]) => x), round.map(([, z]) => z)]
      const middle = [xs, zs].map((all) => all.reduce((sum, v) => sum + v, 0) / all.length)
      clears.push({
        box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs), from + shift, to + shift],
        planes: [
          ...round.map(([x, z], i) => {
            const [u, w] = round[(i + 1) % round.length]
            const far = ([px, pz]: readonly number[]) =>
              ((u - x) * (pz - z) - (w - z) * (px - x)) / Math.hypot(u - x, w - z)
            const side = Math.sign(far(middle))
            return (p: Point) => side * far([p[0], p[2]])
          }),
          (p: Point) => p[1] - from - shift,
          (p: Point) => to + shift - p[1],
        ],
      })
    }
  }
  return faces.flatMap((face) => {
    const [mx, mz] = [0, 2].map((k) => face.shape.reduce((sum, p) => sum + p[k], 0) / face.shape.length)
    if (face.way && open.some(({ hall, area }) => within(area, toHall(hall, mx, mz)))) return []
    let rest = [face.shape]
    const [xs, zs] = [0, 2].map((k) => face.shape.map((p) => p[k]))
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
    for (const { planes, box, low, top, plates } of roofs)
      if (
        face.low > (face.way ? low : plates) &&
        face.low < top &&
        x1 > box[0] &&
        x0 < box[1] &&
        z1 > box[2] &&
        z0 < box[3]
      )
        rest = rest.flatMap((shape) => without(shape, planes))
    for (const { planes, box } of clears)
      if (face.low < box[5] && face.high > box[4] && x1 > box[0] && x0 < box[1] && z1 > box[2] && z0 < box[3])
        rest = rest.flatMap((shape) => without(shape, planes))
    return leftOf(isSheet(face) ? { ...face, sheet: true } : face, rest)
  })
}

/**
 * The closed buildings draw a flight and its landing as solid blocks down to one level, with boulders sunk into them,
 * and all that hangs in the rooms under it. Over a floor only the top of it stays, down to the ceiling that `roofsOver`
 * makes under each step.
 */
export function clearOfFlights(faces: readonly Face[], floors: HeightGrid): Face[] {
  const middle = ({ shape: [a, b, c] }: Face) => [(a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3]
  /** What starts at the floor stands on it. */
  const hangs = (face: Face) => {
    const [x, z] = middle(face)
    const floor = Math.max(
      ...[[x, z], ...face.shape.map((p) => [(p[0] + x) / 2, (p[2] + z) / 2])].map(
        ([u, w]) => floors.at(u, w) || -Infinity,
      ),
    )
    return face.low > floor + 0.3 && face.low < floor + HEAD && (!face.way || face.high > floor + HEAD)
  }
  const deep = ({ way, low, high }: Face) => !!way && high - low > 3 * RISER
  const bottoms = new Set(
    faces.filter((face) => face.material === 'steps' && deep(face) && hangs(face)).map(({ low }) => low),
  )
  if (!bottoms.size) return [...faces]
  const isBlock = ({ material, low }: Face) => /^(steps|pavers)$/.test(material) && bottoms.has(low)
  const tops = heightGrid()
  const heights = new Set(faces.filter((face) => isBlock(face) && face.way).map(({ high }) => high))
  for (const { way, material, shape, high } of faces)
    if (!way && /^(steps|pavers)$/.test(material) && heights.has(high)) tops.add(shape, 'high')
  return faces.flatMap((face) => {
    const { shape, way, low, high } = face
    if (isBlock(face) && hangs(face)) {
      if (!way) return []
      const least = high - RISER - UNDER
      return leftOf({ ...face, step: true }, low < least ? without(shape, [(p) => least - p[1]]) : [shape])
    }
    const [x, z] = middle(face)
    const under = tops.at(x, z) - UNDER
    if (!/^(concrete|boulder)$/.test(face.material) || !(low < under) || !floors.has(x, z)) return [face]
    return leftOf(face, without(shape, [(p) => under - p[1]]))
  })
}

/**
 * The roofs over some slabs: the height of their undersides, the same without what lies lower than `least`, and those
 * that hide the sky from whoever is on them.
 */
export function roofsOver(faces: readonly Face[], floors: HeightGrid, least = -Infinity) {
  const roofs = heightGrid()
  const uppers = heightGrid()
  const ceilings: Spot[][] = []
  for (const { shape, way, material, low } of faces) {
    if (way) continue
    const [a, b, c] = shape
    const flat = Math.hypot(
      (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
      (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
    )
    const across = Math.abs((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]))
    if (across < 0.05 || flat > 2.5 * across) continue
    const at = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3)
    if (low < floors.at(at[0], at[2]) + HEAD) continue
    const glass = isGlass(material)
    const lower = shape.map(([x, y, z]): Spot => [x, y - (glass ? 0.05 : UNDER), z])
    roofs.add(lower, 'low')
    if (Math.min(...lower.map(([, y]) => y)) > least) uppers.add(lower, 'low')
    if (!glass && (across > 20 || [at, ...shape].some(([x, , z]) => floors.has(x, z)))) ceilings.push(lower)
  }
  return { roofs, uppers, ceilings }
}
