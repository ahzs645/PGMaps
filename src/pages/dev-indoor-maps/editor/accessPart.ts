import { ArrowUpDown, Construction, DoorClosed, Route } from 'lucide-react'
import { accessNames, areaSummary, doorSummary, dropItem, setTimes } from '../accessDraft'
import { accessLists, type AccessList, type AccessProblem, type AccessRules } from '../accessFiles'
import { surfaceName, type Surface } from '../accessMap'
import type { XZ } from '../areaShape'
import { areaDates } from '../campusRules'
import { areaMiddle } from '../closedAreaView'
import { climbKey } from '../climbs'
import { capital, doorKey } from '../doorPlaces'
import { onMap } from '../markPlace'
import { CAMPUS_ZONE, dayText } from '../openHours'
import type { AccessPlaces, AccessTool } from '../state/access'
import { textMatches, type Check, type Problem, type SearchItem, type Selection } from './registry'
import type { EditorStep } from './steps'

// Door times, blocked areas, lifts out of service and hallway links, for the search, Check the map and the keys.
// No DOM.

export type AccessContext = {
  rules: AccessRules
  problems: readonly AccessProblem[]
  /** Where the doors, lifts and stairs are. It is read once Access is open. */
  places?: Pick<AccessPlaces, 'spots' | 'climbs'>
  tool: Pick<AccessTool, 'part' | 'chosen' | 'picks' | 'draw'>
  act: (act: { edit: (rules: AccessRules) => AccessRules }) => void
  choose: (next: Partial<Omit<AccessTool, 'show'>> & { show?: true }) => void
  goTo: (step: EditorStep, options?: { reveal: boolean }) => void
  now: () => Date
}

const icons = { doors: DoorClosed, areas: Construction, outages: ArrowUpDown, links: Route } as const
const LIMIT = 8
/** What the tool calls an item of a list: a door and a lift go by where they are. */
function chosenOf(rules: AccessRules, list: AccessList, id: string) {
  const door = list === 'doors' && rules.doors.find((d) => d.id === id)
  const outage = list === 'outages' && rules.outages.find((o) => o.id === id)
  return door ? doorKey(door.at) : outage ? climbKey(outage.at) : id
}

export function searchAccess({ rules, places, goTo, choose, now }: AccessContext, query: string): SearchItem[] {
  const at = now()
  const open = (part: AccessList, chosen: string) => () => {
    goTo('access')
    choose({ part, draw: undefined, chosen, show: true })
  }
  const details: Record<AccessList, (id: string) => string | undefined> = {
    doors: (id) => doorSummary(rules.doors.find((d) => d.id === id)!, at),
    areas: (id) => {
      const area = rules.areas.find((a) => a.id === id)!
      return surfaceName(area.floor) + ' · ' + areaSummary(area, at)
    },
    outages: (id) => ['Out of service', areaDates(rules.outages.find((o) => o.id === id)!)].filter(Boolean).join(' · '),
    links: (id) => surfaceName(rules.links.find((l) => l.id === id)!.floor),
  }
  const words: Record<AccessList, string> = {
    doors: 'door times hours lock',
    areas: 'blocked closed area',
    outages: 'out of service lift elevator stairs',
    links: 'link hallway',
  }
  const set = accessLists.flatMap((list) => {
    const items: readonly { id: string; name: string }[] = rules[list]
    return items
      .filter((item) => textMatches([item.name, item.id, words[list]].join(' '), query))
      .slice(0, LIMIT)
      .map(
        (item): SearchItem => ({
          id: item.id,
          kind: accessNames[list],
          name: capital(item.name || 'Without a name'),
          detail: details[list](item.id),
          icon: icons[list],
          open: open(list, chosenOf(rules, list, item.id)),
        }),
      )
  })
  const known = new Set(rules.doors.map((door) => doorKey(door.at)))
  // The entrances are found by their paths too, and every room has a door of its own number.
  const doors = [...(places?.spots.values() ?? [])]
    .filter((spot) => spot.kind === 'inside' && !known.has(spot.key) && textMatches(spot.label, query))
    .slice(0, LIMIT)
    .map(
      (spot): SearchItem => ({
        id: spot.key,
        kind: 'Doors inside',
        name: spot.label,
        detail: surfaceName(spot.floor) + ' · Open to everyone',
        icon: DoorClosed,
        open: open('doors', spot.key),
      }),
    )
  return [...set, ...doors]
}

export function accessChecks({ rules, problems, goTo, choose, now }: AccessContext): Check[] {
  const at = (list: AccessList, id?: string): Pick<Problem, 'show' | 'open'> => {
    if (!id) return {}
    const go = (reveal: boolean) => () => {
      goTo('access', { reveal })
      choose({ part: list, draw: undefined, chosen: chosenOf(rules, list, id), show: true })
    }
    return { show: go(false), open: go(true) }
  }
  return [
    {
      id: 'access-wrong',
      title: 'Access changes to fix first',
      explain: 'The door times, blocked areas, lifts and links cannot be saved until these are put right.',
      run: () =>
        problems.map(({ list, id, message }, i): Problem => {
          const items: readonly { id: string; name: string }[] = rules[list]
          const name = items.find((item) => item.id === id)?.name
          return { id: String(i), name: name ? capital(name) : accessNames[list], message, ...at(list, id) }
        }),
    },
    {
      id: 'access-over',
      title: 'Closings that are over',
      explain: 'Their last day has passed, so they no longer change anything. Remove them, or give them new dates.',
      run: () => {
        const today = now().toLocaleDateString('en-CA', { timeZone: CAMPUS_ZONE })
        const over = (to?: string) => !!to && to.slice(0, 10) < today
        const problem = (list: AccessList, id: string, name: string, to: string): Problem => ({
          id: list + '/' + id,
          name: capital(name || accessNames[list]),
          message: 'Ended ' + dayText(to),
          ...at(list, id),
        })
        return [
          ...rules.doors.flatMap(({ id, name, closed }) =>
            over(closed?.to) ? [problem('doors', id, name, closed!.to!)] : [],
          ),
          ...rules.areas.flatMap(({ id, name, to }) => (over(to) ? [problem('areas', id, name, to!)] : [])),
          ...rules.outages.flatMap(({ id, name, to }) => (over(to) ? [problem('outages', id, name, to!)] : [])),
        ]
      },
    },
  ]
}

const spotOf = (floor: Surface, [x, z]: readonly [number, number]) => {
  const at: XZ = [x, z]
  return floor === 'outdoors' ? { at } : { at: onMap({ floor, at }), floor: { storey: floor, metres: at } }
}

export function accessSelection({ rules, places, tool, act, choose }: AccessContext): Selection | undefined {
  const { part, chosen, picks, draw } = tool
  const clear = () => choose({ chosen: undefined, draw: undefined, picks: undefined })
  // A line half drawn has its own keys.
  if (draw) return undefined
  if (picks) return { name: picks.length === 1 ? '1 door' : picks.length + ' doors', clear }
  if (!chosen) return undefined
  const show = () => choose({ show: true })
  const drop = (list: AccessList, id: string) => () => {
    act({ edit: (now) => dropItem(now, list, id) })
    clear()
  }
  if (part === 'areas' || part === 'links') {
    const area = part === 'areas' ? rules.areas.find((a) => a.id === chosen) : undefined
    const link = part === 'links' ? rules.links.find((l) => l.id === chosen) : undefined
    const item = area ?? link
    if (!item) return undefined
    const at: readonly [number, number] = area
      ? areaMiddle(area.ring)
      : [(link!.from[0] + link!.to[0]) / 2, (link!.from[1] + link!.to[1]) / 2]
    return {
      name: capital(item.name || (area ? 'Area' : 'Link')),
      spot: () => spotOf(item.floor, at),
      show,
      remove: drop(part, item.id),
      clear,
    }
  }
  if (part === 'doors') {
    const spot = places?.spots.get(chosen)
    const rule = rules.doors.find((door) => doorKey(door.at) === chosen)
    if (!spot && !rule) return undefined
    return {
      name: spot?.label ?? capital(rule!.name),
      spot: () => spot && spotOf(spot.floor, spot.at),
      show,
      // Without its times a door is open to everyone. The door itself stays.
      remove: rule && (() => act({ edit: (now) => setTimes(now, [{ place: rule.at, name: rule.name }], {}) })),
      clear,
    }
  }
  const climb = places?.climbs.find((c) => climbKey(c.at) === chosen)
  const outage = rules.outages.find((o) => climbKey(o.at) === chosen)
  if (!climb && !outage) return undefined
  const [stop] = climb?.stops ?? []
  return {
    name: climb?.label ?? capital(outage!.name),
    spot: () => stop && spotOf(stop.floor, stop.at),
    show,
    remove: outage && drop('outages', outage.id),
    clear,
  }
}
