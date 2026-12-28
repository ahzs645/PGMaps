import type { Grid } from './detect'

type Frame = Pick<Grid, 'width' | 'height'>
/** Lines in cells, from the frame's northwest corner. An outline's first ring is its edge and the rest its holes. */
export type Shape = { lines: [x: number, y: number][][]; filled: boolean }

const apart = (x: number, y: number, [ax, ay]: number[], [bx, by]: number[]) => {
  const [dx, dy] = [bx - ax, by - ay]
  const long = dx * dx + dy * dy
  const at = long ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long)) : 0
  return Math.hypot(x - ax - at * dx, y - ay - at * dy)
}

/** Marks every cell whose middle is on a shape, or within `reach` cells of its edge. */
export function markShapes(mask: Uint8Array, { width, height }: Frame, shapes: Shape[], reach: number) {
  for (const { lines, filled } of shapes) {
    if (filled) {
      const ys = lines[0].map(([, y]) => y)
      const [top, bottom] = [Math.min(...ys), Math.max(...ys)]
      for (let row = Math.max(0, Math.floor(top)); row < Math.min(height, Math.ceil(bottom)); row++) {
        const y = row + 0.5
        const cuts = lines
          .flatMap((line) =>
            line.flatMap(([bx, by], i) => {
              const [ax, ay] = line[(i || line.length) - 1]
              return ay > y !== by > y ? [ax + ((y - ay) / (by - ay)) * (bx - ax)] : []
            }),
          )
          .sort((a, b) => a - b)
        for (let k = 0; k + 1 < cuts.length; k += 2)
          for (let x = Math.max(0, Math.ceil(cuts[k] - 0.5)); x < Math.min(width, cuts[k + 1] - 0.5); x++)
            mask[row * width + x] = 1
      }
    }
    for (const line of lines)
      line.forEach((b, i) => {
        // A lone point is a line back to itself.
        if (!i && line.length > 1) return
        const a = line[Math.max(0, i - 1)]
        const from = (axis: 0 | 1) => Math.max(0, Math.floor(Math.min(a[axis], b[axis]) - reach))
        const to = (axis: 0 | 1, most: number) => Math.min(most, Math.ceil(Math.max(a[axis], b[axis]) + reach))
        for (let y = from(1); y < to(1, height); y++)
          for (let x = from(0); x < to(0, width); x++)
            if (apart(x + 0.5, y + 0.5, a, b) <= reach) mask[y * width + x] = 1
      })
  }
}
