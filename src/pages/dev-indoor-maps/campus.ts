import type { GuideSheet, GuideOptions } from './guide'
// The public surface of OpenIndoorMaps' app/campus-map/embed.ts. Keys are opaque.
// Only public visitor data crosses this boundary. Local axes are X right, Y up, Z down the plan.
export interface Outline {
  positions: Float32Array
  colors: Uint8Array
  indices: Uint32Array
  labels: [string, number, number, number][]
}
export type Floor = 'B' | '1' | '2' | '3' | '4'
export type Profile = 'walk' | 'nosteps' | 'strict'
export type Status = 'outline' | 'loading' | 'ready' | 'failed' | 'unavailable'
export type Place = {
  key: string
  name: string
  description: string
  building?: string
  floor: Floor
  local: [number, number]
}
export type Trip = {
  line: [number, number][]
  metres: number
  warnings: string[]
  steps: { floor: Floor; message: string }[]
  show: (index?: number) => void
}

export interface Visitor {
  setFloor(floor: Floor): void
  focus(key: string): void
  focusBuilding(id: string): void
  setPlan(enabled: boolean): void
  setSteps(enabled: boolean): void
  tilt(delta: number): void
  zoom(factor: number): void
  fit(): void
  retry(): void
  directions(from: string, to: string, profile: Profile, signal: AbortSignal): Promise<Trip>
  clearRoute(): void
  dispose(): void
}
// Minimal contract for the prebuilt GeoToolkit visitor returned by the dev server.
// The negotiated version keeps a stale module from silently changing directions.
interface Approach<S> {
  stop: S
  metres: number
  entrance?: string
}
export interface Campus {
  version: 2
  manifest: {
    schemaVersion: 1
    id: string
    revision: string
    outline: string
    floors?: { id: Floor; sha256: string }[]
    buildings?: { id: string; floors: Floor[]; initial: Floor }[]
  }
  renderIndoorGuide?(sheet: GuideSheet, options?: GuideOptions): string
  outlineHash: string
  directory: {
    count: number
    get(key: string): Place | undefined
    pick(number: string, floor: Floor): Place | undefined
    search(query: string, limit?: number): Place[]
  }
  selectIndoorJourney<S, W>(
    starts: Approach<S>[],
    ends: Approach<S>[],
    connect: (a: S, b: S, hasEntrance: boolean) => { walk: W; metres: number; priority: number } | null,
  ): { start: Approach<S>; end: Approach<S>; walk: W; metres: number; priority: number } | undefined
  example: Place[]
  floors: readonly Floor[]
  profiles: readonly { value: Profile; label: string }[]
  hasSteps(floor: Floor): boolean
  mount(
    host: HTMLElement,
    notify: (status: Status) => void,
    select: (place: Place) => void,
    onFloor: (floor: Floor) => void,
    onOutline: (data: Outline) => void,
  ): Visitor
}

export const floorName = (floor: Floor) => (floor === 'B' ? 'Basement' : 'Floor ' + floor)

export const PUBLIC_MAP = 'https://projects.ahmadjalil.com/openindoormaps/#/projects/campus/3d'

export function visitorLink(plan: boolean, floor: Floor, profile: Profile, to?: Place, from?: Place) {
  const query = new URLSearchParams({ profile })
  if (to && from) {
    query.set('from', from.key)
    query.set('to', to.key)
  } else if (to) query.set('place', to.key)
  else query.set('floor', floor)
  return (plan ? PUBLIC_MAP.replace('/3d', '/plan') : PUBLIC_MAP) + '?' + query
}
