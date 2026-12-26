import { floorName } from '@/pages/dev-indoor-maps/campus'
import type { Floor, Profile, Status } from '@/pages/dev-indoor-maps/campus'
import { slopeClass, STEEPEST_WALKED, type NetworkSlopes, type WalkProfile } from '@/pages/dev-indoor-maps/campusGround'
import type { Destination as CampusPlace, Journey, Overview } from '@/pages/dev-indoor-maps/campusJourney'
import { facilityName, levels, type Facility } from '@/pages/dev-indoor-maps/facilityRoutes'
import type { FacilityLevel, FacilitySection, FacilityStop } from '@/pages/dev-indoor-maps/facilityRoutes'
import type { XY } from '@/pages/dev-indoor-maps/walking'
import type { GuideStep } from '@/pages/dev-indoor-maps/tripGuide'
import type { NativeFloor, NativeRoute } from './nativeFloor'
import type { ModelRoom } from '@/pages/dev-indoor-maps/modelNumbers'
import type { StepGuide } from '@/pages/dev-indoor-maps/campus'

export type { Floor, Profile, FacilityLevel, XY }
export type Destination = CampusPlace & { coordinate: XY }
export type Mode = 'campus' | '3d' | 'plan'
export type Level = Floor | FacilityLevel
export type Panel = 'search' | 'from' | 'to' | 'directions' | 'entrances' | 'steps' | 'about' | 'offices' | 'here'
export type Trip = {
  steps: { message: string; level?: Level; facility?: FacilitySection }[]
  /** The same steps as a guide gives them (`tripGuide.ts`). */
  guide: GuideStep[]
  /** Locked doors, closures and lifts out of service on the way now. */
  notices: string[]
  warnings: string[]
  distance: string
  floors?: NativeRoute
  overview?: Overview
  slope?: WalkProfile
  extent: XY[]
  link: string
}
/** An office, a group or a person as a row: where it is, and its page. */
export type OfficeRow = {
  key: string
  name: string
  detail: string
  person: boolean
  url?: string
  /** `url` books it. */
  booking?: boolean
  /** The room directions lead to. */
  place?: Destination
  /** Or a room the map can only point at, with the way to its door or hallway where one is known. */
  location?: ModelRoom
  way?: Destination
}
export type Occupants = { key: string; rows: OfficeRow[]; way?: Destination }
export type CampusData = {
  paths: GeoJSON.FeatureCollection
  buildings: { id: string; at: XY; initial?: Floor; floors?: Floor[] }[]
  profiles: { value: Profile; label: string }[]
  entrances: { room: string; building: string; note: string }[]
  entranceError?: string
  count: number
  suggestions: Destination[]
  facilities: FacilityStop[]
  examples: [Destination, Destination][]
  offices: { title: string; rows: OfficeRow[] }[]
}
export type RouteInput = {
  from: Destination
  to: Destination
  profile: Profile
  outside: boolean
  lift: boolean
  excluded?: string[]
}
/** What a link to this map asks for, in the web page's own words. A new object for every link opened. */
export type IndoorLink = { query: string }
export type Command =
  | { type: 'open'; query: string }
  | { type: 'room'; level: Floor; number: string }
  | { type: 'floor'; level: Floor }
  | { type: 'focus'; place: Destination }
  | { type: 'building'; id: string }
  | { type: 'path'; edge: string; point: XY }
  | { type: 'route'; input: RouteInput }
  | { type: 'show'; index?: number; guide?: StepGuide }
  | { type: 'clear' | 'fit' }
/** A room the map has only a location for, with the place directions to it lead to where there is one. */
export type FoundRoom = ModelRoom & { way?: Destination }
export type SceneEvent =
  | { type: 'ready'; data: CampusData }
  | { type: 'slopes'; lines?: NetworkSlopes['lines'] }
  | { type: 'native'; level: Level; floor?: NativeFloor }
  | { type: 'status'; status: Status }
  | { type: 'floor'; level: Floor }
  | { type: 'rooms'; drawn: boolean }
  | { type: 'pick'; place: Destination }
  | { type: 'location'; location: ModelRoom }
  | { type: 'results'; query: string; places: Destination[]; locations: FoundRoom[]; offices: OfficeRow[] }
  | ({ type: 'here' } & Occupants)
  | { type: 'route'; id: number; trip?: Trip; error?: string }
  /** What the link of `open` leads to. A place is picked as if tapped. */
  | { type: 'opened'; from: Destination; route?: RouteInput; index?: number }
  | { type: 'failure'; message: string }
  | { type: 'notices'; text: string }

export function matchesCampus(query: string) {
  const terms =
    'unbc university of northern british columbia indoor maps campus rooms directions sport centre forestry laboratory'
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => terms.includes(word))
}

export function destinationId(place: Destination) {
  return 'key' in place ? place.key : place.id
}

export function levelOf(place: Destination): Level | undefined {
  if ('key' in place) return place.floor
  if ('level' in place) return place.level as FacilityLevel
}

export function stepLevel(step: Journey['steps'][number]) {
  return step.facility?.level ?? step.floor
}

export function stepView(trip: Trip, index: number | undefined, inside: Exclude<Mode, 'campus'>): Mode {
  if (index === undefined) return trip.overview ? 'campus' : inside
  return trip.steps[index]?.level ? inside : 'campus'
}

/** Walking is seen from above; a step that changes floor, at an angle. */
export const stepAngle = (trip: Trip, index: number): Exclude<Mode, 'campus'> => (trip.guide[index]?.to ? '3d' : 'plan')

export function instructionLink(trip: Trip, index?: number) {
  return trip.link + (index === undefined ? '' : '&instruction=' + (index + 1))
}

const gradeText = (grade: number) =>
  Math.abs(grade) > STEEPEST_WALKED ? 'over ' + STEEPEST_WALKED + '%' : Math.round(Math.abs(grade)) + '%'

/** The web profile is sampled every two metres. Keep both ends, the steepest
 * point and the edges of unmeasured gaps when fitting it on a narrow chart. */
export function slopeChart({ points, steepest, metres, measured, climb, descent }: WalkProfile) {
  if (!measured) return
  const stride = Math.max(1, Math.ceil(points.length / 64))
  const samples = points.filter(
    (point, i) =>
      i % stride === 0 ||
      i === points.length - 1 ||
      point.distance === steepest?.distance ||
      (point.height === null) !== (points[i - 1]?.height === null),
  )
  const heights = samples.flatMap(({ height }) => (height === null ? [] : [height]))
  if (!heights.length) return
  const minimum = Math.floor(Math.min(...heights))
  const caption = [Math.round(climb) + ' m climb', Math.round(descent) + ' m descent']
  if (steepest?.grade != null) {
    caption.push('Steepest ' + gradeText(steepest.grade))
    if (slopeClass(steepest.grade) === 'very-steep') caption.push('Expect stairs or a bank beside the path')
  }
  if (metres - measured > 5) caption.push(Math.round(metres - measured) + ' m not measured')
  return {
    dates: samples.map(({ distance, grade }) => {
      const at = Math.round(distance) + ' m'
      if (grade === null) return at
      return at + ' · ' + (Math.abs(grade) < 0.5 ? 'level' : gradeText(grade) + (grade > 0 ? ' up' : ' down'))
    }),
    first: samples.map(({ height }) => height),
    minimum,
    maximum: Math.max(minimum + 6, Math.ceil(Math.max(...heights))),
    initial: steepest ? samples.findIndex((sample) => sample.distance === steepest.distance) : 0,
    caption: caption.join(' · '),
  }
}

export const floors: readonly Floor[] = ['B', '1', '2', '3', '4']
export function isMainFloor(level: Level): level is Floor {
  return !level.includes('-')
}

export function levelTitle(level: Level) {
  return isMainFloor(level) ? floorName(level) : levels[level]
}
/** The building a level belongs to. */
export function buildingOf(level: Level) {
  return isMainFloor(level) ? 'Main building' : facilityName(level.slice(0, 2) as Facility)
}
/**
 * What the floor popover lists, highest floor first: the building on show, the main building from
 * outdoors, or only the floors a trip crosses, each with the step that first reaches it.
 */
export function floorGroups(view: { mode: Mode; level: Level; trip?: Trip }) {
  const order: Level[] = [...(Object.keys(levels) as FacilityLevel[]), ...floors].reverse()
  const { trip } = view
  const listed = trip
    ? order.filter((level) => trip.steps.some((step) => step.level === level))
    : order.filter((level) => buildingOf(level) === buildingOf(view.mode === 'campus' ? '1' : view.level))
  return [...new Set(listed.map(buildingOf))].map((title) => ({
    title,
    floors: listed
      .filter((level) => buildingOf(level) === title)
      .map((level) => ({
        level,
        step: trip?.steps.findIndex((step) => step.level === level),
        selected: view.mode !== 'campus' && level === view.level,
      })),
  }))
}
