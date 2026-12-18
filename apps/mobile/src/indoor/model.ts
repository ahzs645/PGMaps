import type { Floor, Profile, Status } from '@/pages/dev-indoor-maps/campus'
import type { Destination as CampusPlace, Journey, Overview } from '@/pages/dev-indoor-maps/campusJourney'
import type { FacilityLevel, FacilitySection, FacilityStop } from '@/pages/dev-indoor-maps/facilityRoutes'
import type { XY } from '@/pages/dev-indoor-maps/walking'

export type { Floor, Profile, FacilityLevel, XY }
export type Destination = CampusPlace & { coordinate: XY }
export type Mode = 'campus' | '3d' | 'plan'
export type Level = Floor | FacilityLevel
export type Panel = 'search' | 'from' | 'to' | 'directions' | 'steps' | 'about'
export type Trip = {
  steps: { message: string; level?: Level; facility?: FacilitySection }[]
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
  | { type: 'show'; index?: number }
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

export function instructionLink(trip: Trip, index?: number) {
  return trip.link + (index === undefined ? '' : '&instruction=' + (index + 1))
}

export const floors: readonly Floor[] = ['B', '1', '2', '3', '4']
export function isMainFloor(level: Level): level is Floor {
  return !level.includes('-')
}
