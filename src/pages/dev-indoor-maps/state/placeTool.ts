import { Atom } from 'effect/reactivity'
import type { CampusMark, MarkFault, MarkFloor, MarkKind } from '../campusMarks'

/** What is chosen in the panel or on the map, and what the next tap on the map does. */
export interface PlaceTool {
  id?: string
  /** The panel shows the kinds to add. */
  adding?: true
  /** A tap adds one of this kind, or takes the chosen place there. */
  tap?: { add: MarkKind } | 'move'
  /** Whether a tap means the ground outdoors rather than the floor on show. */
  outdoors?: boolean
  /** A tap missed every floor on show. */
  missed?: boolean
  /** Which way is up on the map, in degrees from north. The arrow keys follow it. */
  bearing?: number
  /** What was wrong in the last file opened, and the places in it that are in order. */
  faults?: { name: string; list: readonly MarkFault[]; rest: readonly CampusMark[] }
  /** The floors listed. */
  floor?: MarkFloor
}
/** Small and on its own: the page needs it before the editor is loaded. */
export const placeToolAtom = Atom.make<PlaceTool>({}).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:place-tool'))
