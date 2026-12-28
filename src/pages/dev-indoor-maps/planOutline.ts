/**
 * The points of a plan feature: moving, adding and removing its corners, and what a new one snaps to. Points are
 * longitude and latitude. An area's outline ends where it starts, as in its file. No DOM.
 */
import { flatten, outlineProblem, snapToWall, type Wall } from './areaDraw'
import { pointsOf, type PlanFeature } from './planLayers'
import type { XY } from './walking'

export type Shape = PlanFeature['shape']
/** A corner of a line or an area. `part` is the outline it is in: the first is the outer one, the rest are holes. */
export interface Corner {
  part: number
  at: number
}

/** To a tenth of a metre, as the file has them. */
const six = (value: number) => Math.round(value * 1e6) / 1e6 || 0
export const roundPlace = ([x, y]: XY): XY => [six(x), six(y)]

const close = (ring: XY[]): XY[] => [...ring, ring[0]]
/** Each line or outline without the point that closes it. */
export const partsOf = (shape: Shape): XY[][] =>
  'point' in shape ? [] : 'line' in shape ? [shape.line] : shape.area.map((ring) => ring.slice(0, -1))
const withParts = (shape: Shape, parts: XY[][]): Shape =>
  'point' in shape ? shape : 'line' in shape ? { line: parts[0] } : { area: parts.map(close) }

export function roundShape(shape: Shape): Shape {
  return 'point' in shape
    ? { point: roundPlace(shape.point) }
    : 'line' in shape
      ? { line: shape.line.map(roundPlace) }
      : { area: shape.area.map((ring) => ring.map(roundPlace)) }
}

const changePart = (shape: Shape, part: number, change: (points: XY[]) => XY[]): Shape =>
  withParts(
    shape,
    partsOf(shape).map((points, i) => (i === part ? change(points) : points)),
  )
export const cornerAt = (shape: Shape, { part, at }: Corner): XY | undefined => partsOf(shape)[part]?.[at]
export const moveCorner = (shape: Shape, { part, at }: Corner, to: XY): Shape =>
  changePart(shape, part, (points) => points.map((p, i) => (i === at ? roundPlace(to) : p)))
/** A corner after another one. */
export const addCorner = (shape: Shape, { part, at }: Corner, place: XY): Shape =>
  changePart(shape, part, (points) => [...points.slice(0, at + 1), roundPlace(place), ...points.slice(at + 1)])
/** The fewest a line and an area can have. */
const fewest = (shape: Shape) => ('line' in shape ? 2 : 3)
export const canRemoveCorner = (shape: Shape, { part }: Corner) => (partsOf(shape)[part]?.length ?? 0) > fewest(shape)
export const removeCorner = (shape: Shape, corner: Corner): Shape =>
  canRemoveCorner(shape, corner)
    ? changePart(shape, corner.part, (points) => points.filter((_, i) => i !== corner.at))
    : shape

/** The whole of it, by degrees east and north. */
export function moveShape(shape: Shape, [east, north]: XY): Shape {
  const move = ([x, y]: XY): XY => roundPlace([x + east, y + north])
  return 'point' in shape
    ? { point: move(shape.point) }
    : 'line' in shape
      ? { line: shape.line.map(move) }
      : { area: shape.area.map((ring) => ring.map(move)) }
}
/** Metres east and north as degrees at a place. */
export function metresToDegrees([, lat]: XY, [east, north]: XY): XY {
  return [east / (111_320 * Math.cos((lat * Math.PI) / 180)), north / 111_320]
}

/** The middle of each side, where a corner can be added. */
export const sidesOf = (shape: Shape) =>
  partsOf(shape).flatMap((points, part) =>
    points.flatMap((a, at) => {
      const b = points[at + 1] ?? ('area' in shape ? points[0] : undefined)
      return b ? [{ part, at, middle: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as XY, ends: [a, b] as [XY, XY] }] : []
    }),
  )

/** The middle of what it covers: where its name is, and where the map goes. */
export function middleOf(feature: Pick<PlanFeature, 'shape'>): XY {
  const { shape } = feature
  if ('point' in shape) return shape.point
  if ('line' in shape) return shape.line[Math.floor(shape.line.length / 2)]
  const points = pointsOf(feature)
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)]
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]
}

/** Everything of it with some ground around it, to bring into view. */
export function roundabout(feature: Pick<PlanFeature, 'shape'>, metres = 40): XY[] {
  const points = pointsOf(feature)
  const [east, north] = metresToDegrees(points[0], [metres, metres])
  return points.flatMap(([x, y]): XY[] => [
    [x - east, y - north],
    [x + east, y + north],
  ])
}

/** What is wrong with an area's outline, in words for the person who drew it. */
export function shapeProblem(shape: Shape): string | undefined {
  if (!('area' in shape)) return undefined
  const { to } = flatten(shape.area[0][0])
  for (const ring of partsOf(shape)) {
    const problem = outlineProblem(ring.map(to))
    if (problem) return problem
  }
  return undefined
}

/** The sides of some shapes, to snap to. */
export type Sides = readonly (readonly [XY, XY])[]
export const sidesToSnap = (shapes: readonly Shape[]): Sides =>
  shapes.flatMap((shape) => sidesOf(shape).map(({ ends }) => ends))
/** The corner or side within so many metres of a place, or nothing. */
export function snapPlace(sides: Sides, at: XY, metres: number): XY | undefined {
  const [dx, dy] = metresToDegrees(at, [metres, metres])
  const near = sides.filter(
    ([a, b]) =>
      Math.min(a[0], b[0]) <= at[0] + dx &&
      Math.max(a[0], b[0]) >= at[0] - dx &&
      Math.min(a[1], b[1]) <= at[1] + dy &&
      Math.max(a[1], b[1]) >= at[1] - dy,
  )
  const { to, from } = flatten(at)
  const found = snapToWall(
    near.map(([a, b]): Wall => [to(a), to(b)]),
    [0, 0],
    metres,
  )
  return found && roundPlace(from(found.at))
}

/** Metres along a line or round an area, for the person who draws it. */
export function lengthOf(shape: Shape) {
  return sidesOf(shape).reduce((sum, { ends: [a, b] }) => {
    const [x, y] = flatten(a).to(b)
    return sum + Math.hypot(x, y)
  }, 0)
}
