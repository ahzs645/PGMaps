/**
 * A LiDAR ground file the person added, such as a LidarBC sheet they downloaded: which part of the
 * map it covers, and its heights for one map tile. Only the rows a tile crosses are read, so a
 * 600 MB sheet is never held whole. No DOM and no network: the file is passed in.
 */
import { blobTiff } from '@/lib/geotiffBlob'
import { mercatorToLngLat } from '@/lib/forestry/terrain/terrain'
import { crsDefinition } from '@/lib/geo/projectedCrs'
import { boundsInCrs, crsProjection, windowCorners, type LonLatBounds } from '@/lib/rasterSources/window'
import { cellM, LIDAR_ZOOM, TILE } from './groundTile'

/** A coarser file than this shows no more than the general elevation. */
const COARSEST_M = 10
/** Cells read at once at most. Past it every second, third... cell is taken. */
const MOST_CELLS = 6_000_000

export interface GroundFile {
  name: string
  bounds: LonLatBounds
  cellM: number
  image: Awaited<ReturnType<Awaited<ReturnType<typeof blobTiff>>['getImage']>>
  epsg: number
  corner: [number, number]
  cell: [number, number]
  noData: number | null
}

/** Reads the file's header. Throws in words a person can act on when it is not usable ground. */
export async function openGroundFile(file: Blob, name: string): Promise<GroundFile> {
  const image = await blobTiff(file)
    .then((tiff) => tiff.getImage())
    .catch(() => {
      throw Error('This is not a GeoTIFF. Choose the elevation file, ending in .tif.')
    })
  const keys = image.getGeoKeys() ?? {}
  if (image.getSamplesPerPixel() !== 1) throw Error('This looks like a picture, not heights. Choose a DEM file.')
  const epsg = Number(keys.ProjectedCSTypeGeoKey)
  if (!Number.isInteger(epsg) || epsg === 3857 || !crsDefinition(epsg))
    throw Error('PGMaps cannot place this file. Use one in UTM or BC Albers, as LidarBC’s are.')
  if ((keys.VerticalUnitsGeoKey ?? 9001) !== 9001) throw Error('The heights in this file are not in metres.')
  const [sx, sy] = image.getResolution()
  if (Math.abs(sx) > COARSEST_M)
    throw Error(`This file has ${Math.round(Math.abs(sx))} m cells, no finer than the map.`)
  const [ox, oy] = image.getOrigin()
  // A point-registered raster names its first cell's middle.
  const shift = keys.GTRasterTypeGeoKey === 2 ? 0.5 : 0
  const placed = {
    epsg,
    corner: [ox - shift * sx, oy - shift * sy] as [number, number],
    cell: [sx, sy] as [number, number],
    width: image.getWidth(),
    height: image.getHeight(),
  }
  const corners = windowCorners(placed)
  const [lngs, lats] = [corners.map((c) => c[0]), corners.map((c) => c[1])]
  return {
    ...placed,
    name,
    image,
    cellM: Math.abs(sx),
    noData: image.getGDALNoData(),
    bounds: [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
  }
}

/** The part of a file under one tile at `LIDAR_ZOOM`, read once for every tile in it. */
interface Stretch {
  cells: Float32Array
  width: number
  height: number
  /** The first cell's place in the file, and how many of the file's cells each step is. */
  left: number
  top: number
  every: number
}
/** Stretches kept for each file, about 8 MB apiece. */
const KEPT = 8
const stretches = new WeakMap<GroundFile, Map<string, Promise<Stretch | null>>>()

const tilePlace = (z: number, x: number, y: number) => (col: number, row: number) =>
  mercatorToLngLat((x + col / TILE) / 2 ** z, (y + row / TILE) / 2 ** z)

async function readStretch({ image, epsg, corner, cell, noData }: GroundFile, x: number, y: number) {
  const place = tilePlace(LIDAR_ZOOM, x, y)
  const [sw, ne] = [place(0, TILE), place(TILE, 0)]
  const [x0, y0, x1, y1] = boundsInCrs([sw[0], sw[1], ne[0], ne[1]], epsg)
  const [sx, sy] = cell
  // Two of the tile's cells to spare, so what is averaged at its edge is whole.
  const pad = Math.ceil((2 * cellM(LIDAR_ZOOM, y)) / Math.abs(sx)) + 1
  const left = Math.max(0, Math.floor((x0 - corner[0]) / sx) - pad)
  const right = Math.min(image.getWidth(), Math.ceil((x1 - corner[0]) / sx) + pad)
  const top = Math.max(0, Math.floor((y1 - corner[1]) / sy) - pad)
  const bottom = Math.min(image.getHeight(), Math.ceil((y0 - corner[1]) / sy) + pad)
  if (right - left < 2 || bottom - top < 2) return null
  const every = Math.max(1, Math.ceil(Math.sqrt(((right - left) * (bottom - top)) / MOST_CELLS)))
  const [width, height] = [Math.floor((right - left) / every), Math.floor((bottom - top) / every)]
  const read = (await image.readRasters({
    window: [left, top, left + width * every, top + height * every],
    ...(every > 1 ? { width, height } : {}),
    samples: [0],
    interleave: true,
  })) as unknown as ArrayLike<number>
  const missing = noData === null ? NaN : Math.fround(noData)
  const cells = Float32Array.from(read, (v) => (Math.fround(v) === missing || !(v > -500 && v < 9000) ? NaN : v))
  return { cells, width, height, left, top, every }
}

function stretch(file: GroundFile, x: number, y: number) {
  const kept = stretches.get(file) ?? new Map<string, Promise<Stretch | null>>()
  stretches.set(file, kept)
  const key = `${x}/${y}`
  const read = kept.get(key) ?? readStretch(file, x, y)
  kept.delete(key)
  kept.set(key, read)
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!)
  return read
}

/** The file's heights on the cells of a tile at `LIDAR_ZOOM` or closer, NaN past its edge and where it has none. */
export async function fileHeights(file: GroundFile, z: number, x: number, y: number): Promise<Float32Array | null> {
  const dz = z - LIDAR_ZOOM
  const under = await stretch(file, x >> dz, y >> dz)
  if (!under) return null
  const [sx, sy] = file.cell
  // One cell of the tile can hold many of the file's: their mean, so single bumps do not show as speckle.
  const box = Math.max(1, Math.round(cellM(z, y) / (Math.abs(sx) * under.every)))
  const mean = (c: number, r: number) => {
    if (c < 0 || r < 0 || (c + 1) * box > under.width || (r + 1) * box > under.height) return NaN
    let [sum, count] = [0, 0]
    for (let j = r * box; j < (r + 1) * box; j++)
      for (let i = c * box; i < (c + 1) * box; i++) {
        const v = under.cells[j * under.width + i]
        if (Number.isNaN(v)) continue
        sum += v
        count++
      }
    return count * 2 > box * box ? sum / count : NaN
  }
  const [w, h] = [Math.floor(under.width / box), Math.floor(under.height / box)]
  const means = new Map<number, number>()
  const at = (c: number, r: number) => {
    const key = (r + 1) * (w + 2) + c + 1
    let v = means.get(key)
    if (v === undefined) means.set(key, (v = c < w && r < h ? mean(c, r) : NaN))
    return v
  }
  const projection = crsProjection(file.epsg)
  const place = tilePlace(z, x, y)
  const step = under.every * box
  const out = new Float32Array(TILE * TILE).fill(NaN)
  let any = false
  for (let r = 0; r < TILE; r++)
    for (let c = 0; c < TILE; c++) {
      const [px, py] = projection.forward([...place(c + 0.5, r + 0.5)])
      const u = ((px - file.corner[0]) / sx - under.left) / step - 0.5
      const v = ((py - file.corner[1]) / sy - under.top) / step - 0.5
      if (u < -1 || v < -1 || u > w || v > h) continue
      const [c0, r0] = [Math.floor(u), Math.floor(v)]
      const [a, b] = [u - c0, v - r0]
      const height =
        (at(c0, r0) * (1 - a) + at(c0 + 1, r0) * a) * (1 - b) + (at(c0, r0 + 1) * (1 - a) + at(c0 + 1, r0 + 1) * a) * b
      out[r * TILE + c] = height
      any ||= !Number.isNaN(height)
    }
  return any ? out : null
}
