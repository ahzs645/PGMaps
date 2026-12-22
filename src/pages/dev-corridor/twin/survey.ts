/** Plans a drone survey: what it collects decides how high, how close together and how fast it flies. */
import {
  areaOf,
  batteryFlights,
  bestBearing,
  cameraPlan,
  isSimpleRing,
  scannerSpacing,
  surveyArea,
  type SurveyCamera,
} from '@pgmaps/geo-toolkit/calculations/area-survey'
import {
  lineBetween,
  lineLength,
  metresBetween,
  nearestOnLine,
  offsetLine,
  pointOnBearing,
  stationAlong,
} from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { missionMinutes, type MissionPhase } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { drawnRoute, inside, meetings } from './exposure'
import { cellAt, type Ground } from './ground'
import { lineOf, type Point, type TwinCondition, type TwinSite } from './model'

export const kitIds = ['photos', 'laser', 'thermal', 'closeup', 'gas'] as const
export type KitId = (typeof kitIds)[number]
export interface Kit {
  name: string
  /** What comes back. */
  gives: string
  /** What it can tell here. */
  shows: string
  equipment: string
  /** Metres above the ground. */
  height: { default: number; min: number; max: number }
  /** Metres a second over the survey. */
  speed: number
  overlap: { side: number; forward: number }
  camera?: SurveyCamera
  /** Degrees a laser scanner sees from side to side, and pulses a second. */
  scanner?: { degrees: number; pulses: number }
  /** Metres between passes where the sensor reads a spot under it. */
  spot?: number
  /** Megabytes a picture, or a second for the rest. */
  size: number
}
/** Planning figures for a common sensor of each kind, set by hand. */
export const kits: Record<KitId, Kit> = {
  photos: {
    name: 'Photos',
    gives: 'One flat picture map and a surface model',
    shows: 'What moved, what is new, how far the bank has gone',
    equipment: '20-megapixel mapping camera',
    height: { default: 100, min: 40, max: 120 },
    speed: 10,
    overlap: { side: 0.7, forward: 0.8 },
    camera: { sensorMm: [13.2, 8.8], focalMm: 8.8, pixels: [5472, 3648] },
    size: 9,
  },
  laser: {
    name: 'Laser scan',
    gives: 'Heights of the ground, trees and wires',
    shows: 'Ground under trees, cracks and scarps, wire clearance',
    equipment: 'Laser scanner, 240,000 pulses a second',
    height: { default: 80, min: 50, max: 120 },
    speed: 8,
    overlap: { side: 0.5, forward: 0 },
    scanner: { degrees: 70, pulses: 240_000 },
    size: 7,
  },
  thermal: {
    name: 'Heat pictures',
    gives: 'Surface temperature',
    shows: 'Hot spots after fire, seeps, a joint running hot',
    equipment: 'Thermal camera, 640 by 512',
    height: { default: 90, min: 40, max: 120 },
    speed: 8,
    overlap: { side: 0.5, forward: 0.7 },
    camera: { sensorMm: [7.68, 6.14], focalMm: 9, pixels: [640, 512] },
    size: 1.5,
  },
  closeup: {
    name: 'Close look at the line',
    gives: 'Sharp pictures from both sides of the line',
    shows: 'Exposed pipe, a leaning structure, a tree at the wire',
    equipment: '20-megapixel mapping camera, tilted',
    height: { default: 60, min: 25, max: 120 },
    speed: 5,
    overlap: { side: 0, forward: 0.7 },
    camera: { sensorMm: [13.2, 8.8], focalMm: 8.8, pixels: [5472, 3648] },
    size: 9,
  },
  gas: {
    name: 'Gas sweep',
    gives: 'Methane readings along each pass',
    shows: 'A leak, and where it is strongest',
    equipment: 'Laser methane sensor',
    height: { default: 40, min: 20, max: 60 },
    speed: 6,
    overlap: { side: 0, forward: 0 },
    spot: 15,
    size: 0.02,
  },
}
/** Canada's height limit for a drone without special permission, metres above the ground. */
export const HEIGHT_LIMIT = 122
/** Past this a small drone is hard to keep in sight. Set by hand. */
const SIGHT = 1000
/** Minutes a full battery flies, and how many of them a survey may use: it lands with about a quarter left. */
export const FULL_BATTERY = 30
export const BATTERY = 22
const CHANGE = 5
const TRANSIT = 14
/** Seconds between pictures a mapping camera can keep up, and lost at each corner of the route. */
const SHUTTER = 2
const TURN = 4
/** Metres a second straight up or down. */
const CLIMB = 4
/** Metres a drone looks at the line from beside it, and keeps from a power line when it takes off. */
const ASIDE = 25
const CLEAR = 50

export const wayNames = { short: 'Fewest turns', along: 'Along the line', across: 'Across the line' } as const
export type Way = keyof typeof wayNames
/** What a person chooses. Everything else follows from it. */
export interface SurveyDraft {
  kit: KitId
  /** Corners, without the first one repeated. */
  area: Point[]
  launch: Point
  height: number
  way: Way
}
export interface SurveyPlan {
  draft: SurveyDraft
  phases: MissionPhase[] | null
  route: Point[]
  hectares: number
  spacing: number
  /** Metres a second over the survey: the kit's own, or what its camera can keep up with. */
  speed: number
  /** How fine it sees, in words. */
  detail: string
  /** Pictures, where it takes them. */
  pictures: number | null
  gigabytes: number
  flights: number
  minutes: number
  km: number
  /** Furthest it gets from the start, metres. */
  furthest: number
  problems: string[]
  /** Why there is no route. */
  blocked?: string
}

/** What a mission keeps of its plan: the route is in its phases already. */
export type SurveySummary = Omit<SurveyPlan, 'phases' | 'route'>
export function splitPlan(plan: SurveyPlan): { phases: MissionPhase[] | null; survey: SurveySummary } {
  const survey: Partial<SurveyPlan> = { ...plan }
  delete survey.phases
  delete survey.route
  return { phases: plan.phases, survey: survey as SurveySummary }
}

/** Kits that make sense for a condition's line, the suggested one first. */
export function kitsFor(
  site: TwinSite,
  condition: Pick<TwinCondition, 'kind' | 'asset'>,
  tags: readonly string[] = [],
) {
  const line = lineOf(site, condition.asset)
  const first: Partial<Record<TwinCondition['kind'], KitId>> = {
    slope: 'laser',
    clearance: 'laser',
    fuel: 'laser',
    fire: 'thermal',
    rupture: 'gas',
  }
  const carriesGas = line?.kind === 'pipe' && tags.some((tag) => /gas/i.test(tag))
  const wanted = first[condition.kind] ?? 'photos'
  return kitIds.filter((id) => id !== 'gas' || carriesGas).sort((a, b) => Number(b === wanted) - Number(a === wanted))
}

/** The line's own direction beside a point. */
export const lineBearingAt = (site: TwinSite, asset: string, point: Point): number => {
  const line = lineOf(site, asset)
  return line ? stationAlong(line.path, nearestOnLine(point, line.path).along).bearing : 25
}

/** The nearest power line to a place, and how far it is. */
function wiresFrom(site: TwinSite, place: Point): { name: string; distance: number } {
  const wires = site.lines
    .filter((line) => line.kind === 'power')
    .map((line) => ({ name: line.name, distance: nearestOnLine(place, line.path).distance }))
  return wires.sort((a, b) => a.distance - b.distance)[0] ?? { name: '', distance: Infinity }
}

/** A box round a place, set along its line, with a start beside it. */
export function draftSurvey(site: TwinSite, asset: string, point: Point, kit: KitId, reach?: number): SurveyDraft {
  const line = lineOf(site, asset)
  // These two follow the line itself, wherever beside it the trouble is.
  const middle = line && (kit === 'closeup' || kit === 'gas') ? (nearestOnLine(point, line.path).point as Point) : point
  const bearing = lineBearingAt(site, asset, point)
  const [length, across] = kit === 'closeup' ? [800, 160] : kit === 'gas' ? [500, 120] : [520, 320]
  const along = reach ?? length
  const corner = (a: number, b: number): Point =>
    pointOnBearing(pointOnBearing(middle, bearing, (a * along) / 2), bearing + 90, (b * across) / 2)
  const end = pointOnBearing(corner(-1, 0), bearing + 180, 140)
  // Beside the line if it is a power line: nobody takes off under live wires.
  const launch =
    [0, 60, -60, 120, -120]
      .map((aside) => pointOnBearing(end, bearing + 90, aside))
      .find((place) => wiresFrom(site, place).distance >= CLEAR) ?? end
  return {
    kit,
    area: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)],
    launch,
    height: kits[kit].height.default,
    way: 'along',
  }
}

/** The parts of a line inside an area, end to end. */
function stretchInside(path: readonly Point[], area: readonly Point[]): Point[] | null {
  const length = lineLength(path)
  const middle = area.reduce(([x, y], [a, b]): Point => [x + a / area.length, y + b / area.length], [0, 0] as Point)
  const reach = Math.max(...area.map((corner) => metresBetween(middle, corner)))
  const { along } = nearestOnLine(middle, path)
  let from = -1
  let best: [number, number] | null = null
  for (let at = Math.max(0, along - reach * 1.5); at <= Math.min(length, along + reach * 1.5); at += 5) {
    const within = inside(stationAlong(path, at).point, area)
    if (within && from < 0) from = at
    if (!within) from = -1
    if (from >= 0 && (!best || at - from > best[1] - best[0])) best = [from, at]
  }
  return best && best[1] - best[0] > 20 ? (lineBetween(path, ...best) as Point[]) : null
}

const none = (draft: SurveyDraft, blocked: string): SurveyPlan => ({
  draft,
  phases: null,
  route: [],
  hectares: areaOf(draft.area) / 10_000,
  spacing: 0,
  speed: 0,
  detail: '',
  pictures: null,
  gigabytes: 0,
  flights: 0,
  minutes: 0,
  km: 0,
  furthest: 0,
  problems: [],
  blocked,
})

export function planSurvey(site: TwinSite, asset: string, draft: SurveyDraft): SurveyPlan {
  const { area, launch, height } = draft
  const kit = kits[draft.kit]
  if (area.length < 3) return none(draft, 'Mark at least three corners.')
  if (!isSimpleRing(area)) return none(draft, 'The sides of the area cross. Move a corner.')
  const hectares = areaOf(area) / 10_000
  if (hectares < 0.05) return none(draft, 'The area is too small to fly.')
  if (hectares > 400) return none(draft, 'The area is over 400 hectares. Split it into parts.')
  const line = lineOf(site, asset)
  const middle = area.reduce(([x, y], [a, b]): Point => [x + a / area.length, y + b / area.length], [0, 0] as Point)
  // Beside the line, the ground under it is further away than the drone is high.
  const range = draft.kit === 'closeup' ? Math.hypot(height, ASIDE) : height
  const camera = kit.camera && cameraPlan(kit.camera, range, kit.overlap)
  const speed = camera ? Math.min(kit.speed, camera.interval / SHUTTER) : kit.speed
  const spacing =
    kit.spot ?? (kit.scanner ? scannerSpacing(height, kit.scanner.degrees, kit.overlap.side) : camera!.spacing)
  let route: Point[]
  let gap = spacing
  if (draft.kit === 'closeup') {
    const part = line && stretchInside(drawnRoute(line), area)
    if (!part) return none(draft, 'No line runs through this area. Move it over the line, or collect something else.')
    // Up one side and back down the other, starting at the end nearer the start point.
    const ordered =
      metresBetween(launch, part[0]) <= metresBetween(launch, part[part.length - 1]) ? part : part.reverse()
    gap = ASIDE * 2
    route = [...(offsetLine(ordered, ASIDE) as Point[]), ...(offsetLine(ordered, -ASIDE) as Point[]).reverse()]
  } else {
    const own = lineBearingAt(site, asset, middle)
    const bearing = draft.way === 'short' ? bestBearing(area) : own + (draft.way === 'across' ? 90 : 0)
    const survey = surveyArea(area, { spacing, bearing, start: launch })
    route = survey.route as Point[]
    gap = survey.spacing
  }
  if (route.length < 2) return none(draft, 'The area is too narrow for one pass.')
  const phases = batteryFlights(launch, route, {
    speed,
    transitSpeed: TRANSIT,
    battery: BATTERY,
    change: CHANGE,
    turn: TURN,
    climb: height / CLIMB / 60,
  })
  const furthest = Math.max(...route.map((point) => metresBetween(launch, point)))
  if (!phases)
    return none(
      draft,
      `The start is ${(furthest / 1000).toFixed(1)} km away: too far to get there and back on one battery.`,
    )
  const flown = lineLength(route)
  const seconds = flown / speed
  const pictures = camera ? Math.ceil(flown / camera.interval) : null
  const swath = kit.scanner ? 2 * height * Math.tan((kit.scanner.degrees * Math.PI) / 360) : 0
  const problems: string[] = []
  if (height > HEIGHT_LIMIT) problems.push(`Over the ${HEIGHT_LIMIT} m height limit.`)
  if (furthest > SIGHT)
    problems.push(`It gets ${(furthest / 1000).toFixed(1)} km from the start: hard to keep in sight. Start closer in.`)
  const wires = wiresFrom(site, launch)
  if (wires.distance < CLEAR)
    problems.push(
      `The start is ${Math.round(wires.distance)} m from ${wires.name}. Take off at least ${CLEAR} m from the wires.`,
    )
  for (const wire of site.lines.filter((item) => item.kind === 'power')) {
    const at = drawnRoute(wire)
    const base = launch
    if (!meetings([base, ...route, base], at).length) continue
    const tall = Math.max(0, ...(wire.supports?.route ?? []).map((support) => support.height))
    if (!tall) problems.push(`It crosses ${wire.name}, whose height is not on record. Measure it first.`)
    else if (height < tall + 20)
      problems.push(
        `It crosses ${wire.name}, up to ${Math.round(tall)} m tall, at ${height} m. Fly at least 20 m over it.`,
      )
  }
  return {
    draft,
    phases,
    route,
    hectares,
    spacing: gap,
    speed,
    detail: camera
      ? `${(camera.pixelM * 100).toFixed(1)} cm a pixel`
      : kit.scanner
        ? `about ${Math.round(kit.scanner.pulses / (speed * swath) / (1 - kit.overlap.side) / 10) * 10} points a m²`
        : `a pass every ${Math.round(gap)} m`,
    pictures,
    gigabytes: ((pictures ?? seconds) * kit.size) / 1000,
    flights: phases.filter(({ id }) => id.startsWith('survey')).length,
    minutes: missionMinutes(phases),
    km: phases.reduce((sum, { path }) => sum + (path ? lineLength(path) : 0), 0) / 1000,
    furthest,
    problems,
  }
}

export interface GroundRun {
  /** Metres flown against metres above sea level. */
  samples: [along: number, ground: number][]
  low: number
  high: number
}
/** The ground under the survey's lines. Null where the terrain does not cover them. */
export function groundUnder(ground: Ground, route: readonly Point[], count = 240): GroundRun | null {
  const length = lineLength(route)
  const samples: [number, number][] = []
  for (let i = 0; i <= count; i++) {
    const along = (length * i) / count
    const cell = cellAt(ground, stationAlong(route, along).point)
    const height = cell === null ? NaN : ground.elevation[cell]
    if (Number.isFinite(height)) samples.push([along, height])
  }
  if (samples.length < count * 0.8) return null
  const heights = samples.map(([, z]) => z)
  return { samples, low: Math.min(...heights), high: Math.max(...heights) }
}
