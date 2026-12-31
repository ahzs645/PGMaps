import type { PowerRoute } from '@pgmaps/geo-toolkit/calculations/power-lines'
import type { RiskLevel, WatchRule, WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import type { SpanTrees } from './tallTrees'

/** A phone, upright or on its side. `twin.css` asks the same. */
export const phone = '(max-width: 860px), (max-width: 960px) and (max-height: 500px)'

export type Point = [lng: number, lat: number]
/** Where a number comes from. Every reading on screen carries one of these. */
export type Provenance = 'Measured' | 'Derived' | 'Simulated' | 'Reported' | 'Forecast'
export type ConditionKind =
  | 'fire'
  | 'fuel'
  | 'wind'
  | 'river'
  | 'erosion'
  | 'rain'
  | 'slope'
  | 'digging'
  | 'rupture'
  | 'clearance'

export interface Source {
  label: string
  href: string
}
export const eventKinds = ['rain', 'flood', 'ground', 'wind', 'quake'] as const
export const workKinds = ['drainage', 'armour', 'trim', 'firebreak'] as const
export type InterventionKind = (typeof eventKinds)[number] | (typeof workKinds)[number]
export interface Intervention {
  id: string
  kind: InterventionKind
  /** Hours from the replay's now. */
  at: number
  /** Hours the work takes, where it follows a plan: it counts from `at`, when it is finished. Trimming starts at `at`. */
  hours?: number
}

export type ActionKind = 'dispatch' | 'notice' | 'plan' | 'watch'
export interface TwinAction {
  id: string
  kind: ActionKind
  title: string
  detail: string
  /** The words on its button. */
  verb: string
  /** What the user is quoted as asking. */
  ask: string
  /** What was looked up to draft it; each is a real value from this replay. */
  checks: string[]
  /** Heading and lines of the drafted card. */
  draft: { title: string; lines: string[] }
  steps: string[]
  /** What comes back at the end. */
  result: string
  team: string
}

export interface Evidence {
  before: string
  after: string
  beforeCaption: string
  afterCaption: string
  note: string
}

export interface TwinCondition {
  id: string
  site: SiteId
  asset: string
  kind: ConditionKind
  name: string
  /** One hazard read against several lines is several conditions: they share this name and one tag on the map. */
  hazard?: string
  place: string
  point: Point
  /** The part of its asset it threatens, metres along the line, where that is known. */
  stretch?: [from: number, to: number]
  unit: string
  digits: number
  metric: string
  /** What the reading is of, e.g. "front to the line". */
  readingOf: string
  rule: WatchRule
  thresholdLabel: string
  provenance: Provenance
  /** The best estimate, hours from now against the reading. */
  series: WatchSample[]
  /** Runs with the weather or the model varied; what the likelihood counts. */
  members: WatchSample[][]
  /** What was recorded afterwards, where it was. */
  recorded?: { series: WatchSample[]; label: string }
  /** What followed, in words, for a reader who asks what happened. */
  happened?: string
  /** How far off the model behind it was where it was tried before, as part of a sentence. */
  doubt?: string
  /** How that model was set and how far off it usually is, as a sentence. */
  fit?: string
  /** Set where a likelihood is a plain statement rather than a count of runs. */
  likelihood?: { value: number; words: string }
  /** 0 to 1, set by hand: what it would mean for the asset. */
  consequence: number
  /** 1 to 4 bars. */
  confidence: 1 | 2 | 3 | 4
  about: string
  /** Short facts that made the case, each on record or read off this replay. */
  clues?: string[]
  impact: { title: string; text: string }
  drivers: { label: string; share: number; now: string }[]
  recommendation: Record<Role, string>
  sources: Source[]
  evidence?: Evidence
  actions: TwinAction[]
  /** Reruns the model with events and work added. */
  simulate: (items: readonly Intervention[]) => { series: WatchSample[]; members: WatchSample[][] }
}

/** Made up for practice, as against one worked out from a record. */
export const isDrill = (condition: Pick<TwinCondition, 'metric'>) => condition.metric.startsWith('simulated_')

/** A name inside a sentence: a line's own code keeps its capitals. */
export const midSentence = (name: string) => name.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase())

/**
 * Where a reading comes from at an hour. What was measured or derived up to now is simulated after it, but for the wind
 * and the rain, which are the forecast itself.
 */
export const sourceAt = ({ provenance, kind }: Pick<TwinCondition, 'provenance' | 'kind'>, time: number): Provenance =>
  time <= 0.05 || provenance === 'Reported' ? provenance : kind === 'wind' || kind === 'rain' ? 'Forecast' : 'Simulated'

/** It has happened: its likelihood is a report, not a figure from the runs. */
export const onRecord = (condition: Pick<TwinCondition, 'provenance' | 'likelihood'>) =>
  condition.provenance === 'Reported' && !!condition.likelihood

export const roles = ['Operations', 'Geohazards', 'Land and legal'] as const
export type Role = (typeof roles)[number]

/** Hours from now, against each column. */
export interface Weather {
  temp: WatchSample[]
  humidity: WatchSample[]
  wind: WatchSample[]
  windFrom: WatchSample[]
  rain: WatchSample[]
}
/** The record up to now, and the forecast that was out by then after it. */
export interface Station extends Weather {
  name: string
  id: string
  point: Point
  /** All that the station recorded, past now too and with no hours filled in. For showing what happened: no outlook reads it. */
  record: Weather
  forecast: Forecast
}
export interface Forecast {
  model: string
  /** Milliseconds since 1970: when the run started, and when all of it was out. */
  run: number
  out: number
  /** Size of the model's cells, degrees. */
  cell: number
  /** The model's nearest point, how far it is from the station, and the height of the ground at each, metres. */
  point: Point
  km: number
  ground: number
  height: number
  /** Strongest gust forecast in each hour, km/h. Empty where the model gives none. */
  gust: WatchSample[]
  spread: { model: string; run: number; count: number }
  /** Each run of the ensemble, after the same record. */
  members: Weather[]
}

export interface TwinLine {
  id: string
  name: string
  kind: 'pipe' | 'power'
  path: Point[]
  asset?: string
  /** Its supports in order, for lines that have been mapped, scanned or given simulated ones. */
  supports?: TwinSupports
}

export interface TwinSupports {
  route: PowerRoute
  /** What a support is called, e.g. "T-12" or "P03". */
  name: (index: number) => string
  design: string
  /** How each support's place and size are known. */
  known: (index: number) => { place: string; size: string }
  /** Extra facts for one support, from its survey. */
  facts?: (index: number) => [label: string, value: string][]
  /** The scanned profile of the span that starts at a support. */
  profile?: (index: number) => SpanProfile | null
  /** Height of the scanned ground at a support, metres. */
  scanGround?: (index: number) => number | null
  /** Trees beside the span that starts at a support, from a scan wide enough to hold them. */
  tallTrees?: (index: number) => SpanTrees | null
  /** The scan's treetops are held for this line and can be drawn under it. */
  canopy?: boolean
  source: Source
  notes: string
}

/** One scanned span, everything in metres above the survey's zero and by share of the way along. */
export interface SpanProfile {
  taken: string
  length: number
  wires: { start: number; end: number; sag: number }[]
  /** The wire the profile reads against. */
  middle: number
  ground: (number | null)[]
  /** Tallest return under a wire, where the scan had one. */
  trees: { t: number; z: number; gap: number; band: number }[]
  /** Returns on the wire itself. */
  returns: { t: number; z: number }[]
}

export type PlantKind = 'building' | 'industrial' | 'tank' | 'stack' | 'yard'
export interface Plant {
  shapes: { kind: PlantKind; height: number; ring: Point[] }[]
  places: { name: string; point: Point }[]
}

export interface TwinAsset {
  id: string
  site: SiteId
  name: string
  operator: string
  kind: 'pipe' | 'power'
  km: number
  /** Where the camera goes and the range ring stands. */
  point: Point
  /** Metres. */
  ring: number
  tags: string[]
  source: Source
}

export type SiteId =
  | 'shuswap'
  | 'coldwater'
  | 'shelley'
  | 'shelley-2024'
  | 'beaverley'
  | 'mcbride'
  | 'mcbride-2021'
  | 'mcbride-2023'
export interface TwinSite {
  id: SiteId
  region: string
  name: string
  /** Milliseconds since 1970: the moment the replay treats as now. */
  now: number
  /** Hours the outlook runs past now. */
  end: number
  zone: string
  aoi: Point[]
  center: Point
  zoom: number
  bearing: number
  lines: TwinLine[]
  river: Point[][]
  stations: Station[]
  conditions: TwinCondition[]
  /** Mapped buildings, tanks and stacks. */
  plant?: Plant
  /** One line on what this replay is. */
  story: string
  /** Hourly fire state, only where there is a fire. */
  fire?: {
    /** Detections of the last 36 h at a time. */
    pointsAt: (time: number) => [lng: number, lat: number, frp: number][]
    outlineAt: (time: number, items?: readonly Intervention[]) => Point[]
    /** The ground that shares of the varied runs reach within some hours of a time, the surest first. */
    spreadAt: (time: number, hours: number, items?: readonly Intervention[]) => { share: number; ring: Point[] }[]
    danger: { time: number; fwi: number; ros: number; ffmc: number; isi: number }[]
    /** Each time a satellite saw it, with how many hotspots. */
    passes: { time: number; count: number; satellite?: string }[]
    /** The final mapped edge, and the words for its switch. Absent for a simulated fire. */
    perimeter?: { rings: Point[][]; label: string; shown?: boolean }
  }
  /** Per line, km along it against slope and the ground either side. */
  slopes?: Record<string, [km: number, slope: number, section: number[]][]>
  clearance?: Record<string, [km: number, metres: number][]>
  incidents: {
    id: string
    point: Point
    reported: string
    company: string
    pipeM: number
    riverM?: number
    km?: number
  }[]
}

export const siteOfAsset = (sites: TwinSite[], asset: TwinAsset) => sites.find((site) => site.id === asset.site)!

export const levelColors: Record<RiskLevel, string> = { high: '#ff5a4d', medium: '#f3b04c', low: '#e8ecef' }
export const levelWords: Record<RiskLevel, string> = { high: 'High risk', medium: 'Medium risk', low: 'Low risk' }

/** What a kind of condition is called where several of them stand for one thing. */
export const conditionNames: Record<ConditionKind, string> = {
  fire: 'Wildfire',
  fuel: 'Dry fuel',
  wind: 'Wind',
  river: 'River level',
  erosion: 'Bank erosion',
  rain: 'Heavy rain',
  slope: 'Slope stability',
  digging: 'Digging near a pipe',
  rupture: 'Rupture',
  clearance: 'Trees at the wire',
}
/** The line a condition of a shared hazard is about, out of `Wildfire at 5L071 / 5L072`. */
export const hazardLine = (condition: Pick<TwinCondition, 'name'>) => condition.name.split(' at ')[1] ?? condition.name
export const kindNames: Record<InterventionKind, string> = {
  rain: 'Rain',
  flood: 'Flood',
  ground: 'Ground',
  wind: 'Wind',
  quake: 'Quake',
  drainage: 'Drainage',
  armour: 'Armour',
  trim: 'Trim',
  firebreak: 'Firebreak',
}
export const kindDetails: Record<InterventionKind, string> = {
  rain: '40 mm spread over 12 h',
  flood: 'A surge of up to 120 m³/s',
  ground: 'Slope loses a quarter of its strength',
  wind: 'Nearly twice the wind for 8 h, for fires and for trees by the wire',
  quake: 'Shaking of 0.12 g',
  drainage: 'Keeps soil water under half',
  armour: 'Rock on the bank, erosion cut to 12%',
  trim: 'Trees cut back 4 m',
  firebreak: 'Spread cut to 25% past the break',
}

export const formatReading = (condition: Pick<TwinCondition, 'digits' | 'unit'>, value: number) =>
  `${value.toFixed(condition.digits)}${condition.unit === '%' ? '%' : condition.unit ? ` ${condition.unit}` : ''}`

const parts = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver', hour12: false, ...options })
const cache = new Map<string, Intl.DateTimeFormat>()
export function clock(site: TwinSite, time: number, style: 'full' | 'day' | 'hour' | 'date' = 'full') {
  let format = cache.get(style)
  if (!format) {
    format = parts(
      style === 'hour'
        ? { hour: '2-digit', minute: '2-digit' }
        : style === 'day'
          ? { weekday: 'short', day: 'numeric' }
          : style === 'date'
            ? { day: 'numeric', month: 'short', year: 'numeric' }
            : { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' },
    )
    cache.set(style, format)
  }
  return format.format(new Date(site.now + time * 3_600_000))
}

/** A date on a public report, `2021-11-17`, as the page writes every other one. */
export const reportDay = (day: string) => {
  const at = Date.parse(`${day}T12:00Z`)
  return Number.isNaN(at)
    ? day
    : new Intl.DateTimeFormat('en-CA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(at)
}

export function inHours(time: number): string {
  const size = Math.abs(time)
  const words =
    size < 1
      ? `${Math.max(1, Math.round(size * 60))} min`
      : size < 48
        ? `${Math.round(size)} h`
        : `${Math.round(size / 24)} days`
  return size < 0.02 ? 'now' : time < 0 ? `${words} ago` : `in ${words}`
}
export const hoursApart = (time: number) => inHours(time).replace(/^in /, '')

/** The line an asset is: where two lines share one asset, the one it is named for. */
export const lineOf = (site: TwinSite, asset: string) =>
  site.lines.find((line) => line.id === asset) ?? site.lines.find((line) => line.asset === asset)
