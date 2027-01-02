import proj4 from 'proj4'
import { projectionDefinition } from '@/lib/geo/projectedCrs'
import type { CorePoints } from '../inventory/corePoints'
import type { ReturnFields } from '../inventory/returnFields'
import type { InventoryData } from '../inventory/types'
import { SEMANTIC_NAMES } from '../comparisons/neuralData'
import { REVELSTOKE, type SurveyId } from './overview/related/surveys'
import { hydrateSourceVoxels, type SourceVoxelsData, type SourceVoxelSummary } from './columns/sourceGrid'
import type { SurveyRasters } from './rasters/products'
import { pairTiles, TILE_SIZE_M, type PlotTile, type TilePair } from './tileMetrics'

/** Local coordinates in metres. Keep point identity separate from array position and from model labels. */
export interface Segmentation {
  id: string
  label: string
  instance: Int32Array
  semantic?: Uint8Array
  classes?: string[]
  species?: Uint8Array
  probability?: Float32Array
  score?: Float32Array
  /** Display groups are independent of segment IDs. Group zero is background. */
  colorId?: Uint16Array
}
export interface ExtraField {
  name: string
  values: Float64Array
}
export type Coordinates = [number, number, number]
export interface Cloud {
  id: string
  label: string
  origin: [number, number]
  crs: number
  /** User-opened files use only observed fields. Absolute Z is displayed relative to the file minimum. */
  local?: {
    normalized: boolean
    originZ: number
    segments: boolean
    withheld: number
    format: number
    /** Read from a COPC file: the displayed returns are its coarsest levels, not an even sample. */
    copc?: boolean
    potree?: boolean
    /** Deepest complete local level, zero for the root. */
    potreeDepth?: number
    /** Ground convention selected for the local Potree models. Negative IDs are always unassigned. */
    potreeGroundId?: 0 | -1
    /** Rows read from intersecting octree nodes before the optional detail crop. */
    potreeScanned?: number
    /** Preserve the original display transform when refining a spatial subset. */
    potreeRgbDivisor?: 1 | 256 | 257
    rawScanAngle?: boolean
    rgbBits?: 8 | 16
  }
  gpsTime?: Float64Array
  userData?: Uint8Array
  classificationFlags?: Uint8Array
  pointSource?: Uint16Array
  scanAngle?: Float32Array
  infrared?: Uint16Array
  /** Other numbers a file keeps for each return, by the file's own names. */
  extras?: ExtraField[]
  /** Scan angles of a built-in plot are in degrees. A file says so itself (`local.rawScanAngle`). */
  scanDegrees?: boolean
  size: number
  sourceCount: number
  source: string
  ids: Uint32Array
  positions: Float32Array
  /** Optional full-precision local XY for grids and exports at near-boundary coordinates. */
  xy?: Float64Array
  heightRange: [number, number]
  elevation?: Float64Array
  rgb?: Uint8Array
  intensity?: Uint16Array
  classification?: Uint8Array
  returnNumber?: Uint8Array
  numberOfReturns?: Uint8Array
  models: Segmentation[]
  tiles?: TilePair[]
  rasters?: SurveyRasters
  voxels?: SourceVoxelsData
  tileIds?: Uint8Array
  detailTile?: number
}

interface SurveyProducts {
  rasters?: SurveyRasters
  voxels?: {
    schema: 'revelstoke-voxels-v1' | 'nazko-voxels-v1'
    dataset: number
    crs: string
    summary: SourceVoxelSummary
    entries: number[]
    coverage: string
  }
}

export interface NazkoPreview extends SurveyProducts {
  schema: 'nazko-preview-v2'
  sourceCount: number
  origin: [number, number]
  points: number[][]
  tiles: { fm: PlotTile[]; sat: PlotTile[] }
}
export interface RevelstokePreview extends SurveyProducts {
  schema: 'revelstoke-preview-v1'
  dataset: 3792 | 3793
  sourceCount: number
  origin: [number, number]
  crs: 'EPSG:26911'
  size: 80
  tiles?: { fm: PlotTile[]; sat: PlotTile[] }
  points: number[][]
}
export const NAZKO = 'nazko'
export const NAZKO_COUNT = 199717
export const NAZKO_SOURCE = 20327256
const NAZKO_SURVEY = { id: NAZKO, label: 'Nazko forest', crs: 3005, source: '10.5281/zenodo.16413742' }

/** A cloud without trees has one model all the same, with this ID and nothing assigned. */
export const NO_TREES = 'source'
export const hasTrees = ({ local, models }: Pick<Cloud, 'local' | 'models'>) =>
  local ? local.segments : models[0]?.id !== NO_TREES

export const pointAt = (cloud: Cloud, i: number): Coordinates => [
  cloud.positions[i * 3],
  cloud.positions[i * 3 + 1],
  cloud.positions[i * 3 + 2],
]

function idsAndHeights(rows: number[][], id: number, z: number) {
  const ids = new Uint32Array(rows.length)
  let min = Infinity,
    max = -Infinity
  const seen = new Set<number>()
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (!Number.isSafeInteger(r[id]) || r[id] < 0 || r[id] > 0xffffffff || seen.has(r[id]))
      throw Error('Invalid or duplicate source return')
    seen.add(r[id])
    ids[i] = r[id]
    min = Math.min(min, r[z])
    max = Math.max(max, r[z])
  }
  return { ids, heightRange: [min, max] as [number, number] }
}

export function nazkoCloud(data: NazkoPreview, detailTile?: number): Cloud {
  const { origin, points } = data
  if (
    data.schema !== 'nazko-preview-v2' ||
    data.sourceCount !== NAZKO_SOURCE ||
    !Array.isArray(points) ||
    (detailTile === undefined ? points.length !== NAZKO_COUNT : points.length < 1 || points.length > 200000)
  )
    throw Error('Unexpected Nazko sample or source count')
  const tiles = pairTiles(data.tiles, 5)
  if (
    !origin?.every(Number.isFinite) ||
    origin.length !== 2 ||
    Math.abs(tiles[0].fm.tile_xmin - origin[0]) > 1e-5 ||
    Math.abs(tiles[0].fm.tile_ymin - origin[1]) > 1e-5
  )
    throw Error('The point cloud and tile grid have different origins')
  return previewCloud(data, { ...NAZKO_SURVEY, size: 100, tiles, detailTile })
}

/** Verified detail rows rebased to a picked square. Whole-plot products have different bounds. */
export function nazkoFocusCloud(origin: [number, number], size: 5 | 10, points: number[][]): Cloud {
  if (!points.length) throw Error('No Nazko detail returns in this square.')
  return previewCloud(
    { schema: 'nazko-preview-v2', sourceCount: NAZKO_SOURCE, origin, points },
    { ...NAZKO_SURVEY, size },
  )
}

export function revelstokeCloud(data: RevelstokePreview, id: SurveyId): Cloud {
  const record = REVELSTOKE[id]
  if (
    data.schema !== 'revelstoke-preview-v1' ||
    data.dataset !== Number(id) ||
    data.sourceCount !== record.count ||
    data.crs !== 'EPSG:26911' ||
    data.size !== 80 ||
    data.origin?.length !== 2 ||
    data.origin[0] !== 402050 ||
    data.origin[1] !== 5693542 ||
    !Array.isArray(data.points) ||
    data.points.length !== (id === '3792' ? 162146 : 84865)
  )
    throw Error('Unexpected Revelstoke survey, coordinate frame or preview size')
  const tiles = data.tiles ? pairTiles(data.tiles, 4) : undefined
  if (
    tiles &&
    (Math.abs(tiles[0].fm.tile_xmin - data.origin[0]) > 1 || Math.abs(tiles[0].fm.tile_ymin - data.origin[1]) > 1)
  )
    throw Error('The structural grid does not cover this survey.')
  return previewCloud(data, {
    id,
    tiles,
    label: 'Revelstoke · ' + record.stage,
    size: data.size,
    crs: 26911,
    source: '10.5281/zenodo.16413783',
  })
}

/** Keep the half-metre bin of source coordinates when rounding for WebGL.
 * The immediately preceding float is used only if ordinary rounding crosses a bin boundary. */
const scalar = new Float32Array(1)
const bits = new Uint32Array(scalar.buffer)
export function gridCoordinate(value: number) {
  const rounded = Math.fround(value)
  if (Math.floor(rounded * 2) === Math.floor(value * 2)) return rounded
  scalar[0] = rounded
  bits[0] += rounded > 0 ? -1 : 1
  return scalar[0]
}

/** Both reviewed products preserve the same first 20 columns, including the original source index. */
function previewCloud(
  data: Omit<NazkoPreview, 'tiles'> | RevelstokePreview,
  survey: Pick<Cloud, 'id' | 'label' | 'crs' | 'size' | 'source' | 'tiles' | 'detailTile'>,
): Cloud {
  const { origin, points } = data
  const { tiles, detailTile, size } = survey
  const revelstoke = data.schema === 'revelstoke-preview-v1'
  const product = data.voxels
  if (product) {
    const { grid, point_accounting: accounting } = product.summary
    if (
      product.coverage !== 'unknown-where-unobserved' ||
      product.schema !== (revelstoke ? 'revelstoke-voxels-v1' : 'nazko-voxels-v1') ||
      product.dataset !== (revelstoke ? data.dataset : 3794) ||
      product.crs !== 'EPSG:' + survey.crs ||
      accounting.read !== data.sourceCount ||
      grid.width !== (revelstoke ? 159 : 201) ||
      grid.height !== grid.width ||
      grid.transform[0] !== (revelstoke ? 402050 : 1163610.5) ||
      grid.transform[3] !== (revelstoke ? 5693622 : 886189) ||
      grid.transform[1] !== 0.5
    )
      throw Error('The source voxel grid does not match this survey')
  }
  const voxels = product ? hydrateSourceVoxels(product.summary, product.entries) : undefined
  // Structural grids and display rasters have distinct origins. A return on an internal
  // edge belongs to the cell beginning there. Nazko XY is already relative to its tile grid.
  const offsetX = revelstoke && tiles ? tiles[0].fm.tile_xmin - origin[0] : 0
  const offsetY = revelstoke && tiles ? tiles[0].fm.tile_ymin - origin[1] : 0
  const side = size / TILE_SIZE_M
  const xy = new Float64Array(points.length * 2)
  const unsigned = (v: number, max: number) => Number.isInteger(v) && v >= 0 && v <= max
  const positions = new Float32Array(points.length * 3),
    rgb = new Uint8Array(positions.length),
    tileIds = tiles ? new Uint8Array(points.length) : undefined
  for (let i = 0; i < points.length; i++) {
    const r = points[i]
    if (
      !Array.isArray(r) ||
      r.length !== 27 ||
      !r.every(Number.isFinite) ||
      r[0] < 0 ||
      r[1] < 0 ||
      r[0] >= size ||
      r[1] >= size ||
      r[3] >= data.sourceCount ||
      r[2] < -1 ||
      r[2] > (revelstoke ? 31 : 21) ||
      !unsigned(r[4], 255) ||
      !unsigned(r[5], 255) ||
      !unsigned(r[6], 255) ||
      !unsigned(r[7], 65535) ||
      !unsigned(r[8], 255) ||
      !unsigned(r[9], 15) ||
      !unsigned(r[10], 15) ||
      !unsigned(r[11], 0x7fffffff) ||
      !unsigned(r[12], 0x7fffffff) ||
      !unsigned(r[13], 255) ||
      !unsigned(r[14], 255) ||
      !unsigned(r[15], 255) ||
      !unsigned(r[16], 255) ||
      !unsigned(r[21], 65535) ||
      !unsigned(r[22], 255) ||
      !Number.isInteger(r[23]) ||
      r[23] < -32768 ||
      r[23] > 32767 ||
      !unsigned(r[24], 255) ||
      !unsigned(r[25], 65535) ||
      !unsigned(r[26], 65535) ||
      r[17] < 0 ||
      r[17] > 1 ||
      r[18] < 0 ||
      r[18] > 1 ||
      r[19] < -1 ||
      r[19] > (revelstoke ? 1.01 : 1)
    )
      throw Error('Invalid return in the ' + survey.label + ' preview')
    const offset = i * 3
    xy[i * 2] = r[0]
    xy[i * 2 + 1] = r[1]
    positions[offset] = gridCoordinate(r[0])
    positions[offset + 1] = gridCoordinate(r[1])
    positions[offset + 2] = gridCoordinate(r[2])
    rgb[offset] = r[4]
    rgb[offset + 1] = r[5]
    rgb[offset + 2] = r[6]
    if (tileIds) {
      const column = Math.floor((r[0] - offsetX) / TILE_SIZE_M)
      const row = Math.floor((r[1] - offsetY) / TILE_SIZE_M)
      if (column < 0 || row < 0 || column >= side || row >= side) throw Error('Return outside the structural tile grid')
      tileIds[i] = 1 + column + side * row
    }
  }
  if (detailTile !== undefined && tileIds?.some((tile) => tile !== detailTile))
    throw Error('A return falls outside the selected detail tile')
  const model = (id: 'fm' | 'sat'): Segmentation => {
    const k = id === 'fm' ? 1 : 0
    return {
      id,
      label: k ? 'ForestMamba' : 'SegmentAnyTree',
      // In these two products, zero means no assigned instance. Never infer assignment from semantic class.
      instance: Int32Array.from(points, (p) => (p[11 + k] === 0 ? -1 : p[11 + k])),
      semantic: Uint8Array.from(points, (p) => p[13 + k]),
      classes: k ? ['Ground', 'Wood', 'Leaf'] : ['Non-vegetation', 'Vegetation'],
      species: Uint8Array.from(points, (p) => p[15 + k]),
      probability: Float32Array.from(points, (p) => (p[15 + k] === 255 ? NaN : p[17 + k])),
      colorId: Uint16Array.from(points, (p) => p[25 + k]),
      score: k ? Float32Array.from(points, (p) => (p[19] < 0 ? NaN : p[19])) : undefined,
    }
  }
  return {
    ...idsAndHeights(points, 3, 2),
    ...survey,
    ...(data.rasters && { rasters: data.rasters }),
    ...(voxels && { voxels }),
    sourceCount: data.sourceCount,
    origin,
    positions,
    xy,
    rgb,
    ...(tileIds && { tileIds }),
    gpsTime: Float64Array.from(points, (p) => p[20]),
    pointSource: Uint16Array.from(points, (p) => p[21]),
    userData: Uint8Array.from(points, (p) => p[22]),
    scanAngle: Float32Array.from(points, (p) => p[23]),
    classificationFlags: Uint8Array.from(points, (p) => p[24]),
    models: [model('fm'), model('sat')],
    intensity: Uint16Array.from(points, (p) => p[7]),
    classification: Uint8Array.from(points, (p) => p[8]),
    returnNumber: Uint8Array.from(points, (p) => p[9]),
    numberOfReturns: Uint8Array.from(points, (p) => p[10]),
  }
}

/** The core coordinates were rounded to eight decimal degrees on export. Reproject before calculating distances. */
export function inventoryCloud(
  core: CorePoints,
  data: Pick<InventoryData, 'source_sha256' | 'run_id' | 'support'>,
  chunk: string,
  recorded?: ReturnFields,
): Cloud {
  const cell = data.support.features.find((f) => f.properties?.id === chunk)
  if (
    !cell ||
    !core.points.length ||
    core.chunk !== chunk ||
    core.source_sha256 !== data.source_sha256 ||
    core.run_id !== data.run_id ||
    core.points.length !== cell.properties?.returns
  )
    throw Error('Core identity, analysis run or return count mismatch')
  const project = proj4('EPSG:4326', projectionDefinition(3157))
  const corner = project.forward(cell.geometry.coordinates[0][0])
  const origin: [number, number] = [Math.round(corner[0]), Math.round(corner[1])]
  const positions = new Float32Array(core.points.length * 3)
  core.points.forEach(([lon, lat, , h], i) => {
    const [e, n] = project.forward([lon, lat])
    const x = e - origin[0],
      y = n - origin[1]
    if (!Number.isFinite(x + y + h) || Math.min(x, y) < -0.01 || Math.max(x, y) > 50.01)
      throw Error('Return outside inventory core')
    // Source XY is in millimetres or finer. Keep round-trip projection precision and never snap a point to a grid cell.
    positions[i * 3] = x
    positions[i * 3 + 1] = y
    positions[i * 3 + 2] = h
  })
  const models: Segmentation[] = []
  for (const [id, label, index] of [
    ['sat', 'SegmentAnyTree', 5],
    ['forainet', 'ForAINet', 6],
    ['fora-fixed', 'FORA fixed', 9],
    ['fora-variable', 'FORA variable', 10],
  ] as const) {
    // Here -1 is unassigned and 0 is a real, local segment ID.
    const instance = Int32Array.from(core.points, (p) => p[index])
    if (index > 6 && !instance.some((v) => v >= 0)) continue
    const semantic =
      id === 'sat' || id === 'forainet'
        ? { semantic: Uint8Array.from(core.points, (p) => p[index + 2]), classes: SEMANTIC_NAMES[id] }
        : {}
    models.push({ id, label, instance, ...semantic })
  }
  return {
    ...idsAndHeights(core.points, 4, 3),
    id: chunk,
    label: 'BC core ' + chunk,
    size: 50,
    source: core.source_sha256,
    sourceCount: core.points.length,
    crs: 3157,
    origin,
    positions,
    elevation: Float64Array.from(core.points, (p) => p[2]),
    ...(recorded && { ...recorded, scanDegrees: true }),
    models,
  }
}
