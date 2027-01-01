import { binaryGrid } from '@/lib/geo/observationGrid'
import { localFrame, type Position } from '@/lib/geo/sceneCamera'

export const indices = ['ndvi', 'ndmi', 'nbr'] as const
export type Index = (typeof indices)[number]
export type Reading = Record<Index, number>
type Grid = {
  centre: number[]
  size: number
  spacing: number
  scenes: Record<string, { item: string; data: string }>
}
const decoded = new WeakMap<Grid['scenes'][string], Int16Array>()

/** Co-located plots, west to east then south to north. No nearest-date or spatial gap filling. */
export function sentinelScene(grid: Grid, day: string) {
  const { size, spacing, centre } = grid
  const scene = grid.scenes[day]
  if (!scene) throw Error('Missing Sentinel scene ' + day)
  const frame = localFrame(centre as Position)
  const data = decoded.get(scene) ?? binaryGrid(scene.data, size * size * 3, 'short')
  decoded.set(scene, data)
  function read(plot: number): Reading | undefined {
    if (!Number.isInteger(plot) || plot < 0 || plot >= size * size) return
    const k = plot * 3
    if (data[k] === -32768) return
    return { ndvi: data[k] / 1000, ndmi: data[k + 1] / 1000, nbr: data[k + 2] / 1000 }
  }
  function locate(lng: number, lat: number) {
    const [x, y] = frame.offset([lng, lat])
    const col = Math.floor(x / spacing + size / 2),
      row = Math.floor(y / spacing + size / 2)
    return col >= 0 && col < size && row >= 0 && row < size ? row * size + col : -1
  }
  return { day, item: scene.item, count: size * size, spacing, read, locate }
}

export function sentinelPair(grid: Grid, before: string, after: string) {
  if (before >= after) throw Error('Expected two ordered Sentinel dates')
  const start = sentinelScene(grid, before),
    end = sentinelScene(grid, after)
  function plot(i: number) {
    const a = start.read(i),
      b = end.read(i)
    if (!a || !b) return
    return { before: a, after: b }
  }
  function at(lng: number, lat: number) {
    return plot(end.locate(lng, lat))
  }
  return { start, end, plot, at }
}
export type SentinelPair = ReturnType<typeof sentinelPair>

/** Use the exact same valid plots for both means. Never subtract two independently masked means. */
export function pairedMeans(pair: SentinelPair) {
  const before = { ndvi: 0, ndmi: 0, nbr: 0 },
    after = { ...before }
  let count = 0
  for (let i = 0; i < pair.end.count; i++) {
    const values = pair.plot(i)
    if (!values) continue
    count++
    for (const index of indices) {
      before[index] += values.before[index]
      after[index] += values.after[index]
    }
  }
  if (!count) return
  for (const index of indices) {
    before[index] /= count
    after[index] /= count
  }
  return { before, after, count }
}

/** Illustrative exposure only. A 0.5 mean decline reaches the upper bound. */
export function spectralLoss({ before, after }: { before: Reading; after: Reading }) {
  const loss = indices.reduce((sum, index) => sum + Math.max(0, before[index] - after[index]), 0)
  return Math.min(1, (loss * 2) / indices.length)
}
