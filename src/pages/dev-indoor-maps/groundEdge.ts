import { onGround, onMap, type GroundShapes, type XY } from './groundLines'
import type { GroundImage, RGB } from './groundTextures'

/**
 * The way the ground of campus fades out past its own edge, as one small picture laid under it: the distance from the
 * edge, in the colour of the grass or the woods that end there. A wide blurred line would do nearly the same, but its
 * pieces show where the edge bends inwards. No DOM.
 */

/** Metres to the end of the fade. */
export const EDGE_FADE = 35
/** Metres to a point of the picture. The map draws it smooth. */
const POINT = 4
/** Metres over which the colours of grass and woods run into each other, outside only. */
const MIX = 24

/** The points of the picture inside a kind's shapes. */
function covered(shapes: GroundShapes, kind: string, west: number, south: number, wide: number, high: number) {
  const inside = new Uint8Array(wide * high)
  for (const { properties, geometry } of shapes.features) {
    if (properties.kind !== kind) continue
    for (const part of geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) {
      // Where each row of points crosses the shape's sides.
      const rows: number[][] = Array.from({ length: high }, () => [])
      for (const ring of part) {
        let [ax, ay] = onGround(ring[0])
        for (const place of ring) {
          const [bx, by] = onGround(place)
          const first = Math.max(0, Math.ceil(high - 0.5 - (Math.max(ay, by) - south) / POINT))
          const last = Math.min(high, high - 0.5 - (Math.min(ay, by) - south) / POINT)
          for (let row = first; row < last; row++) {
            const y = south + (high - row - 0.5) * POINT
            rows[row].push((ax + ((y - ay) * (bx - ax)) / (by - ay) - west) / POINT)
          }
          ;[ax, ay] = [bx, by]
        }
      }
      rows.forEach((cuts, row) => {
        cuts.sort((a, b) => a - b)
        for (let k = 0; k + 1 < cuts.length; k += 2)
          for (let x = Math.max(0, Math.ceil(cuts[k] - 0.5)); x + 0.5 < cuts[k + 1] && x < wide; x++)
            inside[row * wide + x] = 1
      })
    }
  }
  return inside
}

/** For each point the nearest one that is `inside`, by passing it on from neighbour to neighbour, there and back. */
function nearest(inside: Uint8Array, wide: number, high: number) {
  const from = Int32Array.from(inside, (v, i) => (v ? i : -1))
  const gap = (x: number, y: number, to: number) => {
    const dx = x - (to % wide)
    const dy = y - Math.floor(to / wide)
    return to < 0 ? Infinity : dx * dx + dy * dy
  }
  const ask = (i: number, x: number, y: number, dx: number, dy: number) => {
    if (x + dx < 0 || x + dx >= wide || y + dy < 0 || y + dy >= high) return
    const other = from[i + dy * wide + dx]
    if (other >= 0 && other !== from[i] && gap(x, y, other) < gap(x, y, from[i])) from[i] = other
  }
  for (const way of [-1, 1])
    for (let n = 0; n < from.length; n++) {
      const i = way < 0 ? n : from.length - 1 - n
      if (inside[i]) continue
      const x = i % wide
      const y = Math.floor(i / wide)
      ask(i, x, y, way, 0)
      for (const dx of [-1, 0, 1]) ask(i, x, y, dx, way)
      ask(i, x, y, -way, 0)
    }
  return { from, gap }
}

export interface GroundEdge {
  image: GroundImage
  /** Its corners on the map, from the top left and clockwise. */
  corners: [XY, XY, XY, XY]
}

export function groundEdge(shapes: GroundShapes, grass: RGB, woods: RGB): GroundEdge {
  const all = shapes.features.filter(({ properties }) => properties.kind === 'grass')
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { geometry } of all)
    for (const place of (geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat()).flat()) {
      const [x, y] = onGround(place)
      west = Math.min(west, x)
      east = Math.max(east, x)
      south = Math.min(south, y)
      north = Math.max(north, y)
    }
  const room = EDGE_FADE + 2 * POINT
  west -= room
  south -= room
  const width = Math.ceil((east + room - west) / POINT)
  const height = Math.ceil((north + room - south) / POINT)
  const inside = covered(shapes, 'grass', west, south, width, height)
  const wooded = covered(shapes, 'woods', west, south, width, height)
  const { from, gap } = nearest(inside, width, height)
  const data = new Uint8ClampedArray(4 * width * height)
  const reach = Math.ceil(MIX / POINT)
  /** Well inside, where the ground's own shapes are. Clear, so that it never shows in place of them. */
  const deep = (i: number) => [1, 2, width, 2 * width].every((n) => inside[i - n] && inside[i + n])
  // The last points inside show a little outside too.
  const rim = (i: number) => !(inside[i - 1] && inside[i + 1] && inside[i - width] && inside[i + width])
  for (let i = 0; i < inside.length; i++) {
    const away = inside[i] ? 0 : (Math.sqrt(gap(i % width, Math.floor(i / width), from[i])) - 0.5) * POINT
    const left = Math.max(0, 1 - away / EDGE_FADE)
    // The share of woods along the edge near by, read wider the further out. Never so narrow that a strip of grass
    // between the woods and the edge shows as a pale spot.
    let share = 0
    if (wooded[i]) share = 1
    else if (left > 0 && (left < 1 || rim(i))) {
      const spread = Math.min(reach, 2 + Math.round(away / POINT / 1.5))
      const [x, y] = [from[i] % width, Math.floor(from[i] / width)]
      const step = spread > 3 ? 2 : 1
      let near = 0
      for (let dy = -spread; dy <= spread; dy += step)
        for (let dx = -spread; dx <= spread; dx += step) {
          const [px, py] = [x + dx, y + dy]
          if (px < 0 || py < 0 || px >= width || py >= height || !inside[py * width + px]) continue
          near++
          share += wooded[py * width + px]
        }
      share /= near
    }
    for (let c = 0; c < 3; c++) data[4 * i + c] = Math.round(grass[c] + share * (woods[c] - grass[c]))
    data[4 * i + 3] = deep(i) ? 0 : Math.round(255 * left * left * (3 - 2 * left))
  }
  const place = (x: number, y: number) => onMap([west + x * POINT, south + y * POINT])
  return {
    image: { width, height, data },
    corners: [place(0, height), place(width, height), place(width, 0), place(0, 0)],
  }
}
