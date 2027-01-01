/**
 * Where a grid lies, from its own coordinate system: what `CarriedGrid` asks of it. Apart from `carried.ts` so a page
 * that knows its grid's corners does not load the projections. No DOM.
 */
import { LOCAL_PLANE_EPSG } from '@/lib/geo/projectedCrs'
import { crsProjection, type RasterWindow } from '@/lib/rasterSources/window'
import type { CarriedCells, CarriedGrid, GridCut } from './carried'

type Placed = Pick<CarriedGrid, 'width' | 'height' | 'corners' | 'cell' | 'native'>

/** Metres to a degree of latitude and of longitude, on the GRS 80 ellipsoid. */
function metresPerDegree(lat: number): [north: number, east: number] {
  const at = (lat * Math.PI) / 180
  return [
    111132.954 - 559.822 * Math.cos(2 * at) + 1.175 * Math.cos(4 * at),
    111412.84 * Math.cos(at) - 93.5 * Math.cos(3 * at) + 0.118 * Math.cos(5 * at),
  ]
}

/** A grid of `width` by `height` cells over [west, south, east, north] in a coordinate system PGMaps reads. */
export function gridOnCrs(epsg: number, bounds: readonly number[], width: number, height: number): Placed {
  const [west, south, east, north] = bounds
  const place = (x: number, y: number) =>
    epsg === 4326 ? ([x, y] as const) : (crsProjection(epsg).inverse([x, y]) as [number, number])
  const corners = [place(west, north), place(east, north), place(east, south), place(west, south)]
  // Metres of the system are metres on the ground, but for Web Mercator and degrees.
  const stretched = epsg === 3857 || (epsg >= 4000 && epsg < 5000)
  const [perNorth, perEast] = metresPerDegree((corners[0][1] + corners[2][1]) / 2)
  const cell: [number, number] = stretched
    ? [((corners[1][0] - corners[0][0]) * perEast) / width, ((corners[0][1] - corners[3][1]) * perNorth) / height]
    : [(east - west) / width, Math.abs(north - south) / height]
  // A made-up local plane is no use to another program.
  return { width, height, corners, cell, ...(epsg === LOCAL_PLANE_EPSG ? {} : { native: { epsg, bounds } }) }
}

/** Cells on a grid shared with other pieces: north-up, on one coordinate system, one cell size. */
export interface GridPiece {
  west: number
  north: number
  width: number
  height: number
  cells(): ArrayLike<number> | Promise<ArrayLike<number>>
}

/**
 * Pieces side by side as one grid, such as the tiles of one survey or a view read from several files: the cells of
 * only the pieces a cut touches are read, one piece at a time. A cell two pieces hold comes from the first.
 */
export function gridOfPieces(
  epsg: number,
  [across, down]: readonly [number, number],
  pieces: readonly GridPiece[],
  { value = (raw) => raw }: { value?: (raw: number) => number } = {},
): Placed & { read(cut: GridCut): Promise<CarriedCells> } {
  const west = Math.min(...pieces.map((piece) => piece.west))
  const north = Math.max(...pieces.map((piece) => piece.north))
  const width = Math.round((Math.max(...pieces.map((piece) => piece.west + piece.width * across)) - west) / across)
  const height = Math.round((north - Math.min(...pieces.map((piece) => piece.north - piece.height * down))) / down)
  return {
    ...gridOnCrs(epsg, [west, north - height * down, west + width * across, north], width, height),
    async read(cut) {
      const values = new Float32Array(cut.width * cut.height).fill(NaN)
      const middle = Math.floor(cut.every / 2)
      for (const piece of pieces) {
        const left = Math.round((piece.west - west) / across)
        const top = Math.round((north - piece.north) / down)
        // The cut's rows and columns that fall on this piece.
        const within = (from: number, size: number, start: number, many: number) => [
          Math.max(0, Math.ceil((from - start - middle) / cut.every)),
          Math.min(many, Math.ceil((from + size - start - middle) / cut.every)),
        ]
        const [firstCol, endCol] = within(left, piece.width, cut.left, cut.width)
        const [firstRow, endRow] = within(top, piece.height, cut.top, cut.height)
        if (firstCol >= endCol || firstRow >= endRow) continue
        const cells = await piece.cells()
        for (let row = firstRow; row < endRow; row++)
          for (let col = firstCol; col < endCol; col++) {
            const at = row * cut.width + col
            if (Number.isNaN(values[at]))
              values[at] = value(
                cells[
                  (cut.top + row * cut.every + middle - top) * piece.width + cut.left + col * cut.every + middle - left
                ],
              )
          }
      }
      return { values, cut: true }
    },
  }
}

/** Windows read from one raster source over one view, on that source's own cells. */
export function gridOfWindows(windows: readonly RasterWindow[], value: (raw: number) => number) {
  const [{ epsg, cell, nodata }] = windows
  return gridOfPieces(
    epsg,
    [Math.abs(cell[0]), Math.abs(cell[1])],
    windows.map(({ corner, width, height, data }) => ({
      ...{ west: corner[0], north: corner[1], width, height },
      cells: () => data,
    })),
    { value: (raw) => (raw === nodata ? NaN : value(raw)) },
  )
}
