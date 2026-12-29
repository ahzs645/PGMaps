import type { AreaMeasure, AreaMeasureSet } from '@/lib/areaMeasures/areaMeasures'
import type { Modes } from './measures'
import { EVERYDAY } from './need'
import type { Season } from './types'

/** What each measure is worked out with: ending of its key, words after its label, short words. */
export const VARIANTS: { end: string; words: string; short: string; season: Season; modes: Modes }[] = [
  { end: '', words: '', short: '', season: 'usual', modes: { walk: true, bus: true, cycle: true } },
  {
    end: '.noCycling',
    words: ', without cycling',
    short: ', no bike',
    season: 'usual',
    modes: { walk: true, bus: true, cycle: false },
  },
  {
    end: '.snow',
    words: ', after snow',
    short: ', snow',
    season: 'winter',
    modes: { walk: true, bus: true, cycle: true },
  },
  {
    end: '.snowNoCycling',
    words: ', after snow, without cycling',
    short: ', snow, no bike',
    season: 'winter',
    modes: { walk: true, bus: true, cycle: false },
  },
]

/** The longest trip looked for, in minutes: `limitMinutes` in the city's configuration. */
export const LONGEST = 90

/** By the services' ids in the city's file. New ones go last. */
const SERVICES: { id: string; to: string; short: string; parts?: string[] }[] = [
  {
    id: EVERYDAY,
    to: 'the last of a supermarket, a clinic and a pharmacy',
    short: 'Everyday',
    parts: ['supermarket', 'care', 'pharmacy'],
  },
  { id: 'supermarket', to: 'a supermarket', short: 'Supermarket' },
  { id: 'care', to: 'a clinic open to anyone', short: 'Open clinic' },
  { id: 'gp', to: 'a family doctor’s clinic', short: 'Family doctor' },
  { id: 'pharmacy', to: 'a pharmacy', short: 'Pharmacy' },
  { id: 'library', to: 'a public library', short: 'Library' },
  { id: 'elementary', to: 'the elementary school', short: 'Elementary' },
  { id: 'secondary', to: 'the secondary school', short: 'Secondary' },
  { id: 'tertiary', to: 'UNBC or CNC', short: 'University' },
]

export const JOB_LIMITS = [30, 45]

const quickest = ({ cycle }: Modes) =>
  cycle ? 'The quickest of walking, the bus and calm cycling' : 'The quicker of walking and the bus'
const waysOf = ({ cycle }: Modes) => (cycle ? 'walking, by bus or on calm cycling streets' : 'walking or by bus')
const when = (season: Season) => (season === 'winter' ? ' after snow, with only main streets ploughed' : '')

const minutes: AreaMeasure[] = SERVICES.flatMap(({ id, to, short, parts }) =>
  VARIANTS.map(({ end, words, short: shortWords, season, modes }) => ({
    key: `${id}${end}`,
    label: `Minutes to ${to}${words}`,
    shortLabel: `${short} min${shortWords}`,
    description: `${quickest(modes)}${when(season)}. ${LONGEST} means ${LONGEST} minutes or more.`,
    format: 'minutes',
    direction: 'higherIsWorse',
    directionLabel: 'more minutes means further away',
    cap: LONGEST,
    ...(parts && { parts: parts.map((part) => `${part}${end}`) }),
  })),
)

const jobs: AreaMeasure[] = JOB_LIMITS.flatMap((limit) =>
  VARIANTS.map(({ end, words, short, season, modes }) => ({
    key: `jobs${limit}${end}`,
    label: `Jobs within ${limit} minutes${words}`,
    shortLabel: `Jobs ${limit} min${short}`,
    description: `Share of the city’s jobs in reach within ${limit} minutes, ${waysOf(modes)}${when(season)}.`,
    format: 'percent',
    direction: 'higherIsBetter',
    directionLabel: 'more means more jobs in reach',
  })),
)

export const CITY_ACCESS_MEASURES: AreaMeasureSet = {
  id: 'cityAccess',
  label: 'City access',
  page: '/dev/access',
  source: 'PGMaps City access',
  freshness: 'October 2026 timetable and streets, 2021 census',
  caveat:
    'Worked out by PGMaps from the street map and the bus timetable. Crossing waits and winter speeds are assumed. A dissemination area is the average of its blocks, counted by the people the service is for, so far corners are hidden in it.',
  boundarySource: 'census',
  boundaryLevels: ['da', 'db'],
  requirement: 'Worked out only for Prince George’s dissemination areas and blocks (Census).',
  files: ['/data/city-access/prince-george-areas.json'],
  measures: [
    ...minutes,
    ...jobs,
    {
      key: 'busesAnHour',
      label: 'Buses an hour nearby',
      shortLabel: 'Buses an hour',
      description: 'Buses an hour at the busiest stop within a short walk, 10:00 to 14:00 on a weekday.',
      format: 'count',
      direction: 'higherIsBetter',
      directionLabel: 'more means more frequent buses',
    },
  ],
}

/** The measure for one service, or for jobs within a limit, worked out these ways. None without the bus. */
export const cityMeasureKey = (to: string | { jobsWithin: number }, modes: Modes, season: Season) => {
  const variant = VARIANTS.find(
    (entry) => entry.season === season && entry.modes.bus === modes.bus && entry.modes.cycle === modes.cycle,
  )
  return variant && `${typeof to === 'string' ? to : `jobs${to.jobsWithin}`}${variant.end}`
}
