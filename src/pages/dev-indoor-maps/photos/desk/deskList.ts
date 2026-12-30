/** The lists of photos that the photo workplace goes through, and the way through one. No DOM. */
import { photosToFix } from '../fixes'
import { stateOf, type LibraryPhoto } from '../library'

export const deskLists = {
  unplaced: 'No place yet',
  area: 'Only an area known',
  look: 'Changed, please look',
  open: 'Needs correction',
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
  return !state || state === 'none' ? 'unplaced' : state === 'area' ? 'area' : 'all'
}

/** The photos of a list. `placed` are those that were placed since the page was opened. */
export function photosOn(list: DeskList, photos: readonly LibraryPhoto[], placed: readonly LibraryPhoto[]) {
  if (list === 'all') return photos
  if (list === 'placed') return placed
  if (list === 'look' || list === 'open') return photosToFix(photos, list)
  return photos.filter((photo) => stateOf(photo) === (list === 'area' ? 'area' : 'none'))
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
