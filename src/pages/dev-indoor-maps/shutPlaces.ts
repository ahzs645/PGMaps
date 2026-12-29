/**
 * What is shut at a time, for the map: each door as it is drawn on its floor, and each lift or stairs out of
 * service, with the words for when it is tapped. No DOM.
 */
import { doorSummary } from './accessDraft'
import type { XZ } from './areaShape'
import { areaDates, doorState, outagesAt, type CampusRules } from './campusRules'
import { climbKey, type Climb } from './climbs'
import { capital, doorKey, linkSpots, type DoorSpot } from './doorPlaces'
import type { Storey } from './mapFloors'

export interface ShutPlace {
  /** `door:` or `out:` and the rule's id, so that it can stand beside the areas. */
  id: string
  /** Nobody goes through, some people do, or a lift or stairs that is broken. */
  look: 'shut' | 'fob' | 'emergency' | 'out'
  floor: Storey
  at: XZ
  /** Which door it is, to find it in the drawing. */
  kind?: DoorSpot['kind']
  title: string
  /** "Locked · opens at 7:00". */
  state: string
  lines: string[]
}

const said = (lines: (string | undefined)[]) => lines.filter((line) => line !== undefined)

/** Doorways, rooms, lifts and stairs are placed by the walking network, which is not read for nothing. */
export const needsNetwork = ({ doors, outages = [] }: Pick<CampusRules, 'doors' | 'outages'>) =>
  outages.length > 0 || doors.some(({ at }) => 'door' in at || 'room' in at)

export function shutPlaces(
  rules: CampusRules,
  at: Date,
  { spots, climbs = [] }: { spots: ReadonlyMap<string, DoorSpot>; climbs?: readonly Climb[] },
): ShutPlace[] {
  const links = new Map(linkSpots(rules.links).map((spot) => [spot.key, spot]))
  const doors = rules.doors.flatMap((rule): ShutPlace[] => {
    const state = doorState(rule, at)
    const key = doorKey(rule.at)
    const spot = links.get(key) ?? spots.get(key)
    if (state.open || !spot) return []
    const { why } = state
    return [
      {
        id: 'door:' + rule.id,
        look: why === 'fob' || why === 'emergency' ? why : 'shut',
        floor: spot.floor,
        at: spot.at,
        kind: spot.kind,
        title: capital(rule.name),
        state: doorSummary(rule, at),
        lines: said([why === 'closed' ? rule.closed?.reason : undefined, rule.note]),
      },
    ]
  })
  const out = outagesAt(rules, at).flatMap((outage) =>
    (climbs.find((c) => climbKey(c.at) === climbKey(outage.at))?.stops ?? []).map(
      ({ floor, at }): ShutPlace => ({
        id: 'out:' + outage.id,
        look: 'out',
        floor,
        at,
        title: capital(outage.name),
        state: 'Out of service',
        lines: said([outage.reason, areaDates(outage), outage.note]),
      }),
    ),
  )
  return [...doors, ...out]
}
