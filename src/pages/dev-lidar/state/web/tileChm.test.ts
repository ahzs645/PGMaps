import { AsyncResult, Atom } from 'effect/reactivity'
import { afterEach, describe, expect, it } from 'vitest'
import type { FolderTile } from '@/lib/lidar/tileChmFolder'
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
} from './tileChm'

const disposers: (() => void)[] = []
afterEach(() => disposers.splice(0).forEach((d) => d()))

/** Workers that answer a CHM job with `reply` (or never), recording what each was sent and whether it was stopped. */
function fakeWorkers(reply?: (job: { id: number; type: string }) => unknown) {
  const made: { terminated: boolean; jobs: string[] }[] = []
  const start = (): WorkerHandle => {
    const entry = { terminated: false, jobs: [] as string[] }
    made.push(entry)
    const handle: WorkerHandle = {
      onmessage: null,
      onerror: null,
      postMessage: (message) => {
        const job = message as { id: number; type: string }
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

function setup(reply?: (job: { id: number; type: string }) => unknown) {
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
    expect(workers.made.map((w) => w.terminated)).toEqual([true])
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
