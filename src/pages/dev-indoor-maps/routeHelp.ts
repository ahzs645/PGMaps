import { instructionLocation, type VisitStop, type GuideStep } from './guideStep'
import { distanceText } from '../../lib/routeTools/indoorTiming'
import visitor from './visitor.json'

export type Endpoint = { key: string } | { id: string }
export const endpointId = (place: Endpoint) => ('key' in place ? place.key : place.id)
export const offerStop = (from?: Endpoint, to?: Endpoint, outside?: boolean, index?: number) =>
  !index && !!from && 'key' in from && !!to && 'key' in to && !outside

/** A completed or currently visited stop must never send someone back to it. */
export function remainingStop(stop: VisitStop | undefined, index = 0) {
  return stop && index < stop.index ? stop.key : undefined
}

/** Always get new directions. Doors, lifts and one-way paths can differ on the way back. */
export function returnWalk<T extends Endpoint>(from: T, to: T) {
  return { from: to, to: from, stop: undefined }
}

export function remainingWalk(metres: number, steps: number, time: string) {
  return [distanceText(metres), time, steps + (steps === 1 ? ' step' : ' steps')].join(' · ')
}

/** No free text, names, coordinates, full route or account identifiers. Nothing is submitted. */
export const issueTypes = ['Hard to find', 'Blocked', 'Wrong direction', 'Missing sign'] as const
export type Issue = (typeof issueTypes)[number]
export function reviewNote(step: GuideStep, issue: Issue) {
  const where = step.door ? 'Door ' + step.door : (step.lift ?? step.place)
  const side = step.move === 'enter' ? 'Entering' : step.move === 'exit' ? 'Leaving' : step.move
  return [
    'PGMaps · UNBC · ' + visitor.revision.slice(0, 12),
    issue,
    [where, step.transition ?? step.floor, side].filter(Boolean).join(' · '),
    'For review only. Campus access status unchanged.',
  ].join('\n')
}
export function spokenCue(guide: readonly GuideStep[], index: number) {
  const step = guide[index]
  const next = guide[index + 1]
  return [
    'Step ' + (index + 1) + ' of ' + guide.length,
    instructionLocation(step),
    step.lift,
    step.title,
    step.distance,
    next && 'Then ' + next.title,
  ]
    .filter(Boolean)
    .join('. ')
}

export type Avoid = { door: string } | { lift: string }
export type VisitChange = string | Avoid | { washroom: true }
export function obstacle(step: GuideStep): Avoid | undefined {
  return step.door ? { door: step.door } : step.lift ? { lift: step.lift } : undefined
}
export function avoidLabel(avoid: Avoid) {
  return 'Avoid ' + ('door' in avoid ? 'door ' + avoid.door : avoid.lift) + ' this trip'
}
