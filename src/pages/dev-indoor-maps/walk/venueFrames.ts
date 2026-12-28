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
/** The other way round: a place of the campus's metres on a building's own drawing. */
export function drawnSpot(venue: Venue, [east, south]: readonly number[]): [x: number, z: number] {
  const [a, b] = campusSpot(venue, [0, 0])
  const [[c, d], [e, f]] = [campusSpot(venue, [100, 0]), campusSpot(venue, [0, 100])]
  const [right, down] = [
    [(c - a) / 100, (d - b) / 100],
    [(e - a) / 100, (f - b) / 100],
  ]
  const size = right[0] * down[1] - right[1] * down[0]
  const [x, z] = [east - a, south - b]
  return [(x * down[1] - z * down[0]) / size, (z * right[0] - x * right[1]) / size]
}
