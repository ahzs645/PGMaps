/**
 * Measures where downloaded elevation rasters (LidarBC's DEM and DSM GeoTIFFs) hold elevations inside
 * an area. The index can only say where a file is listed; its cells say where it has data. LidarBC's
 * files send no CORS headers, so the page cannot read them from the province: the reader downloads them
 * and picks them back, and each file is read through `Blob` slices (`blobTiff`), only the rows the area's
 * samples fall on, so a 618 MB 1:20,000 sheet costs a few megabytes.
 *
 * The area is sampled on a square grid in BC Albers, at most `MEASURE_MAX_SAMPLES` points inside it
 * (1 m apart at most, every source cell for a small block), and each sample reads the file's cell under
 * it, or, where the samples are farther apart than the file's rows, the cell in the middle row of its
 * band of rows, never farther away than the next sample. The shares are of samples, so they are the
 * area's shares to within a sample spacing along its edges.
 *
 * No DOM and no network: the files are passed in, so the tests run on Node's `Blob`.
 */
import proj4 from 'proj4'
import { blobTiff } from '@/lib/geotiffBlob'
import { lngLatToAlbers, albersToLngLat } from '@/lib/geo/bcAlbers'
import { BC_ALBERS, projectedCrsDefinition } from '@/lib/geo/projectedCrs'
import type { AreaShape } from './lidarBcArea'

/** The most sample points inside an area. */
export const MEASURE_MAX_SAMPLES = 250_000
/** The most grid points over the area's bounding box (an L-shaped block wastes some). */
export const MEASURE_MAX_GRID = 4_000_000
/** The most files measured together. */
export const MEASURE_MAX_FILES = 64
/** Elevations at or below this are no-data written without a no-data tag. */
const NO_ELEVATION_BELOW = -1000

/** Each sample's state: outside the area, in no file, in a file without an elevation, with one. */
export const SAMPLE = { outside: 0, noFile: 1, empty: 2, elevation: 3 } as const

export type MeasureFile = Blob & { name: string }

/**
 * A point cloud's points for measuring, as the page's reader gives them: an even sample of the whole
 * file (`readLargeLaz`'s overview), in the file's own CRS.
 */
export interface PointSample {
  xs: Float64Array
  ys: Float64Array
  epsg: number | null
  /** The file's extent from its header, in its CRS: [minX, minY, maxX, maxY]. */
  box: [number, number, number, number]
  /** Points in the whole file, of which `xs` holds an even sample. */
  points: number
}

/** A point cloud counts a sample as covered when a point lies in its square of at least this side. */
export const POINT_CELL_MIN_METRES = 2

export const isPointCloudFile = (name: string) => /\.(laz|las)$/i.test(name)

export interface FileMeasure {
  name: string
  /** The file's projection, or null when it could not be read. */
  epsg: number | null
  /** Share of the area inside the file's extent. */
  extentShare: number
  /** Share of the area where this file has an elevation. */
  elevationShare: number
  error?: string
}

export interface DemMeasure {
  /** The area's own area in BC Albers, m². */
  areaM2: number
  /** Sample spacing, metres. */
  spacingM: number
  /** Samples inside the area. */
  samples: number
  /** Share of the area with an elevation in any file. */
  elevationShare: number
  /** Share of the area inside a file's extent with no elevation in any file. */
  emptyShare: number
  /** Share of the area no file reaches. */
  noFileShare: number
  files: FileMeasure[]
  /** The samples as a picture, north up, row 0 at the top, for the map. */
  grid: { width: number; height: number; state: Uint8Array; corners: [number, number][] }
}

interface Grid {
  minX: number
  maxY: number
  spacing: number
  width: number
  height: number
  state: Uint8Array
  inside: number
  /** The area's own area in BC Albers, m². */
  areaM2: number
}

function ringsOf(shape: AreaShape): [number, number][][] {
  const polygons = shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates
  return polygons.flat().map((ring) => ring.map(([x, y]) => lngLatToAlbers(x, y)))
}

/** Marks every grid point inside the area (even-odd over all rings, so holes stay out). */
export function sampleGrid(shape: AreaShape, maxSamples = MEASURE_MAX_SAMPLES): Grid {
  const rings = ringsOf(shape)
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity,
    twiceArea = 0
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const [x, y] = ring[i]
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
      const [nx, ny] = ring[(i + 1) % ring.length]
      twiceArea += x * ny - nx * y
    }
  }
  const areaGuess = Math.abs(twiceArea) / 2
  if (!(maxX > minX && maxY > minY) || !(areaGuess > 0)) throw Error('The area has no extent.')
  const box = (maxX - minX) * (maxY - minY)
  const spacing = Math.max(1, Math.sqrt(areaGuess / maxSamples), Math.sqrt(box / MEASURE_MAX_GRID))
  const width = Math.max(1, Math.ceil((maxX - minX) / spacing))
  const height = Math.max(1, Math.ceil((maxY - minY) / spacing))
  const state = new Uint8Array(width * height)
  let inside = 0
  const crossings: number[] = []
  for (let row = 0; row < height; row++) {
    const y = maxY - (row + 0.5) * spacing
    crossings.length = 0
    for (const ring of rings)
      for (let i = 0; i < ring.length; i++) {
        const [ax, ay] = ring[i]
        const [bx, by] = ring[(i + 1) % ring.length]
        if (ay > y !== by > y) crossings.push(ax + ((y - ay) / (by - ay)) * (bx - ax))
      }
    crossings.sort((a, b) => a - b)
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const from = Math.max(0, Math.ceil((crossings[k] - minX) / spacing - 0.5))
      const to = Math.min(width - 1, Math.floor((crossings[k + 1] - minX) / spacing - 0.5))
      for (let col = from; col <= to; col++) {
        if (state[row * width + col] === SAMPLE.outside) inside++
        state[row * width + col] = SAMPLE.noFile
      }
    }
  }
  if (!inside) throw Error('The area is smaller than one sample; draw or import a larger one.')
  return { minX, maxY, spacing, width, height, state, inside, areaM2: areaGuess }
}

type Image = Awaited<ReturnType<Awaited<ReturnType<typeof blobTiff>>['getImage']>>

async function openRaster(file: MeasureFile) {
  const image: Image = await (await blobTiff(file)).getImage()
  const keys = (image.getGeoKeys() ?? {}) as Record<string, number | undefined>
  if (image.fileDirectory.ModelTransformation) throw Error('a rotated raster; reproject it north-up first')
  const epsg = Number(keys.ProjectedCSTypeGeoKey ?? keys.GeographicTypeGeoKey)
  const definition = projectedCrsDefinition(epsg)
  if (!definition) throw Error(`its projection (EPSG:${Number.isFinite(epsg) ? epsg : '?'}) is not one this page reads`)
  const [sx, sy] = image.getResolution()
  const origin = image.getOrigin()
  const tiepoint = image.fileDirectory.ModelTiepoint as number[] | undefined
  if (tiepoint?.length === 6) {
    origin[0] -= tiepoint[0] * sx
    origin[1] -= tiepoint[1] * sy
  }
  if (keys.GTRasterTypeGeoKey === 2) {
    origin[0] -= sx / 2
    origin[1] -= sy / 2
  }
  return { image, epsg, definition, origin: [origin[0], origin[1]], cell: [sx, sy], noData: image.getGDALNoData() }
}

/**
 * Reads `files` under `shape` and reports where they hold elevations. A file that cannot be read is
 * listed with its reason and the others are still measured. `onProgress` gets the share of files done.
 */
export async function measureDemFiles(
  files: readonly MeasureFile[],
  shape: AreaShape,
  options: {
    signal?: AbortSignal
    onProgress?: (done: number) => void
    maxSamples?: number
    /** Reads a LAS/LAZ's points (in a browser, `readLargeLaz` in workers); without it they are not read. */
    readPoints?: (file: MeasureFile, signal?: AbortSignal) => Promise<PointSample>
  } = {},
): Promise<DemMeasure> {
  if (!files.length) throw Error('Choose the downloaded GeoTIFF files.')
  if (files.length > MEASURE_MAX_FILES) throw Error(`Measure at most ${MEASURE_MAX_FILES} files at once.`)
  const grid = sampleGrid(shape, options.maxSamples)
  const { width, height, spacing, minX, maxY, state } = grid
  const measures: FileMeasure[] = []
  for (const [n, file] of files.entries()) {
    options.signal?.throwIfAborted()
    if (isPointCloudFile(file.name)) {
      measures.push(await measurePoints(file, grid, options.readPoints, options.signal))
      options.onProgress?.((n + 1) / files.length)
      continue
    }
    let opened: Awaited<ReturnType<typeof openRaster>>
    try {
      opened = await openRaster(file)
    } catch (error) {
      measures.push({
        name: file.name,
        epsg: null,
        extentShare: 0,
        elevationShare: 0,
        error: `Not read: ${error instanceof Error ? error.message : String(error)}.`,
      })
      continue
    }
    const { image, epsg, definition, origin, cell, noData } = opened
    const toFile = proj4(BC_ALBERS, definition)
    const fileWidth = image.getWidth(),
      fileHeight = image.getHeight()
    // Samples by the file row they read: one read per row. The sample grid is turned against the file's
    // rows (Albers against UTM), so a grid row crosses hundreds of file rows; reading every one of them
    // read nearly a whole sheet. A sample reads the middle row of its band of `stride` rows instead,
    // never farther from it than the samples are from each other.
    const stride = Math.max(1, Math.floor(spacing / Math.abs(cell[1])))
    const rows = new Map<number, { index: number; col: number }[]>()
    let inExtent = 0
    for (let row = 0; row < height; row++)
      for (let col = 0; col < width; col++) {
        const index = row * width + col
        if (state[index] === SAMPLE.outside) continue
        const [fx, fy] = toFile.forward([minX + (col + 0.5) * spacing, maxY - (row + 0.5) * spacing])
        const c = Math.floor((fx - origin[0]) / cell[0])
        const r = Math.floor((fy - origin[1]) / cell[1])
        if (!(c >= 0 && c < fileWidth && r >= 0 && r < fileHeight)) continue
        inExtent++
        const read = Math.min(fileHeight - 1, r - (r % stride) + Math.floor(stride / 2))
        const list = rows.get(read)
        if (list) list.push({ index, col: c })
        else rows.set(read, [{ index, col: c }])
      }
    let elevations = 0,
      done = 0
    for (const [r, list] of rows) {
      options.signal?.throwIfAborted()
      if (++done % 25 === 0) options.onProgress?.((n + done / rows.size) / files.length)
      let c0 = Infinity,
        c1 = -Infinity
      for (const { col } of list) {
        c0 = Math.min(c0, col)
        c1 = Math.max(c1, col)
      }
      const [values] = (await image.readRasters({ window: [c0, r, c1 + 1, r + 1], samples: [0] })) as unknown as [
        ArrayLike<number>,
      ]
      for (const { index, col } of list) {
        const v = values[col - c0]
        const has = Number.isFinite(v) && v !== noData && v > NO_ELEVATION_BELOW
        if (has) {
          elevations++
          state[index] = SAMPLE.elevation
        } else if (state[index] === SAMPLE.noFile) state[index] = SAMPLE.empty
      }
    }
    measures.push({
      name: file.name,
      epsg,
      extentShare: inExtent / grid.inside,
      elevationShare: elevations / grid.inside,
    })
    options.onProgress?.((n + 1) / files.length)
  }
  const counts = [0, 0, 0, 0]
  for (const s of state) counts[s]++
  const corners: [number, number][] = [
    albersToLngLat(minX, maxY),
    albersToLngLat(minX + width * spacing, maxY),
    albersToLngLat(minX + width * spacing, maxY - height * spacing),
    albersToLngLat(minX, maxY - height * spacing),
  ]
  return {
    areaM2: grid.areaM2,
    spacingM: spacing,
    samples: grid.inside,
    elevationShare: counts[SAMPLE.elevation] / grid.inside,
    emptyShare: counts[SAMPLE.empty] / grid.inside,
    noFileShare: counts[SAMPLE.noFile] / grid.inside,
    files: measures,
    grid: { width, height, state, corners },
  }
}

/**
 * Marks the samples a point cloud covers. Its points are an even sample of the file, so a sample
 * counts as covered when a point lies in its square of the grid the points' own spacing sets (at least
 * `POINT_CELL_MIN_METRES`, at least the samples' spacing): a gap in the points that wide is ground
 * with no returns (water, or the edge of the flight), not the thinning.
 */
async function measurePoints(
  file: MeasureFile,
  grid: Grid,
  readPoints: ((file: MeasureFile, signal?: AbortSignal) => Promise<PointSample>) | undefined,
  signal?: AbortSignal,
): Promise<FileMeasure> {
  const failed = (message: string): FileMeasure => ({
    name: file.name,
    epsg: null,
    extentShare: 0,
    elevationShare: 0,
    error: `Not read: ${message}.`,
  })
  if (!readPoints) return failed('point clouds are not read here')
  let sample: PointSample
  try {
    sample = await readPoints(file, signal)
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') throw error
    return failed(error instanceof Error ? error.message : String(error))
  }
  const definition = sample.epsg == null ? null : projectedCrsDefinition(sample.epsg)
  if (!definition) return { ...failed(`its projection (EPSG:${sample.epsg ?? '?'}) is not one this page reads`) }
  const { minX, maxY, spacing, width, height, state } = grid
  const [bx0, by0, bx1, by1] = sample.box
  const fileArea = Math.max(1, (bx1 - bx0) * (by1 - by0))
  // The kept points' mean spacing: the whole file's area over the points kept.
  const keptSpacing = Math.sqrt(fileArea / Math.max(1, sample.xs.length))
  const cell = Math.max(POINT_CELL_MIN_METRES, spacing, 2 * keptSpacing)
  const cols = Math.ceil((width * spacing) / cell)
  const cells = new Set<number>()
  const toAlbers = proj4(definition, BC_ALBERS)
  for (let i = 0; i < sample.xs.length; i++) {
    const [x, y] = toAlbers.forward([sample.xs[i], sample.ys[i]])
    const c = Math.floor((x - minX) / cell),
      r = Math.floor((maxY - y) / cell)
    if (c >= 0 && c < cols && r >= 0) cells.add(r * cols + c)
  }
  const toFile = proj4(BC_ALBERS, definition)
  let inExtent = 0,
    covered = 0
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++) {
      const index = row * width + col
      if (state[index] === SAMPLE.outside) continue
      const ax = minX + (col + 0.5) * spacing,
        ay = maxY - (row + 0.5) * spacing
      const [fx, fy] = toFile.forward([ax, ay])
      if (!(fx >= bx0 && fx <= bx1 && fy >= by0 && fy <= by1)) continue
      inExtent++
      if (cells.has(Math.floor((maxY - ay) / cell) * cols + Math.floor((ax - minX) / cell))) {
        covered++
        state[index] = SAMPLE.elevation
      } else if (state[index] === SAMPLE.noFile) state[index] = SAMPLE.empty
    }
  return {
    name: file.name,
    epsg: sample.epsg,
    extentShare: inExtent / grid.inside,
    elevationShare: covered / grid.inside,
  }
}

/** The colours the map draws the samples in: elevations, a file without them, no file. */
export const SAMPLE_COLOURS: Record<number, [number, number, number, number]> = {
  [SAMPLE.elevation]: [5, 150, 105, 170],
  [SAMPLE.empty]: [225, 29, 72, 150],
  [SAMPLE.noFile]: [100, 116, 139, 90],
}

/** The samples as RGBA pixels, for an image layer. */
export function sampleRgba(grid: DemMeasure['grid']): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(grid.width * grid.height * 4)
  for (let i = 0; i < grid.state.length; i++) {
    const colour = SAMPLE_COLOURS[grid.state[i]]
    if (colour) rgba.set(colour, i * 4)
  }
  return rgba
}
