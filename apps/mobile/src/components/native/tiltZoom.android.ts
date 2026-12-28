import type { tiltZoom as iosTiltZoom } from './tiltZoom'

/** Android takes the zoom and the tilt of a move together. */
export const tiltZoom: typeof iosTiltZoom = (zoom) => zoom
