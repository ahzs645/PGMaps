/** The lists of photos that the photo workplace goes through, and the way through one. No DOM. */
import type { Storey } from '../../mapFloors'
import { workedOn } from '../agentWork'
import { photosToFix } from '../fixes'
import { stateOf, type LibraryPhoto } from '../library'

export const deskLists = {
  unplaced: 'No place yet',
  area: 'Only an area known',
  cannot: 'Cannot be placed',
  look: 'Changed, please look',
  open: 'Needs correction',
  agent: 'What the agent did',
  have: 'With a place',
  placed: 'Placed now',
  all: 'All photos',
} as const
export type DeskList = keyof typeof deskLists
export const deskListNames = Object.keys(deskLists) as DeskList[]

/** The list an address asks for. One that is not known is the first. */
export const readDeskList = (text: string | null): DeskList => deskListNames.find((name) => name === text) ?? 'unplaced'

/** The list a photo is on by its place, to open the workplace at it. */
export function listOf(photo?: LibraryPhoto): DeskList {
  const state = photo && stateOf(photo)
  if (!state || state === 'none') return 'unplaced'
  return state === 'area' || state === 'cannot' ? state : 'have'
}

/** What the map of a list is for at first: to place its photos, or to look at all that have a place. */
export type MapUse = 'view' | 'place'
export const mapUseOf = (list: DeskList): MapUse =>
  list === 'unplaced' || list === 'area' || list === 'cannot' ? 'place' : 'view'

/**
 * The photos on a map that shows one floor: those of that floor, and those indoors whose floor is not known. From
 * outdoors all are there, as dots over the buildings too.
 */
export const onFloorMap = (photos: readonly LibraryPhoto[], floor: Storey | null) =>
  floor ? photos.filter(({ level }) => level === floor || level === 'indoors') : photos

/** Of photos that stand on one dot, the one a click opens: the first, and at each click more the next. */
export const nextAt = (ids: readonly string[], open?: string): string | undefined =>
  ids[(open === undefined ? 0 : ids.indexOf(open) + 1) % ids.length]

/** The photos of a list. `placed` are those that were placed since the page was opened. */
export function photosOn(list: DeskList, photos: readonly LibraryPhoto[], placed: readonly LibraryPhoto[]) {
  if (list === 'all') return photos
  if (list === 'placed') return placed
  if (list === 'look' || list === 'open') return photosToFix(photos, list)
  if (list === 'agent') return workedOn(photos)
  if (list === 'have') return photos.filter(({ camera }) => !!camera)
  return photos.filter((photo) => stateOf(photo) === (list === 'unplaced' ? 'none' : list))
}

/**
 * The same with those that were on it since it was opened (`seen`), each at its place: a photo that was just answered
 * stays to be looked at again, until the list is left. Only a list in the library's order is in that order again; the
 * corrections have the order they were first shown in.
 */
export function staying(
  list: DeskList,
  photos: readonly LibraryPhoto[],
  now: readonly LibraryPhoto[],
  seen: ReadonlySet<string>,
) {
  const still = new Set(now.map(({ id }) => id))
  if (list === 'all' || list === 'placed' || photos.every(({ id }) => still.has(id) || !seen.has(id))) return now
  if (list === 'unplaced' || list === 'area' || list === 'cannot' || list === 'have')
    return photos.filter(({ id }) => still.has(id) || seen.has(id))
  const byId = new Map(photos.map((photo) => [photo.id, photo]))
  return [...new Set([...seen, ...still])].flatMap((id) => byId.get(id) ?? [])
}

/** The photo to ask about after this one was answered: the next that still waits, from the first again after the last. */
export function nextWaiting(steps: readonly LibraryPhoto[], id: string, waits: (id: string) => boolean) {
  const at = steps.findIndex((photo) => photo.id === id)
  return [...steps.slice(at + 1), ...steps.slice(0, Math.max(at, 0))].find((photo) => waits(photo.id))?.id
}

/**
 * The photos before and after the open one. One that has left its list, because it was answered, is stood in for by the
 * place it had there (`was`): the one that came up into it is next.
 */
export function around(steps: readonly LibraryPhoto[], id: string | undefined, was: number) {
  const at = steps.findIndex((photo) => photo.id === id)
  if (at >= 0) return { at, before: steps[at - 1], after: steps[at + 1] }
  const gap = Math.min(was, steps.length)
  return { at, before: steps[gap - 1], after: steps[gap] ?? steps[0] }
}
