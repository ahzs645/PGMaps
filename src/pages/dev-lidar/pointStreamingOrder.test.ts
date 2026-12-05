import { describe, expect, it } from 'vitest'
import { coarseFirstPriority, orderCoarseFirst, type OrderedLoader, type RankedNode } from './pointStreamingOrder'
import { groundNear, nextViewGround } from './viewGround'
import { toMetric, type SourceGrid } from '@/lib/lidar/sourceGrids'

const node = (depth: number, cx: number, cy: number, half = 0.001): RankedNode => ({
  keyArray: [depth, 0, 0, 0],
  boundsWgs84: { minX: cx - half, maxX: cx + half, minY: cy - half, maxY: cy + half },
})
const view = { center: [-122.81, 53.89] as [number, number], targetDepth: 2 }

describe('coarseFirstPriority', () => {
  it('loads every coverage level, coarse to fine, before any finer node however near', () => {
    const farCoarse = node(2, -122.9, 53.95, 0.01)
    const nearFine = node(3, -122.81, 53.89)
    expect(coarseFirstPriority(farCoarse, view)).toBeLessThan(coarseFirstPriority(nearFine, view))
    expect(coarseFirstPriority(node(0, -123, 54), view)).toBeLessThan(
      coarseFirstPriority(node(1, -122.81, 53.89), view),
    )
  })

  it('refines round the centre: past the target depth, nearer comes first whatever the depth', () => {
    const nearDeep = node(4, -122.81, 53.89)
    const farShallower = node(3, -122.8, 53.9)
    expect(coarseFirstPriority(nearDeep, view)).toBeLessThan(coarseFirstPriority(farShallower, view))
  })
})

describe('orderCoarseFirst', () => {
  it('reorders what the loader selects and what it keeps queued, once', async () => {
    const picked = [node(3, -122.81, 53.89), node(0, -122.81, 53.89, 0.1), node(1, -122.8, 53.9, 0.05)]
    let selects = 0
    const loader: OrderedLoader = {
      _loadingQueue: [],
      async selectNodesForViewport() {
        selects++
        return [...picked]
      },
      pruneQueueForViewport() {
        this._loadingQueue.reverse()
      },
    }
    orderCoarseFirst(loader)
    orderCoarseFirst(loader)
    const nodes = await loader.selectNodesForViewport(view)
    expect(selects).toBe(1)
    expect(nodes.map((n) => n.keyArray[0])).toEqual([0, 1, 3])
    loader._loadingQueue = [...nodes]
    loader.pruneQueueForViewport(view)
    expect(loader._loadingQueue.map((n) => n.keyArray[0])).toEqual([0, 1, 3])
  })
})

describe('groundNear', () => {
  const [x, y] = toMetric(-122.81, 53.89)
  const grid: SourceGrid = {
    width: 20,
    height: 20,
    resolution: 1,
    bounds: [x - 10, y - 10, x + 10, y + 10],
    // Ground rising east, one metre a cell, with a hole the median steps over.
    values: Float32Array.from({ length: 400 }, (_, i) => (i === 210 ? -9999 : 700 + (i % 20))),
    noData: -9999,
  }

  it('reads the median ground round the point', () => {
    expect(groundNear(grid, -122.81, 53.89)).toBeCloseTo(710, 0)
  })

  it('is null off the tile', () => {
    expect(groundNear(grid, -122.5, 53.89)).toBeNull()
  })
})

describe('nextViewGround', () => {
  it('moves only by whole steps and keeps the ground in use when nothing is read', () => {
    expect(nextViewGround(null, 702.4)).toBe(702)
    expect(nextViewGround(702, 702.4)).toBe(702)
    expect(nextViewGround(702, 703.6)).toBe(704)
    expect(nextViewGround(702, null)).toBe(702)
  })
})
