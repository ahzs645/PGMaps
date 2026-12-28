/** The published file for one city: `public/data/city-access/<city>.json`. See docs/city-access.md. */
export type LonLat = [longitude: number, latitude: number]

/** Minutes, one value a block. `UNREACHED` where nothing is reached within the search limit. */
export const UNREACHED = -1

export type TimeWindow = 'peak' | 'offpeak'
/** An ordinary day, and one with the main streets ploughed after snow and the side streets not yet. */
export const SEASONS = ['usual', 'winter'] as const
export type Season = (typeof SEASONS)[number]
export type Who = 'everyone' | 'elementary' | 'secondary'

export type ServiceTimes = {
  /** Walking all the way. */
  walk: number[]
  /** The quicker of the bus and walking, the median over every minute of the window. */
  bus: number[]
  /** The same for the best minute to leave, so the wait is as short as it gets. */
  busBest: number[]
  /** Cycling, with the bike walked along busy streets. */
  calm: number[]
  /** Cycling on any street that allows it. */
  ride: number[]
  /** Straight-line kilometres to the nearest one. */
  km: number[]
}

export type Service = {
  id: string
  label: string
  /** "a supermarket": reads after "can reach". */
  noun: string
  standard: number
  window: TimeWindow
  who: Who
  everyday?: boolean
  places: { name: string; point: LonLat }[]
  /** The place that serves each block, by its order in `places`; -1 for the nearest. Only where zones decide it. */
  zone?: number[]
  times: Record<Season, ServiceTimes>
}

export type Group = { id: string; label: string; people: number[] }

export type CityAccess = {
  schema: 'city-access-v1'
  city: string
  name: string
  built: {
    /** Goes up with every published build. docs/city-access.md says what changed. */
    release: string
    timetable: string
    streets: string
    census: string
    links: string
    crashes: string
    windows: Record<TimeWindow, string>
    walkKmh: number
    /** Along ploughed streets, in winter. */
    winterWalkKmh: number
    cycleKmh: number
    climbSecondsPerMetre: number
    limitMinutes: number
    /** Runs of the build order with other assumptions, and how many first links each counts. */
    tests: { runs: number; first: number }
  }
  bbox: [number, number, number, number]
  services: Service[]
  blocks: {
    id: string[]
    area: string[]
    people: number[]
    elementary: number[]
    secondary: number[]
    /** Fifth of the city's people by how deprived their area is, 1 least to 5 most; 0 where it is not published. */
    quintile: number[]
    /** Trips an hour, off-peak, at the best stop within a short walk. */
    busesAnHour: number[]
    center: LonLat[]
  }
  groups: Group[]
  links: BuildOrders
}

export type ProposedLink = {
  id: string
  name: string
  km: number
  crashes: number
}

export type BuildStep = {
  link: number
  /** Kilometres built, this link included. */
  km: number
  /** The goal's score added by this link, given the ones before it. */
  gain: number
  /** People whose calm ride to one of the goal's places gets at least a minute shorter with this link. */
  people: number
  /** Share of the goal's trips, one for each person and place, that are a calm ride within the standard. */
  share: number
  /** Share of the test runs in which this link is among the first ones built. */
  held: number
  /** The link it was chosen together with, each being worth less alone. */
  with?: number
}

export type BuildGoal = {
  id: string
  label: string
  description: string
  /** Before anything is built. */
  share: number
  steps: BuildStep[]
}

export type BuildOrders = { links: ProposedLink[]; goals: BuildGoal[] }
