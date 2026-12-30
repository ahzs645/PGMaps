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
    /** Runs of the shares with other speeds, waits and snow. */
    shareRuns: number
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
  /** For each need, the share within its standard over the test runs, in the order of `MODES`. */
  ranges: Record<Season, Record<string, ShareRange[]>>
  links: BuildOrders
  jobs: CityJobs
  buses: CityBuses
}

export type CityJobs = {
  source: string
  url: string
  /** Jobs placed in the city, which every share is of. */
  total: number
  /** Minutes. */
  limits: number[]
  /** Jobs within reach of each block: by limit, then by the order of `MODES`, then by block. */
  reached: Record<Season, number[][][]>
  /** The same as a share of the total for the average person, over the test runs. */
  ranges: Record<Season, ShareRange[][]>
  /** Where the jobs are estimated to be, by census block. */
  sites: { point: LonLat; jobs: number }[]
  /** How those who work in the city and its surroundings get there. */
  commute: { all: number; bus: number; walked: number; cycled: number }
}

export type BusRoute = {
  number: string
  name: string
  /** Boardings on a weekday. */
  daily: number
  perTrip: number
  perTripTarget: number
  perHour: number
  perHourTarget: number
  /** Trips on the timetable's weekday now; 0 where the route no longer runs. */
  trips: number
}
export type CityBuses = {
  source: string
  url: string
  when: string
  year: { label: string; rides: number; perHour: number; perPerson: number }
  /** The busiest first. */
  routes: BusRoute[]
  /** Busy stops that had no shelter or bench, and whether the city lists a bench there now. */
  stops: { id: string; name: string; daily: number; point: LonLat; bench?: boolean }[]
}

/** The least and most of a share. */
export type ShareRange = [least: number, most: number]

/**
 * The calm cycling network of a city, for trying a link that is not in the plan:
 * `public/data/city-access/<city>-rides.json`. Arcs point away from the destinations.
 */
export type RideNetwork = {
  /** Degrees times 100,000, metres times 10 and seconds times 10. */
  lon: number[]
  lat: number[]
  height: number[]
  rank: number[]
  halfWait: number[]
  arcs: {
    /** How many leave each node. */
    count: number[]
    to: number[]
    /** Seconds times 10. */
    cost: number[]
  }
  homes: { node: number[]; block: number[]; share: number[] }
  targets: {
    service: string
    /** The place whose zone it serves, or -1 for the nearest place to anyone outside one. */
    zone: number
    seeds: [node: number, seconds: number][]
    /** 1 for each home close enough to ride from, else 0. */
    near: string
  }[]
  goals: { id: string; services: string[]; quintiles?: number[] }[]
  rules: { stepMetres: number; snapMetres: number; meetMetres: number; kmh: number; climbSecondsPerMetre: number }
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
  /** Share of the test runs in which this link is among the first ones built. Absent where none were made. */
  held?: number
  /** The links it was chosen together with, each being worth less alone. */
  with?: number[]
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
