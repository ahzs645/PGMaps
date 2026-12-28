/**
 * How much room a sheet panel's contents need along the column or row its panels share: the panel is drawn at
 * trial lengths and the shortest length at which it prints all it prints with the whole run, inside its own box, is
 * its need. A panel shorter than that hides part of its contents (a road table's rows, a legend's items, a footer's
 * lines). No DOM or network access.
 */
import type { DrawOp } from './drawOps'
import type { Rect } from './layout'
import { textWidth } from './textMetrics'

export type PanelAxis = 'column' | 'row'

/** The farthest any operation reaches along the axis: down a column, right along a row. */
export function opsReach(ops: readonly DrawOp[], axis: PanelAxis): number {
  let reach = -Infinity
  const at = (x: number, y: number) => {
    reach = Math.max(reach, axis === 'column' ? y : x)
  }
  for (const op of ops) {
    switch (op.op) {
      case 'rect':
      case 'image':
        at(op.x + op.w, op.y + op.h)
        break
      case 'circle':
        at(op.x + op.r, op.y + op.r)
        break
      case 'path':
        for (const part of op.parts) for (const [x, y] of part) at(x, y)
        break
      case 'curves':
        for (const part of op.parts) {
          at(part.start[0], part.start[1])
          for (const segment of part.segments) for (const [x, y] of segment) at(x, y)
        }
        break
      case 'text': {
        if (op.angle) {
          at(op.x, op.y)
          break
        }
        const width = textWidth(op.text, op.size, op.style === 'bold' ? 'bold' : 'normal')
        const right = op.align === 'right' ? op.x : op.align === 'center' ? op.x + width / 2 : op.x + width
        at(right, op.y + op.size * (op.baseline === 'middle' ? 0.45 : 0.25))
        break
      }
      case 'use':
        at(op.x, op.y)
        break
    }
  }
  return reach
}

/** The characters a panel prints, spaces and ellipses aside: fewer means something was left out or cut short. */
export function opsChars(ops: readonly DrawOp[]): number {
  let count = 0
  for (const op of ops) if (op.op === 'text') count += op.text.replace(/[\s…]/g, '').length
  return count
}

/**
 * The length `draw` needs along `axis` from `rect`'s start, at most `longest`: the shortest at which it prints as
 * many characters as at `longest` with nothing past its end. `cannot` when even `longest` leaves some out.
 */
export function panelNeed(
  draw: (rect: Rect) => DrawOp[],
  rect: Rect,
  axis: PanelAxis,
  longest: number,
  tolerance: number,
): { length: number; cannot: boolean } {
  const start = axis === 'column' ? rect.y : rect.x
  const sized = (length: number): Rect => (axis === 'column' ? { ...rect, h: length } : { ...rect, w: length })
  const all = opsChars(draw(sized(longest)))
  const fits = (length: number) => {
    const ops = draw(sized(length))
    return opsChars(ops) >= all && opsReach(ops, axis) <= start + length + tolerance
  }
  if (!fits(longest)) return { length: longest, cannot: true }
  let lo = 0,
    hi = longest
  for (let i = 0; i < 16 && hi - lo > tolerance / 2; i++) {
    const mid = (lo + hi) / 2
    if (fits(mid)) hi = mid
    else lo = mid
  }
  return { length: hi, cannot: false }
}
