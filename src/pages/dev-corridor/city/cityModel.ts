import { lineLength, stationAlong } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { solarEvents, sunPosition, zonedClock, zonedTime } from '@pgmaps/geo-toolkit/calculations/astronomy'
import type { CityBuilding, CityMain, Utility, XY } from './sceneData'
import { placeKeys } from './placeLayers'
import { fixtureKinds } from './fixtures'
import { connectionKeys } from './connections/kinds'
import { pgZoneAt } from '@/lib/pgTime'

export interface Relief {
  origin: XY
  side: number
  spacing: number
  elevations: number[]
  /** Separate coarser terrain outside the inspected sheet. Never sampled for user measurements. */
  horizon?: Relief
}

export const NETWORKS = {
  water: { label: 'Water distribution', key: 'Local water', colour: '#50d5ff', dash: 12, level: 12 },
  transmission: { label: 'Water transmission', key: 'Trunk water', colour: '#799bff', dash: 0, level: 18 },
  otherWater: { label: 'Other water mains', key: 'Other water', colour: '#a7e0fa', dash: 5, level: 15 },
  storm: { label: 'Storm drains', key: 'Storm', colour: '#ffb665', dash: 18, level: 24 },
  sanitary: { label: 'Sanitary sewers', key: 'Sanitary', colour: '#94f8ad', dash: 8, level: 36 },
} as const
export const networks = Object.keys(NETWORKS) as Utility[]

/** A sanitary sewer is drawn this many times deeper than it lies: 3 m would not show across a city. */
export const DEPTH_SCALE = 12
/** Metres below the drawn ground at each end of a main. A sewer with a recorded depth follows it. Anything else
 * keeps its network's tier, which is a drawing order; the sewers' own tier is a depth of 3 m, close to the median. */
export function drawnDepth(main: CityMain): readonly [number, number] {
  if (main.kind === 'sanitary' && main.depth) return [main.depth[0] * DEPTH_SCALE, main.depth[1] * DEPTH_SCALE]
  const { level } = NETWORKS[networkOf(main)]
  return [level, level]
}
/** "2.4 to 3.1 m", or null where the City has no usable record. */
export function depthText({ depth }: CityMain) {
  if (!depth) return null
  const [low, high] = [Math.min(...depth), Math.max(...depth)].map((v) => v.toFixed(1))
  return (low === high ? low : low + ' to ' + high) + ' m'
}
/** The water system keeps its original identifiers when the display splits by subtype. */
export function networkOf(main: CityMain): Utility {
  if (main.kind !== 'water') return main.kind
  if (main.waterClass === 'distribution') return 'water'
  return main.waterClass === 'transmission' ? 'transmission' : 'otherWater'
}

/** Water sections with a different or missing subtype must never be labelled distribution. */
export function mappedNetworks(mains: CityMain[]) {
  const present = new Set(mains.map(networkOf))
  return networks.filter((key) => present.has(key))
}

export const layerKeys = [
  'buildings',
  'roads',
  'trees',
  'lights',
  'shadows',
  'parks',
  'rivers',
  'flood',
  'zones',
  ...placeKeys,
  ...fixtureKinds,
  'bikeways',
  'permits',
  'completions',
  ...networks,
  ...connectionKeys,
] as const
export type CityLayer = (typeof layerKeys)[number]
/** Whether a Layers row is one of the pipe networks, not something above ground. */
export const isUtility = (layer: CityLayer | null): layer is Utility => networks.some((kind) => kind === layer)
/** Whether a Layers row is drawn below the streets: a main, or a line read from its public service. */
export const isUnderground = (layer: CityLayer | null) =>
  isUtility(layer) || connectionKeys.some((kind) => kind === layer)
export type Visibility = Record<CityLayer, boolean>
export type Mode = 'lens' | 'overview' | 'surface'
export type CameraPreset = 'home' | 'top' | 'drone' | 'street'
export interface Pose {
  at: XY
  bearing: number
  pitch: number
  distance: number
}
export interface View {
  mode: Mode
  radius: number
  shown: Visibility
  colourYears: boolean
  through: number | null
  /** Last installation year on the mains timeline. Null leaves every network unfiltered. */
  installed: number | null
  /** Inclusive completion year for NEW permit records. Independent of building and utility dates. */
  completed: number | null
  /** Percentage of the screen on the left occupied by ODB v3. Null disables comparison. */
  split: number | null
  /** Local time in minutes. A null value follows the clock. */
  minute: number | null
  locked: XY | null
}

export type Selection = {
  kind:
    | 'buildings'
    | 'main'
    | 'roads'
    | 'trees'
    | 'places'
    | 'parks'
    | 'zones'
    | 'addresses'
    | 'bikeways'
    | 'archive'
    | 'flood'
  index: number
}
export interface CityStart {
  view: View
  camera: Pose
  selection: Selection | null
  /** An unpinned cutaway can be away from the camera target when a view is shared. */
  lens?: XY
}

export const VIEW_LIMITS = {
  minRadius: 200,
  maxRadius: 1200,
  minZoom: 52,
  maxZoom: 12_000,
  minPitch: 0.1,
  maxPitch: 84,
}
export const DEFAULT_VIEW: View = {
  mode: 'lens',
  radius: 480,
  shown: {
    buildings: true,
    roads: true,
    trees: true,
    lights: true,
    shadows: true,
    parks: true,
    rivers: true,
    flood: false,
    zones: false,
    places: true,
    art: true,
    heritage: true,
    stops: false,
    charging: false,
    parking: false,
    fountains: false,
    washrooms: false,
    signals: false,
    parkFacilities: false,
    hydrants: false,
    catchBasins: false,
    covers: false,
    bikeways: false,
    permits: false,
    completions: false,
    water: true,
    transmission: true,
    otherWater: true,
    storm: true,
    sanitary: true,
    services: false,
    districtEnergy: false,
    gas: false,
  },
  colourYears: false,
  through: null,
  installed: null,
  completed: null,
  split: null,
  minute: null,
  locked: null,
}

/** At this scale the city's local tangent plane is enough. Keep these factors with the scene compiler. */
export const DEGREE = [65707.719203, 111303.437026] as const
export const toGeo = ([east, south]: XY, origin: XY): XY => [
  origin[0] + east / DEGREE[0],
  origin[1] - south / DEGREE[1],
]
export const fromGeo = ([lon, lat]: XY, origin: XY): XY => [
  (lon - origin[0]) * DEGREE[0],
  (origin[1] - lat) * DEGREE[1],
]
export const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
export const home: Pose = { at: [-170, 30], bearing: 302, pitch: 69, distance: 1430 }

export function presetPose(preset: CameraPreset, from: Pose): Pose {
  switch (preset) {
    case 'home':
      return home
    case 'top':
      return { ...from, bearing: 0, pitch: VIEW_LIMITS.minPitch }
    case 'drone':
      return { ...from, pitch: 57, distance: 595 }
    case 'street':
      return { ...from, pitch: 82, distance: 185 }
  }
}

export function elevationAt(grid: Relief, [east, south]: XY): number {
  const { side, spacing, elevations } = grid
  const x = clamp(east / spacing + (side - 1) / 2, 0, side - 1)
  const z = clamp(south / spacing + (side - 1) / 2, 0, side - 1)
  const i = Math.min(Math.floor(x), side - 2),
    j = Math.min(Math.floor(z), side - 2)
  const sample = (index: number) => elevations[index] + (elevations[index + 1] - elevations[index]) * (x - i)
  const a = sample(j * side + i),
    b = sample((j + 1) * side + i)
  return a + (b - a) * (z - j)
}

export function sectionOf(grid: Relief, ends: XY[]) {
  if (ends.length !== 2) return null
  const length = lineLength(ends)
  if (length < 1) return null
  const steps = Math.max(1, Math.ceil(length / grid.spacing))
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const x = (i * length) / steps
    const at = fromGeo(stationAlong(ends, x).point, grid.origin)
    return { x, y: elevationAt(grid, at), at }
  })
  let ascent = 0,
    descent = 0
  for (let i = 1; i < points.length; i++) {
    const rise = points[i].y - points[i - 1].y
    if (rise > 0) ascent += rise
    else descent -= rise
  }
  const rise = points[steps].y - points[0].y
  return { points, length, rise, ascent, descent, grade: (100 * rise) / length }
}

export const nameOf = (b: CityBuilding) => b.name || b.kind + ' #' + b.id
export const builtBy = (b: CityBuilding, through: number | null) =>
  through === null || b.year === null || b.year <= through
export const pathLength = (path: XY[]) =>
  path.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) : 0), 0)
export const undatedMainColour = '#a9abb7'

/** Aggregate lengths once per edition, so scrubbing the year never traverses every path. */
export function mainInventory(mains: CityMain[]) {
  return mappedNetworks(mains).map((kind) => {
    const lengths = new Map<number, number>()
    let missing = 0
    for (const row of mains) {
      if (networkOf(row) !== kind) continue
      const length = pathLength(row.path)
      if (row.year === null) missing += length
      else lengths.set(row.year, (lengths.get(row.year) ?? 0) + length)
    }
    const first = Math.min(...lengths.keys())
    return {
      kind,
      first,
      undated: missing > 0,
      kilometres(year: number | null) {
        let total = missing
        for (const [date, length] of lengths) if (year === null || date <= year) total += length
        return total / 1000
      },
    }
  })
}

export const mainTitle = (m: CityMain) => NETWORKS[networkOf(m)].label + ' · ' + m.id
export const YEAR_KEY = [
  { through: 1949, label: 'Before 1950', colour: '#fbac70' },
  { through: 1979, label: '1950–79', colour: '#ffd981' },
  { through: 1999, label: '1980–99', colour: '#9de4b3' },
  { through: 2014, label: '2000–14', colour: '#60d9f0' },
  { through: Infinity, label: 'Since 2015', colour: '#bb9cff' },
  { through: null, label: 'Unknown', colour: '#738493' },
]
export const colourYear = (year: number | null) =>
  YEAR_KEY.find((b) => (year === null ? b.through === null : b.through !== null && year <= b.through))!.colour

/** Count the dated parts of today's inventory. Keep empty years on the time axis. */
export function inventoryYears(records: readonly { year: number | null }[]) {
  const counts = new Map<number, number>()
  for (const { year } of records) if (year !== null) counts.set(year, (counts.get(year) ?? 0) + 1)
  if (!counts.size) return []
  const start = Math.min(...counts.keys()),
    end = Math.max(...counts.keys())
  let through = 0
  return Array.from({ length: end - start + 1 }, (_, index) => {
    const x = start + index,
      y = counts.get(x) ?? 0
    through += y
    return { x, y, through }
  })
}

/** The calendar and horizon events stay fixed while dragging the sunlight preview. */
export function daylight(now: number, [lon, lat]: XY) {
  const zone = pgZoneAt(now)
  const { day, time } = zonedClock(new Date(now), zone)
  const noon = zonedTime(day, '12:00', zone)
  const events = solarEvents(noon, lat, lon)
  const localTime = (d: Date | null) => (d ? zonedClock(d, zone).time : '—')
  const sunrise = localTime(events.sunrise)
  const sunset = localTime(events.sunset)
  const at = (minute: number) => new Date(noon.getTime() + (minute - 720) * 60_000)
  // On a day with a clock change, civil minutes and elapsed minutes can differ.
  const regular = localTime(at(0)) === '00:00' && localTime(at(1439)) === '23:59'
  const read = (date: Date, minute: number, clock: string) => ({
    ...sunPosition(date, lat, lon),
    clock,
    minute,
    day,
    sunrise,
    sunset,
  })
  const [h, m] = time.split(':').map(Number)
  return {
    actual: read(new Date(now), h * 60 + m, time),
    preview(minute: number) {
      const clock = String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0')
      let date = at(minute)
      if (!regular) {
        try {
          date = zonedTime(day, clock, zone)
        } catch {
          // In a spring gap use elapsed minutes from midnight. Report the civil
          // minute that actually exists (e.g. 03:30 when 02:30 was skipped).
          date = new Date(zonedTime(day, '00:00', zone).getTime() + minute * 60_000)
          const shifted = localTime(date)
          const [hour, minutes] = shifted.split(':').map(Number)
          return read(date, hour * 60 + minutes, shifted)
        }
      }
      return read(date, minute, clock)
    },
  }
}
