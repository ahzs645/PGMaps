import { neighboursOf, type FolderTile } from './tileChmFolder'

/** The run retains at most this much raw ground per selected worker, across all lenders.
 * Prefer the earliest pending models so their buffers can be released first. Small clips
 * cannot exceed 12 bytes per source point, leaving room for other tiles in the queue. */
export const GROUND_CACHE_MIB = 96
export function groundCacheBudgets(tiles: FolderTile[], pending: number[], lenders: Set<number>, workers: number) {
  const cap = GROUND_CACHE_MIB * 1024 * 1024
  let remaining = cap * workers
  const budgets = new Map<number, number>()
  for (const i of pending) {
    if (!lenders.has(i)) continue
    const bytes = Math.min(cap, remaining, tiles[i].points * 12)
    if (bytes >= 12) budgets.set(i, bytes)
    remaining -= bytes
    if (remaining < 12) break
  }
  return budgets
}

const GROUND_SHARE = 0.33

export function duration(seconds: number) {
  const s = Math.max(0, Math.round(seconds))
  return s < 90 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`
}

// Each pass dispatches the next tile to the first free worker. The entire edge pass
// must finish before any model starts. Even a single tile still occupies a whole slot.
function longestQueue(points: number[], workers: number) {
  const slots = Array<number>(Math.max(1, workers)).fill(0)
  for (const n of points) slots[slots.indexOf(Math.min(...slots))] += n
  return Math.max(...slots) / 1e6
}

/** Cold LAZ planning range in seconds per million returns. Saved edges can shorten the run.
 * Completed models supply a local rate for later batches, excluding their shared edge pass. */
export function estimateTileRun(tiles: FolderTile[], pending: number[], join: boolean, workers: number) {
  const lenders = new Set<number>()
  if (join) for (const i of pending) for (const j of neighboursOf(tiles, i)) lenders.add(j)
  const edge = longestQueue(
    Array.from(lenders, (i) => tiles[i].points),
    workers,
  )
  // A cached file needs only triangulation, heights and writing after the edge pass.
  // Keep the upper bound for the full streaming fallback on ground-dense tiles.
  const cache = groundCacheBudgets(tiles, pending, lenders, workers)
  const modelWork = (i: number) => tiles[i].points * (cache.has(i) ? 1 - GROUND_SHARE : 1)
  const models = longestQueue(pending.map(modelWork), workers)
  const fullModels = longestQueue(
    pending.map((i) => tiles[i].points),
    workers,
  )
  // Four busy workers shared CPU with the map and other tasks on the Prince George
  // run, taking about twice the single-worker rate per tile. A lone tile always
  // uses one slot even if more are selected. See docs/lidar-tile-chm.md.
  const busy = (jobs: number) => 1 + Math.max(0, Math.min(workers, jobs) - 1) / 3
  const high = edge * 2.2 * busy(lenders.size) + fullModels * 6 * busy(pending.length)
  // Prince George POINT14 v3: roughly half the edge time and two thirds
  // of the model time. Weight each queue entry before scheduling mixed folders.
  // Keep edge and models in millions of returns for the live progress estimate.
  const fastEdges = longestQueue(
    Array.from(lenders, (i) => tiles[i].points * (tiles[i].batchLaz ? 0.35 : 0.7)),
    workers,
  )
  const fastModels = longestQueue(
    pending.map((i) => modelWork(i) * (tiles[i].batchLaz ? 1.5 : 2.3)),
    workers,
  )
  return { low: fastEdges + fastModels, high, lenders: lenders.size, edge, models }
}

type ModelState =
  | { status: 'waiting' | 'failed'; reusingGround?: boolean }
  | { status: 'working'; phase: string; share: number; since: number; reusingGround?: boolean }
  | { status: 'done'; resumed: boolean; record: { seconds: number; stats?: { reads?: { cache: string } } } }

/** Model progress is local to each worker. Reading ground takes roughly one third
 * of model time, followed by triangulation, heights, and a short write. The edge
 * pass runs separately, so don't use its cheaper rate for full models. */
export function modelSecondsLeft(
  tiles: readonly FolderTile[],
  states: Record<string, ModelState>,
  workers: number,
  now: number,
  cold?: { edge: number; models: number; elapsed: number },
) {
  const active: number[] = [],
    waiting: number[] = []
  let processed = 0,
    seconds = 0,
    edgePoints = 0,
    edgeSeconds = 0,
    largestEdge = 0,
    largestModel = 0
  for (const tile of tiles) {
    const state = states[tile.name]
    if (!state || state.status === 'waiting') waiting.push(tile.points * (state?.reusingGround ? 1 - GROUND_SHARE : 1))
    else if (state.status === 'working') {
      if (state.phase === 'edges') {
        largestEdge = Math.max(largestEdge, tile.points)
        if (state.share >= 0.1 && now - state.since >= 5000) {
          edgePoints += tile.points * state.share
          edgeSeconds += (now - state.since) / 1000
        }
        continue
      }
      const skipped = state.reusingGround ? GROUND_SHARE : 0
      const fraction =
        state.phase === 'ground'
          ? skipped + state.share * (GROUND_SHARE - skipped)
          : state.phase === 'triangulate'
            ? GROUND_SHARE
            : state.phase === 'heights'
              ? 0.4 + state.share * 0.59
              : 0.99
      largestModel = Math.max(largestModel, tile.points)
      active.push(tile.points * (1 - fraction))
      // Ignore start-up overhead until enough of a tile has actually been read.
      if (fraction - skipped >= 0.05 && now > state.since) {
        processed += tile.points * (fraction - skipped)
        seconds += (now - state.since) / 1000
      }
    } else if (state.status === 'done' && !state.resumed) {
      processed += tile.points * (state.record.stats?.reads?.cache === 'reused' ? 1 - GROUND_SHARE : 1)
      seconds += state.record.seconds
    }
  }
  if (largestEdge) {
    // A small clip can read 10% while the larger workers are still starting.
    // Don't extrapolate that first batch across the entire folder.
    if (!cold || edgePoints < largestEdge * 0.2) return null
    // Each model takes roughly three edge reads' worth of work. This first
    // extrapolation gives way to measured model progress after the barrier.
    const projected = ((cold.edge + 3 * cold.models) * 1e6 * edgeSeconds) / edgePoints
    return projected > cold.elapsed ? projected - cold.elapsed : null
  }
  if (!processed || !seconds || processed < largestModel * 0.1) return null
  return (longestQueue([...active, ...waiting], workers) * 1e6 * seconds) / processed
}
