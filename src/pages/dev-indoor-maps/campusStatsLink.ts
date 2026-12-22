/**
 * The walking distances in a link: what the map shows, and what the figures page is set to. Every bar,
 * row and walk on that page opens the map through `statsMapUrl`, so each can be shared and Back works.
 * The names stay clear of the directions' own (`routeLink.ts`). No DOM.
 */
import { statTargets, type StatPoint, type StatProfile, type StatTarget } from './campusStatsTypes'
import { levels } from './facilityRoutes'
import type { Storey } from './mapFloors'
import { INDOOR_PATH, INDOOR_STATS_PATH } from './path'
import type { XY } from './walking'

/** The two that every building should have, and the figures compare. */
export const figureTargets = ['washroom', 'exit'] as const satisfies readonly StatTarget[]
export type FigureTarget = (typeof figureTargets)[number]
/** The whole campus, one building or one floor. */
export interface StatScope {
  building?: string
  storey?: Storey
}
export type StatStart = { storey: Storey } & ({ key: string; at?: XY } | (Pick<StatPoint, 'at'> & { key?: undefined }))

export interface StatsLink {
  profile: StatProfile
  /** The closest places from here. */
  from?: StatStart
  nearest?: StatTarget
  /** Colours the rooms by their walk to one. */
  colour?: FigureTarget
  /** The longest indoor walk in `scope`. */
  longest?: boolean
  scope?: StatScope
}

const one = <T extends string>(all: readonly T[], value: string | null) => all.find((v) => v === value)
const targets = Object.keys(statTargets) as StatTarget[]
const storeys = ['B', '1', '2', '3', '4', ...Object.keys(levels)] as Storey[]
export const figureTarget = (params: URLSearchParams) => one(figureTargets, params.get('nearest'))
export const linkProfile = (params: URLSearchParams): StatProfile => (params.get('steps') === 'no' ? 'nosteps' : 'walk')

const KEYS = ['nearest', 'steps', 'room', 'at', 'floor', 'building', 'colour', 'longest']

export function readStatsLink(params: URLSearchParams): StatsLink {
  const storey = one(storeys, params.get('floor'))
  const key = params.get('room')
  const at = params.get('at')?.split(',').map(Number)
  const building = params.get('building')
  const scope = {
    building: building && /^\d\d$/.test(building) ? building : undefined,
    storey,
  }
  const from: StatStart | undefined = !storey
    ? undefined
    : key && key.length <= 128
      ? { storey, key }
      : at?.length === 2 && at.every(Number.isFinite)
        ? { storey, at: [at[0], at[1]] }
        : undefined
  return {
    profile: linkProfile(params),
    from,
    nearest: one(targets, params.get('nearest')),
    colour: one(figureTargets, params.get('colour')),
    longest: !from && params.get('longest') === '1',
    scope: !from && (scope.building || scope.storey) ? scope : undefined,
  }
}

/** The address with the walking distances in it, or without them once they close. */
export function statsParams(search: string, link?: StatsLink) {
  const params = new URLSearchParams(search)
  for (const key of KEYS) params.delete(key)
  if (!link) {
    if (params.get('view') === 'stats') params.delete('view')
    return params
  }
  params.set('view', 'stats')
  const { profile, from, nearest, colour, longest, scope } = link
  if (from) {
    if (from.key) params.set('room', from.key)
    else if (from.at) params.set('at', from.at.map((v) => v.toFixed(1)).join(','))
    params.set('floor', from.storey)
    if (nearest) params.set('nearest', nearest)
  } else {
    if (longest) params.set('longest', '1')
    if (scope?.building) params.set('building', scope.building)
    if (scope?.storey) params.set('floor', scope.storey)
  }
  if (profile === 'nosteps') params.set('steps', 'no')
  if (colour) params.set('colour', colour)
  return params
}

export const statsMapUrl = (link: StatsLink) => INDOOR_PATH + '?' + statsParams('', link)
export function statsFiguresUrl(target: FigureTarget, profile: StatProfile) {
  const params = new URLSearchParams()
  if (target !== 'washroom') params.set('nearest', target)
  if (profile === 'nosteps') params.set('steps', 'no')
  const query = params.toString()
  return INDOOR_STATS_PATH + (query && '?' + query)
}
