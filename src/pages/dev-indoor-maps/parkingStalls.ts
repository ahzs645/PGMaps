/**
 * The stalls of a parking lot, counted from its painted lines (`campus-site.json`). A stall is the room between two
 * lines side by side, so the count follows the drawing when a line is added or moved. No DOM.
 */
import type { Point } from '@/lib/mapSheet/drawOps'
import { mapToSite, type CampusSite } from './campusSite'
import { containsPoint } from './roomAreas'

/** In metres: how long the lines are, and how far apart. */
const kinds = [
  /** Parked beside each other. Narrower is a line drawn twice, wider is an aisle. */
  { length: [3, 14], apart: [1.7, 4.6], turn: 0.15 },
  /** Parked one behind the other along a kerb, between short ticks. */
  { length: [1.5, 3.6], apart: [5, 8.3], turn: 0.4 },
] as const
/** Nearer than this two stalls are one, beside a line that is drawn twice. */
const SAME = 1.2

interface Line {
  mid: Point
  along: Point
  length: number
}
interface Stall {
  at: Point
  between: [Line, Line]
}

function measure(line: readonly Point[]): Line | undefined {
  if (line.length !== 2) return
  const [[ax, ay], [bx, by]] = line
  const length = Math.hypot(bx - ax, by - ay)
  return { mid: [(ax + bx) / 2, (ay + by) / 2], along: [(bx - ax) / length, (by - ay) / length], length }
}

/** The nearest line on one side of this one. */
function beside(line: Line, side: 1 | -1, lines: readonly Line[], { apart, turn }: (typeof kinds)[number]) {
  const [ux, uy] = line.along
  let best: { line: Line; width: number } | undefined
  for (const other of lines) {
    if (other === line || Math.abs(ux * other.along[1] - uy * other.along[0]) > turn) continue
    const dx = other.mid[0] - line.mid[0]
    const dy = other.mid[1] - line.mid[1]
    const width = side * (dy * ux - dx * uy)
    if (width < apart[0] || width > apart[1] || (best && width >= best.width)) continue
    // Side by side, not one after the other. Slanted stalls along a kerb step by up to 3.4 m.
    if (Math.abs(dx * ux + dy * uy) < Math.max(3.4, Math.abs(line.length - other.length) / 2 + 1.5))
      best = { line: other, width }
  }
  return best?.line
}

/** The middle of every stall in a lot, row by row, so that its place in the list is its number. */
export function stallsOf({
  lines,
  kerbs,
  hatched = [],
  notStalls = [],
  alsoStalls = [],
}: Pick<CampusSite['lots'][number], 'lines' | 'kerbs'> & {
  hatched?: Point[][]
  notStalls?: Point[]
  alsoStalls?: Point[]
}): Point[] {
  const measured = lines.flatMap((line) => measure(line) ?? [])
  const stalls: Stall[] = []
  for (const kind of kinds) {
    const painted = measured.filter(({ length }) => length >= kind.length[0] && length < kind.length[1])
    for (const line of painted)
      for (const side of [1, -1] as const) {
        const other = beside(line, side, painted, kind)
        if (!other) continue
        const at: Point = [(line.mid[0] + other.mid[0]) / 2, (line.mid[1] + other.mid[1]) / 2]
        if (stalls.some((stall) => Math.hypot(stall.at[0] - at[0], stall.at[1] - at[1]) < SAME)) continue
        if (kerbs.some((ring) => containsPoint([ring], ...at))) continue
        if (notStalls.some(([x, y]) => Math.hypot(x - at[0], y - at[1]) < SAME)) continue
        // A narrow striped patch may lie to one side of the middle.
        const striped = [0.25, 0.5, 0.75].some((t) => {
          const x = line.mid[0] + (other.mid[0] - line.mid[0]) * t
          const y = line.mid[1] + (other.mid[1] - line.mid[1]) * t
          return hatched.some((ring) => containsPoint([ring], x, y))
        })
        if (!striped) stalls.push({ at, between: [line, other] })
      }
  }
  return [...inRows(stalls), ...alsoStalls]
}

/** The lot a place on the map is in, by its longitude and latitude. */
export const lotAt = (site: CampusSite, at: Point) =>
  site.lots.find(({ area }) => containsPoint([area], ...mapToSite(site, at)))

/** Each row from one end to the other. */
function inRows(stalls: readonly Stall[]): Point[] {
  const at = new Map<Line, Stall[]>()
  for (const stall of stalls) for (const line of stall.between) at.set(line, [...(at.get(line) ?? []), stall])
  const next = (stall: Stall) => stall.between.flatMap((line) => at.get(line)!.filter((other) => other !== stall))
  const seen = new Set<Stall>()
  for (const start of [...stalls].sort((a, b) => Math.min(next(a).length, 2) - Math.min(next(b).length, 2)))
    for (let stall: Stall | undefined = start; stall && !seen.has(stall); ) {
      seen.add(stall)
      stall = next(stall).find((other) => !seen.has(other))
    }
  return Array.from(seen, (stall) => stall.at)
}
