import type { LazPerf } from 'laz-perf'
import { readPointCloudHeader, type PointCloudHeader } from '@/lib/lidar/lasHeader'
import { openPointReader } from './reader'
import { planLargeLaz, type LargeLazPlan } from '@/lib/lidar/largeLaz'
import { eachPoint, type PointDecoder } from '@/lib/lidar/tileChm'
import { isMetricCrs } from '@/lib/geo/projectedCrs'
import { pemStructureAccumulator } from './pemStructure'
import {
  groundAccumulator,
  accepted,
  makeGrid,
  metricsAccumulator,
  slopeRaster,
  MAX_INPUT_BYTES,
  MAX_SOURCE_POINTS,
  MAX_TERRAIN_CELLS,
  type AnalysisOptions,
  type AnalysisResult,
  type ReturnPoint,
  type TerrainOptions,
  type TerrainResult,
  type RestorationOptions,
  type RestorationResult,
} from './model'

export interface PointFile extends Blob {
  name: string
}
/** Return reads across all requested passes, weighted by each file's point count. */
export type Progress = {
  stage: 'ground' | 'terrain' | 'metrics'
  file: string
  fileNumber?: number
  done: number
  total: number
}
const MAX_TILE_BOUNDS_OVERLAP = 0.1
/** Overlapping bounding-box area as a share of the smaller tile's box. */
export function boundsOverlapShare(
  a: Pick<PointCloudHeader, 'min' | 'max'>,
  b: Pick<PointCloudHeader, 'min' | 'max'>,
): number {
  const dx = Math.min(a.max[0], b.max[0]) - Math.max(a.min[0], b.min[0]),
    dy = Math.min(a.max[1], b.max[1]) - Math.max(a.min[1], b.min[1])
  if (dx <= 0 || dy <= 0) return 0
  const area = (h: Pick<PointCloudHeader, 'min' | 'max'>) => (h.max[0] - h.min[0]) * (h.max[1] - h.min[1])
  const smaller = Math.min(area(a), area(b))
  return smaller > 0 ? (dx * dy) / smaller : 1
}
export { isMetricCrs }

interface LazFactory {
  (): Promise<LazPerf>
  (plan: LargeLazPlan): Promise<PointDecoder>
}
type Reporter = (p: Progress) => void

export function runRestoration(
  files: PointFile[],
  options: TerrainOptions,
  createLaz: LazFactory,
  onProgress?: Reporter,
): Promise<TerrainResult>
export function runRestoration(
  files: PointFile[],
  options: RestorationOptions,
  createLaz: LazFactory,
  onProgress?: Reporter,
): Promise<RestorationResult>
export function runRestoration(
  files: PointFile[],
  options: AnalysisOptions,
  createLaz: LazFactory,
  onProgress?: Reporter,
): Promise<AnalysisResult>
export async function runRestoration(
  files: PointFile[],
  options: AnalysisOptions,
  createLaz: LazFactory,
  onProgress?: Reporter,
): Promise<AnalysisResult> {
  const start = performance.now()
  if (!files.length) throw Error('Choose at least one LAS or LAZ file.')
  if (!options.terrainOnly && files.reduce((n, f) => n + f.size, 0) > MAX_INPUT_BYTES)
    throw Error('Inputs exceed 768 MiB. Crop the clouds or process fewer tiles at once.')
  // Read public header + ordinary VLRs without bringing a full file onto the page.
  const headers: PointCloudHeader[] = []
  for (const file of files) {
    const prefix = await file.slice(0, 375).arrayBuffer()
    if (prefix.byteLength < 227) throw Error(`${file.name}: truncated LAS header.`)
    const pointOffset = new DataView(prefix).getUint32(96, true)
    if (pointOffset < 227 || pointOffset > 16 * 1024 * 1024 || pointOffset > file.size)
      throw Error(`${file.name}: invalid or oversized LAS metadata.`)
    const metadata = await file.slice(0, pointOffset).arrayBuffer()
    const h = readPointCloudHeader(metadata, { headerOnly: true })
    if (!h.points) throw Error(`${file.name}: the point cloud is empty.`)
    // WKT may be in an extended VLR after the points. Read only that bounded metadata.
    if ((!h.epsg || !h.verticalEpsg) && h.version === '1.4') {
      const view = new DataView(metadata),
        at = Number(view.getBigUint64(235, true))
      if (at > 0 && at < file.size) {
        const tail = new Uint8Array(await file.slice(at, Math.min(file.size, at + 1024 * 1024)).arrayBuffer())
        const joined = new Uint8Array(metadata.byteLength + tail.length)
        joined.set(new Uint8Array(metadata))
        joined.set(tail, metadata.byteLength)
        new DataView(joined.buffer).setBigUint64(235, BigInt(metadata.byteLength), true)
        const extended = readPointCloudHeader(joined, { headerOnly: true })
        h.epsg ??= extended.epsg
        h.verticalEpsg ??= extended.verticalEpsg
      }
    }
    if (!h.epsg || !isMetricCrs(h.epsg))
      throw Error(
        `${file.name}: use a supported metre-based UTM or BC Albers CRS with an EPSG code. Convert the cloud in GIS first.`,
      )
    if (![...h.scale, ...h.offset, ...h.min, ...h.max].every(Number.isFinite) || h.scale.some((s) => s <= 0))
      throw Error(`${file.name}: invalid coordinate scales or bounds.`)
    if (!h.compressed && h.pointOffset + h.points * h.pointLength > file.size)
      throw Error(`${file.name}: truncated LAS point records.`)
    if (headers.some((other) => other.epsg !== h.epsg || other.verticalEpsg !== h.verticalEpsg))
      throw Error('All tiles must have the same horizontal and vertical CRS. Reproject in GIS before mosaicking.')
    // BC tiles follow a latitude/longitude sheet grid, so neighbouring tiles' projected bounding
    // boxes overlap by metres to tens of metres. Reject only substantial overlap (duplicate or
    // heavily overlapping tiles), which would double-count return densities.
    if (headers.some((other) => boundsOverlapShare(other, h) > MAX_TILE_BOUNDS_OVERLAP))
      throw Error('Tile bounds overlap. Clip overlaps in GIS first so return densities are not double-counted.')
    headers.push(h)
  }
  const points = headers.reduce((n, h) => n + h.points, 0)
  if (options.terrainOnly && points > 400_000_000)
    throw Error('Terrain inputs exceed 400 million returns. Process fewer tiles at once.')
  if (!options.terrainOnly && points > MAX_SOURCE_POINTS)
    throw Error('Inputs exceed 150 million returns. Process fewer tiles at once.')
  const bounds: [number, number, number, number] = [
    Math.min(...headers.map((h) => h.min[0])),
    Math.min(...headers.map((h) => h.min[1])),
    Math.max(...headers.map((h) => h.max[0])),
    Math.max(...headers.map((h) => h.max[1])),
  ]
  const terrainGrid = makeGrid(bounds, options.terrainCellM, options.terrainOnly ? MAX_TERRAIN_CELLS : undefined)
  const products = options.terrainOnly
    ? { mode: 'terrain' as const, options }
    : {
        mode: 'restoration' as const,
        options,
        density: makeGrid(bounds, options.densityCellM),
        mean: makeGrid(bounds, options.meanCellM),
        structure: makeGrid(bounds, options.structureCellM),
      }
  const details = {
    epsg: headers[0].epsg!,
    verticalEpsg: headers[0].verticalEpsg,
    sources: files.map((f, i) => ({ name: f.name, bytes: f.size, points: headers[i].points })),
  }
  const ground = groundAccumulator(terrainGrid)
  const total = options.terrainOnly ? points : 2 * points
  let scanned = 0
  async function scan(
    stage: 'ground' | 'metrics',
    visit: Parameters<Awaited<ReturnType<typeof openPointReader>>['scan']>[0],
  ) {
    for (const [index, file] of files.entries()) {
      const report = (done: number) =>
        onProgress?.({ stage, file: file.name, fileNumber: index + 1, done: scanned + done, total })
      report(0)
      if (options.terrainOnly) {
        const h = headers[index]
        const plan = await planLargeLaz(file, { epsg: h.epsg, crsRecords: [] })
        const p: ReturnPoint = { x: 0, y: 0, z: 0, classification: 0, first: false, withheld: false }
        let last = 0
        await eachPoint(
          h.compressed ? await createLaz(plan) : null,
          plan,
          async ({ start, bytes }) => {
            if (bytes > 64 * 1024 * 1024) throw Error('A point chunk exceeds 64 MiB. Rechunk the file in GIS.')
            return new Uint8Array(await file.slice(start, start + bytes).arrayBuffer())
          },
          (x, y, z, cls, withheld) => {
            p.x = x * h.scale[0] + h.offset[0]
            p.y = y * h.scale[1] + h.offset[1]
            p.z = z * h.scale[2] + h.offset[2]
            p.classification = cls
            p.withheld = withheld
            visit(p)
          },
          (done) => {
            if (done - last >= 250_000 || done === h.points) {
              report(done)
              last = done
            }
          },
        )
        scanned += h.points
        continue
      }
      const reader = await openPointReader(new Uint8Array(await file.arrayBuffer()), createLaz)
      try {
        reader.scan(visit, (done) => {
          if (done > 0) report(done)
        })
        scanned += headers[index].points
      } finally {
        reader.dispose()
      }
    }
  }
  let excluded = 0
  await scan(
    'ground',
    options.terrainOnly
      ? (point) => {
          if (!accepted(point)) excluded++
          else if (point.classification === 2) ground.add(point)
        }
      : ground.add,
  )
  const read = performance.now()
  onProgress?.({ stage: 'terrain', file: '', done: scanned, total })
  const { terrain, confidence, filled, observed, ground: groundCount } = ground.finish()
  const slope = slopeRaster(terrain)
  const gridded = performance.now()
  const times = { ground: read - start, terrain: gridded - read }
  if (products.mode === 'terrain')
    return {
      ...details,
      mode: 'terrain',
      options: products.options,
      counts: { read: points, accepted: points - excluded, excluded, ground: groundCount, filled, observed },
      rasters: { terrain, slope, confidence },
      timingsMs: { ...times, total: gridded - start },
    }
  const metrics = metricsAccumulator(terrain, products.density, products.mean)
  const structure = pemStructureAccumulator(products.structure)
  await scan('metrics', (point) => {
    const height = metrics.add(point)
    if (accepted(point)) structure.add(point.x, point.y, height, point.classification, point.first)
  })
  const rasters = { terrain, slope, confidence, ...metrics.finish(), ...structure.finish() }
  const end = performance.now()
  return {
    ...details,
    mode: 'restoration',
    options: products.options,
    counts: { ...metrics.counts, filled, observed },
    rasters,
    timingsMs: { ...times, metrics: end - gridded, total: end - start },
  }
}
