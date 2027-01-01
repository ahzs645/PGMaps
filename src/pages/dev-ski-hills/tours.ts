/**
 * Guided tours of a hill (`docs/ski-hills.md`, Tours): lists of what to show and what to say of it, made from the hill's
 * own file, so every hill has them and none is written for one. The camera is the page's (`useTerrainFraming`). DOM-free.
 */
import { formatNumber } from '@/lib/format'
import {
  byRange,
  hardestRating,
  lineNoun,
  metres,
  rise,
  RATINGS,
  type SkiHill,
  type SkiItem,
  type SkiRun,
} from './skiHill'

export interface TourStop {
  /** What is chosen on the map while it is shown; null is the whole hill. */
  item: string | null
  title: string
  caption: string
}

export interface SkiTour {
  id: 'highlights' | 'lifts' | 'ratings'
  label: string
  description: string
  stops: TourStop[]
}

/** How long a stop is held, the flight to it included. */
export const STOP_MS = 8000
const MOST_LIFTS = 12

type Of<T extends SkiItem['type']> = Extract<SkiItem, { type: T }>
const most = <T>(items: readonly T[], value: (item: T) => number): T | undefined =>
  items.reduce<T | undefined>((best, item) => (!best || value(item) > value(best) ? item : best), undefined)

const runCaption = ({ dropM, lengthM, steepestGrade }: SkiRun, range: boolean) =>
  range
    ? `${metres(lengthM)} long.`
    : `${rise(dropM)} of drop over ${metres(lengthM)}.${steepestGrade === null ? '' : ` The steepest 100 m is ${steepestGrade}%.`}`

/** The hill's tours. One with nothing to see on this hill is left out. */
export function hillTours(hill: SkiHill, items: readonly SkiItem[], name: string): SkiTour[] {
  // Trails, in summer or of a Nordic hill, have a length and a range of height but no way down.
  const range = byRange(hill)
  const noun = lineNoun(hill)
  const of = <T extends SkiItem['type']>(type: T) => items.filter((item): item is Of<T> => item.type === type)
  const lifts = of('lift')
  const runs = of('run').filter(({ run }) => !run.nordicTrail?.route)
  const named = runs.some(({ run }) => run.name) ? runs.filter(({ run }) => run.name) : runs
  const heights = (hill.runs.length ? hill.runs : hill.lifts).flatMap(({ topM, bottomM }) => [topM, bottomM])
  const count = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`

  const whole: TourStop = {
    item: null,
    title: name,
    caption: range
      ? `${[count(runs.length, noun, `${noun}s`), ...(lifts.length ? [count(lifts.length, 'lift', 'lifts')] : [])].join(
          ' and ',
        )}, between ${rise(Math.min(...heights))} and ${rise(Math.max(...heights))}.`
      : `${count(runs.length, 'run', 'runs')} and ${count(lifts.length, 'lift', 'lifts')}, from ${rise(Math.max(...heights))} down to ${rise(Math.min(...heights))}.`,
  }
  const liftStop = ({ id, title, subtitle, lift }: Of<'lift'>, lead = ''): TourStop => ({
    item: id,
    title,
    caption: `${lead || `${subtitle}. `}${rise(lift.topM - lift.bottomM)} up over ${metres(lift.lengthM)}${
      lift.rideMinutes ? `, about ${count(Math.max(1, Math.round(lift.rideMinutes)), 'minute', 'minutes')}` : ''
    }.`,
  })
  const runStop = ({ id, title, run }: Of<'run'>, lead: string): TourStop => ({
    item: id,
    title,
    caption: `${lead} ${runCaption(run, range)}`,
  })

  const highest = most(lifts, ({ lift }) => lift.topM - lift.bottomM)
  const longest = most(named, ({ run }) => run.lengthM)
  const steepest = range ? undefined : most(named, ({ run }) => run.steepestGrade ?? 0)
  const lit = most(
    named.filter(({ run }) => run.nordicTrail?.lit ?? run.parts.some((part) => part.lit)),
    ({ run }) => run.lengthM,
  )
  const glade = most(
    of('area').filter(({ area }) => area.name),
    ({ points }) => points.length,
  )
  const highlights = [
    highest && liftStop(highest, 'The biggest climb: '),
    longest && runStop(longest, `The longest ${noun}:`),
    steepest && runStop(steepest, 'The steepest:'),
    lit && runStop(lit, 'Mapped as lit after dark:'),
    glade && { item: glade.id, title: glade.title, caption: `${glade.subtitle}.` },
  ].filter((stop): stop is TourStop => !!stop)
  const once = highlights.filter((stop, i) => highlights.findIndex(({ item }) => item === stop.item) === i)

  const ratings = RATINGS.flatMap(({ id, label }) => {
    const best = most(
      named.filter(({ run }) => hardestRating(run) === id),
      ({ run }) => run.lengthM,
    )
    return best ? [runStop(best, `${label}:`)] : []
  })
  const up = [...lifts].sort((a, b) => a.lift.bottomM - b.lift.bottomM).slice(0, MOST_LIFTS)

  const tours: SkiTour[] = [
    {
      id: 'highlights',
      label: 'The hill in short',
      description: 'The whole hill, then what stands out',
      stops: [whole, ...once, whole],
    },
    {
      id: 'lifts',
      label: 'Every lift',
      description: 'From the base up',
      stops: [whole, ...up.map((lift) => liftStop(lift))],
    },
    {
      id: 'ratings',
      label: 'Easiest to hardest',
      description: `The longest ${noun} of each rating`,
      stops: [whole, ...ratings],
    },
  ]
  return tours.filter(({ stops }) => stops.filter(({ item }) => item !== null).length > 1)
}
