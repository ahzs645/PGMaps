/** Where the drawings of the three buildings with floors stand in the campus's metres. No DOM and no map. */
import { fitCampus, original } from '../alignment'
import { venueFrame, type Frame, type Venue } from '../mapFloors'
import { mainFrame } from './outdoors'

const others = new Map<Venue, Frame>()
export function frameOf(venue: Venue): Frame {
  if (venue === 'main') return mainFrame
  const frame = others.get(venue) ?? venueFrame(venue, fitCampus(original))
  others.set(venue, frame)
  return frame
}
/** The campus's metres of `part.ts` for a place in a building's own drawing: east and south. */
export function campusSpot(venue: Venue, [x, z]: readonly number[]): [east: number, south: number] {
  const frame = frameOf(venue)
  const at = frame.put(x, z, 0)
  const along = (k: 0 | 1) => (at[k] + frame.origin[k] - mainFrame.origin[k]) / mainFrame.metre
  return [along(0), along(1)]
}
