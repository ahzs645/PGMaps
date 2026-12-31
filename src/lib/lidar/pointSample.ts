/** All returns contribute to occupancy. Only a bounded bitmap per batch crosses the worker boundary. */
import { planLargeLaz } from './largeLaz'
import { streamLargeLaz, type LargeLazProgress } from './largeLazRead'
import { inspectLas } from './lasInspect'
import { emptyCells, pointCells } from './pointCells'
import type { PointSample } from './demFileCoverage'

export async function readPointSample(
  file: File,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (p: LargeLazProgress) => void } = {},
): Promise<PointSample> {
  const header = await inspectLas(file, signal)
  if (!header.hasCRS) throw Error('it names no coordinate system')
  const plan = await planLargeLaz(file, header, signal)
  const { min, max } = plan.header
  const grid = pointCells([min[0], min[1], max[0], max[1]])
  const cells = emptyCells(grid)
  await streamLargeLaz(
    file,
    plan,
    grid,
    (batch) => {
      for (let i = 0; i < cells.length; i++) cells[i] |= batch[i]
    },
    { signal, onProgress },
  )
  return { grid, cells, epsg: plan.epsg ?? header.epsg }
}
