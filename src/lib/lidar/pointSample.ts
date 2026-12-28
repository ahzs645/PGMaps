/**
 * An even sample of a LAS/LAZ file's points, for measuring where it holds data
 * (`demFileCoverage.ts`): the header and CRS from `inspectLas`, the points from the chunked reader's
 * whole-file overview (about 2 million, `OVERVIEW_POINTS`), decoded in workers. Browser only.
 */
import { overviewStride, planLargeLaz } from './largeLaz'
import { readLargeLaz, type LargeLazProgress } from './largeLazRead'
import { inspectLas } from './lasInspect'
import type { PointSample } from './demFileCoverage'

export async function readPointSample(
  file: File,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (p: LargeLazProgress) => void } = {},
): Promise<PointSample> {
  const header = await inspectLas(file, signal)
  if (!header.hasCRS) throw Error('it names no coordinate system')
  const plan = await planLargeLaz(file, header, signal)
  const { records, count } = await readLargeLaz(
    file,
    plan,
    { kind: 'overview', stride: overviewStride(header.points) },
    { signal, onProgress },
  )
  const { pointLength, scale, offset, min, max } = plan.header
  const view = new DataView(records.buffer, records.byteOffset, records.byteLength)
  const xs = new Float64Array(count),
    ys = new Float64Array(count)
  for (let i = 0, at = 0; i < count; i++, at += pointLength) {
    xs[i] = view.getInt32(at, true) * scale[0] + offset[0]
    ys[i] = view.getInt32(at + 4, true) * scale[1] + offset[1]
  }
  return { xs, ys, epsg: plan.epsg ?? header.epsg, box: [min[0], min[1], max[0], max[1]], points: header.points }
}
