import { AccessCheckError, type Place } from './campus'
import { indoors } from './campusJourney'
import { planTrip, type PlannedTrip, type TripRequest } from './planTrip'
import { tripGuide } from './tripGuide'
import { distanceText } from './walking'

import type { VisitStop } from './guideStep'
export type { VisitStop } from './guideStep'

type Plan = PlannedTrip & { stop: VisitStop }

/** Distance to the drawn line only shortlists possible rooms. It is never quoted as a walk. */
function nearWalk(room: Place, trip: PlannedTrip) {
  const [x, y] = room.local
  let best = Infinity
  for (const { storey, points } of trip.walked) {
    if (room.floor !== storey) continue
    for (let i = 0; i < points.length; i++) {
      const [a, b] = points[i]
      const [c, d] = points[i + 1] ?? points[i]
      const dx = c - a,
        dy = d - b
      const t = Math.min(1, Math.max(0, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)))
      best = Math.min(best, Math.hypot(a + t * dx - x, b + t * dy - y))
    }
  }
  return best
}

const safe = (trip: PlannedTrip) => !trip.overview && !trip.notices.some(({ tone }) => tone === 'warning')

function join(first: PlannedTrip, last: PlannedTrip, room: Place, direct: PlannedTrip): Plan {
  const metres = first.metres + last.metres
  const extra = Math.max(0, metres - direct.metres)
  const index = first.steps.length - 1
  const steps = [...first.steps, ...last.steps]
  steps[index] = { ...steps[index], message: 'Stop at ' + room.name + ' · ' + room.description }
  const transfers = (trip: PlannedTrip) => tripGuide(trip.steps).filter((step) => step.to).length
  const changes = transfers(first) + transfers(last)
  const stop = {
    key: room.key,
    name: room.name,
    extra,
    changes,
    index,
    label: [
      room.name,
      room.description,
      distanceText(extra) + ' extra',
      changes + ' floor ' + (changes === 1 ? 'change' : 'changes'),
    ].join(' · '),
  }
  return {
    metres,
    steps,
    stop,
    warnings: [...new Set([...first.warnings, ...last.warnings])],
    notices: [...new Map([...first.notices, ...last.notices].map((n) => [n.text, n])).values()],
    walked: [...first.walked, ...last.walked],
    floors: {
      start: first.floors.start,
      end: last.floors.end,
      thresholds: [...first.floors.thresholds, ...last.floors.thresholds],
      steps: [...first.floors.steps, ...last.floors.steps],
      stretches: [...first.floors.stretches, ...last.floors.stretches],
    },
    show(index, guide) {
      if (index === undefined || index < first.steps.length) first.show(index, guide)
      else last.show(index - first.steps.length, guide)
    },
  }
}

/** Try the closest few mapped washrooms on the floors of this walk, then rank by actual extra travel.
 * A link names a particular verified room. Never silently replace that room with a different one. */
export async function alongWalk(
  input: TripRequest,
  direct: PlannedTrip,
  stop: string,
  signal: AbortSignal,
): Promise<Plan> {
  const { from, to, campus, worker } = input
  if (!worker || !indoors(from) || !indoors(to) || input.outside || direct.overview) {
    throw Error('A washroom stop needs a checked walk inside the main campus.')
  }
  const options = campus.directory
    .search('washroom', 200)
    .filter((room) => /\bwashrooms?\b/i.test(room.description))
    .filter((room) => room.key !== from.key && room.key !== to.key && (stop === 'washroom' || room.key === stop))
    .map((room) => ({ room, near: nearWalk(room, direct) }))
    .filter(({ near }) => stop !== 'washroom' || near <= 35)
    .sort((a, b) => a.near - b.near)
    .slice(0, 5)
  let best: Plan | undefined
  for (const { room } of options) {
    signal.throwIfAborted()
    try {
      const first = await planTrip({ ...input, to: room }, signal)
      if (!safe(first) || !first.steps.length) continue
      const last = await planTrip({ ...input, from: room }, signal)
      if (!safe(last) || !last.steps.length) continue
      if (!best || first.metres + last.metres < best.metres) best = join(first, last, room, direct)
    } catch (error) {
      // A room may be unreachable. Cancellation or a failed access check ends the search.
      signal.throwIfAborted()
      if (error instanceof AccessCheckError) throw error
    }
  }
  signal.throwIfAborted()
  if (!best) throw Error('No checked washroom stop was found along this walk.')
  return best
}
