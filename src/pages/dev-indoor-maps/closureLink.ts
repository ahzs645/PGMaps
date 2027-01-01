/** Trip-specific restrictions stay separate from published campus rules, including timed outages. */
import { indoorOutages } from '../../../packages/map-apps/src/indoorLinkValues'
import type { OutOfService } from './campusRules'

type Climb = OutOfService['at']
/** A visitor may also avoid a lift from a step card. Only the restriction travels in a link. */
export type TripClosure = Climb & { local?: true }
export const closureParam = (at: Climb) => ('lift' in at ? 'lift:' + at.lift : 'stairs:' + at.stairs)
const name = (at: Climb) => ('lift' in at ? at.lift : 'stairs ' + at.stairs)

export function readClosures(params: URLSearchParams): TripClosure[] {
  return indoorOutages(params).map(({ kind, name }) => (kind === 'lift' ? { lift: name } : { stairs: name }))
}

export function tripRestrictions(doors: Iterable<string>, closed: readonly Climb[] = []) {
  const items = [...Array.from(doors, (door) => 'door ' + door), ...closed.map(name)]
  return items.length ? 'Avoiding ' + items.join(', ') + ' for this trip.' : undefined
}

export const linkedOutage = (item: TripClosure): OutOfService => ({
  id:
    (item.local ? 'trip-' : 'link-') +
    closureParam(item)
      .replace(/[^\w-]/g, '-')
      .slice(0, 58),
  name: name(item),
  at: 'lift' in item ? { lift: item.lift } : { stairs: item.stairs },
  source: item.local ? 'visitor' : 'trip link',
})

/** An expired or future campus notice must never cancel a visitor's own restriction. */
export function withClosures<T extends { outages?: OutOfService[] }>(rules: T, closed: readonly TripClosure[] = []): T {
  if (!closed.length) return rules
  const outages = [...(rules.outages ?? [])]
  const known = new Set(outages.filter((o) => !o.from && !o.to).map(({ at }) => closureParam(at)))
  for (const item of closed) {
    if (known.has(closureParam(item))) continue
    outages.push(linkedOutage(item))
    known.add(closureParam(item))
  }
  return { ...rules, outages }
}
