/** The seats of a theatre as parts of their own, which the walk can leave out. No DOM. */
import type { Theatre } from '../hallFrames'

/** When each part is there: the writing tablets are either folded away or out. */
const shows = {
  seats: ['seats', 'tablets'],
  'tablets-folded': ['seats'],
  'tablets-out': ['tablets'],
} as const satisfies Record<string, readonly Theatre[]>
type SeatPart = keyof typeof shows
export const seatParts = Object.keys(shows) as SeatPart[]
/** The part of a hall that shows with these. */
export const seatPart = (when: readonly Theatre[]) =>
  seatParts.find((part) => shows[part].length === when.length && shows[part].every((one) => when.includes(one))) ??
  'seats'
/** Whether a part of a floor is there. What is no seat always is. */
export const seatShows = (part: string, theatre: Theatre) =>
  !(part in shows) || (shows[part as SeatPart] as readonly Theatre[]).includes(theatre)
