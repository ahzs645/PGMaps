import type { IndoorDrawing } from '@pgmaps/geo-toolkit/indoor'

/** How thick the visitor's drawings make the steps of a lecture theatre. */
const THIN = [0.03, 0.07]
/** A curved row has at least this many corners. A thin thing with fewer is no step. */
const MANY = 40
/** Metres that a front stands behind its edge, so a wall that ends in the same place covers it, and that a step runs on under the next. */
const BEHIND = 0.02
const UNDER = 0.08

/**
 * The visitor draws the steps of a lecture theatre as thin plates with nothing between them, each in wedges side by side.
 * `corners` has where the corners of their edges go, by where each is in `positions`: the lower ones down to the step under
 * them, those of a front a little back, and those of a step's back further under the next. `unseen` has the triangles between two wedges and
 * under the plates, by where they start in `indices`.
 */
export function stepFronts({ positions: p, indices, solidEnd }: IndoorDrawing) {
  /** The upright triangles of thin plates, with the height of the plate's top. */
  const sides: { start: number; at: number[]; top: number }[] = []
  for (let i = solidEnd; i < indices.length; i += 3) {
    const at = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
    const heights = at.map((corner) => p[corner + 1])
    const [low, top] = [Math.min(...heights), Math.max(...heights)]
    if (top - low >= THIN[0] && top - low <= THIN[1]) sides.push({ start: i, at, top })
  }
  const isLow = (corner: number, top: number) => top - p[corner + 1] > THIN[0] - 0.01
  const known = new Map<number, number>()
  for (const { at, top } of sides)
    for (const corner of at)
      if (isLow(corner, top)) known.set(Math.round(top * 100), (known.get(Math.round(top * 100)) ?? 0) + 1)
  // From the highest step down. What is under the last one is as deep as the one over it.
  const steps = [...known].flatMap(([top, count]) => (count < MANY ? [] : [top / 100])).sort((a, b) => b - a)
  const deep = steps.length > 1 ? steps[0] - steps[1] : 0
  const stepOf = (top: number) => steps.findIndex((step) => Math.abs(step - top) < 0.01)
  const treads = sides.filter(({ top }) => stepOf(top) >= 0)

  const place = (corner: number) => `${Math.round(p[corner] * 50)},${Math.round(p[corner + 2] * 50)}`
  const line = ({ at, top }: (typeof sides)[number]) => [stepOf(top), ...new Set(at.map(place).sort())].join()
  const lines = new Map<string, number>()
  for (const side of treads) lines.set(line(side), (lines.get(line(side)) ?? 0) + 1)
  // An edge has two triangles, and what two wedges share has them twice.
  const [between, edges] = [true, false].map((shared) => treads.filter((side) => lines.get(line(side))! > 2 === shared))

  /** Where the highest step over each place is: its front stands there, and the back of the step under it. */
  const over = new Map<string, number>()
  for (const { at, top } of treads)
    for (const corner of at) over.set(place(corner), Math.min(stepOf(top), over.get(place(corner)) ?? Infinity))
  /** Which way is out of a step at each place on its edge. */
  const out = new Map<string, [x: number, z: number]>()
  const spot = (corner: number, step: number) => `${step}:${place(corner)}`
  for (const { at, top } of edges) {
    const [a, b, c] = at
    const [ux, uy, uz, vx, vy, vz] = [b, c].flatMap((to) => [0, 1, 2].map((k) => p[to + k] - p[a + k]))
    const [nx, nz] = [uy * vz - uz * vy, ux * vy - uy * vx]
    for (const corner of at) {
      const key = spot(corner, stepOf(top))
      const [x, z] = out.get(key) ?? [0, 0]
      out.set(key, [x + nx, z + nz])
    }
  }
  const corners = new Map<number, [x: number, y: number, z: number]>()
  const put = (corner: number, step: number, height: number, front: number) => {
    const [x, z] = out.get(spot(corner, step)) ?? [0, 0]
    const back = (over.get(place(corner)) === step ? front : -UNDER) / (Math.hypot(x, z) || Infinity)
    corners.set(corner, [p[corner] - x * back, height, p[corner + 2] - z * back])
  }
  for (const { at, top } of treads)
    for (const corner of at) {
      const step = stepOf(top)
      put(corner, step, isLow(corner, top) ? (steps[step + 1] ?? top - deep) : p[corner + 1], BEHIND)
    }
  const unseen = between.map(({ start }) => start)
  // The top of a step runs on under the next with its back edge. At its front it stays, and covers the gap.
  for (let i = solidEnd; i < indices.length; i += 3) {
    const at = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
    const height = p[at[0] + 1]
    if (at.some((corner) => Math.abs(p[corner + 1] - height) > 0.002)) continue
    const under = steps.findIndex((step) => step - height >= THIN[0] && step - height <= THIN[1])
    if (under >= 0 && at.every((corner) => out.has(spot(corner, under)))) unseen.push(i)
    const step = stepOf(height)
    if (step < 0) continue
    for (const corner of at)
      if (!corners.has(corner) && out.has(spot(corner, step))) put(corner, step, p[corner + 1], 0)
  }
  return { corners, unseen }
}
