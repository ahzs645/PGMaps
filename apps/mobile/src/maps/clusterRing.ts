import { fromByteArray } from 'base64-js'
import { encode } from 'fast-png'
import type { ExpressionSpecification, FilterSpecification } from '@maplibre/maplibre-gl-style-spec'

/** A ring is drawn to the nearest forty-eighth of a turn. */
export const RING_STEPS = 48
const outer = 40
const inner = outer * 0.62
// The outline fades over a few pixels, which needs room around the ring.
const size = 88
const TURN = Math.PI * 2

/**
 * The part of a ring from twelve o'clock, clockwise, as a distance field: 191 on its outline and an eighth
 * of the range for each pixel in or out, as MapLibre's own letters are. The layer gives it its colour.
 */
function arc(step: number) {
  const end = (step / RING_STEPS) * TURN
  const data = new Uint8Array(size * size * 4)
  // How far a point is past the straight edge at `angle`, on the side the arc is not.
  const edge = (r: number, turned: number) => (Math.abs(turned) < Math.PI / 2 ? r * Math.sin(turned) : r)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - size / 2
      const dy = y + 0.5 - size / 2
      const r = Math.hypot(dx, dy)
      let out = Math.max(r - outer, inner - r)
      if (step < RING_STEPS) {
        const angle = (Math.atan2(dx, -dy) + TURN) % TURN
        const within = angle <= end
        const near = Math.min(
          edge(r, Math.min(angle, TURN - angle)),
          edge(r, Math.min(Math.abs(angle - end), TURN - Math.abs(angle - end))),
        )
        out = Math.max(out, within ? -near : near)
      }
      const at = (y * size + x) * 4
      data[at] = data[at + 1] = data[at + 2] = 255
      data[at + 3] = Math.round(255 * Math.min(1, Math.max(0, 0.75 - out / 8)))
    }
  }
  return (
    'data:image/png;base64,' +
    fromByteArray(encode({ width: size, height: size, data, channels: 4, depth: 8 }, { zlib: { level: 1 } }))
  )
}

const shapeName = 'ring-'
let shapes: Record<string, { source: { uri: string }; sdf: true }> | undefined
/** Every picture a ring can need, whatever it counts and whatever its colours. */
export function ringShapes() {
  shapes ??= Object.fromEntries(
    Array.from({ length: RING_STEPS }, (_, i) => [shapeName + (i + 1), { source: { uri: arc(i + 1) }, sdf: true }]),
  )
  return shapes
}

const sum = (names: string[]): ExpressionSpecification =>
  names.length === 1 ? ['get', names[0]] : ['+', ...names.map((name): ExpressionSpecification => ['get', name])]

/**
 * A donut's layers, from the bottom up: each colour is drawn from the top to where its wedge ends, and the
 * colours before it cover the rest. So a new date only picks other shapes, all of which the map already has;
 * a picture for each donut left the circles white until it was made.
 * A cluster counts its points of colour `i` in `prefix + i`.
 */
export function ringLayers(prefix: string, colors: readonly string[]) {
  const names = colors.map((_, i) => prefix + i)
  return colors
    .map((color, i) => ({
      key: 'ring-' + i,
      filter: ['>', ['get', names[i]], 0] satisfies FilterSpecification,
      image: [
        'concat',
        shapeName,
        // A sliver still shows.
        ['to-string', ['max', 1, ['round', ['/', ['*', RING_STEPS, sum(names.slice(0, i + 1))], sum(names)]]]],
      ] satisfies ExpressionSpecification,
      color,
    }))
    .reverse()
}
