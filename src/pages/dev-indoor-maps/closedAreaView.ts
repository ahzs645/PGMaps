/**
 * How a blocked area is drawn: slanted lines across it, the same distance apart on the ground at any zoom, so they
 * lie on the floor when the map is tilted. No DOM.
 */
import { isInside } from './areaShape'
import { areaDates, type ClosedArea } from './campusRules'
import { drawingColours } from './presentation'

type Point = readonly [number, number]
type Line = [Point, Point]

const colours = { closed: drawingColours.closed, avoid: drawingColours.avoid, open: '#64748b' } as const
const words = { closed: 'Closed', avoid: 'Best avoided', open: 'Fenced' } as const
export const areaColour = ({ mode }: Pick<ClosedArea, 'mode'>) => colours[mode]
export const areaWords = ({ mode }: Pick<ClosedArea, 'mode'>) => words[mode]

/** Lines at 45 degrees inside a ring, `gap` apart. A very large area gets wider gaps, not more than `most` lines. */
export function hatchLines(ring: readonly Point[], gap: number, most = 120): Line[] {
  // Along (1, 1) every line has one value of x - z.
  const across = ring.map(([x, z]) => x - z)
  const [low, high] = [Math.min(...across), Math.max(...across)]
  const step = Math.max(gap * Math.SQRT2, (high - low) / most)
  if (!(step > 0)) return []
  const lines: Line[] = []
  for (let c = (Math.floor(low / step) + 0.5) * step; c < high; c += step) {
    const cuts: Point[] = []
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]
      const [p, q] = [a[0] - a[1] - c, b[0] - b[1] - c]
      if (p > 0 === q > 0) return
      const t = p / (p - q)
      cuts.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])])
    })
    cuts.sort((a, b) => a[0] - b[0])
    for (let i = 1; i < cuts.length; i += 2) lines.push([cuts[i - 1], cuts[i]])
  }
  return lines
}

/** Somewhere inside for its name: the middle, or for a bent area the middle of its longest line. */
export function areaMiddle(ring: readonly Point[]): Point {
  const [x, z] = [0, 1].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / ring.length)
  if (isInside([x, z], ring)) return [x, z]
  const size = Math.max(...[0, 1].map((k) => Math.max(...ring.map((p) => p[k])) - Math.min(...ring.map((p) => p[k]))))
  const long = ([a, b]: Line) => Math.hypot(b[0] - a[0], b[1] - a[1])
  const [best] = hatchLines(ring, size / 40).sort((a, b) => long(b) - long(a))
  return best ? [(best[0][0] + best[1][0]) / 2, (best[0][1] + best[1][1]) / 2] : ring[0]
}

/** What the map says when an area is tapped, a line each. */
export const areaLines = (area: ClosedArea): string[] =>
  [area.reason, areaDates(area), area.note].filter((line) => line !== undefined)
