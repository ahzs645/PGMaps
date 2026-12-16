/** Terrain adapters keep the source resolution, datum and missing-data footprint explicit. */
import proj4 from 'proj4'
import { loadElevationGrid, type TileDecoder } from '@/lib/forestry/terrain/demLoader'
import { demResolutionMeters, demTileRange, type Bounds } from '@/lib/forestry/terrain/terrain'
import { localRasterResolution, rasterProjection } from '@/lib/forestry/terrain/localRaster'
import type { LocalRaster } from '@/lib/forestry/terrain/localRaster'
import { METRIC_CRS, readSourceGrid, type SourceGrid } from '@/lib/lidar/sourceGrids'
import { PUBLISHED_LIDAR_SAMPLE_BASE, ROAD_DESIGN_DEPLOYMENT } from './deployment'
import { alignmentLength, offsetCoordinate, positionAt } from './engine'
import { requireScenarioTerrain } from './scenarioCoverage'
import type {
  Alignment,
  Coordinate,
  RoadProject,
  RoadSettings,
  RoadTemplate,
  TerrainMetadata,
  TerrainSource,
} from './types'
import { parseTerrainPreparation, type TerrainPreparationRecord } from './terrainPreparation'
import {
  boxRing,
  cropChosen,
  cropTiles,
  describeCrop,
  footprintPolygons,
  projectCropChoice,
  type PointCloudCropChoice,
} from './pointCloudCrop'
import { analysisTin, tinGround, tinTerrainSource, type TinData, type TinGround } from './tinGround'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'

export const DEFAULT_TEMPLATE: RoadTemplate = {
  leftWidth: 3,
  rightWidth: 3,
  crossfallPercent: 3,
  cutSlope: 0.75,
  fillSlope: 1.5,
  ditchWidth: 1,
  ditchDepth: 0.5,
  surfaceDepth: 0.25,
}
export const DEFAULT_ROAD_SETTINGS: RoadSettings = {
  stationInterval: 10,
  crossSectionHalfWidth: 35,
  maxGradePercent: 12,
  minRadius: 25,
  cutRate: 12,
  fillRate: 8,
  surfacingRate: 40,
  clearingRate: 1.5,
  shrinkFactor: 0.9,
}
export const MAX_ROAD_RASTER_CELLS = 4_194_304
export const DEMO_ORIGIN: Coordinate = [-122.72, 53.89]
export const DEMO_BOUNDS: Bounds = [-122.731, 53.884, -122.689, 53.907]
/**
 * The LiDAR sample's published home: what a project records, whichever copy the checksum-verified bytes
 * were read from (`lidarSampleBases`).
 */
export const LIDAR_BASE = PUBLISHED_LIDAR_SAMPLE_BASE
export const LIDAR_SOURCE_SHA256 = 'f5246f351e8d5923bf8a5dfddc0753032dbe8cb6e687ae58818cc701cb398ecf'
const DEMO_METADATA: TerrainMetadata = {
  kind: 'demo',
  name: 'Synthetic training hillside near Prince George',
  resolutionM: 1,
  verticalReference: 'Synthetic metres; no survey or real-world vertical datum',
  epsg: 4326,
}

function xy(lon: number, lat: number): [number, number] {
  return [(lon - DEMO_ORIGIN[0]) * 111195 * Math.cos((DEMO_ORIGIN[1] * Math.PI) / 180), (lat - DEMO_ORIGIN[1]) * 111195]
}
function demoCoordinate(x: number, y: number): Coordinate {
  return [DEMO_ORIGIN[0] + x / (111195 * Math.cos((DEMO_ORIGIN[1] * Math.PI) / 180)), DEMO_ORIGIN[1] + y / 111195]
}
export const demoTerrain: TerrainSource = {
  elevationAt(lon, lat) {
    if (
      !Number.isFinite(lon + lat) ||
      lon < DEMO_BOUNDS[0] ||
      lon > DEMO_BOUNDS[2] ||
      lat < DEMO_BOUNDS[1] ||
      lat > DEMO_BOUNDS[3]
    )
      return NaN
    const [x, y] = xy(lon, lat)
    return (
      685 +
      0.052 * x +
      0.037 * y +
      5 * Math.sin(x / 155) +
      3 * Math.cos(y / 130) -
      7 * Math.exp(-(((x - 540) / 65) ** 2))
    )
  },
}

function exampleAlignment(
  id: string,
  name: string,
  coords: Coordinate[],
  source: TerrainSource,
  color: string,
): Alignment {
  const alignment: Alignment = {
    id,
    name,
    color,
    points: coords.map((coordinate, i) => ({
      id: `${id}-p${i}`,
      coordinate,
      radiusM: i > 0 && i < coords.length - 1 ? 30 : 0,
    })),
    vertical: [],
    template: { ...DEFAULT_TEMPLATE },
    overrides: [],
  }
  const length = alignmentLength(alignment),
    last = source.elevationAt(...coords[coords.length - 1])
  // Initialize a reviewable grade, then keep PVIs independent of subsequent terrain/plan edits.
  const stations = [0, length * 0.24, length * 0.5, length * 0.76, Math.max(0, length - 65), length]
  const controls = stations.map((chainage, i) => ({
    id: `${id}-v${i}`,
    chainage,
    elevation:
      i === stations.length - 2
        ? last - 0.5
        : source.elevationAt(...positionAt(alignment, chainage).coordinate) +
          (i > 0 && i < stations.length - 2 ? 0.5 : 0),
    curveLength: i > 0 && i < stations.length - 1 ? 40 : 0,
  }))
  if (controls.every((p) => Number.isFinite(p.elevation))) alignment.vertical = controls
  alignment.overrides = [
    {
      id: `${id}-turnout`,
      name: 'Passing turnout',
      kind: 'turnout',
      start: Math.min(200, length * 0.2),
      end: Math.min(260, length * 0.3),
      taper: 10,
      side: 'left',
      extraWidth: 4,
    },
    {
      id: `${id}-landing`,
      name: 'Terminal landing',
      kind: 'landing',
      start: Math.max(0, length - 60),
      end: length,
      taper: 12,
      side: 'left',
      extraWidth: 9,
    },
  ]
  return alignment
}

/**
 * A straight 300 m road across `centre`, so a new project on new terrain has something to drag
 * or replace (a project always holds at least one road). It follows the ground until PVIs are added.
 */
export function starterAlignment(centre: Coordinate, lengthM = 300): Alignment {
  const id = crypto.randomUUID()
  return {
    id,
    name: 'First road · drag its ends',
    color: '#d97706',
    points: [270, 90].map((bearing, i) => ({
      id: `${id}-p${i}`,
      coordinate: offsetCoordinate(centre, bearing, lengthM / 2),
      radiusM: 0,
    })),
    vertical: [],
    template: { ...DEFAULT_TEMPLATE },
    overrides: [],
  }
}

export function createDemoProject(): RoadProject {
  const coords = [
    [0, 0],
    [210, 100],
    [430, 180],
    [580, 320],
    [810, 410],
    [1050, 560],
    [1270, 620],
  ].map(([x, y]) => demoCoordinate(x, y))
  const main = exampleAlignment('demo-main', 'Hillside access · training', coords, demoTerrain, '#d97706')
  const alternative = exampleAlignment(
    'demo-contour',
    'Contour alternative · training',
    [
      [0, 0],
      [180, 180],
      [380, 300],
      [650, 390],
      [860, 570],
      [1100, 650],
      [1270, 620],
    ].map(([x, y]) => demoCoordinate(x, y)),
    demoTerrain,
    '#2563eb',
  )
  const landing = coords[coords.length - 1]
  return {
    schema: 'pgmaps-road-project-v1',
    name: 'Hillside access · synthetic training project',
    activeAlignmentId: main.id,
    alignments: [main, alternative],
    terrain: { ...DEMO_METADATA },
    settings: { ...DEFAULT_ROAD_SETTINGS },
    context: [
      {
        id: 'demo-stream',
        name: 'Synthetic drainage',
        kind: 'stream',
        geometry: {
          type: 'LineString',
          coordinates: [
            demoCoordinate(540, -250),
            demoCoordinate(520, 200),
            demoCoordinate(570, 650),
            demoCoordinate(520, 1050),
          ],
        },
      },
      {
        id: 'demo-existing',
        name: 'Synthetic existing road',
        kind: 'existing-road',
        geometry: {
          type: 'LineString',
          coordinates: [demoCoordinate(-150, -250), demoCoordinate(0, 0), demoCoordinate(60, 260)],
        },
      },
      {
        id: 'demo-harvest',
        name: 'Synthetic harvest block · planning example',
        kind: 'harvest',
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              demoCoordinate(1100, 570),
              demoCoordinate(1420, 570),
              demoCoordinate(1420, 850),
              demoCoordinate(1100, 850),
              demoCoordinate(1100, 570),
            ],
          ],
        },
      },
      {
        id: 'demo-avoid',
        name: 'Synthetic review area',
        kind: 'avoid',
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              demoCoordinate(700, 200),
              demoCoordinate(950, 200),
              demoCoordinate(950, 330),
              demoCoordinate(700, 330),
              demoCoordinate(700, 200),
            ],
          ],
        },
      },
    ],
    cables: [
      {
        id: 'demo-cable-1',
        name: 'Landing D-line · geometric screen',
        start: landing,
        end: demoCoordinate(950, 940),
        startHeight: 18,
        endHeight: 8,
        deflectionPercent: 5,
      },
    ],
  }
}

export function roadProjection(epsg: number) {
  if (epsg === 3979)
    return proj4(
      'EPSG:4326',
      '+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',
    )
  return epsg === 3157 ? proj4('EPSG:4326', METRIC_CRS) : rasterProjection(epsg)
}

/**
 * Grid coordinates for engineering exports: the terrain's own projected CRS when it has one,
 * otherwise WGS84 UTM for the zone at `at` (EPSG:326xx north, 327xx south).
 */
export function exportGrid(metadata: TerrainMetadata, at: Coordinate) {
  if (metadata.epsg && metadata.epsg !== 4326) {
    const projection = roadProjection(metadata.epsg)
    return {
      epsg: metadata.epsg,
      toGrid: (c: Coordinate) => projection.forward([...c]) as [number, number],
      toLonLat: (xy: [number, number]) => projection.inverse([...xy]) as Coordinate,
    }
  }
  return localMetricGrid(at)
}

/** Local ground-metre analysis grid; Web Mercator metres distort distances and drainage areas. */
export function localMetricGrid(at: Coordinate) {
  const zone = Math.max(1, Math.min(60, Math.floor((at[0] + 180) / 6) + 1)),
    south = at[1] < 0
  const projection = proj4(
    'EPSG:4326',
    `+proj=utm +zone=${zone}${south ? ' +south' : ''} +datum=WGS84 +units=m +no_defs`,
  )
  return {
    epsg: (south ? 32700 : 32600) + zone,
    toGrid: (c: Coordinate) => projection.forward([...c]) as [number, number],
    toLonLat: (xy: [number, number]) => projection.inverse([...xy]) as Coordinate,
  }
}

/** Validate before decoding/sampling project-embedded cells; never reinterpret unknown CRS. */
export function validateRoadRaster(raw: unknown): LocalRaster {
  const r = raw as LocalRaster
  if (
    !r ||
    r.kind !== 'terrain' ||
    !Number.isInteger(r.width) ||
    !Number.isInteger(r.height) ||
    r.width < 2 ||
    r.height < 2 ||
    r.width * r.height > MAX_ROAD_RASTER_CELLS ||
    !Array.isArray(r.values) ||
    r.values.length !== r.width * r.height ||
    !Array.isArray(r.origin) ||
    r.origin.length !== 2 ||
    !Array.isArray(r.pixelSize) ||
    r.pixelSize.length !== 2 ||
    ![...r.origin, ...r.pixelSize].every(Number.isFinite) ||
    r.pixelSize[0] <= 0 ||
    r.pixelSize[1] >= 0 ||
    typeof r.name !== 'string' ||
    r.name.length > 200 ||
    typeof r.id !== 'string' ||
    r.id.length > 100 ||
    typeof r.verticalReference !== 'string' ||
    !r.verticalReference.trim() ||
    r.verticalReference.length > 300 ||
    typeof r.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(r.sha256) ||
    r.values.some((v) => v !== null && (!Number.isFinite(v) || v < -12000 || v > 12000))
  )
    throw Error(
      'Invalid terrain raster: use a north-up, metre-valued GeoTIFF with at most 4,194,304 cells and its vertical datum.',
    )
  roadProjection(r.epsg)
  return {
    id: r.id,
    name: r.name,
    kind: 'terrain',
    epsg: r.epsg,
    origin: [...r.origin],
    pixelSize: [...r.pixelSize],
    width: r.width,
    height: r.height,
    values: r.values.slice(),
    acquired: typeof r.acquired === 'string' ? r.acquired.slice(0, 100) : '',
    verticalReference: r.verticalReference.trim(),
    sha256: r.sha256,
  }
}

export function rasterSource(r: LocalRaster): TerrainSource {
  const projection = roadProjection(r.epsg)
  return {
    elevationAt(lon, lat) {
      const [x, y] = projection.forward([lon, lat])
      let col = (x - r.origin[0]) / r.pixelSize[0],
        row = (y - r.origin[1]) / r.pixelSize[1]
      // Projection round trips can move an exact edge centre by a few nanometres.
      // Admit only floating-point fuzz, never extrapolate the outer half-pixel.
      const tolerance = 1e-6
      if (
        !Number.isFinite(col + row) ||
        col < -tolerance ||
        row < -tolerance ||
        col > r.width - 1 + tolerance ||
        row > r.height - 1 + tolerance
      )
        return NaN
      col = Math.min(r.width - 1, Math.max(0, col))
      row = Math.min(r.height - 1, Math.max(0, row))
      const c = Math.min(r.width - 2, Math.floor(col)),
        q = Math.min(r.height - 2, Math.floor(row)),
        u = col - c,
        v = row - q
      const values = [
        r.values[q * r.width + c],
        r.values[q * r.width + c + 1],
        r.values[(q + 1) * r.width + c],
        r.values[(q + 1) * r.width + c + 1],
      ]
      if (values.some((n) => n === null || !Number.isFinite(n))) return NaN
      return values[0]! * (1 - u) * (1 - v) + values[1]! * u * (1 - v) + values[2]! * (1 - u) * v + values[3]! * u * v
    },
  }
}

export function parseTerrainReferenceSurfaces(
  raw: unknown,
  expectedVerticalReference?: string,
): NonNullable<TerrainMetadata['referenceSurfaces']> {
  if (!Array.isArray(raw) || raw.length > 12) throw Error('Keep at most twelve named analytical reference surfaces.')
  const ids = new Set<string>()
  let cells = 0
  return raw.map((value) => {
    const r = value as NonNullable<TerrainMetadata['referenceSurfaces']>[number]
    if (
      !r ||
      typeof r.id !== 'string' ||
      !r.id ||
      r.id.length > 120 ||
      ids.has(r.id) ||
      typeof r.name !== 'string' ||
      !r.name ||
      r.name.length > 200
    )
      throw Error('Invalid analytical reference surface.')
    const raster = validateRoadRaster(r.raster)
    if (expectedVerticalReference !== undefined && raster.verticalReference.trim() !== expectedVerticalReference.trim())
      throw Error(
        `Analytical reference surface ${r.name} has a different vertical datum. Convert it explicitly before using it with this terrain.`,
      )
    cells += raster.values.length
    ids.add(r.id)
    if (cells > MAX_ROAD_RASTER_CELLS)
      throw Error('Named reference surfaces exceed 4,194,304 total cells; remove an unneeded snapshot or crop terrain.')
    return { id: r.id, name: r.name, raster }
  })
}
export function terrainReferenceSurfaces(metadata: TerrainMetadata): Record<string, TerrainSource> {
  return Object.fromEntries(
    (metadata.referenceSurfaces ?? []).map((s) => {
      if (s.raster.verticalReference.trim() !== metadata.verticalReference.trim())
        throw Error(
          `Analytical reference surface ${s.name} has a different vertical datum. Convert it explicitly before using it with this terrain.`,
        )
      return [s.id, rasterSource(s.raster)]
    }),
  )
}

function sourceGridTerrain(grid: SourceGrid): TerrainSource {
  const projection = roadProjection(3157)
  return {
    elevationAt(lon, lat) {
      const [x, y] = projection.forward([lon, lat])
      let col = (x - grid.bounds[0]) / grid.resolution - 0.5,
        row = (grid.bounds[3] - y) / grid.resolution - 0.5
      const tolerance = 1e-6
      if (
        !Number.isFinite(col + row) ||
        col < -tolerance ||
        row < -tolerance ||
        col > grid.width - 1 + tolerance ||
        row > grid.height - 1 + tolerance
      )
        return NaN
      col = Math.min(grid.width - 1, Math.max(0, col))
      row = Math.min(grid.height - 1, Math.max(0, row))
      const c = Math.min(grid.width - 2, Math.floor(col)),
        r = Math.min(grid.height - 2, Math.floor(row)),
        u = col - c,
        v = row - r
      const values = [
        grid.values[r * grid.width + c],
        grid.values[r * grid.width + c + 1],
        grid.values[(r + 1) * grid.width + c],
        grid.values[(r + 1) * grid.width + c + 1],
      ]
      if (values.some((n) => !Number.isFinite(n) || n === grid.noData)) return NaN
      return values[0] * (1 - u) * (1 - v) + values[1] * u * (1 - v) + values[2] * (1 - u) * v + values[3] * u * v
    },
  }
}

/** Indexed TINs by the kept TIN object: an undo or reopen of the same terrain does not index it again. */
const indexedTins = new WeakMap<TinData, TinGround>()
/**
 * The ground analysis reads on an embedded grid: RoadEng's own TIN at its facets where the terrain
 * keeps one (`tinGround.ts`), else the grid read bilinearly.
 */
function embeddedGround(metadata: TerrainMetadata, raster: LocalRaster): TerrainSource {
  const tin = analysisTin(metadata)
  if (!tin) return rasterSource(raster)
  let ground = indexedTins.get(tin)
  if (!ground) indexedTins.set(tin, (ground = tinGround(tin)))
  const projection = roadProjection(raster.epsg)
  return tinTerrainSource(ground, (lonLat) => projection.forward(lonLat))
}

const loaded = new Map<string, { source: TerrainSource; bounds: Bounds }>()
const terrainKey = (m: TerrainMetadata) => `${m.kind}:${m.sha256 ?? `${m.sourceUrl ?? ''}:${m.name}:${m.resolutionM}`}`
export function terrainFromMetadata(metadata: TerrainMetadata): TerrainSource | null {
  if (metadata.kind === 'demo') return demoTerrain
  if (metadata.raster) return embeddedGround(metadata, validateRoadRaster(metadata.raster))
  if (metadata.kind === 'geotiff' && (metadata.epsg !== 3157 || metadata.resolutionM !== 1)) return null
  return loaded.get(terrainKey(metadata))?.source ?? null
}
export function terrainBounds(metadata: TerrainMetadata): Bounds | null {
  if (metadata.kind === 'demo') return [...DEMO_BOUNDS]
  if (metadata.raster) {
    const r = metadata.raster,
      project = roadProjection(r.epsg)
    const corners = [
      [r.origin[0], r.origin[1]],
      [r.origin[0] + (r.width - 1) * r.pixelSize[0], r.origin[1]],
      [r.origin[0], r.origin[1] + (r.height - 1) * r.pixelSize[1]],
      [r.origin[0] + (r.width - 1) * r.pixelSize[0], r.origin[1] + (r.height - 1) * r.pixelSize[1]],
    ].map((p) => project.inverse(p))
    return [
      Math.min(...corners.map((p) => p[0])),
      Math.min(...corners.map((p) => p[1])),
      Math.max(...corners.map((p) => p[0])),
      Math.max(...corners.map((p) => p[1])),
    ]
  }
  return loaded.get(terrainKey(metadata))?.bounds ?? null
}
function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Terrain loading cancelled', 'AbortError')
}
/** Shared raster reads may serve another view; cancel this consumer without disturbing that cache. */
function abortable<T>(task: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return task
  checkAbort(signal)
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException('Terrain loading cancelled', 'AbortError'))
    signal.addEventListener('abort', abort, { once: true })
    task.then(
      (value) => {
        signal.removeEventListener('abort', abort)
        resolve(value)
      },
      (error) => {
        signal.removeEventListener('abort', abort)
        reject(error)
      },
    )
  })
}

/** Restore the recorded bytes, not whatever a later publication calls its current DTM. */
export async function loadTerrainMetadata(metadata: TerrainMetadata, signal?: AbortSignal): Promise<TerrainSource> {
  checkAbort(signal)
  const ready = terrainFromMetadata(metadata)
  if (ready) return ready
  if (metadata.kind === 'regional')
    throw Error('Reload regional terrain for the alignment extent; this project does not embed those tiles.')
  const url = metadata.sourceUrl ? new URL(metadata.sourceUrl) : null
  if (
    metadata.kind !== 'geotiff' ||
    metadata.epsg !== 3157 ||
    metadata.resolutionM !== 1 ||
    !metadata.sha256 ||
    !/^[a-f0-9]{64}$/.test(metadata.sha256) ||
    !url ||
    url.protocol !== 'https:' ||
    url.pathname !== new URL('dtm-1m.tif', LIDAR_BASE).pathname ||
    url.username ||
    url.password
  )
    throw Error('This project needs its original terrain GeoTIFF re-imported; no substitute terrain has been loaded.')
  const grid = await readLidarSample(
    [...new Set([...lidarSampleBases(), new URL('.', url).href])],
    (base) => abortable(readSourceGrid(base, 'dtm-1m.tif', metadata.sha256!), signal),
    signal,
  )
  const source = sourceGridTerrain(grid),
    projection = roadProjection(3157)
  const corners = [
    [grid.bounds[0], grid.bounds[1]],
    [grid.bounds[0], grid.bounds[3]],
    [grid.bounds[2], grid.bounds[1]],
    [grid.bounds[2], grid.bounds[3]],
  ].map((p) => projection.inverse(p))
  const bounds: Bounds = [
    Math.min(...corners.map((p) => p[0])),
    Math.min(...corners.map((p) => p[1])),
    Math.max(...corners.map((p) => p[0])),
    Math.max(...corners.map((p) => p[1])),
  ]
  loaded.set(terrainKey(metadata), { source, bounds })
  return source
}

/**
 * Where the LiDAR sample is read, in order: this site's own copy below its base, then the
 * deployment's mirror (`VITE_ROAD_DESIGN_LIDAR_MIRROR`, PGMaps' published copy by default).
 */
export function lidarSampleBases(): string[] {
  const local =
    typeof location === 'undefined'
      ? null
      : new URL(`${import.meta.env.BASE_URL}data/lidar-analysis/bc-093g086/`, location.origin).href
  return [...new Set([local, ROAD_DESIGN_DEPLOYMENT.lidarSampleMirror].filter((at): at is string => !!at))]
}

/** Runs `read` on each base in turn, keeping the first that answers; the last failure is the one reported. */
async function readLidarSample<T>(bases: string[], read: (base: string) => Promise<T>, signal?: AbortSignal) {
  let failure: unknown = new Error('No LiDAR sample location is configured.')
  for (const base of bases) {
    try {
      const value = await read(base)
      checkAbort(signal)
      return value
    } catch (error) {
      checkAbort(signal)
      failure = error
    }
  }
  throw failure
}

export async function loadLidarTerrain(
  signal?: AbortSignal,
  onProgress?: (message: string) => void,
): Promise<{ metadata: TerrainMetadata; source: TerrainSource; alignments?: Alignment[] }> {
  checkAbort(signal)
  onProgress?.('Reading the published LiDAR terrain manifest…')
  async function manifest(at: string) {
    const replies = await Promise.all([
      fetch(new URL('checksums.json', at), { signal }),
      fetch(new URL('summary.json', at), { signal }),
    ])
    if (replies.some((r) => !r.ok)) throw Error('Published LiDAR products are not available on this host.')
    return Promise.all(replies.map((r) => r.json())) as Promise<
      [Record<string, { sha256: string }>, { source_sha256?: string }]
    >
  }
  const { base, value } = await readLidarSample(
    lidarSampleBases(),
    async (at) => ({ base: at, value: await manifest(at) }),
    signal,
  )
  const [checksums, summary] = value
  const hash = checksums['dtm-1m.tif']?.sha256
  if (summary.source_sha256 !== LIDAR_SOURCE_SHA256 || !hash || !/^[a-f0-9]{64}$/.test(hash))
    throw Error('LiDAR source or terrain checksum does not match the documented BC tile.')
  checkAbort(signal)
  onProgress?.('Loading and verifying the native 1 m bare-earth DTM…')
  const grid = await abortable(readSourceGrid(base, 'dtm-1m.tif', hash), signal)
  checkAbort(signal)
  const source = sourceGridTerrain(grid),
    projection = roadProjection(3157)
  const corners = [
    [grid.bounds[0], grid.bounds[1]],
    [grid.bounds[0], grid.bounds[3]],
    [grid.bounds[2], grid.bounds[1]],
    [grid.bounds[2], grid.bounds[3]],
  ].map((p) => projection.inverse(p))
  const bounds: Bounds = [
    Math.min(...corners.map((p) => p[0])),
    Math.min(...corners.map((p) => p[1])),
    Math.max(...corners.map((p) => p[0])),
    Math.max(...corners.map((p) => p[1])),
  ]
  const metadata: TerrainMetadata = {
    kind: 'geotiff',
    name: 'BC 093G086 · classified-ground LiDAR DTM · 1 m (July 2024)',
    resolutionM: 1,
    epsg: 3157,
    verticalReference: 'CGVD2013 (CGG2013), EPSG:6647; metres',
    // The bytes are checked against the pinned checksum wherever they were read (this site's copy,
    // a mirror, a local http dev server), so the project records the published location.
    sourceUrl: new URL('dtm-1m.tif', LIDAR_BASE).href,
    sha256: hash,
  }
  loaded.set(terrainKey(metadata), { source, bounds })
  // A transparent example alignment on the real terrain, not a surveyed or optimized road. The
  // line was picked from the DTM so that no no-data cell lies within 60 m of it (sections stay
  // complete at any reach up to that) and the ground grade over 50 m stays under 8 %, so a new
  // user sees a whole road rather than gaps. Moving it means checking both again.
  const coords: Coordinate[] = [
    [0.3656, 0.9122],
    [0.3595, 0.7081],
    [0.3838, 0.5863],
    [0.3353, 0.4502],
    [0.3322, 0.4037],
    [0.2928, 0.2676],
  ].map(
    ([u, v]) =>
      projection.inverse([
        grid.bounds[0] + (grid.bounds[2] - grid.bounds[0]) * u,
        grid.bounds[1] + (grid.bounds[3] - grid.bounds[1]) * v,
      ]) as Coordinate,
  )
  const alignment = exampleAlignment(
    'lidar-example',
    'Draft alignment on real LiDAR · review required',
    coords,
    source,
    '#d97706',
  )
  // Re-check every publication: a new DTM must not leave the initial road's sections over no-data.
  requireScenarioTerrain([alignment], source, DEFAULT_ROAD_SETTINGS.crossSectionHalfWidth)
  onProgress?.('Native 1 m LiDAR terrain ready; unsupported cells remain missing.')
  return { metadata, source, alignments: [alignment] }
}

/** What a terrain import cannot take from its files and has to be told. */
export interface TerrainImportNeeds {
  /**
   * Point clouds that carry no CRS, with the header extent so the numbers can be checked against a
   * zone, and the CRS the other files of the same import state, when some do.
   */
  crs?: {
    files: string[]
    bounds: [minX: number, minY: number, maxX: number, maxY: number]
    suggestedEpsg?: number
    /**
     * What is being placed. An alignment (a LandXML or RoadEng design) is offered every UTM zone
     * across Canada, and the open terrain's CRS is never preselected for it.
     */
    subject?: 'point-cloud' | 'alignment' | 'drawing'
  }
  /** A CAD drawing whose units are not a length, or not ones its CRS can take: what its coordinates are in. */
  units?: { files: string[]; stated: string | null }
  /** Files whose elevations name no vertical datum. */
  verticalDatum?: { files: string[] }
  /**
   * A GeoTIFF too large to read whole (`ownDem.ts`): which part to read and at what cells. The view
   * and the roads are in the file's projection, where the import knows them.
   */
  window?: {
    file: string
    info: import('./ownDem').OwnDemInfo
    view?: [number, number]
    roads?: import('./ownDem').Box
    suggested: import('./ownDem').OwnDemWindowChoice
  }
}
export interface TerrainImportAnswers {
  /** The CRS of point clouds that carry none. Never overrides a CRS a file states. */
  epsg?: number
  verticalReference?: string
  /** Metres per drawing unit, as the person stated it for a drawing that asked. */
  unitM?: number
  /** The part of a large GeoTIFF to read, and its cells. */
  window?: import('./ownDem').OwnDemWindowChoice
}
/**
 * A terrain import stopped to ask. It is an error only until someone answers: `needs` says what to
 * ask for, and the import runs again with the answers.
 */
export class TerrainImportQuestion extends Error {
  readonly needs: TerrainImportNeeds
  constructor(message: string, needs: TerrainImportNeeds) {
    super(message)
    this.name = 'TerrainImportQuestion'
    this.needs = needs
  }
}
/**
 * Every projected CRS terrain, point clouds and alignments are accepted in (`projectedCrsDefinition`):
 * BC Albers, NAD83(CSRS) UTM 7–16N, NAD83 UTM 1–23N and WGS84 UTM 1–60 north and south. British
 * Columbia's come first.
 */
export const PROJECTED_CRS_CHOICES: ReadonlyArray<{ epsg: number; label: string }> = [
  { epsg: 3157, label: 'EPSG:3157 · NAD83(CSRS) / UTM zone 10N' },
  { epsg: 3005, label: 'EPSG:3005 · NAD83 / BC Albers' },
  ...[
    [7, 3154],
    [8, 3155],
    [9, 3156],
    [11, 2955],
    [12, 2956],
    [13, 2957],
    [14, 3158],
    [15, 3159],
    [16, 3160],
  ].map(([zone, epsg]) => ({ epsg, label: `EPSG:${epsg} · NAD83(CSRS) / UTM zone ${zone}N` })),
  ...Array.from({ length: 23 }, (_, i) => i + 1).map((zone) => ({
    epsg: 26900 + zone,
    label: `EPSG:${26900 + zone} · NAD83 / UTM zone ${zone}N`,
  })),
  ...Array.from({ length: 60 }, (_, i) => i + 1).map((zone) => ({
    epsg: 32600 + zone,
    label: `EPSG:${32600 + zone} · WGS84 / UTM zone ${zone}N`,
  })),
  ...Array.from({ length: 60 }, (_, i) => i + 1).map((zone) => ({
    epsg: 32700 + zone,
    label: `EPSG:${32700 + zone} · WGS84 / UTM zone ${zone}S`,
  })),
]
/** The CRSs a point cloud that states none can be given. */
export const POINT_CLOUD_CRS_CHOICES = PROJECTED_CRS_CHOICES
/** The CRSs an alignment that states none can be placed in. */
export const ALIGNMENT_CRS_CHOICES = PROJECTED_CRS_CHOICES
/**
 * Runs a terrain import, asking for whatever its files do not state and running it again with the
 * answers. `attempt` throws {@link TerrainImportQuestion} to ask; `ask` resolves to null when the
 * person cancels, and the import then resolves to null with nothing changed.
 */
export async function importTerrainWithAnswers<T>(
  attempt: (answers: TerrainImportAnswers) => Promise<T>,
  ask: (needs: TerrainImportNeeds) => Promise<TerrainImportAnswers | null>,
  given: TerrainImportAnswers = {},
): Promise<T | null> {
  let answers = given
  // Each round answers what the last one asked, so two rounds cover a file missing both.
  for (let round = 0; round < 4; round++) {
    try {
      return await attempt(answers)
    } catch (error) {
      if (!(error instanceof TerrainImportQuestion)) throw error
      const reply = await ask(error.needs)
      if (!reply) return null
      answers = { ...answers, ...reply }
    }
  }
  throw Error('The terrain import kept asking for the same details. Check the files and try again.')
}

/**
 * Imports a bare-earth GeoTIFF. A file too large to read whole (`readsByWindow`: over 4,194,304 cells
 * or 64 MB) is read by window instead (`ownDem.ts`): the import asks which part and at what cells
 * (`TerrainImportNeeds.window`), with the datum when that is missing too, and the terrain records the
 * file so more of it can be read later.
 */
export async function loadRaster(
  file: File,
  verticalReference: string,
  large: {
    window?: import('./ownDem').OwnDemWindowChoice
    where?: import('./ownDemImport').OwnDemWhere
    signal?: AbortSignal
  } = {},
): Promise<{ metadata: TerrainMetadata; source: TerrainSource; summary?: string }> {
  // The header alone says whether the file is read whole; a file this reader cannot open is left to
  // the whole read below, which says why.
  const ownDem = await import('./ownDemImport')
  const header = await ownDem.readOwnDemHeader(file).catch(() => null)
  const { readsByWindow } = await import('./ownDem')
  if (header && readsByWindow(header)) {
    const datum = verticalReference.trim()
    if (!datum || !large.window)
      throw new TerrainImportQuestion(
        `${file.name} is too large to read whole: choose the part to read${datum ? '' : ' and state its vertical datum'}.`,
        {
          window: ownDem.ownDemWindowNeed(header, large.where ?? {}),
          ...(datum ? {} : { verticalDatum: { files: [file.name] } }),
        },
      )
    if (datum.length > 300) throw Error('Shorten the vertical datum to at most 300 characters.')
    return ownDem.readOwnDem(file, header, large.window, large.where ?? {}, datum, large.signal)
  }
  if (!verticalReference.trim())
    throw new TerrainImportQuestion(
      `${file.name} does not say what its elevations are measured from. State its vertical datum to import it.`,
      { verticalDatum: { files: [file.name] } },
    )
  if (verticalReference.trim().length > 300) throw Error('Shorten the vertical datum to at most 300 characters.')
  if (file.size > 64_000_000) throw Error('Crop the terrain GeoTIFF first; the file limit is 64 MB.')
  const bytes = await file.arrayBuffer(),
    { fromArrayBuffer } = await openGeoTiffModule(),
    image = await (await fromArrayBuffer(bytes)).getImage()
  const width = image.getWidth(),
    height = image.getHeight(),
    keys = image.getGeoKeys()
  if (width < 2 || height < 2 || width * height > MAX_ROAD_RASTER_CELLS)
    throw Error('Use a GeoTIFF with 2–4,194,304 native cells, or a projected one in metres, which is read by window.')
  if (image.getSamplesPerPixel() !== 1) throw Error('Use a single-band bare-earth terrain elevation GeoTIFF.')
  if (image.fileDirectory.ModelTransformation)
    throw Error('Reproject a rotated raster to a north-up GeoTIFF before importing.')
  const epsg = Number(keys.ProjectedCSTypeGeoKey ?? keys.GeographicTypeGeoKey)
  roadProjection(epsg)
  if (keys.VerticalUnitsGeoKey && keys.VerticalUnitsGeoKey !== 9001)
    throw Error('Convert elevation values to metres before importing.')
  if (epsg !== 4326 && keys.ProjLinearUnitsGeoKey && keys.ProjLinearUnitsGeoKey !== 9001)
    throw Error('Convert projected horizontal coordinates to metres before importing.')
  const origin = image.getOrigin(),
    size = image.getResolution(),
    tiepoint = image.fileDirectory.ModelTiepoint,
    shift = keys.GTRasterTypeGeoKey === 2 ? 0 : 0.5
  // getOrigin returns the model coordinate of the tiepoint, which need not be pixel (0, 0).
  if (tiepoint?.length === 6) {
    origin[0] -= tiepoint[0] * size[0]
    origin[1] -= tiepoint[1] * size[1]
  }
  const rasterValues = await image.readRasters({ samples: [0], interleave: true }),
    declaredNoData = image.getGDALNoData(),
    // The ASCII tag can have more precision than its Float32 pixels. Compare in the
    // sample's representation so a rounded sentinel cannot become a deep terrain pit.
    noData =
      declaredNoData !== null && rasterValues instanceof Float32Array ? Math.fround(declaredNoData) : declaredNoData
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
  const raster = validateRoadRaster({
    id: `terrain-${sha256.slice(0, 16)}`,
    name: file.name.slice(0, 200),
    kind: 'terrain',
    epsg,
    origin: [origin[0] + size[0] * shift, origin[1] + size[1] * shift],
    pixelSize: [size[0], size[1]],
    width,
    height,
    values: Array.from(rasterValues as ArrayLike<number>, (v) => (!Number.isFinite(v) || v === noData ? null : v)),
    acquired: '',
    verticalReference: verticalReference.trim(),
    sha256,
  })
  const latitude = roadProjection(epsg).inverse(raster.origin)[1]
  const metadata: TerrainMetadata = {
    kind: 'geotiff',
    name: raster.name,
    resolutionM: localRasterResolution(raster, latitude),
    epsg,
    verticalReference: raster.verticalReference,
    sha256,
    raster,
  }
  return { metadata, source: rasterSource(raster) }
}

export interface PointCloudImport {
  additionalFiles?: File[]
  /** The CRS of a cloud that carries none, as the person stated it. A file's own CRS always wins. */
  assumedEpsg?: number
  /** Full-density corridor around WGS84 source line; 0 or omitted disables preservation. */
  preserveCorridorM?: number
  preservePath?: Coordinate[]
  /**
   * Keep only the points in these areas or the road's corridor (`preservePath`) before thinning
   * (`pointCloudCrop.ts`). Every file is still decoded whole.
   */
  crop?: PointCloudCropChoice
  /**
   * What the crop kept, once every file is read and before the surface is built: MultiPolygon
   * coordinates (WGS84) of the cells kept in all (`kept`, margin included) and inside the crop.
   */
  onCrop?: (report: {
    kept: Coordinate[][][]
    inside: Coordinate[][][]
    areaM2: number
    insideAreaM2: number
    message: string
  }) => void
  /** Each tile's stated extent (WGS84) and whether the crop reaches it, before any point is read. */
  onTiles?: (tiles: Array<{ name: string; touches: boolean; ring: Coordinate[]; areaM2: number }>) => void
  retainTin?: boolean
  /** Run the ground filter: 'auto' only when the cloud has no ground-classified points. */
  classify: boolean | 'auto'
  /** Cell mean of the ground points, or a TIN of them that honours `breaklines`. */
  surface: 'mean' | 'tin'
  /** GeoJSON lines (WGS84) whose vertices and segments the TIN must keep. */
  breaklines?: unknown
  /**
   * Keep vegetation evidence for road finding from the unthinned returns (on unless false). It is
   * kept for this session under the terrain's checksum (`vegetationEvidenceStore.ts`).
   */
  vegetationEvidence?: boolean
  onProgress?: (message: string) => void
  signal?: AbortSignal
}

/**
 * A LAS or LAZ point cloud as terrain. A worker decodes it (LAZ through whitebox-wasm), classifies
 * ground when asked, and grids the ground points to about 1 m: as a cell mean with short gaps
 * filled, or as a TIN, which can carry breaklines and leaves gaps wider than its edge limit
 * missing. The grid then behaves like an imported GeoTIFF.
 */
export async function loadLas(
  file: File,
  verticalReference: string,
  options: PointCloudImport = { classify: 'auto', surface: 'mean' },
): Promise<{ metadata: TerrainMetadata; source: TerrainSource; summary: string }> {
  const files = [file, ...(options.additionalFiles ?? [])]
  const road = (options.preservePath ?? []).map((p) => [p[0], p[1]] as [number, number])
  // With a crop, nothing is read whole up front: the headers come from each file's first bytes,
  // and only what the crop reaches is read later (`pointCloudCropRead.ts`).
  const cropping = cropChosen(options.crop, road.length)
  if (files.length > 12 || (!cropping && files.reduce((s, f) => s + f.size, 0) > 1_000_000_000))
    throw Error('Crop the point clouds first; combine at most 12 files / 1 GB total.')
  let bytes: ArrayBuffer | null = null,
    additionalBytes: ArrayBuffer[] = []
  let headers: import('@/lib/lidar/lasHeader').PointCloudHeader[]
  if (cropping) {
    const { readHeaderSlice } = await import('./pointCloudCropRead')
    headers = await Promise.all(files.map(readHeaderSlice))
  } else {
    bytes = await file.arrayBuffer()
    additionalBytes = await Promise.all(files.slice(1).map((f) => f.arrayBuffer()))
    const { readPointCloudHeader } = await import('./pointCloud')
    headers = [bytes, ...additionalBytes].map((b) => readPointCloudHeader(new Uint8Array(b)))
  }
  const header = headers[0]
  const named = (indices: number[]) => indices.map((i) => files[i].name)
  const all = headers.map((_, i) => i)
  // Files that state a CRS must agree; files that state none take the one the person entered.
  const stated = all.filter((i) => headers[i].epsg !== null)
  const unstated = all.filter((i) => headers[i].epsg === null)
  if (new Set(stated.map((i) => headers[i].epsg)).size > 1)
    throw Error(
      `These point clouds are in different CRSs (${stated.map((i) => `${files[i].name}: EPSG:${headers[i].epsg}`).join(', ')}). Combine files that share one CRS.`,
    )
  if (new Set(headers.map((h) => h.verticalEpsg)).size > 1)
    throw Error(
      `These point clouds name different vertical datums (${headers.map((h, i) => `${files[i].name}: ${h.verticalEpsg ? `EPSG:${h.verticalEpsg}` : 'none'}`).join(', ')}). Combine files that share one.`,
    )
  const fileEpsg = stated.length ? headers[stated[0]].epsg : null
  const assumed = options.assumedEpsg ?? null
  if (assumed !== null) roadProjection(assumed)
  if (fileEpsg !== null) roadProjection(fileEpsg)
  if (fileEpsg !== null && assumed !== null && fileEpsg !== assumed)
    throw Error(
      `${files[stated[0]].name} states EPSG:${fileEpsg}, not the EPSG:${assumed} entered. Import again and enter EPSG:${fileEpsg} for the files without a CRS, or leave them out.`,
    )
  const vertical = verticalReference.trim() || (header.verticalEpsg ? `EPSG:${header.verticalEpsg}; metres` : '')
  // A LAS header is the whole story, but whitebox may still find a LAZ's CRS where the header
  // keys have none. A LAZ alone therefore waits for the worker's read (`breaklinesFor` below);
  // it is asked about up front only alongside a question that has to be asked anyway.
  const unstatedLas = unstated.filter((i) => !headers[i].compressed)
  const askCrs = assumed === null && unstated.length > 0 && (unstatedLas.length > 0 || stated.length > 0 || !vertical)
  const crsNeed = (indices: number[]): NonNullable<TerrainImportNeeds['crs']> => ({
    files: named(indices),
    bounds: [
      Math.min(...indices.map((i) => headers[i].min[0])),
      Math.min(...indices.map((i) => headers[i].min[1])),
      Math.max(...indices.map((i) => headers[i].max[0])),
      Math.max(...indices.map((i) => headers[i].max[1])),
    ],
    ...(fileEpsg !== null ? { suggestedEpsg: fileEpsg } : {}),
  })
  const several = (indices: number[]) =>
    indices.length === 1
      ? files[indices[0]].name
      : `${indices.length} point clouds (${files[indices[0]].name} and others)`
  if (askCrs || !vertical)
    throw new TerrainImportQuestion(
      askCrs && !vertical
        ? `${several(unstated)} state neither a CRS nor a vertical datum. State both to import.`
        : askCrs
          ? `${several(unstated)} ${unstated.length === 1 ? 'has' : 'have'} no CRS in the header. State the EPSG code to import.`
          : `${several(all)} ${all.length === 1 ? 'does' : 'do'} not name a vertical datum. State it to import.`,
      {
        ...(askCrs ? { crs: crsNeed(unstated) } : {}),
        ...(!vertical ? { verticalDatum: { files: named(all) } } : {}),
      },
    )
  const knownEpsg = fileEpsg ?? assumed
  const preserve =
    options.preserveCorridorM && options.preservePath?.length
      ? {
          corridor: {
            points: options.preservePath.map((p) => {
              if (knownEpsg === null)
                throw Error(
                  'Keeping the road corridor at full density needs the CRS before the cloud is read. Set the corridor to 0, or import the LAZ once to state its CRS.',
                )
              return roadProjection(knownEpsg).forward([...p]) as [number, number]
            }),
            halfWidthM: options.preserveCorridorM,
          },
        }
      : undefined
  if (cropping && knownEpsg === null)
    throw Error(
      'Cropping needs the CRS before the cloud is read. Turn the crop off, or import the LAZ once to state its CRS.',
    )
  const crop =
    knownEpsg === null
      ? undefined
      : projectCropChoice(options.crop, road, (p) => roadProjection(knownEpsg).forward([...p]) as [number, number])
  // Which tiles the crop reaches, from their headers, before any point is read; only those are read.
  let cropRead: Awaited<ReturnType<typeof import('./pointCloudCropRead').readCroppedTiles>> | null = null
  let tilesLine = ''
  if (crop && knownEpsg !== null) {
    const tiles = cropTiles(
      headers.map((h, i) => ({ name: files[i].name, min: h.min, max: h.max, points: h.points })),
      crop,
    )
    const back = roadProjection(knownEpsg)
    options.onTiles?.(
      tiles.map((t) => ({
        name: t.name,
        touches: t.touches,
        ring: boxRing(t.box).map((p) => back.inverse(p) as Coordinate),
        areaM2: (t.box[2] - t.box[0]) * (t.box[3] - t.box[1]),
      })),
    )
    const touched = tiles.filter((t) => t.touches)
    if (!touched.length)
      throw Error(
        `The crop reaches none of ${tiles.length === 1 ? files[0].name : `the ${tiles.length} tiles`}. Check the area against the tiles drawn on the plan.`,
      )
    const missed = tiles.filter((t) => !t.touches)
    tilesLine =
      `The crop reaches ${touched.length} of ${tiles.length} tile${tiles.length === 1 ? '' : 's'}` +
      (missed.length ? ` (not read: ${missed.map((t) => t.name).join(', ')})` : '') +
      `; they cover ${(touched.reduce((a, t) => a + (t.box[2] - t.box[0]) * (t.box[3] - t.box[1]), 0) / 10_000).toFixed(1)} ha.`
    options.onProgress?.(`${tilesLine} Reading only the crop's reach…`)
    const { readCroppedTiles } = await import('./pointCloudCropRead')
    cropRead = await readCroppedTiles(files, tiles, crop, { signal: options.signal, onProgress: options.onProgress })
    if (!cropRead.buffers.length)
      throw Error(
        `No point of the ${touched.length === 1 ? 'tile' : `${touched.length} tiles`} it reaches lies within the crop.`,
      )
    ;[bytes, ...additionalBytes] = cropRead.buffers
  }
  if (!bytes) throw Error('No point-cloud bytes to import.')
  // The files the surface is made from: with a crop, only the tiles it read.
  const readFiles = cropRead ? cropRead.sourceFiles.map((i) => files[i]) : files
  const tinSurface = options.surface === 'tin' && options.breaklines ? await import('./tinSurface') : null
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
  const sourceHashes = [
    sha256,
    ...(await Promise.all(
      additionalBytes.map(async (b) =>
        Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), (v) =>
          v.toString(16).padStart(2, '0'),
        ).join(''),
      ),
    )),
  ]
  const terrainHash = await hashPreparation({
    sources: sourceHashes,
    classify: options.classify,
    surface: options.surface,
    preserve,
    retainTin: options.retainTin ?? false,
    breaklines: options.breaklines ?? null,
    // Absent without a crop, so an uncropped import keeps its terrain id.
    ...(crop ? { crop } : {}),
    // The same bytes in another stated CRS are different terrain.
    ...(unstated.length && assumed !== null ? { assumedEpsg: assumed } : {}),
  })
  const { runPointCloudWorker } = await import('./pointCloudClient')
  let cropLine = ''
  const stages = { reading: 'Reading points', classifying: 'Classifying ground', gridding: 'Building the surface' }
  // The header and hash are read; the bytes move to the worker rather than being copied, and are
  // detached from here on. Breaklines are projected once the worker reports the CRS it read, so a
  // LAZ whose CRS only whitebox finds gets them in that CRS, and a cloud with none is refused
  // before the ground filter runs.
  const result = await runPointCloudWorker(bytes, {
    additionalBytes,
    vegetation: options.vegetationEvidence !== false,
    classify: options.classify,
    preserve,
    ...(crop ? { crop } : {}),
    // A tile read in chunks is rewritten without CRS records it kept only in extended VLRs; the
    // CRS its header stated (or the person entered) goes with it.
    ...(assumed !== null ? { assumedEpsg: assumed } : cropRead && knownEpsg !== null ? { assumedEpsg: knownEpsg } : {}),
    surface: {
      method: options.surface,
      cellM: 1,
      maxCells: MAX_ROAD_RASTER_CELLS,
      gapCells: 3,
      preserve,
      retainTin: options.retainTin,
    },
    transfer: true,
    breaklinesFor: (epsg) => {
      // The worker has read every file: a LAZ with no CRS even there is asked about now.
      if (epsg === null)
        throw new TerrainImportQuestion(
          `${several(unstated)} ${unstated.length === 1 ? 'has' : 'have'} no CRS the reader could find. State the EPSG code to import.`,
          { crs: crsNeed(unstated) },
        )
      if (assumed !== null && epsg !== assumed)
        throw Error(
          `${files[0].name} states EPSG:${epsg}, not the EPSG:${assumed} entered. Import it again without entering a CRS.`,
        )
      const projection = roadProjection(epsg)
      return tinSurface
        ? tinSurface.readBreaklines(
            options.breaklines,
            (lon, lat) => projection.forward([lon, lat]) as [number, number],
          )
        : []
    },
    signal: options.signal,
    onCrop: (report) => {
      // The footprint is in the cloud's CRS, which the worker has read by now.
      const back = knownEpsg === null ? null : roadProjection(knownEpsg)
      cropLine = describeCrop(
        { ...report, areaM2: report.footprint.areaM2 },
        cropRead !== null && cropRead.tiles.every((t) => t.method !== 'whole'),
      )
      options.onProgress?.(`${cropLine} Building the surface…`)
      const wgs = (rings: Array<Array<[number, number]>>) =>
        footprintPolygons(rings).map((polygon) =>
          polygon.map((ring) => ring.map((p) => back!.inverse(p) as Coordinate)),
        )
      if (back)
        options.onCrop?.({
          kept: wgs(report.footprint.rings),
          inside: wgs(report.insideFootprint.rings),
          areaM2: report.footprint.areaM2,
          insideAreaM2: report.insideFootprint.areaM2,
          message: cropLine,
        })
    },
    onProgress: (stage, done, total) =>
      options.onProgress?.(`${stages[stage]}${total > 1 ? ` · ${done} of ${total} tiles` : ''}…`),
  })
  const epsg = result.cloud.epsg
  if (epsg === null) throw Error(`${files[0].name} came back from the reader without a CRS. Import it again.`)
  // Vegetation evidence stays in this session, keyed by the terrain it was imported with.
  let vegetationLine = ''
  if (result.vegetation) {
    const { keepVegetationEvidence } = await import('./vegetationEvidenceStore')
    const { describeVegetationEvidence } = await import('./vegetationEvidence')
    keepVegetationEvidence(terrainHash, result.vegetation)
    vegetationLine =
      'evidence' in result.vegetation
        ? `kept in the importing browser session only: ${describeVegetationEvidence(result.vegetation.evidence.info)}`
        : `not kept: ${result.vegetation.refused}`
  }
  const projection = roadProjection(epsg)
  const grid = result.surface!.grid
  // Where the CRS and the datum came from, for the summary: a stated value is the person's claim.
  const crsEntered = unstated.length > 0 && fileEpsg === null && assumed !== null
  const datumEntered = !!verticalReference.trim()
  const raster = validateRoadRaster({
    id: `terrain-${terrainHash.slice(0, 16)}`,
    name: `${readFiles.length > 1 ? `${readFiles.length} point-cloud sources` : readFiles[0].name.slice(0, 160)} · ground ${options.surface === 'tin' ? 'TIN' : 'mean'} ${grid.cellM.toFixed(2)} m`,
    kind: 'terrain',
    epsg,
    origin: grid.origin,
    pixelSize: grid.pixelSize,
    width: grid.width,
    height: grid.height,
    values: grid.values,
    acquired: '',
    verticalReference: vertical.slice(0, 300),
    sha256: terrainHash,
  })
  const latitude = projection.inverse(raster.origin)[1]
  const metadata: TerrainMetadata = {
    kind: 'geotiff',
    name: raster.name,
    resolutionM: localRasterResolution(raster, latitude),
    epsg,
    verticalReference: raster.verticalReference,
    sha256: terrainHash,
    raster,
    preparation: {
      operation: 'point-cloud',
      // With a crop, the tiles it read: each hash is of the points read within the crop's reach.
      sources: readFiles.map((f, i) => ({
        name: f.name.slice(0, 200),
        sha256: sourceHashes[i],
        epsg,
        verticalReference: raster.verticalReference,
      })),
      method: `${result.classifiedBy ?? 'source classes'} / ${options.surface}`,
      parameters: {
        classify: String(options.classify),
        surface: options.surface,
        preserveCorridorM: options.preserveCorridorM ?? 0,
        preservedPoints: result.cloud.preservedPoints ?? 0,
        ...(crop && result.cloud.crop
          ? {
              cropCorridorM: crop.corridor?.halfWidthM ?? 0,
              cropAreas: crop.polygons?.length ?? 0,
              cropAreaName: (options.crop?.areaName ?? '').slice(0, 200),
              cropUpslopeMarginM: crop.upslopeMarginM ?? 0,
              cropDecodedPoints: result.cloud.crop.total,
              cropInsidePoints: result.cloud.crop.inside,
              cropMarginPoints: result.cloud.crop.margin,
              cropSummary: `${cropLine} ${tilesLine}`.trim().slice(0, 1000),
              cropRead: cropRead
                ? cropRead.tiles
                    .map((t) => `${t.name.slice(0, 60)}: ${t.method}`)
                    .join('; ')
                    .slice(0, 1000)
                : 'whole files',
            }
          : {}),
        cellM: grid.cellM,
        gapCells: options.surface === 'mean' ? 3 : 0,
        breaklinesSha256: options.breaklines ? await hashPreparation(options.breaklines) : '',
        // The import summary, kept so it can be read after its notice has gone (`pointCloudImportSummary`).
        groundPoints: result.summary.ground,
        points: result.cloud.count,
        sourcePoints: result.cloud.sourceCount,
        classes: result.summary.byClass.map((c) => `${c.cls}:${c.count}`).join(' '),
        extent: result.cloud.bounds.map((v) => v.toFixed(2)).join(' '),
        gridWidth: grid.width,
        gridHeight: grid.height,
        missingCells: grid.width * grid.height - grid.values.filter((v) => v !== null).length,
        crsSource: crsEntered ? 'entered' : 'file',
        verticalSource: datumEntered ? 'entered' : 'file',
        ...(vegetationLine ? { vegetationEvidence: vegetationLine.slice(0, 1000) } : {}),
      },
      ...(result.surface?.retainedTin ? { tin: result.surface.retainedTin } : {}),
    },
  }
  const known = grid.values.filter((v) => v !== null).length
  const count = (n: number) => n.toLocaleString('en-CA')
  const { cloud, summary, classifiedBy, timings } = result
  const tin = result.surface!.tin
  const parts = [
    `${cloud.format.toUpperCase()} ${cloud.version}: ${count(summary.ground)} of ${count(cloud.count)} points are ground`,
    cloud.thinCellM !== null
      ? `(thinned from ${count(cloud.sourceCount)}, lowest point per ${cloud.thinCellM.toFixed(2)} m)`
      : '',
    classifiedBy ? `, classified here in ${(timings.classifyMs / 1000).toFixed(1)} s` : '',
    `; ${grid.width} × ${grid.height} cells at ${grid.cellM.toFixed(2)} m`,
    tin
      ? ` from a TIN with ${count(tin.constrained)} breakline segments${tin.skipped.length ? ` (${tin.skipped.length} skipped: ${tin.skipped[0].reason})` : ''}`
      : `, ${count(grid.filledCells)} short gaps filled`,
    `, ${count(grid.width * grid.height - known)} cells left missing.`,
    ` CRS EPSG:${epsg} ${crsEntered ? 'as entered (the file states none)' : 'from the file'}; vertical datum ${raster.verticalReference} ${datumEntered ? 'as entered' : 'from the file'}.`,
    vegetationLine ? ` Vegetation evidence for road finding ${vegetationLine}.` : '',
    cropLine ? ` ${cropLine}` : '',
    tilesLine ? ` ${tilesLine}` : '',
  ]
  return { metadata, source: rasterSource(raster), summary: parts.join('') }
}

/** ASPRS point classes a forestry cloud usually carries, for the import summary. */
const POINT_CLASS_NAMES: Record<number, string> = {
  0: 'never classified',
  1: 'unclassified',
  2: 'ground',
  3: 'low vegetation',
  4: 'medium vegetation',
  5: 'high vegetation',
  6: 'building',
  7: 'low noise',
  9: 'water',
  17: 'bridge deck',
  18: 'high noise',
}

/**
 * The point-cloud import summary as label and value rows, from what the import recorded in the
 * terrain's preparation record. Null for terrain that is not a point-cloud import, or one saved
 * before the summary was kept.
 */
export function pointCloudImportSummary(metadata: TerrainMetadata): Array<{ label: string; value: string }> | null {
  const record = metadata.preparation
  const p = record?.parameters
  if (!record || record.operation !== 'point-cloud' || !p || typeof p.groundPoints !== 'number') return null
  const count = (n: unknown) => (typeof n === 'number' ? n.toLocaleString('en-CA') : '?')
  const ground = p.groundPoints,
    points = typeof p.points === 'number' ? p.points : 0
  const classes =
    typeof p.classes === 'string' && p.classes
      ? p.classes
          .split(' ')
          .map((entry) => entry.split(':').map(Number))
          .map(([cls, n]) => `${cls} ${POINT_CLASS_NAMES[cls] ?? 'other'} ${count(n)}`)
          .join(' · ')
      : ''
  const extent = typeof p.extent === 'string' ? p.extent.split(' ').map(Number) : []
  const range = (a: number, b: number, digits = 0) =>
    `${a.toLocaleString('en-CA', { maximumFractionDigits: digits })} to ${b.toLocaleString('en-CA', { maximumFractionDigits: digits })}`
  const cells = typeof p.gridWidth === 'number' && typeof p.gridHeight === 'number' ? p.gridWidth * p.gridHeight : 0
  const area = cells && typeof p.cellM === 'number' ? (cells - Number(p.missingCells ?? 0)) * p.cellM * p.cellM : 0
  return [
    {
      label: 'Ground points',
      value:
        `${count(ground)} of ${count(points)}` +
        (typeof p.sourcePoints === 'number' && p.sourcePoints > points
          ? ` kept from ${count(p.sourcePoints)} in the files`
          : '') +
        (area ? ` · ${(ground / area).toFixed(1)} per m² of gridded ground` : ''),
    },
    ...(classes ? [{ label: 'Classes found', value: classes }] : []),
    ...(extent.length === 6 && extent.every(Number.isFinite)
      ? [
          {
            label: 'Extent',
            value: `E ${range(extent[0], extent[3])} · N ${range(extent[1], extent[4])} · Z ${range(extent[2], extent[5], 1)} m`,
          },
        ]
      : []),
    ...(cells
      ? [
          {
            label: 'Grid',
            value: `${count(p.gridWidth)} × ${count(p.gridHeight)} cells at ${typeof p.cellM === 'number' ? p.cellM.toFixed(2) : '?'} m · ${count(p.missingCells)} left missing`,
          },
        ]
      : []),
    {
      label: 'CRS',
      value: `EPSG:${metadata.epsg} ${p.crsSource === 'entered' ? 'as entered; the files state none' : 'from the files'}`,
    },
    {
      label: 'Vertical datum',
      value: `${metadata.verticalReference} ${p.verticalSource === 'entered' ? 'as entered' : 'from the files'}`,
    },
    ...(typeof p.vegetationEvidence === 'string' && p.vegetationEvidence
      ? [{ label: 'Vegetation evidence', value: p.vegetationEvidence }]
      : []),
    ...(typeof p.cropSummary === 'string' && p.cropSummary ? [{ label: 'Crop', value: p.cropSummary }] : []),
    { label: 'Sources', value: record.sources.map((source) => source.name).join(', ') },
  ]
}

async function hashPreparation(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}

/** Derived terrain carries the checksum of its complete cells, grid and preparation record. */
export async function preparedTerrain(
  raw: Omit<LocalRaster, 'id' | 'sha256'>,
  preparation: TerrainPreparationRecord,
): Promise<{ metadata: TerrainMetadata; source: TerrainSource }> {
  const record = parseTerrainPreparation(preparation)
  const sha256 = await hashPreparation({ raw, preparation: record })
  const raster = validateRoadRaster({ ...raw, id: `terrain-${sha256.slice(0, 16)}`, sha256 })
  const latitude = roadProjection(raster.epsg).inverse(raster.origin)[1]
  const metadata: TerrainMetadata = {
    kind: 'geotiff',
    name: raster.name,
    resolutionM: localRasterResolution(raster, latitude),
    epsg: raster.epsg,
    verticalReference: raster.verticalReference,
    sha256,
    raster,
    preparation: record,
  }
  return { metadata, source: embeddedGround(metadata, raster) }
}

/** Regional tiles one load reads at most in the browser; PGMaps Desktop reads more off the page. */
export const REGIONAL_MAX_TILES = 64

export async function loadRegionalTerrain(
  bounds: Bounds,
  signal?: AbortSignal,
  decode?: TileDecoder,
  maxTiles = REGIONAL_MAX_TILES,
): Promise<{ metadata: TerrainMetadata; source: TerrainSource }> {
  if (
    bounds.length !== 4 ||
    !bounds.every(Number.isFinite) ||
    bounds[0] >= bounds[2] ||
    bounds[1] >= bounds[3] ||
    bounds[0] < -180 ||
    bounds[2] > 180 ||
    bounds[1] < -85 ||
    bounds[3] > 85
  )
    throw Error('Choose a finite geographic terrain extent.')
  const zoom = 12,
    range = demTileRange(bounds, zoom, 100)
  if (range.tileCount > maxTiles)
    throw Error(`Zoom in to a smaller area before loading regional terrain (maximum ${maxTiles} tiles).`)
  const { grid, missingTileCount } = await loadElevationGrid({ range, signal, concurrency: 4, decode })
  checkAbort(signal)
  if (missingTileCount === range.tileCount)
    throw Error('Regional terrain could not be loaded; your existing design is unchanged.')
  const resolutionM = demResolutionMeters((bounds[1] + bounds[3]) / 2, zoom)
  const metadata: TerrainMetadata = {
    kind: 'regional',
    name: `Regional Terrarium DEM · coarse screening · ${bounds.map((n) => n.toFixed(5)).join(',')}${missingTileCount ? ` · ${missingTileCount} missing tiles` : ''}`,
    resolutionM,
    epsg: 3857,
    verticalReference: 'Mixed-source regional DEM; vertical datum/accuracy unverified for design',
    sourceUrl: 'https://registry.opendata.aws/terrain-tiles/',
    bounds: [bounds[0], bounds[1], bounds[2], bounds[3]],
  }
  loaded.set(terrainKey(metadata), { source: grid, bounds: [...bounds] })
  return { metadata, source: grid }
}
