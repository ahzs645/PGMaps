/**
 * The changes made to door times, blocked areas, lifts out of service and hallway links in this browser: what each
 * step did, what differs from the project's files and how to put it back. No DOM.
 */
import { accessLists, accessProblems, type AccessList, type AccessProblem, type AccessRules } from './accessFiles'
import { areaDates, doorState, type ClosedArea, type DoorPlace, type DoorRule } from './campusRules'
import { doorKey, type DoorSpot } from './doorPlaces'
import { dayText, isOpen, nextChange, parseHours, timeText } from './openHours'

export type AccessItem<L extends AccessList = AccessList> = AccessRules[L][number]
export type AccessHistory = {
  past: readonly AccessRules[]
  now: AccessRules
  future: readonly AccessRules[]
  /** The field being typed in. More typing there is the same step. */
  field?: string
}
export const startAccess = (now: AccessRules): AccessHistory => ({ past: [], now, future: [] })
export function changeAccess({ past, now, field: last }: AccessHistory, next: AccessRules, field?: string) {
  const typing = field !== undefined && field === last
  return { past: typing ? past : [...past.slice(-99), now], now: next, future: [], field } satisfies AccessHistory
}
export function undoAccess(history: AccessHistory): AccessHistory {
  const { past, now, future } = history
  return past.length ? { past: past.slice(0, -1), now: past[past.length - 1], future: [now, ...future] } : history
}
export function redoAccess(history: AccessHistory): AccessHistory {
  const { past, now, future } = history
  return future.length ? { past: [...past, now], now: future[0], future: future.slice(1) } : history
}

/** An id that nothing in the list has, from words: "the door by 03-3030" is `door-by-03-3030`. */
export function freshId(items: readonly { id: string }[], words: string) {
  const base =
    words
      .toLowerCase()
      .replace(/^the /, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50) || 'item'
  let id = base
  for (let n = 2; items.some((item) => item.id === id); n++) id = base + '-' + n
  return id
}

/** Without the fields that were emptied. Those it cannot do without stay, for the panel to ask for. */
export function tidy<T extends object>(item: T): T {
  const rows = Object.entries(item).flatMap(([key, value]): [string, unknown][] => {
    if (value === undefined || (value === '' && key !== 'name' && !(key === 'from' && 'spans' in item))) return []
    if (key === 'hours' || key === 'closed') return [[key, tidy(value as object)]]
    if (key === 'dates') return [[key, (value as object[]).map(tidy)]]
    return [[key, value]]
  })
  return Object.fromEntries(rows) as T
}

/** An item in place of the one with its id, or at the end. */
export function putItem<L extends AccessList>(rules: AccessRules, list: L, item: AccessItem<L>): AccessRules {
  const items = rules[list] as AccessItem<L>[]
  const at = items.findIndex(({ id }) => id === item.id)
  const next = tidy(item)
  return { ...rules, [list]: at < 0 ? [...items, next] : items.map((old, i) => (i === at ? next : old)) }
}
/** Without an item. The times of a door that was a link of ours go with the link. */
export function dropItem(rules: AccessRules, list: AccessList, id: string): AccessRules {
  const next = { ...rules, [list]: (rules[list] as AccessItem[]).filter((item) => item.id !== id) }
  if (list === 'links') next.doors = next.doors.filter(({ at }) => !('link' in at && at.link === id))
  return next
}

/** What a door's rule says apart from which door it is. Nothing at all is a door that is open to everyone. */
export type DoorTimes = Omit<DoorRule, 'id' | 'name' | 'at'>
export const timesOf = (rule: DoorRule | undefined): DoorTimes => {
  if (!rule) return {}
  const { access, hours, closed, note, source, checked } = rule
  return tidy({ access, hours, closed, note, source, checked })
}
export const ruleAt = (rules: Pick<AccessRules, 'doors'>, place: DoorPlace) =>
  rules.doors.find(({ at }) => doorKey(at) === doorKey(place))
/** The same times for one door or several. */
export function setTimes(rules: AccessRules, spots: readonly Pick<DoorSpot, 'place' | 'name'>[], times: DoorTimes) {
  let next = rules
  const open = !times.hours && !times.access && !times.closed
  for (const { place, name } of spots) {
    const old = ruleAt(next, place)
    if (open) {
      if (old) next = dropItem(next, 'doors', old.id)
      continue
    }
    next = putItem(next, 'doors', {
      id: old?.id ?? freshId(next.doors, name),
      name: old?.name ?? name,
      at: place,
      ...times,
    })
  }
  return next
}

/** "Open now · locks at 22:00", for a door with or without a rule. */
export function doorSummary(rule: Pick<DoorRule, 'hours' | 'access' | 'closed'> | undefined, at: Date): string {
  if (!rule || (!rule.hours && !rule.access && !rule.closed)) return 'Open to everyone'
  // Half typed hours are not hours yet.
  try {
    const { closed, hours, access } = rule
    if (hours) parseHours(hours)
    const state = doorState(rule, at)
    const until = state.until && timeText(state.until, at)
    if (state.open) {
      if (!until) return 'Open now'
      const shuts = closed?.from && !doorState({ closed }, state.until!).open
      return `Open now · ${shuts ? 'closes' : access === 'fob' ? 'needs a fob from' : 'locks at'} ${until}`
    }
    if (state.why === 'closed') {
      const day = closed!.to && !closed!.to.includes('T') ? 'the end of ' + dayText(closed!.to) : until
      return 'Closed for now' + (day ? ' · until ' + day : '')
    }
    if (state.why === 'emergency') return 'Emergency exit only'
    const words = state.why === 'fob' ? 'Fob only' : 'Locked'
    if (!hours) return state.why === 'fob' ? 'Fob only' : 'Always locked'
    return words + (until ? ' · opens ' + until : '')
  } catch {
    return 'Times not finished'
  }
}

/** "Closed · Until 5 January". */
export function areaSummary(area: ClosedArea, at: Date) {
  let on = true
  try {
    on = !area.hours || isOpen(area.hours, at)
    if (area.hours && !on) nextChange(area.hours, at)
  } catch {
    on = true
  }
  const words = [area.fence && 'Fenced', { closed: 'Closed', avoid: 'Best avoided', open: undefined }[area.mode]]
  return [...words, areaDates(area), area.hours ? (on ? 'at these hours' : 'not at this hour') : undefined]
    .filter(Boolean)
    .join(' · ')
}

/** What each list is called on the screen. */
export const accessNames: Record<AccessList, string> = {
  doors: 'Door times',
  areas: 'Areas',
  outages: 'Lifts and stairs',
  links: 'Hallway links',
}
export interface AccessChange {
  list: AccessList
  id: string
  name: string
  what: 'Added' | 'Changed' | 'Removed'
}
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
/** Fields may come in another order from a file. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, v]) => [key, sorted(v)]),
  )
}
export function accessChanges(was: AccessRules, now: AccessRules): AccessChange[] {
  return accessLists.flatMap((list) => {
    const before = new Map((was[list] as AccessItem[]).map((item) => [item.id, item]))
    const after = new Map((now[list] as AccessItem[]).map((item) => [item.id, item]))
    return [
      ...[...after].flatMap(([id, item]): AccessChange[] => {
        const old = before.get(id)
        if (old && same(old, item)) return []
        return [{ list, id, name: item.name, what: old ? 'Changed' : 'Added' }]
      }),
      ...[...before].flatMap(([id, { name }]): AccessChange[] =>
        after.has(id) ? [] : [{ list, id, name, what: 'Removed' }],
      ),
    ]
  })
}
/** One item as the project has it. */
export function putBackAccess(was: AccessRules, now: AccessRules, list: AccessList, id: string): AccessRules {
  const old = (was[list] as AccessItem[]).find((item) => item.id === id)
  if (!old) return dropItem(now, list, id)
  const next = putItem(now, list, old)
  // The times that went with a link come back with it.
  if (list !== 'links') return next
  const doors = was.doors.filter(
    ({ at, id }) => 'link' in at && at.link === old.id && !next.doors.some((d) => d.id === id),
  )
  return { ...next, doors: [...next.doors, ...doors] }
}

const nouns: Record<AccessList, [one: string, many: string]> = {
  doors: ['door times', 'door times'],
  areas: ['area', 'areas'],
  outages: ['out of service', 'out of service'],
  links: ['link', 'links'],
}
const verbs = { Added: 'add', Changed: 'change', Removed: 'remove' } as const
/** What a step did, as it follows "Undo:". */
export function accessStep(before: AccessRules, after: AccessRules): string {
  const changes = accessChanges(before, after)
  const [first] = changes
  if (!first) return 'change'
  const { list, what, id, name } = first
  if (changes.length > 1) {
    const one = changes.every((c) => c.list === list)
    if (!one && !(list === 'links' || changes.some((c) => c.list === 'links'))) return 'change access'
    if (one)
      return `${changes.every((c) => c.what === what) ? verbs[what] : 'change'} ${changes.length} ${nouns[list][1]}`
  }
  const link = changes.find((c) => c.list === 'links')
  if (link) return `${verbs[link.what]} link`
  if (list === 'outages') return (what === 'Removed' ? 'back in service: ' : 'out of service: ') + name
  if (list === 'doors') return `${verbs[what]} times of ${name}`
  if (what === 'Changed') {
    const [old, item] = [before, after].map((rules) => rules.areas.find((a) => a.id === id)!)
    const only = (['ring', 'name', 'mode', 'reason', 'hours', 'note', 'fence'] as const).filter(
      (key) => !same(old[key], item[key]),
    )
    const words = { ring: 'move area', name: 'rename area', mode: 'change area', reason: 'change reason' } as const
    // Its gates go with it.
    if (only.includes('ring') && only.every((key) => key === 'ring' || key === 'fence')) return words.ring
    if (only.length === 1 && only[0] in words) return words[only[0] as keyof typeof words]
    if (only.length === 1) return 'change ' + only[0]
    if (!only.length) return 'change dates'
  }
  return `${verbs[what]} area`
}

/** Brings changes made to an older version of the project's files onto the newer one. */
export function ontoAccess(was: AccessRules, now: AccessRules, newer: AccessRules) {
  const theirs = new Set(accessChanges(was, newer).map(({ list, id }) => list + ' ' + id))
  let rules = newer
  const both: AccessChange[] = []
  for (const change of accessChanges(was, now)) {
    const { list, id } = change
    const item = (now[list] as AccessItem[]).find((i) => i.id === id)
    rules = item ? putItem(rules, list, item) : dropItem(rules, list, id)
    if (theirs.has(list + ' ' + id)) both.push(change)
  }
  return { rules, both }
}

/** An import's lists in place of the ones here. Those it does not have stay. */
export const takeAccess = (now: AccessRules, read: Partial<AccessRules>): AccessRules => ({ ...now, ...read })

/** The rules with every item that has a problem left out, for the map and a trial walk while one is being typed. */
export function goodAccess(
  rules: AccessRules,
  problems: readonly AccessProblem[] = accessProblems(rules),
): AccessRules {
  if (!problems.length) return rules
  const bad = new Set(problems.map(({ list, item }) => list + ' ' + item))
  return Object.fromEntries(
    accessLists.map((list) => [list, (rules[list] as AccessItem[]).filter((_, i) => !bad.has(list + ' ' + i))]),
  ) as unknown as AccessRules
}
