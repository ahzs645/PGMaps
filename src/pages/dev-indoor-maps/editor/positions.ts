import { formatLatLngPlain } from '@/lib/geo/coordinateFormat'
import type { Frame } from '../mapFloors'
import type { XY } from '../walking'
import type { Spot } from './registry'

// Places as text to copy, and between the map and a floor's own metres. No DOM.

/** Where a longitude and latitude is in a drawing's own metres, whatever way the drawing is turned. */
export function metresOn(frame: Pick<Frame, 'at'>, [lng, lat]: XY): XY {
  let [x, z] = [0, 0]
  // The drawing is flat and the map nearly so over a building, and each turn takes away what was left of the bend.
  for (let turn = 0; turn < 4; turn++) {
    const [ox, oy] = frame.at(x, z)
    const [ax, ay] = frame.at(x + 1, z)
    const [bx, by] = frame.at(x, z + 1)
    const [a, b, c, d] = [ax - ox, bx - ox, ay - oy, by - oy]
    const [dx, dy] = [lng - ox, lat - oy]
    const area = a * d - b * c
    x += (d * dx - b * dy) / area
    z += (a * dy - c * dx) / area
  }
  return [x, z]
}

/** Latitude first, as most maps take it. Six places are about ten centimetres. */
export const positionText = ([lng, lat]: XY) => formatLatLngPlain(lng, lat, 6)
/** The drawing's own metres: right, then down the plan. */
export const metresText = ({ metres: [x, z] }: NonNullable<Spot['floor']>) => x.toFixed(2) + ', ' + z.toFixed(2)
