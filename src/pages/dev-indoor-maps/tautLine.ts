/**
 * The line a person would walk, for drawing. Directions follow the middle of each hallway and join door to door
 * through it, so where halls meet or change width the line jogs to the side and back. Here each stretch is pulled
 * straight over the open floor (`stepMap.ts`), round the same side of every wall, post and stair as before and
 * hardly nearer to them. What it cannot be sure of stays as it was. Only the drawing changes: a trip's metres are
 * still those of the directions. No DOM.
 */
import type { FloorLine, Storey } from './mapFloors'
import { apart, type Spot, type StepMap } from './stepMap'
import type { JourneyFloors } from './tripShape'
import type { XY } from './walking'

type Point = FloorLine['points'][number]
/** Whether a new straight piece may be drawn there: not where an area is closed. */
export type Allowed = (storey: Storey, from: Spot, to: Spot) => boolean

/** In metres. */
const rules = {
  /** The old line is cut into pieces no longer than this, and the new one runs between their ends. */
  piece: 0.4,
  /** A first look takes only every so many of these, and a second one all that are this near to its corners. */
  rough: 4,
  near: 1.6,
  /** A straight piece keeps this far from walls, or most of what the old line kept there. */
  wall: 0.6,
  share: 0.8,
  /** A longer piece is not looked for. */
  long: 40,
  /** One more corner has to save this much. */
  corner: 0.3,
  /** Steps and ramps rise more than this, and keep their own line. */
  level: 0.02,
  probe: 0.2,
  /** Past this much of the old line with nothing in reach, no further point is tried from one place. */
  blind: 10,
}

/** One stretch, drawn straighter. Places on it are told by how far along the old line they are. */
export interface Taut {
  points: Point[]
  /** Metres along the old line at each of its points. */
  along: number[]
  length: number
  old: { points: readonly Point[]; along: number[] }
}

const lengths = (points: readonly Spot[]) => {
  const along = [0]
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + apart(points[i - 1], points[i]))
  return along
}
const mix = (a: Point, b: Point, t: number): Point => [
  a[0] + t * (b[0] - a[0]),
  a[1] + t * (b[1] - a[1]),
  a[2] + t * (b[2] - a[2]),
]
/** The point so many metres along. The ends are the points themselves, which lifts are found by. */
function pointAt(points: readonly Point[], along: readonly number[], metres: number): Point {
  const last = points.length - 1
  if (metres <= 1e-6) return points[0]
  if (metres >= along[last] - 1e-6) return points[last]
  const i = along.findIndex((d) => d >= metres)
  return mix(points[i - 1], points[i], (metres - along[i - 1]) / (along[i] - along[i - 1]))
}

/** Whether a point is on neither side of a closed ring that the old and the new way make together. */
function between(ring: readonly Spot[], [x, z]: Spot) {
  let winding = 0
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]
    if (az <= z === bz <= z) return
    if (((bx - ax) * (z - az)) / (bz - az) + ax > x) winding += bz > az ? 1 : -1
  })
  return winding !== 0
}

export function tautLine(map: StepMap, floor: Storey, points: readonly Point[], allowed?: Allowed): Taut {
  const raw = lengths(points)
  const length = raw[raw.length - 1]
  const as = (line: Point[], along: number[]): Taut => ({ points: line, along, length, old: { points, along: raw } })
  const storey = map.storey(floor)
  if (storey < 0 || points.length < 3) return as([...points], raw)

  const spots: Point[] = [points[0]]
  const along = [0]
  /** How many of the old line's own points come before each spot, and the spots of a first rough look. */
  const passed = [0]
  const rough = [0]
  for (let i = 1; i < points.length; i++) {
    const [far, from] = [raw[i] - raw[i - 1], raw[i - 1]]
    const count = Math.max(1, Math.ceil(far / rules.piece))
    for (let n = 1; n <= count; n++) {
      if (n === count || n % rules.rough === 0) rough.push(spots.length)
      spots.push(n === count ? points[i] : mix(points[i - 1], points[i], n / count))
      along.push(from + (far * n) / count)
      passed.push(n === count ? i : i - 1)
    }
  }
  const room = spots.map((spot) => (map.inside(storey, spot) ? map.room(storey, spot, rules.wall) : 0))

  // A new piece stays on one level, and does not begin, end or go by where no open floor is drawn.
  let run = 0
  const runs = spots.map((spot, i) => {
    if (i && (Math.abs(spot[2] - spots[i - 1][2]) > rules.level || room[i] <= 0 || room[i - 1] <= 0)) run++
    return run
  })

  function straight(i: number, j: number) {
    const [a, b] = [spots[i], spots[j]]
    const far = apart(a, b)
    if (far < 1e-6) return false
    let near = i
    let tight = false
    let free = 0
    // Where there is room to spare, the next look can be further on.
    for (let t = rules.probe; t < far; t += Math.max(rules.probe, free - rules.wall)) {
      const at = mix(a, b, t / far)
      free = map.room(storey, at, 1)
      if (free >= rules.wall) continue
      // Only this near to a wall can the line have gone through one.
      tight ||= free <= rules.probe
      // Nearer to a wall only where the old line is as near to it, as in a doorway.
      while (near < j && apart(spots[near + 1], at) <= apart(spots[near], at)) near++
      let least = apart(spots[near], at) < 1 ? room[near] : rules.wall
      for (let k = Math.max(i, near - 2); k <= Math.min(j, near + 2); k++)
        if (apart(spots[k], at) < 1) least = Math.min(least, room[k])
      if (free < Math.max(0.05, least * rules.share)) return false
    }
    if ((tight && !map.sees(storey, a, b)) || (allowed && !allowed(floor, a, b))) return false
    // Round the same side of everything.
    const ring = spots.slice(i, j + 1)
    return !map.corners(storey, ring).some((corner) => between(ring, corner))
  }

  /** The shortest way through some of the spots, by the old line or straight. */
  function shortest(among: readonly number[], blind: number, reach: (from: number) => number) {
    const best = among.map((_, i) => (i ? Infinity : 0))
    const from = among.map(() => 0)
    among.forEach((i, n) => {
      let seen = along[i]
      const most = reach(along[i])
      for (let m = n + 1; m < among.length; m++) {
        const j = among[m]
        // With none of the old line's points between them, the old line is straight here.
        const old = passed[j - 1] === passed[i]
        if (
          !old &&
          (runs[i] !== runs[j] || along[j] > most || along[j] - along[i] > rules.long || along[j] - seen > blind)
        )
          break
        const cost = best[n] + apart(spots[i], spots[j]) + rules.corner * (old ? 0.02 : 1)
        if (cost >= best[m] - 1e-9 || (!old && !straight(i, j))) continue
        seen = along[j]
        best[m] = cost
        from[m] = n
      }
    })
    const kept: number[] = []
    for (let n = among.length - 1; n > 0; n = from[n]) kept.unshift(among[n])
    return [0, ...kept]
  }
  const first = shortest(rough, rules.blind, () => Infinity)
  const corner = first.map((i) => along[i])
  const kept = shortest(
    spots.flatMap((_, i) => (corner.some((at) => Math.abs(at - along[i]) <= rules.near) ? [i] : [])),
    rules.long,
    // From near one corner to near the next.
    (from) => (corner.find((at) => at > from + rules.near) ?? length) + rules.near,
  )
  // Leave out points that a piece runs straight through.
  const corners = kept.filter((at, n) => {
    if (!n || n === kept.length - 1) return true
    const [a, b, c] = [spots[kept[n - 1]], spots[at], spots[kept[n + 1]]]
    const off = Math.abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / (apart(a, c) || 1)
    return off > 1e-4 || Math.abs(c[2] - b[2]) > 1e-4 || Math.abs(b[2] - a[2]) > 1e-4
  })
  return as(
    corners.map((i) => spots[i]),
    corners.map((i) => along[i]),
  )
}

/** The new line between two places on the old one. */
function cut({ points, along }: Taut, from: number, to: number): Point[] {
  const inner = points.filter((_, i) => along[i] > from + 1e-6 && along[i] < to - 1e-6)
  return [pointAt(points, along, from), ...inner, ...(to > from ? [pointAt(points, along, to)] : [])]
}

/** Where a piece of an old line starts and ends on it, in metres. */
function placeOf({ old, length }: Taut, piece: readonly Point[]): [from: number, to: number] | undefined {
  const [first, last] = [piece[0], piece[piece.length - 1]]
  const long = lengths(piece)[piece.length - 1]
  for (let i = 0; i < old.points.length; i++) {
    const [a, b] = [old.points[i], old.points[Math.min(i + 1, old.points.length - 1)]]
    const far = apart(a, b)
    const t = far ? ((first[0] - a[0]) * (b[0] - a[0]) + (first[1] - a[1]) * (b[1] - a[1])) / far ** 2 : 0
    if (t < -0.01 / (far || 1) || t > 1 + 0.01 / (far || 1)) continue
    const from = old.along[i] + Math.max(0, Math.min(1, t)) * far
    if (apart(pointAt(old.points, old.along, from), first) > 0.02 || from + long > length + 0.02) continue
    const to = Math.min(length, from + long)
    if (apart(pointAt(old.points, old.along, to), last) < 0.02) return [from, to]
  }
  return undefined
}

const turned = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180
/** The most that a line has turned at any point between two places on it, in degrees, left or right alike. */
function turnBetween({ points, along }: Taut, from: number, to: number) {
  let sum = 0
  let most = 0
  for (let i = 1; i < points.length - 1; i++) {
    if (along[i] < from || along[i] > to) continue
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]]
    const heading = (p: Point, q: Point) => (Math.atan2(p[1] - q[1], q[0] - p[0]) * 180) / Math.PI
    sum += turned(heading(b, c) - heading(a, b))
    most = Math.max(most, Math.abs(sum))
  }
  return most
}

export interface TautFloors {
  /** The most a drawn line turns where this step starts, given how far the steps either side of it are. */
  turn: (step: FloorLine, before: number, after: number) => number | undefined
  /** A line of the outdoor map that follows some of these stretches, redrawn. */
  outdoors: (line: XY[], project: (point: XY) => XY) => XY[]
  /** The same floors with every line and step on the new one. */
  draw: <T extends JourneyFloors>(floors: T) => T
}

/** A trip's lines pulled straight. The steps given to `draw` are pieces of the lines given here. */
export function tautFloors({ stretches }: JourneyFloors, map: StepMap, allowed?: Allowed): TautFloors {
  const lines = stretches.map((line) => ({ line, taut: tautLine(map, line.storey, line.points, allowed) }))
  function find(piece: FloorLine) {
    for (const { line, taut } of lines) {
      const place = line.storey === piece.storey && placeOf(taut, piece.points)
      if (place) return { taut, place }
    }
    return undefined
  }
  const piece = (line: FloorLine): FloorLine => {
    const found = find(line)
    return found ? { ...line, points: cut(found.taut, ...found.place) } : line
  }
  return {
    turn(step, before, after) {
      const found = find(step)
      return found && turnBetween(found.taut, found.place[0] - before, found.place[0] + after)
    },
    outdoors(given, project) {
      let line = given
      for (const { taut } of lines) {
        const [raw, drawn] = [taut.old.points, taut.points].map((points) => points.map(([x, z]) => project([x, z])))
        const at = line.findIndex((_, i) => raw.every((p, n) => line[i + n] && apart(line[i + n], p) < 1e-9))
        if (at >= 0) line = [...line.slice(0, at), ...drawn, ...line.slice(at + raw.length)]
      }
      return line
    },
    draw(floors) {
      const drawn = lines.map(({ line, taut }) => ({ ...line, points: taut.points }))
      const same = (line: FloorLine | undefined) => line && (drawn[stretches.indexOf(line)] ?? line)
      return {
        ...floors,
        stretches: drawn,
        steps: floors.steps.map(
          (line) => line && { ...piece(line), ...(line.arrival && { arrival: piece(line.arrival) }) },
        ),
        start: same(floors.start),
        end: same(floors.end),
      }
    },
  }
}
