import type { EaseToOptions, Map as MapGL } from 'maplibre-gl'

/** Where a move ends, worked out for the map as it is when asked. */
type Destination = (flat: boolean) => EaseToOptions | undefined

/**
 * The campus map's camera move in progress. MapLibre fixes a move's end when it starts, so a second move (Plan or 3D
 * pressed on the way) stops it short, and a map that changes size on the way (a phone's sheet closing) leaves the
 * place where the old middle was. `again` sends the camera on to the same place from wherever it has got to.
 */
export function campusFlight(now = () => performance.now()) {
  let current: { to: Destination; flat: boolean; until: number } | undefined
  function start(map: Pick<MapGL, 'easeTo'>, to: Destination, flat: boolean, duration: number) {
    const camera = to(flat)
    if (!camera) return
    // Set before the move: starting it ends the one before, and a move of no length ends at once.
    const flight = { to, flat, until: now() + duration }
    current = flight
    map.easeTo({ ...camera, duration }, { flight })
  }
  return {
    start,
    /** Goes on to the same place, taking the time that was left. False when nothing is on its way. */
    again(map: Pick<MapGL, 'easeTo'>, { flat = current?.flat, atLeast = 0 } = {}) {
      if (!current) return false
      start(map, current.to, !!flat, Math.max(atLeast, current.until - now()))
      return true
    },
    /** For the map's `moveend`: a drag, a zoom button or arriving ends the move. */
    ended(event: object) {
      if (current && 'flight' in event && event.flight === current) current = undefined
    },
  }
}

export type CampusFlight = ReturnType<typeof campusFlight>
