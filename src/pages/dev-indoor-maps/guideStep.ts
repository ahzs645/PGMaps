/** What the web and Field controls can show without access to a route worker or a drawing. */
import type { RemainingTime } from '../../lib/routeTools/indoorTiming'
import type { Storey } from './indoorLevels'

export type Move =
  | 'start'
  | 'straight'
  | 'left'
  | 'right'
  | 'bear-left'
  | 'bear-right'
  | 'around'
  | 'lift'
  | 'stairs'
  | 'ramp'
  | 'enter'
  | 'exit'
  | 'path'
  | 'desk'
  | 'arrive'

export interface GuideStep {
  move: Move
  title: string
  metres: number
  /** "24 m", where there is any way to go. */
  distance?: string
  /** The floor it is on; none outdoors. */
  storey?: Storey
  /** The floor a lift or stair reaches. Only such a step is seen in 3D; every other is from above. */
  to?: Storey
  /** "Main building" and "Floor 2", or the campus outdoors. */
  place: string
  floor?: string
  /** Public names of the door and the two landings, when the route identifies them. */
  door?: string
  /** The building entrance may have a floor even when the camera is still outdoors. */
  crossing?: { title: string; floor: string }
  lift?: string
  transition?: string
  /** Present only when the mapped route shows both sides of the transfer. */
  landings?: { level: Storey; label: string }[]
  /** What is left from here, this step included. */
  left: RemainingTime
  /** Its place on the progress line, from 0 to 1. */
  at: number
  /** Marked on that line with its picture rather than a dot. */
  landmark: boolean
}

/** A floor button and the switch on the map both preview this transfer without jumping to another step. */
export function isLanding(step: GuideStep | undefined, level: Storey) {
  return !!step?.landings?.some((landing) => landing.level === level)
}

/** Say both ends of a transfer in order, including in a screen reader that skips arrows. */
export function instructionLocation(step: GuideStep) {
  if (step.transition) return step.transition.replace(' → ', ' to ')
  const floor = step.crossing?.floor ?? step.floor
  if (!floor) return 'Outdoors'
  return step.title.toLowerCase().includes(floor.toLowerCase()) ? undefined : floor
}

/** One compact instruction list for the web sidebar, phone sheet and Field. */
export function instructionRow(step: GuideStep) {
  return {
    title: step.crossing?.title ?? step.title,
    detail: [step.distance, step.door, step.lift, instructionLocation(step)].filter(Boolean).join(' · '),
  }
}

/** A suggested stop is never a location fix. Each leg must work under the original rules. */
export type VisitStop = {
  key: string
  name: string
  label: string
  extra: number
  changes: number
  index: number
}
