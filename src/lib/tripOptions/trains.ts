/**
 * A journey by the clock: which trains of the timetable it takes on a date, and what comes after when one is missed.
 * Times are minutes after midnight, past 1440 for a train after it. Pure and DOM-free.
 */
import type { JourneyStep, TripJourney, TripOptions, TripSight, TrainRide } from './model'
import { tripJourneys, tripPlaces } from './places'

export interface Run {
  dep: number
  arr: number
  /** Where it ends, as its front says. */
  to?: string
  /** "Skyliner 38", for a train with a name of its own. */
  name?: string
  /** The same train has the same number in the next ride. */
  train?: number
  /** It goes on as the next ride, with no change between. */
  through?: true
}

const two = (number: number) => String(number).padStart(2, '0')
/** 945 as "15:45". */
export const hourOf = (minutes: number) => `${two(Math.floor(minutes / 60) % 24)}:${two(minutes % 60)}`

const byRide = new WeakMap<TripOptions, Map<string, TrainRide>>()
const keyOf = ({ line, from, to }: Pick<JourneyStep, 'line' | 'from' | 'to'>) => [line, from, to].join('|')
/** What the timetable has on a ride: its platform, where it heads, and its runs by date. */
export function trainRide(trip: TripOptions, step: JourneyStep): TrainRide | undefined {
  let rides = byRide.get(trip)
  if (!rides) {
    rides = new Map((trip.trains?.rides ?? []).map((ride) => [keyOf(ride), ride]))
    byRide.set(trip, rides)
  }
  return step.mode === 'ride' ? rides.get(keyOf(step)) : undefined
}

export function runsOf(trip: TripOptions, step: JourneyStep, date: string): Run[] {
  const words = trip.trains?.words ?? []
  const day = trainRide(trip, step)?.days.find(({ dates }) => dates.includes(date))
  return (day?.runs ?? []).map(([dep, arr, to, name, train]) => ({
    dep,
    arr,
    to: words[to] || undefined,
    name: words[name] || undefined,
    train: train < 0 ? undefined : train,
  }))
}

export interface TimedStep {
  part: number
  step: JourneyStep
  from: number
  to: number
  /** The train taken, where the timetable has the ride. */
  run?: Run
  /** The one before that can still be caught by hurrying, and the ones after it. */
  sooner?: Run
  later?: Run[]
  /** The train that was planned, when it has left by then. */
  missed?: Run
  /** The train before carries on: nobody gets off. */
  stay?: true
  /** Nothing leaves any more that day. */
  over?: true
}

/**
 * Nobody needs longer than this to get to a first platform, or from one to another. What a file allows beyond it is
 * waiting for a train it has in mind.
 */
const BOARD = 4
const CHANGE = 7
const LATER = 3

/** Whether a step means this very train: "Skyliner 38 to Nippori", "09:38 departure". */
const isPlanned = ({ label }: JourneyStep, { dep, name }: Run) =>
  label.includes(hourOf(dep)) || (!!name && `${label} `.search(new RegExp(`(^|\\W)${name}(?!\\d)`)) >= 0)

/**
 * A journey with the trains it really gets when it leaves at `leave`. `picks` are departures chosen by hand, by the
 * step they are for, and hold as long as the trains before still make them.
 */
export function timeJourney(
  trip: TripOptions,
  { steps }: Pick<TripJourney, 'steps'>,
  date: string,
  leave: number,
  picks: Record<number, number> = {},
): TimedStep[] {
  const timed: TimedStep[] = []
  let now = leave
  let last: Run | undefined
  let rode = false
  for (const [part, step] of steps.entries()) {
    const next = steps[part + 1]
    const ahead = next ? runsOf(trip, next, date) : []
    if (step.mode !== 'ride') {
      const same = last?.train !== undefined && ahead.some(({ train, dep }) => train === last?.train && dep >= now)
      const takes = same
        ? 0
        : step.mode === 'wait' && ahead.length
          ? Math.min(step.minutes, rode ? CHANGE : BOARD)
          : step.minutes
      timed.push({ part, step, from: now, to: now + takes, ...(same && { stay: true }) })
      now += takes
      if (step.mode === 'walk') last = undefined
      continue
    }
    rode = true
    const onward = steps[part + 1]?.mode === 'wait' && steps[part + 2] ? runsOf(trip, steps[part + 2], date) : []
    const goesOn = new Set(onward.flatMap(({ train }) => train ?? []))
    const runs = runsOf(trip, step, date).map(
      (run): Run => (run.train !== undefined && goesOn.has(run.train) ? { ...run, through: true } : run),
    )
    const before = timed[timed.length - 1]
    if (!runs.length) {
      timed.push({ part, step, from: now, to: now + step.minutes })
      now += step.minutes
      last = undefined
      continue
    }
    const reached = before?.step.mode === 'wait' ? before.from : now
    const carried = before?.stay && runs.find(({ train }) => train === last?.train)
    const planned = runs.find((run) => isPlanned(step, run))
    const chosen = runs.find(({ dep }) => dep === picks[part] && dep >= reached)
    const first = runs.find(({ dep }) => dep >= now)
    const run = chosen || carried || (planned && planned.dep >= now ? planned : first)
    if (!run) {
      timed.push({ part, step, from: now, to: now, over: true, ...(planned && { missed: planned }) })
      return timed
    }
    const at = runs.indexOf(run)
    const sooner = runs[at - 1]
    if (before?.step.mode === 'wait') before.to = run.dep
    timed.push({
      part,
      step,
      from: run.dep,
      to: run.arr,
      run,
      later: runs.slice(at + 1, at + 1 + LATER),
      ...(sooner && sooner.dep >= reached && { sooner }),
      ...(planned && planned.dep < run.dep && { missed: planned }),
    })
    now = run.arr
    last = run
  }
  return timed
}

export const hasTimes = (trip: TripOptions, { steps }: Pick<TripJourney, 'steps'>, date: string) =>
  steps.some((step) => runsOf(trip, step, date).length > 0)

export interface SeenOnWay extends Omit<TripSight, 'rides'> {
  after: number
  until?: number
  side?: TripSight['rides'][number]['side']
  seats?: string
}
/** What to look out for on a ride, in the order it comes past. */
export const sightsOn = (trip: TripOptions, step: JourneyStep): SeenOnWay[] =>
  step.mode !== 'ride'
    ? []
    : (trip.sights ?? [])
        .flatMap(({ rides, ...sight }) => {
          const seen = rides.find((ride) => keyOf(ride) === keyOf(step))
          if (!seen) return []
          const { after, until, side, seats, note = sight.note } = seen
          return [{ ...sight, after, until, side, seats, note }]
        })
        .sort((a, b) => a.after - b.after)

/** The stations of a journey in order, each once: A, B, C on the map and in its steps. */
export const stopsOnWay = ({ steps }: Pick<TripJourney, 'steps'>): string[] => [
  ...new Set(steps.flatMap(({ mode, from, to }) => (mode === 'ride' ? [from ?? '', to ?? ''] : [])).filter(Boolean)),
]
export const letterOf = (index: number) => String.fromCharCode(65 + (index % 26))

/** Words that only say there is a platform to find, which the names of the station and the line say better. */
const PLAIN_WAIT =
  /^(find (the|your) .*(platform|connection|local)\b(?!.*\d\d:\d\d)|(change|transfer|cross) (to|jr)\b|be there early|[\w ]+ platform$)/i

/** What a step is in the names of its stations: "Change at Nippori to JR Yamanote", and what else its file says. */
export function stepWords(trip: TripOptions, way: number, part: number): { title: string; detail?: string } {
  const { steps } = tripJourneys(trip)[way]
  const step = steps[part]
  const names = tripPlaces(trip)
  const name = (id?: string) => (id ? names[id]?.name : undefined)
  if (step.mode === 'ride') {
    const [from, to] = [name(step.from), name(step.to)]
    if (!from || !to) return { title: step.label }
    // A seat or a train to look for stays, and "JR Yamanote to Akihabara" is said by the rest.
    const [first, ...rest] = step.label.split(' · ')
    const own = [...(/\d/.test(first) ? [first.replace(/ to [^·]*$/, '')] : []), ...rest].filter(
      (word) => word !== 'target',
    )
    return { title: `${step.line ?? first} to ${to}`, detail: own.join(' · ') || undefined }
  }
  const [title, ...rest] = step.label.split(' · ')
  const next = steps[part + 1]
  const before = steps[part - 1]
  if (step.mode === 'wait' && next?.mode === 'ride' && name(next.from) && PLAIN_WAIT.test(step.label)) {
    const line = next.line ?? next.label
    const changing = steps.slice(0, part).some(({ mode }) => mode === 'ride') && before?.mode !== 'walk'
    const detail = rest.join(' · ')
    return {
      title: `${changing ? 'Change' : 'Board'} at ${name(next.from)}${changing ? ` to ${line}` : ''}`,
      detail: detail || undefined,
    }
  }
  return { title, detail: rest.join(' · ') || undefined }
}
