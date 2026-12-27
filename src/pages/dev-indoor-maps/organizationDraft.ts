/**
 * Edits to the reviewed offices and groups, kept as changes to `organizations.json` until they are
 * saved or downloaded. A newer file is therefore never written over with an older copy. No DOM.
 */
import type { Reviewed, ReviewedGroup, ReviewedRoom } from '../../../scripts/indoor-maps/directory/build.mjs'
import type { GroupKind, OfficeGroup, OfficePacket } from './offices'

type Change<T> = { was?: T; now?: T }
export type Draft = {
  /** The hash of the file the changes were made to. */
  base: string
  /** By id. Without `now` the group is removed; without `was` the file does not have it. */
  groups: Record<string, Change<ReviewedGroup>>
  /** Who comes first, by room. */
  order: Record<string, Change<string[]>>
  /** A newer file came after the changes. These groups and rooms were changed in both. */
  moved?: string[]
}
/** What an edit starts from. `packet` was built from `file` and UNBC's own pages. */
export type Desk = { file: Reviewed; packet: OfficePacket; draft: Draft }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown) =>
  JSON.stringify(value, (_, part) =>
    isRecord(part) ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1))) : part,
  )
/** The same values, whatever order their keys are in. */
const same = (a: unknown, b: unknown) => text(a) === text(b)
/** 09-272B is shown at 09-272. */
const roomOfBay = (room: string) => room.replace(/(\d)[A-Z]$/, '$1')

export const emptyDraft = (base: string): Draft => ({ base, groups: {}, order: {} })
export const changedGroups = (draft: Draft) => Object.keys(draft.groups)
export const changedRooms = (draft: Draft) => Object.keys(draft.order)
export const changeCount = (draft: Draft) => changedGroups(draft).length + changedRooms(draft).length

/** What was stored, or nothing if it is not a draft. */
export function readDraft(stored: string | null): Draft | undefined {
  if (!stored) return undefined
  const value: unknown = JSON.parse(stored)
  const changes = (part: unknown, whole: (now: unknown) => boolean) =>
    isRecord(part) &&
    Object.values(part).every((change) => isRecord(change) && (change.now === undefined || whole(change.now)))
  const good =
    isRecord(value) &&
    typeof value.base === 'string' &&
    changes(value.groups, (now) => isRecord(now) && typeof now.id === 'string' && typeof now.name === 'string') &&
    changes(value.order, Array.isArray)
  if (!good) throw Error('The changes kept in this browser could not be read.')
  return value as Draft
}

/** A field as it is typed keeps its spaces. The file does not. */
function tidy<T extends object>(value: T, required: readonly string[]): T {
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, part]) => {
      const kept = typeof part === 'string' ? part.trim() : part
      return kept === '' && !required.includes(key) ? [] : [[key, kept]]
    }),
  ) as T
}
const tidyGroup = (group: ReviewedGroup): ReviewedGroup => ({
  ...tidy(group, ['name', 'url']),
  ...(group.rooms && { rooms: group.rooms.map((room) => tidy(room, ['room', 'source'])) }),
  ...(group.links && { links: group.links.map((link) => tidy(link, ['title', 'url'])) }),
  ...(group.hours && {
    hours: {
      ...tidy(group.hours, []),
      ...(group.hours.dates && { dates: group.hours.dates.map((entry) => tidy(entry, ['from'])) }),
    },
  }),
})

/** The file with the changes in it. What was not changed keeps its place. */
export function reviewedWith(file: Reviewed, draft: Draft): Reviewed {
  const written = new Set(file.groups.map((group) => group.id))
  const next = {
    ...file,
    groups: file.groups.flatMap((group) => {
      const change = draft.groups[group.id]
      return change ? (change.now ? [tidyGroup(change.now)] : []) : [group]
    }),
  }
  for (const [id, { now }] of Object.entries(draft.groups))
    if (now && !written.has(id)) next.groups.push(tidyGroup(now))
  const order = ordersNow({ file, draft })
  if (Object.keys(order).length) next.order = order
  else delete next.order
  return next
}

/** An organizations.json from this editor, or why it is not one. */
export function readReviewed(text: string): Reviewed {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw Error('This file could not be read as JSON.')
  }
  if (isRecord(value) && 'trails' in value && 'paths' in value)
    throw Error('This is the path editor’s file. Import it in Edit paths.')
  const good =
    isRecord(value) &&
    Array.isArray(value.groups) &&
    value.groups.every((g) => isRecord(g) && typeof g.id === 'string' && typeof g.name === 'string') &&
    isRecord(value.sections) &&
    isRecord(value.names) &&
    (value.order === undefined || (isRecord(value.order) && Object.values(value.order).every(Array.isArray)))
  if (!good) throw Error('This is not an organizations.json from this editor.')
  return value as Reviewed
}
/** What another copy of the file has different, as changes to this one. */
export function importReviewed({ file, draft }: Pick<Desk, 'file' | 'draft'>, other: Reviewed): Draft {
  if (!same(other.sections, file.sections) || !same(other.names, file.names))
    throw Error('This file sorts or names UNBC’s own sections differently, which this editor does not change.')
  const next = emptyDraft(draft.base)
  const compare = <T>(into: Record<string, Change<T>>, was: Record<string, T>, now: Record<string, T>) => {
    for (const key of new Set([...Object.keys(was), ...Object.keys(now)]))
      if (!same(was[key], now[key]))
        into[key] = { ...(key in was && { was: was[key] }), ...(key in now && { now: now[key] }) }
  }
  const byId = (groups: ReviewedGroup[]) => Object.fromEntries(groups.map((g) => [g.id, g]))
  compare(next.groups, byId(file.groups), byId(other.groups))
  compare(next.order, file.order ?? {}, other.order ?? {})
  return next
}

/** Changes made to an older file, put on this one. Fields changed only in the file take its value. */
export function onto(draft: Draft, base: string, file: Reviewed): Draft {
  if (draft.base === base) return draft
  const next = emptyDraft(base)
  const moved = [...(draft.moved ?? [])]
  for (const [id, { was, now }] of Object.entries(draft.groups)) {
    const theirs = file.groups.find((group) => group.id === id)
    if (same(theirs, now)) continue
    if (same(theirs, was) || !theirs || !now) {
      next.groups[id] = { was: theirs, now }
      if (!same(theirs, was)) moved.push(id)
      continue
    }
    const merged: Record<string, unknown> = { ...theirs }
    let clash = false
    for (const key of new Set([...Object.keys(was ?? {}), ...Object.keys(now)]) as Set<keyof ReviewedGroup>) {
      if (same(now[key], was?.[key])) continue
      clash ||= !same(theirs[key], was?.[key]) && !same(theirs[key], now[key])
      if (now[key] === undefined) delete merged[key]
      else merged[key] = now[key]
    }
    if (clash) moved.push(id)
    if (!same(merged, theirs)) next.groups[id] = { was: theirs, now: merged as ReviewedGroup }
  }
  for (const [room, { was, now }] of Object.entries(draft.order)) {
    const theirs = file.order?.[room]
    if (same(theirs, now)) continue
    next.order[room] = { was: theirs, now }
    if (!same(theirs, was)) moved.push(room)
  }
  return changeCount(next) ? { ...next, moved: [...new Set(moved)] } : next
}

const ordersNow = ({ file, draft }: Pick<Desk, 'file' | 'draft'>) => {
  const order = { ...file.order }
  for (const [room, { now }] of Object.entries(draft.order))
    if (now) order[room] = now
    else delete order[room]
  return order
}

const inFile = ({ file }: Desk, id: string) => file.groups.find((group) => group.id === id)
/** Reviewed now, in the file or in the changes. */
export const reviewedNow = (desk: Desk, id: string) =>
  id in desk.draft.groups ? desk.draft.groups[id].now : inFile(desk, id)
/** The start of a reviewed entry for a group that only UNBC's pages give. */
function seed({ packet }: Desk, id: string): ReviewedGroup | undefined {
  const group = packet.groups.find((group) => group.id === id)
  return group && { id, name: group.name, kind: group.kind, url: group.url }
}
/** What UNBC's pages give a group where the file says nothing. */
function published(desk: Desk, id: string): Pick<ReviewedGroup, 'rooms' | 'place'> {
  const group = desk.packet.groups.find((group) => group.id === id)
  const was = inFile(desk, id)
  return {
    ...(group?.rooms && !was?.rooms && !was?.floor && { rooms: group.rooms }),
    ...(group?.place && !was?.place && { place: group.place }),
  }
}
/** A group as the form shows it. */
export function groupNow(desk: Desk, id: string): ReviewedGroup | undefined {
  const entry = reviewedNow(desk, id) ?? seed(desk, id)
  return entry && { ...published(desk, id), ...entry }
}

function withGroup(desk: Desk, id: string, now?: ReviewedGroup): Draft {
  const was = inFile(desk, id)
  const groups = { ...desk.draft.groups }
  if (same(now, was) || (!was && same(now, seed(desk, id)))) delete groups[id]
  else groups[id] = { was, now }
  return { ...desk.draft, groups }
}
function withOrder({ file, draft }: Desk, room: string, now?: string[]): Draft {
  const was = file.order?.[room]
  const order = { ...draft.order }
  if (same(now, was)) delete order[room]
  else order[room] = { was, now }
  return { ...draft, order }
}

/** Sets a group's fields. An empty one is left out of the file. A name and an address are always there. */
export function changeGroup(desk: Desk, id: string, patch: Partial<ReviewedGroup>): Draft {
  const entry = reviewedNow(desk, id) ?? seed(desk, id)
  if (!entry) return desk.draft
  const given = published(desk, id)
  const next: Record<string, unknown> = { ...entry, ...patch }
  // A key taken out and put back returns to its own place.
  const keys = new Set([...Object.keys(inFile(desk, id) ?? {}), ...Object.keys(next)])
  const kept = [...keys].filter((key) => {
    const value = next[key]
    if (key === 'name' || key === 'url') return true
    if (key === 'rooms' && value) return !same(value, given.rooms) && ((value as []).length > 0 || !!given.rooms)
    return value !== undefined && value !== '' && value !== false && !(Array.isArray(value) && !value.length)
  })
  return withGroup(desk, id, Object.fromEntries(kept.map((key) => [key, next[key]])) as ReviewedGroup)
}

/** Sets a group's rooms, and drops what only made sense with the ones that went. */
export function changeRooms(desk: Desk, id: string, rooms: ReviewedRoom[]): Draft {
  const gone = (groupNow(desk, id)?.rooms ?? [])
    .map(({ room }) => room)
    .filter((room) => !rooms.some((other) => other.room === room))
  const next = rooms.map(({ enter, ...room }) => (enter && !gone.includes(enter) ? { ...room, enter } : room))
  const front = reviewedNow(desk, id)?.front
  let draft = changeGroup(desk, id, {
    rooms: next,
    ...(front && gone.includes(front) && { front: undefined }),
    ...(next.length < 2 && { together: undefined, front: undefined }),
  })
  const still = new Set(next.flatMap(({ room }) => [room, roomOfBay(room)]))
  for (const room of new Set(gone.flatMap((room) => [room, roomOfBay(room)])))
    if (!still.has(room)) draft = leaveOrder({ ...desk, draft }, room, id)
  return draft
}
function leaveOrder(desk: Desk, room: string, id: string): Draft {
  const order = ordersNow(desk)[room]
  if (!order?.includes(id)) return desk.draft
  const rest = order.filter((other) => other !== id)
  return withOrder(desk, room, rest.length > 1 ? rest : undefined)
}

export function addRoom(desk: Desk, id: string, room: string): Draft {
  const rooms = groupNow(desk, id)?.rooms ?? []
  return rooms.some((other) => other.room === room)
    ? desk.draft
    : changeRooms(desk, id, [...rooms, { room, source: 'reported' }])
}
export const removeRoom = (desk: Desk, id: string, room: string) =>
  changeRooms(
    desk,
    id,
    (groupNow(desk, id)?.rooms ?? []).filter((other) => other.room !== room),
  )

function swap<T>(list: readonly T[], at: number, by: number): T[] {
  const next = [...list]
  if (at < 0 || !(at + by in next)) return next
  next.splice(at + by, 0, ...next.splice(at, 1))
  return next
}
/** The first room is the main one. */
export function moveRoom(desk: Desk, id: string, room: string, by: number): Draft {
  const rooms = groupNow(desk, id)?.rooms ?? []
  return changeRooms(
    desk,
    id,
    swap(
      rooms,
      rooms.findIndex((other) => other.room === room),
      by,
    ),
  )
}
/** Sets what is said of a room. The words on its page no longer count when the page changes. */
export function changeRoom(desk: Desk, id: string, room: string, patch: Partial<ReviewedRoom>): Draft {
  const rooms = groupNow(desk, id)?.rooms ?? []
  return changeRooms(
    desk,
    id,
    rooms.map((other) => {
      if (other.room !== room) return other
      const next = { ...other, ...patch }
      if (next.source !== other.source || next.room !== other.room) delete next.says
      for (const key of ['what', 'enter'] as const) if (!next[key]) delete next[key]
      return next
    }),
  )
}

/** Moves a group among those at a room. `shown` is all of them in the order the map gives now. */
export function moveInOrder(desk: Desk, room: string, shown: readonly string[], id: string, by: number): Draft {
  const next = swap(shown, shown.indexOf(id), by)
  const at = new Map([...desk.packet.groups.map((g) => g.id), ...changedGroups(desk.draft)].map((id, i) => [id, i]))
  const usual = [...next].sort((a, b) => at.get(a)! - at.get(b)!)
  return withOrder(desk, room, !desk.file.order?.[room] && same(next, usual) ? undefined : next)
}

/** An id made from a name, that no other group has. */
export function newId({ file, packet, draft }: Desk, name: string) {
  const taken = new Set([...file.groups, ...packet.groups].map((group) => group.id).concat(changedGroups(draft)))
  const id =
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f’']/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'organization'
  for (let n = 1; ; n++) {
    const next = n > 1 ? id + '-' + n : id
    if (!taken.has(next)) return next
  }
}
export function addGroup(desk: Desk, group: { id: string; name: string; kind: GroupKind; room?: string }): Draft {
  const { id, name, kind, room } = group
  const draft = withGroup(desk, id, { id, name, kind, url: '' })
  return room ? addRoom({ ...desk, draft }, id, room) : draft
}

/** Takes a group out of the file. Its parts stay, on their own. */
export function removeGroup(desk: Desk, id: string): Draft {
  let draft = withGroup(desk, id)
  const at = () => ({ ...desk, draft })
  for (const part of reviewedWith(desk.file, draft).groups)
    if (part.parent === id) draft = changeGroup(at(), part.id, { parent: undefined })
  for (const room of Object.keys(ordersNow(at()))) draft = leaveOrder(at(), room, id)
  return draft
}
/** Puts a group back as the file has it, with its parts and the orders it had a turn in. */
export function revertGroup(desk: Desk, id: string): Draft {
  const groups = { ...desk.draft.groups }
  delete groups[id]
  const order = Object.fromEntries(
    Object.entries(desk.draft.order).filter(([, { was, now }]) => !was?.includes(id) && !now?.includes(id)),
  )
  let draft: Draft = { ...desk.draft, groups, order }
  for (const [part, { was, now }] of Object.entries(groups))
    if (was?.parent === id && now && !now.parent) draft = changeGroup({ ...desk, draft }, part, { parent: id })
  return draft
}

/** Every group that could hold this one: not itself, nor one that is already part of it. */
export function possibleParents(groups: readonly OfficeGroup[], id: string) {
  const parts = new Set([id])
  for (let size = 0; size !== parts.size; ) {
    size = parts.size
    for (const group of groups) if (group.parent && parts.has(group.parent)) parts.add(group.id)
  }
  return groups.filter((group) => !parts.has(group.id))
}

const steps: Partial<Record<keyof ReviewedGroup, string>> = {
  name: 'change name',
  short: 'change second name',
  kind: 'change type',
  url: 'change website',
  links: 'change links',
  hours: 'change hours',
  icon: 'change map icon',
  show: 'change map marker',
  aka: 'change search words',
  parent: 'change what it is part of',
  logo: 'change logo',
  phone: 'change telephone',
  note: 'change note',
  place: 'change where it is',
  together: 'change rooms shown as one',
  front: 'change front room',
}
/** What changed in a group, in a few words: "hours, website". */
export const changedParts = (was: ReviewedGroup, now: ReviewedGroup): string =>
  (Object.keys({ ...was, ...now }) as (keyof ReviewedGroup)[])
    .filter((key) => !same(was[key], now[key]))
    .map((key) => steps[key]?.replace('change ', '') ?? key)
    .join(', ')

/** What a step did, in words that follow "Undo:". */
export function stepName(desk: Desk, before: Draft, after: Draft): string {
  const [was, now] = [before, after].map((draft) => (id: string) => groupNow({ ...desk, draft }, id))
  const removed = (id: string) =>
    !now(id) ||
    (!!inFile(desk, id) && !!reviewedNow({ ...desk, draft: before }, id) && !reviewedNow({ ...desk, draft: after }, id))
  const ids = [...new Set([...changedGroups(before), ...changedGroups(after)])].filter((id) => !same(was(id), now(id)))
  const [id] = ids
  if (!id) return same(before.order, after.order) ? 'change' : 'change order'
  // Its parts lose what they were part of in the same step.
  const gone = ids.filter(removed)
  if (gone.length === 1 && ids.every((id) => gone.includes(id) || was(id)?.parent === gone[0]))
    return 'remove organization'
  if (ids.length > 1) return 'change ' + ids.length + ' organizations'
  const [old, next] = [was(id), now(id)]
  if (!old || !next) return 'add organization'
  const keys = (Object.keys({ ...old, ...next }) as (keyof ReviewedGroup)[]).filter((key) => !same(old[key], next[key]))
  if (keys.includes('rooms')) {
    const by = (next.rooms?.length ?? 0) - (old.rooms?.length ?? 0)
    return by > 0 ? 'add room' : by < 0 ? 'remove room' : 'change rooms'
  }
  // A logo or an icon taken away takes its marker with it.
  const main = keys.find((key) => key === 'logo' || key === 'icon') ?? (keys.length === 1 ? keys[0] : undefined)
  return (main && steps[main]) ?? 'change organization'
}

export type History = {
  past: readonly Draft[]
  now: Draft
  future: readonly Draft[]
  /** The field being typed in. More typing there is the same step. */
  field?: string
}
export const startHistory = (now: Draft): History => ({ past: [], now, future: [] })
export function change({ past, now, field: last }: History, next: Draft, field?: string): History {
  const typing = field !== undefined && field === last
  return { past: typing ? past : [...past.slice(-99), now], now: next, future: [], field }
}
export function undo(history: History): History {
  const { past, now, future } = history
  return past.length ? { past: past.slice(0, -1), now: past.at(-1)!, future: [now, ...future] } : history
}
export function redo(history: History): History {
  const { past, now, future } = history
  return future.length ? { past: [...past, now], now: future[0], future: future.slice(1) } : history
}
