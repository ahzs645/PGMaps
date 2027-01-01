/**
 * A folder of LidarBC LAS/LAZ tiles made into 1 m canopy height models one tile at a time
 * (`tileChm.ts`): which files are tiles, which tiles are neighbours, the ground each tile lends its
 * neighbours over their edges, the record that lets a run resume, and the VRT that mosaics the
 * results.
 *
 * Neighbours are tiles of the same survey and CRS whose extents come within `CHM_NEIGHBOUR_BUFFER_M`.
 * A run first reads each tile's ground within that reach of its neighbours (one pass a tile), then
 * makes each tile's model with its neighbours' ground, so the ground model runs on over every shared
 * edge. A cell straddling two tiles is filled from one of them in the mosaic.
 *
 * No DOM and no network.
 */
import { supportsLazBatch, type ChunkedFile, type NativeBox } from './largeLaz'
import { readPointCloudHeader } from './lasHeader'
import { inspectLas } from './lasInspect'
import { CHM_MAX_HEIGHT_M, CHM_NEIGHBOUR_BUFFER_M, type ChmGrid, type GroundPoints, type TileChmStats } from './tileChm'
import { escapeXml } from '@/lib/escapeXml'

/** Changes when the method does, so a record made by another method is made again. */
export const CHM_METHOD = 'p2r-1m-lidr-v1'
/** Where a run writes, inside the chosen folder. */
export const CHM_OUTPUT_FOLDER = 'chm-1m'

export interface FolderTile {
  /** The file's name, unique in the folder. */
  name: string
  size: number
  lastModified: number
  box: NativeBox
  epsg: number | null
  points: number
  /** The LASzip VLR allows selective chunk decoding. A worker can still fall back. */
  batchLaz?: boolean
  /** LidarBC's map tile, year and UTM zone, read from the name where it follows LidarBC's pattern. */
  lidarBc: LidarBcName | null
}

export interface LidarBcName {
  tile: string
  year: number
  zone: number | null
}

/** `bc_083d047_2_3_4_xyes_8_utm11_2020.laz`, `bc_093g086_4_4_4_xyes_8_utm10_20240713_20240713.laz`. */
export function parseLidarBcName(name: string): LidarBcName | null {
  const m =
    /^bc_(\d{3}[a-p]\d{3}(?:_\d)*)_.*?(?:utm(\d{1,2})_)?((?:19|20)\d{2})(?:\d{4})?(?:_\d{8})?\.(?:laz|las)$/i.exec(name)
  if (!m) return null
  return { tile: m[1].toLowerCase(), year: Number(m[3]), zone: m[2] ? Number(m[2]) : null }
}

/** A tile's extent, CRS and size from its header; the points are not read. */
export async function readFolderTile(file: ChunkedFile & { lastModified: number }): Promise<FolderTile> {
  const inspected = await inspectLas(file)
  const prefix = new Uint8Array(await file.slice(0, 375).arrayBuffer())
  const pointOffset = new DataView(prefix.buffer).getUint32(96, true)
  const metadata = new Uint8Array(await file.slice(0, Math.min(pointOffset, 16 * 1024 * 1024)).arrayBuffer())
  const header = readPointCloudHeader(metadata, { headerOnly: true })
  return {
    name: file.name,
    size: file.size,
    lastModified: file.lastModified,
    box: [header.min[0], header.min[1], header.max[0], header.max[1]],
    epsg: inspected.epsg,
    points: inspected.points,
    batchLaz: supportsLazBatch({ header, metadata }),
    lidarBc: parseLidarBcName(file.name),
  }
}

export const isPointCloudName = (name: string) => /\.(laz|las)$/i.test(name) && !/\.copc\.laz$/i.test(name)

/** The survey a tile belongs to: only tiles of one survey lend each other ground or share a mosaic. */
export function surveyOf(tile: FolderTile) {
  return `${tile.epsg ?? 'unknown'}:${tile.lidarBc?.year ?? 'unknown'}`
}

export const grow = (box: NativeBox, m: number): NativeBox => [box[0] - m, box[1] - m, box[2] + m, box[3] + m]
const overlaps = (a: NativeBox, b: NativeBox) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]

/** Indices of the tiles that reach within `bufferM` of tile `i`, in the same survey. */
export function neighboursOf(tiles: readonly FolderTile[], i: number, bufferM = CHM_NEIGHBOUR_BUFFER_M): number[] {
  const reach = grow(tiles[i].box, bufferM)
  const survey = surveyOf(tiles[i])
  const out: number[] = []
  tiles.forEach((t, j) => {
    if (j !== i && surveyOf(t) === survey && overlaps(reach, t.box)) out.push(j)
  })
  return out
}

/** The boxes inside which tile `i` lends its ground: each neighbour's extent grown by the reach. */
export function lentBoxes(tiles: readonly FolderTile[], i: number, bufferM = CHM_NEIGHBOUR_BUFFER_M): NativeBox[] {
  return neighboursOf(tiles, i, bufferM).map((j) => grow(tiles[j].box, bufferM))
}

/** Ground returns as bytes: a count, then x, y interleaved and z, all little-endian doubles. */
export function encodeGround(points: GroundPoints): Uint8Array {
  const n = points.z.length
  const out = new Uint8Array(8 + 24 * n)
  const view = new DataView(out.buffer)
  view.setFloat64(0, n, true)
  new Float64Array(out.buffer, 8, 2 * n).set(points.xy.subarray(0, 2 * n))
  new Float64Array(out.buffer, 8 + 16 * n, n).set(points.z.subarray(0, n))
  return out
}

export function decodeGround(bytes: Uint8Array): GroundPoints {
  const copy = bytes.byteOffset % 8 ? bytes.slice() : bytes
  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength)
  const n = view.getFloat64(0, true)
  if (!Number.isInteger(n) || n < 0 || copy.byteLength !== 8 + 24 * n) throw Error('A saved edge file is damaged.')
  return {
    xy: new Float64Array(copy.buffer, copy.byteOffset + 8, 2 * n).slice(),
    z: new Float64Array(copy.buffer, copy.byteOffset + 8 + 16 * n, n).slice(),
  }
}

const stemOf = (name: string) => name.replace(/\.(laz|las)$/i, '')

/** File names a tile's outputs take. */
export function outputNames(tile: Pick<FolderTile, 'name'>) {
  const stem = stemOf(tile.name)
  return { tif: `${stem}_chm1m.tif`, record: `${stem}_chm1m.json`, preview: `${stem}_chm1m_preview.png` }
}

/** FNV-1a, enough to tell one file's lent ground from another's. */
function shortHash(text: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(16).padStart(8, '0')
}

/**
 * The file a tile's lent ground is kept in, named for the file and the boxes it was read for, so a
 * changed file or a new neighbour reads it again.
 */
export function edgesName(tile: Pick<FolderTile, 'name' | 'size' | 'lastModified'>, boxes: readonly NativeBox[]) {
  const key = [tile.size, tile.lastModified, ...boxes.map((b) => b.map((v) => v.toFixed(3)).join(','))].join(';')
  return `${stemOf(tile.name)}_edges_${shortHash(key)}.bin`
}

/** What a finished tile records beside its GeoTIFF. */
export interface TileRecord {
  method: typeof CHM_METHOD
  source: { name: string; size: number; lastModified: number }
  epsg: number | null
  grid: Omit<ChmGrid, 'values'>
  /** The neighbours whose ground closed this tile's edges, by file name. */
  neighbours: string[]
  stats: TileChmStats
  /** Cells holding a height, and the highest. */
  filledCells: number
  maxHeightM: number | null
  /** The file format the model was written in (`tiffFormats.ts`); absent before the choice existed. */
  format?: string
  seconds: number
  made: string
}

/** A record still stands for a tile when the method, the file and the neighbours used are the same. */
export function recordIsCurrent(record: unknown, tile: FolderTile, neighbours: readonly string[]): boolean {
  if (!record || typeof record !== 'object') return false
  const r = record as Partial<TileRecord>
  return (
    r.method === CHM_METHOD &&
    r.source?.name === tile.name &&
    r.source.size === tile.size &&
    r.source.lastModified === tile.lastModified &&
    Array.isArray(r.neighbours) &&
    [...r.neighbours].sort().join('\n') === [...neighbours].sort().join('\n')
  )
}

export function gridSummary(values: Float32Array) {
  let filled = 0,
    max = -Infinity
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (v === v) {
      filled++
      if (v > max) max = v
    }
  }
  return { filledCells: filled, maxHeightM: filled ? max : null }
}

/**
 * A GDAL VRT mosaicking finished tiles of one survey. Their grids sit on whole metres in one CRS, so each
 * places at a whole cell offset. By default the last valid source wins. GDAL 3.12+
 * can also keep the highest valid return across tiles using its built-in max function.
 */
export function chmVrt(
  epsg: number,
  tiles: readonly { file: string; grid: Pick<ChmGrid, 'west' | 'north' | 'width' | 'height' | 'cellM'> }[],
  overlap: 'last' | 'max' = 'last',
): string {
  if (!tiles.length) throw Error('No finished tiles to mosaic.')
  const cell = tiles[0].grid.cellM
  if (tiles.some((t) => t.grid.cellM !== cell)) throw Error('Tiles of different cell sizes cannot share one mosaic.')
  const west = Math.min(...tiles.map((t) => t.grid.west)),
    north = Math.max(...tiles.map((t) => t.grid.north))
  const east = Math.max(...tiles.map((t) => t.grid.west + t.grid.width * cell)),
    south = Math.min(...tiles.map((t) => t.grid.north - t.grid.height * cell))
  const width = Math.round((east - west) / cell),
    height = Math.round((north - south) / cell)
  const sources = tiles.map(({ file, grid }) => {
    const x = Math.round((grid.west - west) / cell),
      y = Math.round((north - grid.north) / cell)
    return `    <ComplexSource>
      <SourceFilename relativeToVRT="1">${escapeXml(file)}</SourceFilename>
      <SourceBand>1</SourceBand>
      <SrcRect xOff="0" yOff="0" xSize="${grid.width}" ySize="${grid.height}"/>
      <DstRect xOff="${x}" yOff="${y}" xSize="${grid.width}" ySize="${grid.height}"/>
      <NODATA>nan</NODATA>
    </ComplexSource>`
  })
  const band =
    overlap === 'max'
      ? `<VRTRasterBand dataType="Float32" band="1" subClass="VRTDerivedRasterBand">
    <PixelFunctionType>max</PixelFunctionType>
    <PixelFunctionArguments propagateNoData="false"/>`
      : '<VRTRasterBand dataType="Float32" band="1">'
  return `<VRTDataset rasterXSize="${width}" rasterYSize="${height}">
  <SRS dataAxisToSRSAxisMapping="1,2">EPSG:${epsg}</SRS>
  <GeoTransform>${west}, ${cell}, 0, ${north}, 0, ${-cell}</GeoTransform>
  ${band}
    <Description>Canopy height (m), highest return in each ${cell} m cell above a ground TIN, 0 to ${CHM_MAX_HEIGHT_M} m</Description>
    <NoDataValue>nan</NoDataValue>
${sources.join('\n')}
  </VRTRasterBand>
</VRTDataset>
`
}

export const vrtName = (survey: string) => `chm1m_${survey.replace(/[^0-9a-z]+/gi, '_')}.vrt`
