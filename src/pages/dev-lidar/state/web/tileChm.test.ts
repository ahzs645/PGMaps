import { AsyncResult, Atom } from 'effect/reactivity'
import { afterEach, describe, expect, it } from 'vitest'
import type { FolderTile } from '@/lib/lidar/tileChmFolder'
import type { TileChmJob } from '@/lib/lidar/tileChm.worker'
import { settled, testRegistry } from '@/lib/state/testing'
import type { WorkerHandle } from '@/lib/state/worker'
import type { ChmFolder } from '../../tileChm/chmFolderAccess'
import {
  settleStopped,
  tileChmOpenAtom,
  tileChmRunAtom,
  tileChmScanAtom,
  tileChmStatesAtom,
  tileChmWorkerAtom,
  type TileChmRunAsk,
  type TileState,
} from './tileChm'

const disposers: (() => void)[] = []
afterEach(() => disposers.splice(0).forEach((d) => d()))

/** Workers that answer a CHM job with `reply` (or never), recording what each was sent and whether it was stopped. */
function fakeWorkers(reply?: (job: TileChmJob) => unknown) {
  const made: { terminated: boolean; jobs: string[] }[] = []
  const start = (): WorkerHandle => {
    const entry = { terminated: false, jobs: [] as string[] }
    made.push(entry)
    const handle: WorkerHandle = {
      onmessage: null,
      onerror: null,
      postMessage: (message, transfer) => {
        const job = structuredClone(message, { transfer: transfer as Transferable[] }) as TileChmJob
        entry.jobs.push(job.type)
        if (!reply) return
        setTimeout(() => !entry.terminated && handle.onmessage?.({ data: reply(job) }), 1)
      },
      terminate: () => {
        entry.terminated = true
      },
    }
    return handle
  }
  return { made, start }
}

/** A folder in memory that records the order of its writes. */
function memoryFolder(names: string[]): ChmFolder & { writes: string[] } {
  const files = names.map((name) => ({ name }) as File)
  const kept = new Map<string, Blob>()
  const writes: string[] = []
  return {
    label: 'test',
    files,
    writable: false,
    writes,
    read: async (name) => kept.get(name) ?? null,
    write: async (name, data) => {
      writes.push(name)
      kept.set(name, new Blob([data as BlobPart]))
    },
    written: () => [...kept.keys()],
  }
}

const tile = (name: string): FolderTile => ({
  name,
  size: 1,
  lastModified: 1,
  box: [0, 0, 1000, 1000],
  epsg: 3005,
  points: 10,
  lidarBc: null,
})

const chmReply = (job: { id: number }) => ({
  id: job.id,
  type: 'chm',
  grid: { west: 0, north: 1000, width: 1000, height: 1000, cellM: 1 },
  tif: new Uint8Array([1, 2, 3]),
  preview: { width: 1, height: 1, step: 1, values: new Float32Array(1) },
  summary: { filledCells: 1, maxHeightM: 30 },
  stats: {},
  epsg: null,
})

function setup(reply?: (job: TileChmJob) => unknown) {
  const workers = fakeWorkers(reply)
  const registry = testRegistry({ initialValues: [[tileChmWorkerAtom, { start: workers.start }]] })
  disposers.push(() => registry.dispose())
  return { registry, workers }
}

const ask = (folder: ChmFolder, tiles: FolderTile[]): TileChmRunAsk => ({
  folder,
  tiles,
  states: {},
  matchEdges: false,
  workerCount: 1,
  formatId: 'deflate',
})

describe('the tile canopy run', () => {
  it('writes each tile’s model, then its record, and terminates its workers at the end', async () => {
    const { registry, workers } = setup(chmReply)
    const folder = memoryFolder(['a.laz'])
    registry.set(tileChmRunAtom, ask(folder, [tile('a.laz')]))
    const result = await settled(registry, tileChmRunAtom)
    expect(AsyncResult.isSuccess(result)).toBe(true)
    expect(folder.writes.slice(0, 2)).toEqual(['a_chm1m.tif', 'a_chm1m.json'])
    expect(registry.get(tileChmStatesAtom)['a.laz']?.status).toBe('done')
    expect(registry.get(tileChmStatesAtom)['a.laz']).toMatchObject({
      record: { stats: { reads: { passes: 2, cache: 'none', edgeMs: 0 } } },
    })
    expect(workers.made.map((w) => w.terminated)).toEqual([true])
  })

  it('transfers only complete scans to their own models and resumes from saved edges', async () => {
    const folder = memoryFolder(['a.laz', 'b.laz'])
    const request = {
      ...ask(
        folder,
        folder.files.map((f) => tile(f.name)),
      ),
      matchEdges: true,
      rustHeights: true,
    }
    const raw = new Int32Array([11, 22, 33])
    const ground = { xy: new Float64Array([100, 200]), z: new Float64Array([10]) }
    const jobs: TileChmJob[] = []
    const { registry } = setup((job) => {
      jobs.push(job)
      if (job.type === 'chm') {
        const passes = job.ownGround ? 1 : 2
        return {
          ...chmReply(job),
          stats: { decompression: { batchCalls: passes, batchPoints: passes * 10, pointCalls: 0 } },
        }
      }
      return {
        id: job.id,
        type: 'ground',
        ground,
        ownGround: job.file.name === 'a.laz' ? [raw] : undefined,
        decompression: { batchCalls: 0, batchPoints: 0, pointCalls: 10 },
      }
    })
    registry.set(tileChmRunAtom, request)
    await settled(registry, tileChmRunAtom)
    expect(jobs.map((j) => j.type)).toEqual(['ground', 'ground', 'chm', 'chm'])
    expect(jobs[0]).toMatchObject({ cacheBytes: 120 })
    expect(jobs[0]).not.toHaveProperty('rustHeights')
    expect(jobs[2]).toMatchObject({ rustHeights: true })
    expect(jobs[2]).toMatchObject({ ownGround: [new Int32Array([11, 22, 33])], extraGround: [ground] })
    expect(jobs[3]).toMatchObject({ ownGround: undefined, extraGround: [ground] })
    expect(raw.byteLength).toBe(0)
    const states = registry.get(tileChmStatesAtom)
    expect(states['a.laz']).toMatchObject({
      record: {
        stats: {
          reads: { passes: 2, cache: 'reused', cachedPoints: 1, cachedBytes: 12 },
          decompression: { batchCalls: 1, batchPoints: 10, pointCalls: 10 },
        },
      },
    })
    expect(states['b.laz']).toMatchObject({
      record: {
        stats: {
          reads: { passes: 3, cache: 'overflow', cachedPoints: 0 },
          decompression: { batchCalls: 2, batchPoints: 20, pointCalls: 10 },
        },
      },
    })
    // If both models were interrupted, both lenders can skip the saved edge pass.
    registry.set(tileChmRunAtom, { ...request })
    await settled(registry, tileChmRunAtom)
    expect(jobs).toHaveLength(6)
    expect(jobs[4]).toMatchObject({ type: 'chm', ownGround: undefined, extraGround: [ground] })
    expect(jobs[5]).toMatchObject({ type: 'chm', ownGround: undefined, extraGround: [ground] })
    expect(registry.get(tileChmStatesAtom)['b.laz']).toMatchObject({
      record: {
        stats: {
          reads: { passes: 2, cache: 'saved-edges', edgeMs: 0 },
          decompression: { batchCalls: 2, batchPoints: 20, pointCalls: 0 },
        },
      },
    })
  })

  it('keeps a completed lender on Stop or failure while restoring a missing edge', async () => {
    let stopped: TileState | undefined
    const { registry, workers } = setup((job) => {
      if (job.type === 'chm') return chmReply(job)
      stopped = settleStopped(registry.get(tileChmStatesAtom))['a.laz']
      return { id: job.id, type: 'error', message: 'Could not read edge' }
    })
    const folder = memoryFolder(['a.laz', 'b.laz'])
    const tiles = [tile('a.laz'), tile('b.laz')]
    registry.set(tileChmRunAtom, ask(folder, [tiles[0]]))
    await settled(registry, tileChmRunAtom)
    const made = registry.get(tileChmStatesAtom)['a.laz']
    if (made?.status !== 'done') throw Error('Expected a completed model')
    const lender = { ...made, resumed: true }
    registry.set(tileChmRunAtom, { ...ask(folder, tiles), matchEdges: true, states: { 'a.laz': lender } })
    await settled(registry, tileChmRunAtom)
    expect(stopped).toEqual(lender)
    const states = registry.get(tileChmStatesAtom)
    expect(states['a.laz']).toEqual(lender)
    expect(states['b.laz']).toMatchObject({ status: 'failed', message: expect.stringContaining('a.laz') })
    expect(workers.made.flatMap((w) => w.jobs)).toEqual(['chm', 'ground'])
  })

  it('retries a failed tile without remaking completed models', async () => {
    const { registry, workers } = setup(chmReply)
    const folder = memoryFolder(['a.laz', 'b.laz'])
    const tiles = [tile('a.laz'), tile('b.laz')]
    registry.set(tileChmRunAtom, ask(folder, [tiles[0]]))
    await settled(registry, tileChmRunAtom)
    const first = registry.get(tileChmStatesAtom)
    registry.set(tileChmRunAtom, {
      ...ask(folder, tiles),
      states: { ...first, 'b.laz': { status: 'failed', message: 'Interrupted' } },
    })
    await settled(registry, tileChmRunAtom)
    expect(registry.get(tileChmStatesAtom)['b.laz']?.status).toBe('done')
    expect(workers.made.flatMap((w) => w.jobs)).toEqual(['chm', 'chm'])
  })

  it('stops: the workers are terminated, no record is written and no tile stays working', async () => {
    const { registry, workers } = setup()
    const folder = memoryFolder(['a.laz'])
    const release = registry.mount(tileChmRunAtom)
    disposers.push(release)
    registry.set(tileChmRunAtom, ask(folder, [tile('a.laz')]))
    await new Promise((r) => setTimeout(r, 5))
    expect(workers.made[0].jobs).toEqual(['chm'])
    expect(registry.get(tileChmStatesAtom)['a.laz']?.status).toBe('working')
    registry.set(tileChmRunAtom, Atom.Reset)
    registry.update(tileChmStatesAtom, settleStopped)
    expect(workers.made[0].terminated).toBe(true)
    expect(AsyncResult.isInitial(registry.get(tileChmRunAtom))).toBe(true)
    expect(registry.get(tileChmStatesAtom)['a.laz']?.status).toBe('waiting')
    expect(folder.writes).toEqual([])
  })

  it('terminates a run’s workers when the registry goes', async () => {
    const { registry, workers } = setup()
    registry.mount(tileChmRunAtom)
    registry.set(tileChmRunAtom, ask(memoryFolder(['a.laz']), [tile('a.laz')]))
    await new Promise((r) => setTimeout(r, 5))
    registry.dispose()
    expect(workers.made[0].terminated).toBe(true)
  })

  it('opens a folder: a newer one replaces what an older scan found', async () => {
    const { registry } = setup()
    const release = registry.mount(tileChmOpenAtom)
    disposers.push(release)
    const first = memoryFolder([])
    const second = memoryFolder([])
    registry.set(tileChmOpenAtom, { folder: first, matchEdges: true })
    registry.set(tileChmOpenAtom, { folder: second, matchEdges: true })
    await settled(registry, tileChmOpenAtom)
    expect(registry.get(tileChmScanAtom).folder).toBe(second)
    expect(registry.get(tileChmScanAtom).tiles).toEqual([])
  })
})
