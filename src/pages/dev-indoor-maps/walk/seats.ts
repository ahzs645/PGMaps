/** The seats of a theatre as parts of their own, which the walk can leave out, and the table that each has. No DOM. */
import type { Theatre } from '../hallFrames'
import type { Solid } from './solid'

/** When each part is there: the tables are either put away or open. */
const shows = {
  seats: ['seats', 'tablets'],
  'tablets-folded': ['seats'],
  'tablets-out': ['tablets'],
} as const satisfies Record<string, readonly Theatre[]>
/** In place of a seat's number, for what stands with the seats and is none, such as the lectern. */
export const NO_SEAT = 0xffff
type SeatPart = keyof typeof shows
export const seatParts = Object.keys(shows) as SeatPart[]
/** The part of a hall that shows with these. */
export const seatPart = (when: readonly Theatre[]) =>
  seatParts.find((part) => shows[part].length === when.length && shows[part].every((one) => when.includes(one))) ??
  'seats'
/** Whether a part of a floor is there. What is no seat always is. */
export const seatShows = (part: string, theatre: Theatre) =>
  !(part in shows) || (shows[part as SeatPart] as readonly Theatre[]).includes(theatre)

/** Whether a floor has a theatre with seats. */
export const hasSeats = (parts: readonly { id: string }[]) => parts.some(({ id }) => id === 'seats')

/** Whether a seat's table is open. `turned` are the seats whose table is not as all of them are. */
export const tableOpen = (theatre: Theatre, turned: ReadonlySet<number>, seat: number) =>
  (theatre === 'tablets') !== turned.has(seat)
/** What shows of a part with tables, or all of a part without: its corners, and the seat of each of its triangles. */
export function tablesShown(
  { id, indices, ones }: Pick<Solid, 'id' | 'indices' | 'ones'>,
  theatre: Theatre,
  turned: ReadonlySet<number>,
) {
  if (!ones || id === 'seats') return { indices, ones }
  const own = Array.from(ones.keys()).filter((i) => tableOpen(theatre, turned, ones[i]) === (id === 'tablets-out'))
  return {
    indices: Uint32Array.from(own.flatMap((i) => [indices[3 * i], indices[3 * i + 1], indices[3 * i + 2]])),
    ones: Uint16Array.from(own, (i) => ones[i]),
  }
}
