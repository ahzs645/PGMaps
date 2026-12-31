const flat = (degrees: number) => Math.cos((degrees * Math.PI) / 180)

/**
 * The zoom to ask the map for so that it lands on `zoom` when the same move tilts it. The iOS binding works out the
 * camera's height from the tilt the map had before the move, so a map laid flat from 42 degrees came down 0.43 of a
 * zoom level too close.
 */
export const tiltZoom = (zoom: number, from: number, to: number) => zoom - Math.log2(flat(to) / flat(from))
