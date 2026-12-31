import { floorName } from '@/pages/dev-indoor-maps/campus'
import type { Floor, Profile, Status } from '@/pages/dev-indoor-maps/campus'
import { slopeClass, STEEPEST_WALKED, type NetworkSlopes, type WalkProfile } from '@/pages/dev-indoor-maps/campusGround'
import type { Destination as CampusPlace, Journey, Overview } from '@/pages/dev-indoor-maps/campusJourney'
import { facilityName, levels, type Facility } from '@/pages/dev-indoor-maps/facilityRoutes'
import type { FacilityLevel, FacilitySection, FacilityStop } from '@/pages/dev-indoor-maps/facilityRoutes'
import type { XY } from '@/pages/dev-indoor-maps/walking'
import { instructionRef } from '@/pages/dev-indoor-maps/instructionLink'
import type { VisitStop } from '@/pages/dev-indoor-maps/alongWalk'
import { endpointId, type Avoid, type VisitChange } from '@/pages/dev-indoor-maps/routeHelp'
import type { ServiceAdvice } from '@/pages/dev-indoor-maps/serviceAdvice'
import type { RouteChoice } from '@/pages/dev-indoor-maps/visitorTrip'
import type { GuideStep } from '@/pages/dev-indoor-maps/tripGuide'
import type { NativeFloor, NativeRoute } from './nativeFloor'
import type { ModelRoom } from '@/pages/dev-indoor-maps/modelNumbers'
import type { StepGuide } from '@/pages/dev-indoor-maps/campus'
import type { Simulation } from '@/pages/dev-indoor-maps/live/preview'
import type { TripClosure } from '@/pages/dev-indoor-maps/closureLink'
import type { CampusMark } from '@/pages/dev-indoor-maps/campusMarks'
import type { FigureTarget } from '@/pages/dev-indoor-maps/campusStatsLink'
import type { StatProfile, StatTarget } from '@/pages/dev-indoor-maps/campusStatsTypes'
import type { IndoorLegendEntry } from '@/pages/dev-indoor-maps/presentation'

export type { Floor, Profile, FacilityLevel, XY }
export type Destination = CampusPlace & { coordinate: XY }
export type Mode = 'campus' | '3d' | 'plan'
export type Level = Floor | FacilityLevel
export type Panel =
  | 'search'
  | 'from'
  | 'to'
  | 'directions'
  | 'entrances'
  | 'steps'
  | 'sign'
  | 'report'
  | 'stop'
  | 'about'
  | 'offices'
  | 'here'
  | 'study'
  | 'live'
  | 'room'
  | 'walks'
export type Trip = {
  steps: { message: string; level?: Level; facility?: FacilitySection }[]
  /** The same steps as a guide gives them (`tripGuide.ts`). */
  guide: GuideStep[]
  service?: ServiceAdvice
  slowerService?: ServiceAdvice
  alternative?: RouteChoice
  stop?: VisitStop
  detour?: string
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
export type Occupants = {
  key: string
  rows: OfficeRow[]
  way?: Destination
  /** Of a mark: where its directions stop, or why there are none. */
  note?: string
}
/** One of the web page's marks (`campusMarks.ts`), with where it is on the map. */
export type FieldMark = CampusMark & { place: XY; level?: Level; detail: string }
export type FoundMark = { id: string; way?: Destination }
/** What the walking distances are asked: the closest from a place, and the rooms coloured by one kind. */
export type WalksAsked = { place?: string; profile: StatProfile; colour?: FigureTarget; dark: boolean }
export type WalkRow = { kind: StatTarget; title: string; detail: string; way?: Destination }
/** Fills for rooms by their number, in place of the colours of what they are for. */
export type RoomColours = {
  rooms: { level: Level; colours: [room: string, fill: string][] }[]
  legend: IndoorLegendEntry[]
}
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
  marks: FieldMark[]
  /** Something on campus opens, shuts or is blocked off by the clock, so a trip can be asked for at a time. */
  timed: boolean
}
export type RouteInput = {
  from: Destination
  to: Destination
  profile: Profile
  outside: boolean
  lift: boolean
  excluded?: string[]
  shelter?: boolean
  stop?: string
  /** When it is walked, in campus time. Now, when left out. */
  at?: string
  /** Lifts and stairs that the link it came from says are closed. */
  closed?: TripClosure[]
}
/** What a link to this map asks for, in the web page's own words. A new object for every link opened. */
export type IndoorLink = { query: string }
export type WalkPreview = { label: string; summary: string; input: RouteInput; warnings: string[]; avoid?: Avoid }
export type Command =
  | { type: 'open'; query: string }
  | { type: 'room'; level: Floor; number: string }
  | { type: 'floor'; level: Floor }
  | { type: 'focus'; place: Destination }
  | { type: 'building'; id: string }
  | { type: 'path'; edge: string; point: XY }
  | { type: 'route'; input: RouteInput }
  | { type: 'check'; slower: boolean; input: RouteInput; change: VisitChange }
  | { type: 'cancelCheck' }
  | { type: 'simulation'; query: string }
  | { type: 'show'; index?: number; guide?: StepGuide }
  | { type: 'clear' | 'fit' }
/** A room the map has only a location for, with the place directions to it lead to where there is one. */
export type FoundRoom = ModelRoom & { way?: Destination }
export type SceneEvent =
  | { type: 'ready'; data: CampusData }
  /** The drawing of the grounds, as GeoJSON text. It follows `ready`, which does not wait for it. */
  | { type: 'grounds'; source: string }
  | { type: 'slopes'; lines?: NetworkSlopes['lines'] }
  | { type: 'native'; level: Level; floor?: NativeFloor }
  | { type: 'status'; status: Status }
  | { type: 'floor'; level: Floor }
  | { type: 'rooms'; drawn: boolean }
  | { type: 'pick'; place: Destination }
  | { type: 'location'; location: ModelRoom }
  | {
      type: 'results'
      code: boolean
      roomFirst: boolean
      mapOnly?: string
      suggestion?: string
      query: string
      places: Destination[]
      locations: FoundRoom[]
      offices: OfficeRow[]
      marks: FoundMark[]
    }
  /** `asked` is the request, word for word. */
  | { type: 'simulation'; query: string; data: Simulation | null }
  | { type: 'openStudy' }
  | { type: 'openSimulation'; query: string }
  | { type: 'walks'; asked: string; closest?: WalkRow[]; colours?: RoomColours; error?: boolean }
  | ({ type: 'here' } & Occupants)
  | { type: 'route'; id: number; trip?: Trip; error?: string; contact?: ServiceAdvice }
  | { type: 'checked'; id: number; preview?: WalkPreview; error?: string }
  /** What the link of `open` leads to. A place is picked as if tapped. */
  | { type: 'opened'; from: Destination; route?: RouteInput; index?: number; stepRef?: string }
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

export const destinationId = endpointId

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
  return index === undefined || !trip.guide[index]
    ? trip.link
    : trip.link + '&instruction=' + (index + 1) + '&stepRef=' + instructionRef(trip.guide, index)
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
