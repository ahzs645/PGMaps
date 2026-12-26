/** What stands outdoors and can change while the page is open: signs, fences and flagpoles, from what the editor holds. */
import type { Frame } from './mapFloors'
import { pieceVertices, type Start, type XY } from './solids'

/** The street photos that show the signs and the fence are from then. Nobody wrote down when each was put up. */
export const STANDING_SINCE = 2024

export interface StandingThing {
  /** Where the ground under it is read. */
  places: readonly XY[]
  /** `grounds` has the height at each place. `buried` is how far it goes on below the ground, 0 for a floor's drawing. */
  draw(start: Start, grounds: readonly number[], buried: number): void
}

/** Those whose ground is known. `grounds` has a height, or nothing yet, for every place of every one in turn. */
export const thingVertices = (
  frame: Pick<Frame, 'locate' | 'metre'>,
  dark: boolean,
  things: readonly StandingThing[],
  grounds: readonly (number | undefined)[],
  buried: number,
) =>
  pieceVertices(frame, dark, (start) => {
    let next = 0
    for (const { places, draw } of things) {
      const own = grounds.slice(next, (next += places.length))
      if (own.every((h) => h !== undefined)) draw(start, own as number[], buried)
    }
  })
