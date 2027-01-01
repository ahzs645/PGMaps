/**
 * A finished trip in fewer, plainer steps, for the page's list and cards. Each hallway leg is read again by
 * `plainSteps.ts` from the line the floors draw. A leg whose steps do not lie end to end on that line keeps the
 * visitor's own words, so nothing is said of a place that cannot be told. No DOM.
 */
import type { Journey, OutdoorLine } from './campusJourney'
import type { FloorLine, Storey } from './mapFloors'
import { plainSteps, type Around, type Beside, type PlainStep, type Said } from './plainSteps'
import { plainWalk } from './plainWalk'
import { apart, headingOf, type Spot, type StepMap } from './stepMap'
import type { TautFloors } from './tautLine'
import type { JourneyFloors } from './tripShape'
import type { XY } from './walking'

type Step = Journey['steps'][number]
type Drawn = Journey & { floors: JourneyFloors }

/** The steps' own parts of the line, or nothing unless they follow one another and are as long as they say. */
function partsOf(steps: readonly Step[], lines: readonly (FloorLine | undefined)[]): Said[] | undefined {
  const said: Said[] = []
  let last: Spot | undefined
  for (const [i, { message, metres, floor }] of steps.entries()) {
    const line = lines[i]
    if (!line || !floor || metres === undefined || line.storey !== floor) return undefined
    const climb = message.startsWith('Take ')
    // A step of no length is drawn with the last of the one before it.
    const points = metres < 0.02 && !climb ? line.points.slice(-1) : line.points
    if (climb) last = undefined
    else {
      const long = points.slice(1).reduce((sum, p, n) => sum + apart(points[n], p), 0)
      if (Math.abs(long - metres) > 0.05 + metres * 0.005 || (last && apart(last, points[0]) > 0.05)) return undefined
      last = points[points.length - 1]
    }
    said.push({ message, metres, floor, points })
  }
  return said
}

/** What the trip does just before or after a leg, with the way through a doorway where the drawing has it. */
function joinTo(step: Step | undefined): Beside | undefined {
  if (!step) return undefined
  if (step.crossing) {
    const { threshold, direction } = step.crossing
    const out = threshold && threshold.points.length > 1 && headingOf(threshold.points[0], threshold.points.at(-1)!)
    return {
      by: 'door',
      door: step.crossing.room,
      heading: out === undefined || out === false ? undefined : out + (direction === 'Exit' ? 0 : 180),
    }
  }
  if (step.lower) return { by: /\b(lift|elevator)\b/i.test(step.message) ? 'lift' : 'steps' }
  return undefined
}

/** Whether a line runs from the first to the last of these points. */
const covers = (line: FloorLine | undefined, points: readonly Spot[]) =>
  !!line && apart(line.points[0], points[0]) < 0.01 && apart(line.points.at(-1)!, points.at(-1)!) < 0.01

/** What an outdoor walk leads to. */
function goalOf(step: Step | undefined, to: string | undefined) {
  if (!step) return to
  if (step.crossing) return 'door ' + step.crossing.room
  if (/Sport Centre/.test(step.message)) return 'the Sport Centre'
  return /lab lobby/.test(step.message) ? 'the Forestry Laboratory' : undefined
}

/** In metres either side of a bend, and degrees. A bend that the drawn line hardly makes is straight ahead. */
const BESIDE = 5
const SLIGHT = 20
/** Leaves out a "Bear left" where the drawn line goes straight on. The step before goes on through it. */
function withoutSlight(steps: readonly PlainStep[], floors: readonly (Storey | undefined)[], taut: TautFloors) {
  const kept: PlainStep[] = []
  for (const step of steps) {
    const last = kept.at(-1)
    const storey = floors[step.from[0]]
    if (last && storey && storey === floors[last.from[0]] && /^Bear (left|right)( by the \w+)?$/.test(step.message)) {
      const turn = taut.turn({ storey, points: step.points as FloorLine['points'] }, BESIDE, BESIDE)
      if (turn !== undefined && turn < SLIGHT) {
        kept[kept.length - 1] = {
          ...last,
          metres: last.metres + step.metres,
          from: [...new Set([...last.from, ...step.from])],
          points: [...last.points, ...step.points.slice(1)],
        }
        continue
      }
    }
    kept.push(step)
  }
  return kept
}

/** `forks` are the places where outdoor paths meet, and `to` the name of the place a trip ends at. `taut` is how it is drawn. */
export function plainJourney<T extends Drawn>(
  journey: T,
  map: StepMap,
  { forks = [], to: place, taut }: { forks?: readonly XY[]; to?: string; taut?: TautFloors } = {},
): T {
  const given = journey.overview?.sections ?? {}
  const sections: Record<number, OutdoorLine> = {}
  const isPath = (i: number) => {
    const step = journey.steps[i]
    return !!given[i] && !!step && /^Follow /.test(step.message) && !step.floor && !step.facility && !step.crossing
  }
  const steps: Step[] = []
  const lines: JourneyFloors['steps'] = []
  /** Where each of the steps given went. */
  const moved: number[] = []
  for (let i = 0; i < journey.steps.length; ) {
    const leg = journey.steps[i].indoor?.leg
    let to = i + 1
    if (isPath(i)) {
      while (isPath(to)) to++
      const walked = journey.steps
        .slice(i, to)
        .map(({ message, metres = 0 }, n) => ({ message, metres, line: given[i + n] }))
      // The way out of a door leads onto the path, so its line is where the first turn is read from.
      for (const { from, line, ...said } of plainWalk(walked, forks, given[i - 1], goalOf(journey.steps[to], place))) {
        for (const n of from) moved[i + n] ??= steps.length
        sections[steps.length] = line
        steps.push({ ...journey.steps[i + from[0]], ...said })
        lines.push(undefined)
      }
      i = to
      continue
    }
    while (leg && to < journey.steps.length && journey.steps[to].indoor?.leg === leg) to++
    const own = journey.steps.slice(i, to)
    const drawn = journey.floors.steps.slice(i, to)
    const said = leg && partsOf(own, drawn)
    const around: Around = { before: joinTo(journey.steps[i - 1]), after: joinTo(journey.steps[to]) }
    // Between two things that say nothing of themselves, the ends of a leg are places passed.
    if (said && (i === 0 || around.before) && (to === journey.steps.length || around.after)) {
      const plain = plainSteps(said, map, undefined, around)
      const floors = own.map((step) => step.floor)
      for (const { message, metres, from, points } of taut ? withoutSlight(plain, floors, taut) : plain) {
        for (const n of from) moved[i + n] ??= steps.length
        const first = own[from[0]]
        lines.push(
          // One with nothing to walk is drawn with the last of the line that leads to it.
          first.message === message && (points.length === 1 || covers(drawn[from[0]], points))
            ? drawn[from[0]]
            : { storey: first.floor!, points: points as FloorLine['points'] },
        )
        steps.push({ ...first, message, metres })
      }
    } else
      own.forEach((step, n) => {
        moved[i + n] = steps.length
        if (given[i + n]) sections[steps.length] = given[i + n]
        steps.push(step)
        lines.push(drawn[n])
      })
    i = to
  }
  for (let i = 0; i < journey.steps.length; i++) moved[i] ??= Math.max(0, moved[i - 1] ?? 0)
  const { overview, show } = journey
  return {
    ...journey,
    steps,
    floors: { ...journey.floors, steps: lines },
    overview: overview && {
      ...overview,
      doors: overview.doors.map((d) => ({ ...d, index: moved[d.index] ?? d.index })),
      sections,
    },
    show(index, guide) {
      show(index === undefined ? undefined : moved.indexOf(index), guide)
    },
  }
}
