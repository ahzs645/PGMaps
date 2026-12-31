/** The camera of a followed step, the same on the web page's map and in PGMaps Field. */
import { lngLat, mercator } from './mercator'

/** How long a floor is shown before the one a lift or stair reaches takes its place. */
export const ARRIVE_AFTER = 900

/** A 272 px card with an 8 px gutter either side. Keep at least 180 px of the floor visible. */
export const guideColumn = (width: number, height: number) => (height <= 500 && width >= 468 ? 288 : 0)

/**
 * A tilted camera looks through the raised floor before reaching the ground. Back up by the distance
 * between the two intersections so the floor has the scale used to fit the route beside the cards.
 */
export function floorStepZoom(zoom: number, risePixels: number, height: number, pitch: number, verticalFov: number) {
  if (risePixels <= 0 || height <= 0) return zoom
  const distance = height / (2 * Math.tan((verticalFov * Math.PI) / 360))
  const advance = risePixels / Math.cos((pitch * Math.PI) / 180)
  return zoom - Math.log2(1 + advance / distance)
}

/** The compass bearing of a line, 0 to 360 (the phone's map ignores a negative one), or nothing for one that goes nowhere. */
export function headingOf(points: readonly (readonly number[])[]) {
  const from = points[0]
  const to = points.at(-1)
  if (!from || !to) return undefined
  const east = (to[0] - from[0]) * Math.cos((from[1] * Math.PI) / 180)
  const north = to[1] - from[1]
  return Math.hypot(east, north) < 1e-5 ? undefined : ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360
}

/**
 * A MapLibre camera, on the web or the phone, that holds a step between the cards with its way ahead
 * up the screen. `top` and `bottom` are the pixels the cards cover.
 */
export function stepCamera(
  points: readonly (readonly number[])[],
  view: { width: number; height: number; top: number; bottom: number; side: number; left?: number },
  limits: { min: number; max: number; heightShare?: number },
  bearing = headingOf(points) ?? 0,
) {
  const way = (bearing * Math.PI) / 180
  const up = [Math.sin(way), -Math.cos(way)]
  const right = [Math.cos(way), Math.sin(way)]
  const flat = points.map(([lng, lat]) => mercator([lng, lat]))
  const range = ([ax, ay]: number[]) => {
    const all = flat.map(([x, y]) => x * ax + y * ay)
    const [low, high] = [Math.min(...all), Math.max(...all)]
    return { middle: (low + high) / 2, span: high - low }
  }
  const along = range(up)
  const across = range(right)
  const tall = Math.max(80, view.height - view.top - view.bottom)
  const left = view.left ?? 0
  const wide = Math.max(80, view.width - left - 2 * view.side)
  // Two thirds of the height leaves the rooms before and after the step in sight.
  const fits = Math.log2(Math.min((tall * (limits.heightShare ?? 0.68)) / along.span, wide / across.span) / 512)
  const zoom = Math.max(limits.min, Math.min(limits.max, fits))
  const scale = 512 * 2 ** zoom
  const ahead = along.middle + (view.top - view.bottom) / 2 / scale
  // Centre the step in the space beside the cards in the map's own bearing on both clients.
  const lateral = across.middle - left / 2 / scale
  const center = lngLat([up[0] * ahead + right[0] * lateral, up[1] * ahead + right[1] * lateral])
  return { center, zoom, bearing }
}
