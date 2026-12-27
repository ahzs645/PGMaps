import type { IndoorDrawing } from '@pgmaps/geo-toolkit/indoor'

/** How thick the visitor's drawings make the steps of a lecture theatre. */
const THIN = [0.03, 0.07]
/** A curved row has at least this many corners. A thin thing with fewer is no step. */
const MANY = 40

/**
 * The visitor draws the steps of a lecture theatre as thin plates with nothing between them. This gives the lower
 * corners of their edges the height of the step under them, by where the corner is in `positions`.
 */
export function stepFronts({ positions: p, indices, solidEnd }: IndoorDrawing) {
  const corners: [corner: number, top: number][] = []
  for (let i = solidEnd; i < indices.length; i += 3) {
    const at = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
    const heights = at.map((corner) => p[corner + 1])
    const [low, top] = [Math.min(...heights), Math.max(...heights)]
    if (top - low < THIN[0] || top - low > THIN[1]) continue
    for (const corner of at) if (p[corner + 1] - low < 0.01) corners.push([corner, top])
  }
  const known = new Map<number, number>()
  for (const [, top] of corners) known.set(Math.round(top * 100), (known.get(Math.round(top * 100)) ?? 0) + 1)
  // From the highest step down. What is under the last one is as deep as the one over it.
  const steps = [...known].flatMap(([top, count]) => (count < MANY ? [] : [top / 100])).sort((a, b) => b - a)
  const deep = steps.length > 1 ? steps[0] - steps[1] : 0
  return new Map(
    corners.flatMap(([corner, top]) =>
      steps.some((step) => Math.abs(step - top) < 0.01)
        ? [[corner, steps.find((step) => step < top - 0.01) ?? top - deep] as const]
        : [],
    ),
  )
}
