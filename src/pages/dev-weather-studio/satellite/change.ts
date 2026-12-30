import { legend, legendColor } from '../fields/scales'
import type { SatelliteGrid } from '../imagery/satelliteGrid'

export const CHANGE_COLORS = ['#dcfcff', '#54d9f6', '#149dcc', '#39475c', '#dd7442', '#ffb958', '#fff2c2']
const scale = legend('Cloud-top change', 'km', [-3, -2, -1, 0, 1, 2, 3], CHANGE_COLORS)

export function sameFootprint(a: SatelliteGrid, b: SatelliteGrid) {
  return (
    a.source === b.source &&
    a.site === b.site &&
    a.width === b.width &&
    a.height === b.height &&
    a.bounds.every((v, i) => v === b.bounds[i])
  )
}

/** Pair consecutive nominal acquisitions, never adjacent timeline indices
 * across a gap. Live and archive inputs both come from the same ACHA crop. */
export function precedingScan(current: SatelliteGrid, earlier: SatelliteGrid) {
  return (
    Date.parse(current.time) - Date.parse(earlier.time) === 600_000 &&
    Date.parse(earlier.endTime) <= Date.parse(current.startTime) &&
    sameFootprint(current, earlier)
  )
}

const top = (metres: number) => (metres >= 0 && metres <= 20_000 ? metres : NaN)

/** North-up image of pointwise differences. The arrays themselves run
 * south to north. A missing retrieval at either time stays transparent. */
export function cloudChange(current: SatelliteGrid, previous: SatelliteGrid) {
  if (!precedingScan(current, previous)) return null
  const { width, height } = current
  const rgba = new Uint8ClampedArray(width * height * 4)
  const pixels = new Uint32Array(rgba.buffer)
  const color = legendColor(scale)
  let paired = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x
      const delta = top(current.heights[index]) - top(previous.heights[index])
      if (!Number.isFinite(delta)) continue
      pixels[(height - 1 - y) * width + x] = color(delta / 1000)
      paired++
    }
  }
  return { rgba, paired }
}

/** Read the unclipped source values at the centre of a displayed pixel.
 * x and y start at the upper-left as in the rendered image. */
export function readChange(current: SatelliteGrid, previous: SatelliteGrid, x: number, y: number) {
  const { width, height, bounds } = current
  const [west, south, east, north] = bounds
  const longitude = west + ((x + 0.5) * (east < west ? east + 360 - west : east - west)) / width
  const lat = north - ((y + 0.5) * (north - south)) / height
  const index = (height - 1 - y) * width + x
  const before = top(previous.heights[index])
  const after = top(current.heights[index])
  return { lat, lng: ((longitude + 540) % 360) - 180, before, after, delta: after - before }
}
