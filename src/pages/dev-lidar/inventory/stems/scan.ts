import { parseCsvRows } from '@/lib/parseCsv'
import proj4 from 'proj4'
import { METRIC_CRS } from '@/lib/lidar/sourceGrids'
import { assignedPoints, type CorePoints } from '../pointIndex'
import type { InventoryTree } from '../types'
import { fitStem, type Sample, type StemFit } from './sections'

export type Fits = Record<string, StemFit>
export interface ScanScope {
  run_id: string
  source_sha256: string
  trees: InventoryTree[]
}

/** Use original unthinned rows. ForAINet class 2 is predicted stem, unrelated to LAS class 2.
 * The 2-D methods normally discard sub-2 m returns. Count these separately as context only. */
export function scanCore(core: CorePoints, scope: ScanScope): Fits {
  if (core.source_sha256 !== scope.source_sha256 || core.run_id !== scope.run_id)
    throw Error('The points belong to a different inventory run.')
  const out: Fits = {}
  const projection = proj4('EPSG:4326', METRIC_CRS)
  const projected = new Map<number, Sample>()
  const lower = { ...core, points: core.points.filter((p) => p[3] >= 0.9 && p[3] <= 6.1) }
  for (const tree of scope.trees) {
    const p = tree.properties
    if (p.chunk !== core.chunk) continue
    const membership =
      p.method === 'forainet'
        ? 'Predicted stem'
        : ['sat', 'fora-fixed', 'fora-variable'].includes(p.method)
          ? 'Instance'
          : 'Crown footprint'
    if (membership === 'Crown footprint' && tree.geometry.type === 'Point') continue
    const points: Sample[] = []
    for (const q of assignedPoints(lower, tree, true)) {
      if (membership === 'Predicted stem' && q[8] !== 2) continue
      let sample = projected.get(q[4])
      if (!sample) {
        const [x, y] = projection.forward([q[0], q[1]])
        sample = [x, y, q[3]]
        projected.set(q[4], sample)
      }
      points.push(sample)
    }
    out[p.id] = fitStem(points, membership)
  }
  return out
}

export function scanCsv(text: string, ids: ReadonlySet<string> | undefined, selected?: string): Fits {
  const [columns, ...lines] = parseCsvRows(text.replace(/^\uFEFF/, '').trim())
  const header = columns?.map((x) => x.trim()).join(',')
  const single = header === 'x_m,y_m,height_m'
  if (!single && header !== 'id,x_m,y_m,height_m')
    throw Error('Use id,x_m,y_m,height_m or x_m,y_m,height_m for one selected tree.')
  // Raster property keys are local cell numbers which can recur in an unrelated run.
  if (!single && !ids) throw Error('For a property, match one selected tree with x_m,y_m,height_m.')
  if (single && (!selected || (ids && !ids.has(selected)))) throw Error('Select the matching tree first.')
  const groups = new Map<string, Sample[]>(),
    seen = new Set<string>()
  const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/
  for (const [index, line] of lines.entries()) {
    const cells = line.map((x) => x.trim())
    const id = single ? selected : cells.shift()
    if (!id || (ids && !ids.has(id)))
      throw Error('Unmatched candidate ID on row ' + (index + 2) + '. Use a full ID from this inventory.')
    if (cells.length !== 3 || cells.some((x) => !decimal.test(x) || !Number.isFinite(Number(x))))
      throw Error('Invalid metre coordinates on row ' + (index + 2) + '.')
    const p = cells.map(Number) as Sample
    if (Math.abs(p[0]) > 1e8 || Math.abs(p[1]) > 1e8 || Math.abs(p[2]) > 200)
      throw Error('Use metre coordinates with height measured from the stem base.')
    if (p[2] < 0.9 || p[2] > 6.1) continue
    const key = id + ',' + p.join(',')
    if (seen.has(key)) continue
    if (seen.size >= 300000) throw Error('Use at most 300,000 distinct lower-stem samples per import.')
    seen.add(key)
    const group = groups.get(id)
    if (group) group.push(p)
    else groups.set(id, [p])
  }
  if (!groups.size) throw Error('No returns at 0.9–6.1 m. Check heights and units.')
  const out: Fits = {}
  for (const [id, points] of groups) out[id] = fitStem(points, 'Matched scan')
  return out
}
