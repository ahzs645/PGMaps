/** The campus marks as symbols for the floor plans: their icons as lines a PDF can hold. No DOM. */
import type { IconNode } from 'lucide-react'
import type { Point } from '@/lib/mapSheet/drawOps'
import { markShapes } from './campusMarkIcons'
import { markColour, markKinds, markNumber, type CampusMark, type MarkGroup, type MarkKind } from './campusMarks'
import type { PlanSymbol } from './floorPlan'

/** How many straight pieces a full turn is drawn with. The symbols are a few millimetres wide. */
const TURN = 24

/** An arc between two points as SVG writes it, without its first point. */
function arc([x1, y1]: Point, [rx, ry, tilt, large, sweep]: number[], [x2, y2]: Point): Point[] {
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [[x2, y2]]
  const [cos, sin] = [Math.cos((tilt * Math.PI) / 180), Math.sin((tilt * Math.PI) / 180)]
  const [mx, my] = [(x1 - x2) / 2, (y1 - y2) / 2]
  const [px, py] = [(cos * mx + sin * my) / rx, (cos * my - sin * mx) / ry]
  // Radii too small to reach are made just large enough.
  const reach = px * px + py * py
  const grow = Math.max(1, Math.sqrt(reach))
  const off = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (grow * grow) / reach - 1))
  const [cx, cy] = [off * py, -off * px]
  const from = Math.atan2(py - cy, px - cx)
  let turn = Math.atan2(-py - cy, -px - cx) - from
  if (sweep && turn < 0) turn += 2 * Math.PI
  if (!sweep && turn > 0) turn -= 2 * Math.PI
  const steps = Math.max(1, Math.ceil((Math.abs(turn) / (2 * Math.PI)) * TURN))
  return Array.from({ length: steps }, (_, i): Point => {
    if (i === steps - 1) return [x2, y2]
    const a = from + (turn * (i + 1)) / steps
    const [x, y] = [(cx + grow * Math.cos(a)) * rx, (cy + grow * Math.sin(a)) * ry]
    return [cos * x - sin * y + (x1 + x2) / 2, sin * x + cos * y + (y1 + y2) / 2]
  })
}
/** A curve with one or two handles, without its first point. */
const curve = (points: readonly Point[]): Point[] =>
  Array.from({ length: 8 }, (_, i) => {
    const t = (i + 1) / 8
    let row = points
    while (row.length > 1)
      row = row.slice(1).map(([x, y], j): Point => [row[j][0] + (x - row[j][0]) * t, row[j][1] + (y - row[j][1]) * t])
    return row[0]
  })

const holds: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }
/** The lines of an SVG path, its curves in short straight pieces. */
export function pathLines(d: string): Point[][] {
  const lines: Point[][] = []
  let line: Point[] = []
  let at: Point = [0, 0]
  // The last handle, which a smooth curve carries on from.
  let handle: { of: string; at: Point } | undefined
  for (const [, letter, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const command = letter.toUpperCase()
    const near = letter !== command
    const size = holds[command]
    if (size === undefined) throw Error('An icon has a path that cannot be read: ' + letter)
    // An arc's two switches are written without a space after them.
    const numbers: number[] = []
    const next = /[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/iy
    const flag = /[\s,]*([01])/y
    for (let i = 0; i < rest.length; ) {
      const reader = command === 'A' && [3, 4].includes(numbers.length % 7) ? flag : next
      reader.lastIndex = i
      const found = reader.exec(rest)
      if (!found) break
      numbers.push(Number(found[1]))
      i = reader.lastIndex
    }
    if (command === 'Z') {
      line.push(line[0])
      at = line[0]
      line = []
      continue
    }
    for (let i = 0; i + size <= numbers.length; i += size) {
      const n = numbers.slice(i, i + size)
      const point = (j: number): Point => (near ? [at[0] + n[j], at[1] + n[j + 1]] : [n[j], n[j + 1]])
      if (command === 'M' && !i) {
        at = point(0)
        lines.push((line = [at]))
        continue
      }
      // After a closed line, the next one starts where it did.
      if (!line.length) lines.push((line = [at]))
      const mirrored = (of: string): Point =>
        handle?.of === of ? [2 * at[0] - handle.at[0], 2 * at[1] - handle.at[1]] : at
      let more: Point[]
      let held: typeof handle
      if (command === 'H') more = [[n[0] + (near ? at[0] : 0), at[1]]]
      else if (command === 'V') more = [[at[0], n[0] + (near ? at[1] : 0)]]
      else if (command === 'A') more = arc(at, n, point(5))
      else if (command === 'C' || command === 'S') {
        const second = point(size - 4)
        more = curve([at, command === 'C' ? point(0) : mirrored('C'), second, point(size - 2)])
        held = { of: 'C', at: second }
      } else if (command === 'Q' || command === 'T') {
        const only = command === 'Q' ? point(0) : mirrored('Q')
        more = curve([at, only, point(size - 2)])
        held = { of: 'Q', at: only }
      } else more = [point(0)]
      line.push(...more)
      at = more.at(-1)!
      handle = held
    }
  }
  return lines
}

/** An icon's lines in its box of 24. */
export function iconLines(node: IconNode): Point[][] {
  return node.flatMap(([tag, a]) => {
    const n = (key: string) => Number(a[key] ?? 0)
    if (tag === 'path') return pathLines(a.d)
    if (tag === 'line')
      return [
        [
          [n('x1'), n('y1')],
          [n('x2'), n('y2')],
        ],
      ]
    if (tag === 'circle' || tag === 'ellipse') {
      const [rx, ry] = tag === 'circle' ? [n('r'), n('r')] : [n('rx'), n('ry')]
      return [
        Array.from({ length: TURN + 1 }, (_, i): Point => {
          const angle = (i / TURN) * 2 * Math.PI
          return [n('cx') + rx * Math.cos(angle), n('cy') + ry * Math.sin(angle)]
        }),
      ]
    }
    if (tag === 'rect') {
      const [x, y, w, h, r] = [n('x'), n('y'), n('width'), n('height'), n('rx')]
      const turn = `a${r} ${r} 0 0 1 `
      return pathLines(
        `M${x + r} ${y}h${w - 2 * r}${turn}${r} ${r}v${h - 2 * r}${turn}${-r} ${r}h${2 * r - w}${turn}${-r} ${-r}v${2 * r - h}${turn}${r} ${-r}z`,
      )
    }
    if (tag === 'polyline' || tag === 'polygon') return pathLines('M' + a.points + (tag === 'polygon' ? 'z' : ''))
    throw Error('An icon has a shape that cannot be drawn: ' + tag)
  })
}

const outlines = new Map<MarkKind, Point[][]>()
function outlineOf(kind: MarkKind) {
  let lines = outlines.get(kind)
  if (!lines) outlines.set(kind, (lines = iconLines(markShapes(kind))))
  return lines
}

/** The marks of these groups, for the pages of their floors. Those outdoors go on the campus page. */
export const planSymbols = (marks: readonly CampusMark[], groups: ReadonlySet<MarkGroup>): PlanSymbol[] =>
  marks
    // Flagpoles and speed bumps are only in the campus model. Hydrants go with the other safety equipment.
    .filter(({ kind }) => groups.has(markKinds[kind].group) && kind !== 'flagpole' && kind !== 'speed-bump')
    .map((mark) => {
      const { label, avoid } = markKinds[mark.kind]
      return {
        kind: mark.kind,
        label: avoid ? label + ', only in an emergency' : label,
        icon: label[0],
        outline: outlineOf(mark.kind),
        // Paper is always light.
        colour: markColour(mark, false),
        number: markNumber(mark),
        // Never to be taken for one of the usual ways out, which say EXIT.
        caption: avoid ? label.toUpperCase().split(' ') : undefined,
        position: mark.at,
        floor: mark.floor,
      }
    })
