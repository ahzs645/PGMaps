/**
 * The ground over a report's holes, from an elevation map read as one window. Free of DOM access and
 * network: `useGround.ts` reads the window.
 */
import { groundWindowCell, groundWindowLngLat, type GroundWindow } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import { eastOf, southOf, type Frame, type HeightAt } from './geometry'
import type { Site } from './sites'

/** Ground kept clear round the holes, and the most read either side of their middle, in metres. */
const MARGIN_M = 400
const MOST_RADIUS_M = 4000
const METRES_PER_DEGREE = 111_320

const middleOf = (numbers: number[]) => numbers.sort((a, b) => a - b)[numbers.length >> 1]

/** The square of ground to read for a report. A hole far from the rest does not widen it past the most. */
export function groundToRead(sites: readonly Site[]): { center: [lon: number, lat: number]; radius: number } | null {
  if (!sites.length) return null
  const lon = middleOf(sites.map((site) => site.lon))
  const lat = middleOf(sites.map((site) => site.lat))
  const shrink = Math.cos((lat * Math.PI) / 180)
  const away = sites.map((site) => {
    const far = Math.max(Math.abs(site.lon - lon) * shrink, Math.abs(site.lat - lat)) * METRES_PER_DEGREE
    return far + (site.length ?? 0)
  })
  return { center: [lon, lat], radius: Math.min(MOST_RADIUS_M, Math.max(...away) + MARGIN_M) }
}

type Heights = Pick<GroundWindow, 'width' | 'height' | 'bounds' | 'elevations'>

/** Reads a window between its cells; null off its edge or beside a cell with no height. */
export function heightReader(window: Heights): HeightAt {
  return (lon, lat) => {
    const [col, row] = groundWindowCell(window, lon, lat)
    const left = Math.floor(col)
    const top = Math.floor(row)
    if (left < 0 || top < 0 || left + 1 >= window.width || top + 1 >= window.height) return null
    const at = (x: number, y: number) => window.elevations[(top + y) * window.width + left + x]
    const across = (y: number) => at(0, y) + (at(1, y) - at(0, y)) * (col - left)
    const height = across(0) + (across(1) - across(0)) * (row - top)
    return Number.isNaN(height) ? null : height
  }
}

/** The ground in a report's own metres: the columns' east, the rows' south, and each cell's height, row by row. */
export interface Surface {
  east: Float32Array
  south: Float32Array
  /** NaN where the map has no height. */
  up: Float32Array
}

export function surfaceOf(window: Heights, frame: Frame): Surface {
  const { width, height, elevations } = window
  return {
    east: Float32Array.from({ length: width }, (_, col) => eastOf(frame, groundWindowLngLat(window, col, 0)[0])),
    south: Float32Array.from({ length: height }, (_, row) => southOf(frame, groundWindowLngLat(window, 0, row)[1])),
    up: elevations.map((each) => each + frame.shift - frame.level),
  }
}

/** The ground's height between its cells, NaN outside it. */
export function surfaceReader({ east, south, up }: Surface) {
  const place = (line: Float32Array, at: number) => {
    const last = line.length - 1
    return ((at - line[0]) / (line[last] - line[0])) * last
  }
  return (x: number, z: number) => {
    const [col, row] = [place(east, x), place(south, z)]
    const [left, top] = [Math.floor(col), Math.floor(row)]
    if (left < 0 || top < 0 || left + 1 >= east.length || top + 1 >= south.length) return NaN
    const at = (right: number, below: number) => up[(top + below) * east.length + left + right]
    const across = (below: number) => at(0, below) + (at(1, below) - at(0, below)) * (col - left)
    return across(0) + (across(1) - across(0)) * (row - top)
  }
}
