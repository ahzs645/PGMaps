/**
 * The outdoor part of a trip in plain steps. The trails are kept in short, numbered pieces that no sign names,
 * so a person is told where to turn instead: at a meeting of paths, and onto the path from a door. No DOM.
 */
import { groundDistance } from '../dev-georeference/transforms'
import type { OutdoorLine } from './campusJourney'
import type { XY } from './walking'

export interface Walked {
  message: string
  metres: number
  line: OutdoorLine
}
/** Metres and degrees. */
const rules = {
  /** A turn is read from the way walked this far either side of it. */
  look: 8,
  turn: 45,
  /** Onto a path from a door, and below `bear` a bend. */
  first: 30,
  bear: 60,
  /** Turns closer than this to one another or to either end are not told apart. */
  between: 12,
  /** A corner this close to where paths meet is at it. */
  fork: 4,
}
/** Names of numbered pieces and of walks named for a door. Neither is written on anything. */
const unnamed = /^Trail \d|entrance|approach|vestibule|Building 8 to|EFL to/
const nameOf = (message: string) => {
  const name = message.replace(/^Follow | · [\d.]+ k?m$/g, '').replace(' · ', ' ')
  return unnamed.test(name) ? 'the path' : name
}

/** Degrees, turning left as they grow. */
function heading(from: XY, to: XY) {
  const east = (to[0] - from[0]) * Math.cos((from[1] * Math.PI) / 180)
  return (Math.atan2(to[1] - from[1], east) * 180) / Math.PI
}
const turned = (from: number, to: number) => ((((to - from + 180) % 360) + 360) % 360) - 180
const words = (degrees: number) =>
  (Math.abs(degrees) < rules.bear ? 'Bear ' : 'Turn ') + (degrees > 0 ? 'left' : 'right')

/** Distances along a line, and the line between two of them. */
function measured(points: readonly XY[]) {
  const along = [0]
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + groundDistance(points[i - 1], points[i]))
  const total = along[along.length - 1]
  const at = (metres: number): XY => {
    const m = Math.max(0, Math.min(total, metres))
    const i = Math.max(
      1,
      along.findIndex((d) => d >= m),
    )
    const t = (m - along[i - 1]) / (along[i] - along[i - 1] || 1)
    const [a, b] = [points[i - 1], points[i]]
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
  }
  return {
    along,
    total,
    /** The way a person is going when they get here, and when they leave. */
    into: (metres: number) => heading(at(metres - rules.look), at(metres)),
    outOf: (metres: number) => heading(at(metres), at(metres + rules.look)),
  }
}

/** `before` is the walk out of a door, `goal` what the path is followed to. `from` counts the steps given. */
export function plainWalk(steps: readonly Walked[], forks: readonly XY[], before?: OutdoorLine, goal?: string) {
  const points: XY[] = []
  /** Where each step given starts, as a point of the whole line. */
  const starts = steps.map(({ line }) => {
    const joined = points.length && groundDistance(points[points.length - 1], line.points[0]) < 0.05
    points.push(...(joined ? line.points.slice(1) : line.points))
    return points.length - line.points.length
  })
  if (points.length < 2) return steps.map((step, i) => ({ ...step, from: [i] }))
  const { along, total, into, outOf } = measured(points)

  const cuts: { at: number; degrees: number }[] = []
  points.forEach((point, i) => {
    const metres = along[i]
    if (metres < rules.between || total - metres < rules.between) return
    if (!forks.some((fork) => groundDistance(fork, point) < rules.fork)) return
    const degrees = turned(into(metres), outOf(metres))
    if (Math.abs(degrees) < rules.turn) return
    const last = cuts[cuts.length - 1]
    if (!last || metres - along[last.at] >= rules.between) cuts.push({ at: i, degrees })
    else if (Math.abs(degrees) > Math.abs(last.degrees)) cuts[cuts.length - 1] = { at: i, degrees }
  })

  const out = before && before.points.length > 1 ? measured(before.points) : undefined
  const first = out ? turned(out.into(out.total), outOf(0)) : 0
  const scale = steps.reduce((sum, s) => sum + s.metres, 0) / total
  return [{ at: 0, degrees: first }, ...cuts].map(({ at, degrees }, i) => {
    const to = cuts[i]?.at ?? points.length - 1
    // The steps given that this one covers, and how much of each.
    const from = steps.flatMap((_, n) => {
      const share = Math.min(along[to], along[starts[n + 1]] ?? total) - Math.max(along[at], along[starts[n]])
      return share > 0.01 ? [{ n, share }] : []
    })
    const most = from.reduce((a, b) => (b.share > a.share ? b : a))
    const name = nameOf(steps[most.n].message)
    const turns = Math.abs(degrees) >= (i ? rules.turn : rules.first)
    const lines = from.map(({ n }) => steps[n].line)
    const line: OutdoorLine = {
      ...lines[lines.length - 1],
      points: points.slice(at, to + 1),
      levels: [...new Set(lines.flatMap((l) => l.levels))],
      opens: lines.map((l) => l.opens).find(Boolean),
    }
    return {
      message:
        (!turns
          ? 'Follow ' + name
          : words(degrees) + (name === 'the path' ? ' and follow the path' : ' onto ' + name)) +
        (goal && to === points.length - 1 ? ' to ' + goal : ''),
      metres: (along[to] - along[at]) * scale,
      line,
      from: from.map(({ n }) => n),
    }
  })
}
