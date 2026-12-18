import { floorName } from '@/pages/dev-indoor-maps/campus'
import type { Floor, Profile, Status } from '@/pages/dev-indoor-maps/campus'
import type { Destination as CampusPlace, Journey, Overview } from '@/pages/dev-indoor-maps/campusJourney'
import { facilityName, levels, type Facility } from '@/pages/dev-indoor-maps/facilityRoutes'
import type { FacilityLevel, FacilitySection, FacilityStop } from '@/pages/dev-indoor-maps/facilityRoutes'
import type { XY } from '@/pages/dev-indoor-maps/walking'
import type { GuideStep } from '@/pages/dev-indoor-maps/tripGuide'
import type { StepGuide } from '@/pages/dev-indoor-maps/campus'

export type { Floor, Profile, FacilityLevel, XY }
export type Destination = CampusPlace & { coordinate: XY }
export type Mode = 'campus' | '3d' | 'plan'
export type Level = Floor | FacilityLevel
export type Panel = 'search' | 'from' | 'to' | 'directions' | 'steps' | 'about'
export type Trip = {
  steps: { message: string; level?: Level; facility?: FacilitySection }[]
  /** The same steps as a guide gives them (`tripGuide.ts`). */
  guide: GuideStep[]
  warnings: string[]
  distance: string
  overview?: Overview
  extent: XY[]
  link: string
}
export type CampusData = {
  paths: GeoJSON.FeatureCollection
  buildings: { id: string; at: XY }[]
  profiles: { value: Profile; label: string }[]
  count: number
  suggestions: Destination[]
  facilities: FacilityStop[]
  examples: [Destination, Destination][]
}
export type RouteInput = { from: Destination; to: Destination; profile: Profile; outside: boolean; lift: boolean }
export type Command =
  | { type: 'floor'; level: Floor }
  | { type: 'focus'; place: Destination }
  | { type: 'building'; id: string }
  | { type: 'path'; edge: string; point: XY }
  | { type: 'route'; input: RouteInput }
  | { type: 'show'; index?: number; guide?: StepGuide }
  | { type: 'clear' | 'fit' }
export type SceneEvent =
  | { type: 'ready'; data: CampusData }
  | { type: 'status'; status: Status }
  | { type: 'floor'; level: Floor }
  | { type: 'rooms'; drawn: boolean }
  | { type: 'pick'; place: Destination }
  | { type: 'results'; query: string; places: Destination[] }
  | { type: 'route'; id: number; trip?: Trip; error?: string }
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
