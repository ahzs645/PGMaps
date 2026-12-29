/** Prepare the same proposed walk on web and in Field. Never change the current journey or published rules. */
import type { TripClosure } from './closureLink'
import { avoidLabel, endpointId, type Avoid, type Endpoint, type VisitChange } from './routeHelp'

type CurrentWalk<T extends Endpoint> = {
  from: T
  to: T
  stop?: string
  excluded?: Iterable<string>
  closed?: TripClosure[]
}
type ProposedWalk<T extends Endpoint> = Pick<CurrentWalk<T>, 'from' | 'stop' | 'closed'> & {
  excluded: string[]
  label: string
  avoid?: Avoid
}

export function visitChange<T extends Endpoint>(
  current: CurrentWalk<T>,
  change: VisitChange,
  resolveSign: (text: string) => { from: T; label: string },
): ProposedWalk<T> {
  const { from, to, stop, closed } = current
  const excluded = new Set(current.excluded)
  const proposed = { from, stop, closed, excluded: [...excluded] }
  if (typeof change === 'string') {
    const sign = resolveSign(change)
    if (endpointId(sign.from) === endpointId(to))
      throw Error('This is your destination. Check the sign before finishing.')
    return { ...proposed, ...sign, stop: endpointId(sign.from) === stop ? undefined : stop }
  }
  if ('washroom' in change) return { ...proposed, stop: 'washroom', label: 'Washroom on the way' }
  const restrictions =
    'door' in change
      ? { excluded: [...excluded.add(change.door)] }
      : { closed: [...(closed ?? []), { ...change, local: true as const }] }
  return { ...proposed, ...restrictions, label: avoidLabel(change), avoid: change }
}
