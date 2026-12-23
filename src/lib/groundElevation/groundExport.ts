/**
 * The ground in a view, taken out to a GIS: how finely to read it, its contours as whole lines, and
 * its heights on a BC Albers grid. No DOM and no network: the worker hands the heights in.
 */
import mlcontour from 'maplibre-contour'
import { mercatorToLngLat } from '@/lib/forestry/terrain/terrain'
import { boundsInCrs, crsProjection, type LonLatBounds } from '@/lib/rasterSources/window'
import { simplifyPath } from '@/lib/geoPdf/thinDrawing'
import { cellM, FROM, GENERAL_LEAST_M, isFine, LIDAR_ZOOM, TILE, tileAt, type Ground } from './groundTile'

/** `best` is the mix the map draws; `lidar` leaves out what only the general elevation covers. */
export type ExportSource = 'best' | 'lidar' | 'general'
/** Tiles read for one export: about 20 seconds of NRCan's LiDAR. */
const MOST_TILES = 64
/** Closer than this LiDAR adds a longer wait, not shape. */
const CLOSEST = 16
/** Past this the general elevation is only enlarged. */
const GENERAL_CLOSEST = 14
const WIDEST = 10
export const BC_ALBERS = 3005

export interface ExportPlan {
  z: number
  /** The view in cells of the whole world at `z`: left, top, right and bottom. */
  cells: [number, number, number, number]
  tiles: [x: number, y: number][]
  cellM: number
}
/** The finest reading of a view that stays within bounds, or null where it is too wide. */
export function planExport([west, south, east, north]: LonLatBounds, source: ExportSource): ExportPlan | null {
  for (
    let z = source === 'general' ? GENERAL_CLOSEST : CLOSEST;
    z >= (source === 'general' ? WIDEST : LIDAR_ZOOM);
    z--
  ) {
    const [[x0, y0], [x1, y1]] = [tileAt(west, north, z), tileAt(east, south, z)]
    const [left, top, right, bottom] = [Math.floor(x0), Math.floor(y0), Math.floor(x1), Math.floor(y1)]
    if ((right - left + 1) * (bottom - top + 1) > MOST_TILES) continue
    const tiles: [number, number][] = []
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) tiles.push([x, y])
    return {
      z,
      cells: [Math.floor(x0 * TILE), Math.floor(y0 * TILE), Math.ceil(x1 * TILE), Math.ceil(y1 * TILE)],
      tiles,
      cellM: cellM(z, Math.floor((top + bottom) / 2)),
    }
  }
  return null
}

/** The line spacings this reading can hold, in metres. The mix keeps its general part to 10 m or more. */
export function exportSpacings(z: number, source: ExportSource): number[] {
  if (source === 'general') return z >= LIDAR_ZOOM ? [GENERAL_LEAST_M, 20, 50] : z === 12 ? [20, 50, 100] : [50, 100]
  return [1, 2, 5, 10, 20].filter((m) => m >= (z >= 15 ? 1 : z === 14 ? 2 : 5))
}

/** The heights of a view, row by row from the north-west. */
export interface GroundGrid extends Ground {
  z: number
  left: number
  top: number
  width: number
  height: number
}
export function emptyGrid({ z, cells: [left, top, right, bottom] }: ExportPlan): GroundGrid {
  const [width, height] = [right - left, bottom - top]
  return {
    z,
    left,
    top,
    width,
    height,
    heights: new Float32Array(width * height).fill(NaN),
    from: new Uint8Array(width * height),
  }
}
/** Copies the part of a tile that is in the view. */
export function placeTile(grid: GroundGrid, tile: Ground, x: number, y: number) {
  const [dx, dy] = [x * TILE - grid.left, y * TILE - grid.top]
  const [c0, c1] = [Math.max(0, -dx), Math.min(TILE, grid.width - dx)]
  if (c1 <= c0) return
  for (let r = Math.max(0, -dy); r < Math.min(TILE, grid.height - dy); r++) {
    const [from, to] = [r * TILE + c0, (r + dy) * grid.width + dx + c0]
    grid.heights.set(tile.heights.subarray(from, from + c1 - c0), to)
    grid.from.set(tile.from.subarray(from, from + c1 - c0), to)
  }
}

/** Contours of one height from one source: each line `[lng, lat, lng, lat, ...]`. */
export interface ExportLines {
  elevation: number
  spacing: number
  lidar: boolean
  lines: Float64Array[]
}
/** Fractions of a cell a line's corners are kept to. */
const PARTS = 64
/** How far a line may move when its needless corners go, in cells. */
const SLACK = 0.2

export function exportContours(grid: GroundGrid, source: ExportSource, spacing: number): ExportLines[] {
  const sets = source === 'general' ? [false] : source === 'lidar' ? [true] : [true, false]
  return sets
    .flatMap((fine) => {
      // Corners between the cells, so the lines of two sources reach the edge they share.
      const [w, h] = [grid.width - 1, grid.height - 1]
      if (w < 2 || h < 2) return []
      const corners = new Float32Array(w * h)
      for (let r = 0; r < h; r++)
        for (let c = 0; c < w; c++) {
          let [sum, count] = [0, 0]
          for (const i of [0, 1, grid.width, grid.width + 1]) {
            const at = r * grid.width + c + i
            if (grid.from[at] === FROM.nothing || isFine(grid.from[at]) !== fine) continue
            sum += grid.heights[at]
            count++
          }
          corners[r * w + c] = count ? sum / count : NaN
        }
      const tile = new mlcontour.HeightTile(w, h, (c, r) =>
        c < 0 || r < 0 || c >= w || r >= h ? NaN : corners[r * w + c],
      )
      const every = fine ? spacing : Math.max(GENERAL_LEAST_M, spacing)
      const world = TILE * 2 ** grid.z
      return Object.entries(mlcontour.generateIsolines(every, tile, (w - 1) * PARTS)).map(([elevation, found]) => ({
        elevation: Number(elevation),
        spacing: every,
        lidar: fine,
        lines: found
          .map((flat) => {
            const line = simplifyPath(
              Array.from({ length: flat.length / 2 }, (_, i): [number, number] => [
                flat[i * 2] / PARTS,
                flat[i * 2 + 1] / PARTS,
              ]),
              SLACK,
            )
            // A speck smaller than a cell closes on itself: a loop without an inside, which a GIS calls broken.
            const [first, last] = [line[0], line[line.length - 1]]
            if (line.length < 4 && first[0] === last[0] && first[1] === last[1]) return new Float64Array()
            return Float64Array.from(
              line.flatMap(([c, r]) => mercatorToLngLat((grid.left + c + 1) / world, (grid.top + r + 1) / world)),
            )
          })
          .filter((line) => line.length >= 4),
      }))
    })
    .filter(({ lines }) => lines.length)
}

/** Cell sizes a person would choose, in metres. */
const CELLS = [1.5, 3, 6, 12, 25, 50, 100]
export interface AlbersGrid {
  values: Float32Array
  width: number
  height: number
  west: number
  north: number
  cell: number
}
/** The heights on a BC Albers grid, whose cells are true metres: slope and relief made from it are right. */
export function albersGrid(grid: GroundGrid, source: ExportSource): AlbersGrid {
  const world = TILE * 2 ** grid.z
  const nw = mercatorToLngLat(grid.left / world, grid.top / world)
  const se = mercatorToLngLat((grid.left + grid.width) / world, (grid.top + grid.height) / world)
  const [w0, s0, e0, n0] = boundsInCrs([nw[0], se[1], se[0], nw[1]], BC_ALBERS)
  const own = cellM(grid.z, Math.floor((grid.top + grid.height / 2) / TILE))
  const cell = CELLS.reduce((best, c) => (Math.abs(Math.log(c / own)) < Math.abs(Math.log(best / own)) ? c : best))
  const [west, north] = [Math.floor(w0 / cell) * cell, Math.ceil(n0 / cell) * cell]
  const [width, height] = [Math.ceil((e0 - west) / cell), Math.ceil((north - s0) / cell)]
  const projection = crsProjection(BC_ALBERS)
  const values = new Float32Array(width * height)
  const at = (c: number, r: number) => {
    if (c < 0 || r < 0 || c >= grid.width || r >= grid.height) return NaN
    const i = r * grid.width + c
    return source === 'lidar' && !isFine(grid.from[i]) ? NaN : grid.heights[i]
  }
  for (let r = 0; r < height; r++)
    for (let c = 0; c < width; c++) {
      const [lng, lat] = projection.inverse([west + (c + 0.5) * cell, north - (r + 0.5) * cell])
      const [x, y] = tileAt(lng, lat, grid.z)
      const [u, v] = [x * TILE - grid.left - 0.5, y * TILE - grid.top - 0.5]
      const [c0, r0] = [Math.floor(u), Math.floor(v)]
      const [a, b] = [u - c0, v - r0]
      values[r * width + c] =
        (at(c0, r0) * (1 - a) + at(c0 + 1, r0) * a) * (1 - b) + (at(c0, r0 + 1) * (1 - a) + at(c0 + 1, r0 + 1) * a) * b
    }
  return { values, width, height, west, north, cell }
}
