import type { GuideSheet, GuideOptions } from './guide'
import type { visitorLabels } from './roomLabels'
import type { WorkerPath } from './tripShape'
// The public surface of OpenIndoorMaps' app/campus-map/embed.ts. Keys are opaque.
// Only public visitor data crosses this boundary. Local axes are X right, Y up, Z down the plan.
export interface Outline {
  positions: Float32Array
  colors: Uint8Array
  indices: Uint32Array
  labels: [string, number, number, number][]
}
import type { Floor } from './indoorLevels'
export type { Floor } from './indoorLevels'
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
/** How a step is followed on the visitor's own drawing (GeoToolkit's `IndoorGuide`). */
export interface StepGuide {
  plan: boolean
  /** Screen under the host's cards, in CSS pixels. */
  top?: number
  bottom?: number
  /** The floor to show when it is not the step's own: where a lift arrives. */
  floor?: Floor
  ms?: number
}
export type Trip = {
  line: [number, number][]
  metres: number
  warnings: string[]
  steps: { floor: Floor; message: string; metres?: number }[]
  /** The walk it comes from, where that is known without asking the worker again. */
  path?: WorkerPath
  /** What it counts for beside other ways, over its own length (`ruledRoute.ts`). */
  extra?: number
  /** With a guide the camera travels to the step, turned so the way ahead is up the screen. */
  show: (index?: number, guide?: StepGuide) => void
}

/** The package can still return its original walk when the local access check failed. Never use it then. */
export class AccessCheckError extends Error {
  constructor() {
    super('Cannot check indoor closures for this walk. Try again before setting out.')
  }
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
    /** Which rooms are named, and which labels show. Without it every number that fits is drawn. */
    roomLabels?: ReturnType<typeof visitorLabels<Floor>>,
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
