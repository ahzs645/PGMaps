/**
 * Drawing a blocked area: square to the walls beside it, not to the drawing's own axes, which are turned from the
 * building. Points are metres in a flat measure. An area outdoors is brought into metres first (`flatten`). No DOM.
 */
import { isInside, type XZ } from './areaShape'
import { crossesItself } from './campusRules'

export type Wall = readonly [XZ, XZ]

const between = (a: XZ, b: XZ) => Math.hypot(b[0] - a[0], b[1] - a[1])

/** A line with points at most `every` metres apart, to draw it on ground that is not flat. */
export const alongGround = (points: readonly XZ[], every: number, closed = false): XZ[] =>
  points.flatMap((a, i) => {
    const b = points[i + 1] ?? (closed ? points[0] : a)
    const parts = Math.max(1, Math.ceil(between(a, b) / every))
    return Array.from(
      { length: parts },
      (_, k): XZ => [a[0] + ((b[0] - a[0]) * k) / parts, a[1] + ((b[1] - a[1]) * k) / parts],
    )
  })
const plus = ([x, z]: XZ, [u, v]: XZ, t = 1): XZ => [x + u * t, z + v * t]
/** The place on a wall nearest to a point. */
function foot(at: XZ, [a, b]: Wall): XZ {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]]
  const size = dx * dx + dz * dz
  const t = size ? Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dz) / size)) : 0
  return [a[0] + t * dx, a[1] + t * dz]
}

/** Longitude and latitude as metres near a place, and back. */
export function flatten([lng, lat]: XZ) {
  const north = 111_320
  const east = north * Math.cos((lat * Math.PI) / 180)
  return {
    to: ([x, y]: XZ): XZ => [(x - lng) * east, (lat - y) * north],
    from: ([x, z]: XZ): XZ => [lng + x / east, lat - z / north],
  }
}

/** Shorter pieces of wall are posts and jambs, whose direction says little. */
const LONG = 0.8
/**
 * The direction of the wall nearest to a place, in radians. Walls stand at right angles, so any of its four
 * directions will do. Nothing where no wall is within `reach`. With `to`, the wall that is nearest to both.
 */
export function wallDirection(walls: readonly Wall[], at: XZ, reach = 25, to?: XZ): number | undefined {
  let best: Wall | undefined
  let least = Infinity
  for (const wall of walls) {
    if (between(...wall) < LONG) continue
    const away = between(at, foot(at, wall))
    const both = away + (to ? between(to, foot(to, wall)) : 0)
    if (away < reach && both < least) [best, least] = [wall, both]
  }
  return best && Math.atan2(best[1][1] - best[0][1], best[1][0] - best[0][0])
}

/** The corner of a wall within reach of a point, or else the nearest place on one. */
export function snapToWall(
  walls: readonly Wall[],
  at: XZ,
  reach: number,
): { at: XZ; to: 'corner' | 'wall' } | undefined {
  let corner: XZ | undefined
  let side: XZ | undefined
  let [near, close] = [reach, reach]
  for (const wall of walls) {
    for (const end of wall) if (between(at, end) < near) [corner, near] = [end, between(at, end)]
    const place = foot(at, wall)
    if (between(at, place) < close) [side, close] = [place, between(at, place)]
  }
  return corner ? { at: corner, to: 'corner' } : side && { at: side, to: 'wall' }
}

/** The end of a line from `from` turned to the nearest step of 45 degrees from the walls' direction. */
export function stepped(from: XZ, to: XZ, direction = 0): XZ {
  const step = Math.PI / 4
  const angle = Math.round((Math.atan2(to[1] - from[1], to[0] - from[0]) - direction) / step) * step + direction
  const [dx, dz] = [Math.cos(angle), Math.sin(angle)]
  const along = (to[0] - from[0]) * dx + (to[1] - from[1]) * dz
  return [from[0] + along * dx, from[1] + along * dz]
}

/** Where a corner goes: on a straight step from the last one, or on a wall that is near, or where it was put. */
export function placeCorner(
  at: XZ,
  { walls, reach, last, straight }: { walls: readonly Wall[]; reach: number; last?: XZ; straight?: boolean },
): { at: XZ; to?: 'corner' | 'wall' } {
  if (straight && last) return { at: stepped(last, at, wallDirection(walls, last) ?? 0) }
  return (reach > 0 && snapToWall(walls, at, reach)) || { at }
}

/** The rectangle with two given corners across from each other, and its sides along the walls. */
export function rectangle(a: XZ, c: XZ, direction = 0): XZ[] {
  const along: XZ = [Math.cos(direction), Math.sin(direction)]
  const t = (c[0] - a[0]) * along[0] + (c[1] - a[1]) * along[1]
  const b = plus(a, along, t)
  return [a, b, c, plus(c, along, -t)]
}

export const moveCorner = (ring: readonly XZ[], corner: number, to: XZ): XZ[] =>
  ring.map((p, i) => (i === corner ? to : p))
/** A corner in the side that starts at `side`. */
export const addCorner = (ring: readonly XZ[], side: number, at: XZ): XZ[] => [
  ...ring.slice(0, side + 1),
  at,
  ...ring.slice(side + 1),
]
/** The ring as it was when it has only three corners. */
export const removeCorner = (ring: readonly XZ[], corner: number): XZ[] =>
  ring.length > 3 ? ring.filter((_, i) => i !== corner) : [...ring]
export const moveRing = (ring: readonly XZ[], by: XZ): XZ[] => ring.map((p) => plus(p, by))
export const middleOf = (ring: readonly XZ[], side: number): XZ => {
  const [a, b] = [ring[side], ring[(side + 1) % ring.length]]
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
}
export const squareMetres = (ring: readonly XZ[]) =>
  Math.abs(
    ring.reduce((sum, [x, z], i) => sum + x * ring[(i + 1) % ring.length][1] - z * ring[(i + 1) % ring.length][0], 0),
  ) / 2

/** What is wrong with an outline, in words for the person who drew it. */
export function outlineProblem(ring: readonly XZ[]): string | undefined {
  if (ring.length < 3) return 'An area needs three corners or more.'
  if (crossesItself(ring)) return 'The sides cross each other. Move a corner so that they do not.'
  if (squareMetres(ring) < 0.05) return 'This area is too small to see. Draw it larger.'
  return undefined
}
/** Whether the line to the next corner would cross a side that is already there. */
export function crossesDrawn(corners: readonly XZ[], next: XZ) {
  // As an outline that goes back over its own sides, which only touch.
  const turn = (a: XZ, b: XZ, c: XZ) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
  const last = corners.at(-1)
  return (
    !!last &&
    corners.slice(0, -2).some((a, i) => {
      const b = corners[i + 1]
      return turn(a, b, last) * turn(a, b, next) < 0 && turn(last, next, a) * turn(last, next, b) < 0
    })
  )
}

/** A room's own outline without the corners that hardly turn, and without the burrs that make a few cross. */
export function plainOutline(ring: readonly XZ[]): XZ[] {
  for (const slack of [0.02, 0.005, 0.05, 0.08, 0.15]) {
    const out = straighter(ring, slack)
    if (!crossesItself(out)) return out
  }
  return [...ring]
}
function straighter(ring: readonly XZ[], slack: number): XZ[] {
  const out = [...ring]
  for (let i = 0; i < out.length && out.length > 3; ) {
    const [a, p, b] = [out[(i + out.length - 1) % out.length], out[i], out[(i + 1) % out.length]]
    if (between(p, a) < 0.005 || between(p, foot(p, [a, b])) < slack) {
      out.splice(i, 1)
      // The corner before it may be one too many now.
      i = Math.max(0, i - 1)
    } else i++
  }
  return out
}

/** How far a line runs before it meets a wall. */
function clear(walls: readonly Wall[], from: XZ, [dx, dz]: XZ, most: number) {
  let metres = most
  for (const [a, b] of walls) {
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]]
    const across = dx * ez - dz * ex
    if (Math.abs(across) < 1e-9) continue
    const t = ((a[0] - from[0]) * ez - (a[1] - from[1]) * ex) / across
    const s = ((a[0] - from[0]) * dz - (a[1] - from[1]) * dx) / across
    if (t > 0 && t < metres && s >= -0.001 && s <= 1.001) metres = t
  }
  return metres
}
/**
 * A piece of the hallway at a place: from wall to wall across it, and `length` metres along it or as far as it
 * goes. `walls` has the doorways in it as well, so that a door beside the hallway does not let it out.
 */
export function hallwayPiece(walls: readonly Wall[], at: XZ, length = 6): XZ[] | undefined {
  const direction = wallDirection(walls, at)
  if (direction === undefined) return undefined
  const MOST = 30
  const ways = [0, 1].map((k) => {
    const [c, s] = [Math.cos(direction + (k * Math.PI) / 2), Math.sin(direction + (k * Math.PI) / 2)]
    const [ahead, back] = [clear(walls, at, [c, s], MOST), clear(walls, at, [-c, -s], MOST)]
    return { way: [c, s] as XZ, ahead, back }
  })
  const [across, along] = ways.sort((a, b) => a.ahead + a.back - b.ahead - b.back)
  if (across.ahead === MOST || across.back === MOST) return undefined
  // Beside an alcove one line is not the hallway's width: the narrowest of three is.
  const step = Math.min(1, along.ahead / 2, along.back / 2)
  for (const t of [-step, step]) {
    const near = plus(at, along.way, t)
    across.ahead = Math.min(across.ahead, clear(walls, near, across.way, MOST))
    across.back = Math.min(across.back, clear(walls, near, [-across.way[0], -across.way[1]], MOST))
  }
  const [ahead, back] = [Math.min(along.ahead, length / 2), Math.min(along.back, length / 2)]
  const corner = (u: number, v: number) => plus(plus(at, along.way, u), across.way, v)
  return [
    corner(-back, -across.back),
    corner(ahead, -across.back),
    corner(ahead, across.ahead),
    corner(-back, across.ahead),
  ]
}

/** The smallest shape around a place. */
export const shapeAt = <T extends { ring: readonly XZ[] }>(shapes: readonly T[], at: XZ): T | undefined =>
  shapes.filter(({ ring }) => isInside(at, ring)).sort((a, b) => squareMetres(a.ring) - squareMetres(b.ring))[0]
