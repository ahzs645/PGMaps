import { gridContours, type ContourResult } from '@pgmaps/geo-toolkit/analysis/contours'
import type { XY } from '../city/sceneData'
import type { Style } from './model'
import type { Context } from './site'
import { clipPath, siteExtent } from './clip'

// A single set of clipped paths drives the plan, the count in the inspector and DXF.
type Lines = Pick<ContourResult, 'levels' | 'widened' | 'interval'> & { count: number }
const cache = new WeakMap<Context, { key: string; result: Lines }>()
export function contourPaths(data: Context, r: number, s: Pick<Style, 'footprint' | 'contourStep'>): Lines {
  const { contourStep: step, footprint } = s
  const { elevation } = data
  if (!elevation) return { levels: [], widened: false, interval: step, count: 0 }
  const key = [r, step, footprint].join('/')
  const prior = cache.get(data)
  if (prior?.key === key) return prior.result
  const n = Math.min(168, Math.max(12, Math.ceil((2 * r) / 10)))
  const spacing = (2 * r) / n,
    width = n + 1
  const pos = ([i, j]: XY): XY => [i * spacing - r, j * spacing - r]
  const values = Float32Array.from({ length: width * width }, (_, i) =>
    elevation(pos([i % width, Math.floor(i / width)])),
  )
  const raw = gridContours({ width, height: width, values }, step, 5)
  const area = siteExtent(r, footprint)
  const levels = raw.levels
    .map((l) => ({ ...l, lines: l.lines.flatMap((line) => clipPath(line.map(pos), area)) }))
    .filter((level) => level.lines.length)
  const count = levels.reduce((n, l) => n + l.lines.length, 0)
  const result = { ...raw, levels, count }
  cache.set(data, { key, result })
  return result
}
