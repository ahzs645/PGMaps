/**
 * A trip as a guide walks it, for the web page and PGMaps Field alike: what each step asks, how far it
 * goes, which way the camera looks and where it sits on the progress line. The steps' own words come
 * from the visitor by way of `plainJourney.ts`, `campusJourney.ts` and `facilityRoutes.ts`.
 */
import type { GuideStep, Move } from './guideStep'
export type { GuideStep, Move } from './guideStep'
import { transferSeconds, estimateWalk } from '../../lib/routeTools/indoorTiming'
import type { JourneyFloors } from './tripShape'
import { liftCars } from './liftCars'
import type { Journey } from './campusJourney'
import { distanceText } from './walking'
import { storeyName, venueNames, venueOf, type Storey } from './mapFloors'

type Said = Pick<Journey['steps'][number], 'message' | 'metres' | 'floor' | 'facility' | 'crossing'>

/** The distance is shown on its own, and a storey's height helps nobody walk. */
const plain = (message: string) =>
  message
    .replace(/ · [\d.]+ k?m\b.*$/, '')
    .replace(/ \d+(\.\d+)? m(?= )/, '')
    .replace(/^Arrive (on the hallway pathway|in the hallway center) near /, 'Arrive at ')
    .replace(/ (on the hallway pathway|in the hallway center) near /, ' near ')
    .replace(/\.$/, '')

/** A leg's own start and end are only places passed when more of the trip lies either side of it. */
const onward = (title: string, index: number) =>
  title
    .replace(/^Arrive (at|outside) /, 'Continue to ')
    .replace(/^Start (near|outside) /, (all) => (index ? 'Continue from ' : all))

function moveOf({ message, crossing }: Said, index: number, count: number): Move {
  if (crossing) return crossing.direction === 'Enter' ? 'enter' : 'exit'
  const climb = /^Take (?:the |a )?.*?\b(lift|elevator|escalator|stairs?|steps|stairway|ramp)\b/i.exec(message)?.[1]
  if (climb) {
    if (/^(lift|elevator)$/i.test(climb)) return 'lift'
    return /^ramp$/i.test(climb) ? 'ramp' : 'stairs'
  }
  // "Leave 06-350 and turn right" is that turn, and "Leave the lift" is walking, not riding.
  const turn = /^(?:Leave .+? and )?(turn|bear) (left|right|around)/i.exec(message)
  if (turn) {
    if (turn[2] === 'around') return 'around'
    return /bear/i.test(turn[1]) ? (turn[2] === 'left' ? 'bear-left' : 'bear-right') : (turn[2] as 'left' | 'right')
  }
  if (/^Enter\b|to the lab lobby|^Go to the Sport Centre/.test(message)) return 'enter'
  if (/^Exit\b|^From the lab lobby|^Leave the Sport Centre/.test(message)) return 'exit'
  if (/reception/i.test(message)) return 'desk'
  if (index === count - 1) return 'arrive'
  if (/^Follow /.test(message) && !/corridor|hallway/.test(message)) return 'path'
  if (index === 0) return 'start'
  return 'straight'
}

export function tripGuide(steps: readonly Said[], floors?: JourneyFloors): GuideStep[] {
  const metres = steps.map((s) => s.metres ?? 0)
  const total = metres.reduce((a, b) => a + b, 0)
  const storeys = steps.map((s): Storey | undefined => s.facility?.level ?? s.floor)
  // A step of no length still takes a little of the line, so that no two stand on one another.
  const weights = metres.slice(0, -1).map((m) => m + total * 0.07 || 1)
  const span = weights.reduce((a, b) => a + b, 0) || 1
  let walked = 0
  let along = 0
  const guide = steps.map<GuideStep>((step, i) => {
    const move = moveOf(step, i, steps.length)
    const storey = storeys[i]
    const next = step.facility?.arrival?.level ?? storeys[i + 1]
    const left = total - walked
    const at = along / span
    walked += metres[i]
    along += weights[i] ?? 0
    const climbs = move === 'lift' || move === 'stairs' || move === 'ramp'
    const { crossing } = step
    const to = climbs && storey && next && next !== storey ? next : undefined
    const line = floors?.steps[i]
    const tip = line?.points.at(-1)
    // Only name a lift with a matching mapped landing. Do not infer one from the nearest building.
    const lift =
      move !== 'lift'
        ? undefined
        : step.facility?.transfer?.startsWith('lift-') && /^Take the lobby elevator/i.test(step.message)
          ? 'Lobby elevator'
          : line &&
            tip &&
            liftCars.find(
              (car) =>
                car.floors.includes(line.storey) &&
                [car.at, car.car.at].some((p) => p && Math.hypot(p[0] - tip[0], p[1] - tip[1]) < 0.5),
            )?.lift
    return {
      move,
      door: crossing?.room,
      crossing: crossing && {
        title: crossing.direction + ' ' + crossing.building,
        floor: storeyName(crossing.floor),
      },
      transition: storey && to ? storeyName(storey) + ' → ' + storeyName(to) : undefined,
      landings:
        storey &&
        to &&
        line?.storey === storey &&
        line.arrival?.storey === to &&
        line.points.length &&
        line.arrival.points.length
          ? [storey, to].map((level) => ({ level, label: storeyName(level) }))
          : undefined,
      lift,
      title: crossing
        ? `${crossing.direction} ${crossing.building} at ${crossing.room}`
        : i === steps.length - 1
          ? plain(step.message)
          : onward(plain(step.message), i),
      metres: metres[i],
      distance: metres[i] >= 1 && !climbs ? distanceText(Math.round(metres[i])).replace('.0 m', ' m') : undefined,
      storey,
      to,
      place: storey ? venueNames[venueOf(storey)].replace(/^\d+ · /, '') : 'Campus outdoors',
      floor: storey && storeyName(storey),
      left: estimateWalk(left),
      at,
      landmark: !!to || move === 'enter' || move === 'exit' || move === 'desk',
    }
  })
  const transfer = transferSeconds(guide)
  let remaining = 0
  for (let i = guide.length - 1; i >= 0; i--) {
    remaining += transfer[i]
    if (remaining) guide[i].left = estimateWalk(guide[i].left.metres, remaining)
  }
  return guide
}
