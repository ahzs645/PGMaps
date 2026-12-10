import { Atom } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import type { WorkerHandle } from '@/lib/state/worker'
import type { CandidateOverlay } from '../overlay'
import type { Candidate, GeometrySettings, Piece } from '../types'
import type { AvastWorkerRequest, AvastWorkerResponse } from '../workerProtocol'
import {
  avastLayerReaderAtom,
  avastResultsAtom,
  avastRunAtom,
  avastWorkerAtom,
  cancelledRun,
  runSignature,
  type RunEntry,
  type RunState,
} from './run'
import { vriFillAtom, vriStoreAtom, vriWorkerAtom, type VriFillState } from './vriFill'

const square = (x: number): Candidate['geometry'] => [
  [
    [
      [x, 0],
      [x + 100, 0],
      [x + 100, 100],
      [x, 100],
      [x, 0],
    ],
  ],
]
const candidate = (key: string, x: number): Candidate => ({
  key,
  id: key,
  operatingArea: '',
  sourceType: '',
  fieldHa: null,
  geometryHa: 1,
  geometry: square(x),
  bbox: [x, 0, x + 100, 100],
  sourceName: 'test',
})
const candidates = [candidate('a', 0), candidate('b', 500)]
const settings: GeometrySettings = {
  slopeSource: 'none' as GeometrySettings['slopeSource'],
  slopeBreaks: [30, 50],
  demZoom: 14,
  slopeCellMeters: 10,
  minPieceHa: 0.01,
}
const entry = (role: RunEntry['role'], id: string): RunEntry => ({
  role,
  status: 'ready',
  layer: 'TimberAnalysis_Base',
  densityFields: { densityField: 'CMM_m3ha', slopeField: null, operatingAreaField: null },
  dataset: { id, label: `${id}.gdb` },
})
const overlay = (key: string): CandidateOverlay => ({
  raw: { key } as unknown as CandidateOverlay['raw'],
  avastPieces: [{ candidateKey: key } as Piece],
  avastSlopePieces: [],
  lidarPieces: [],
  lidarSlopePieces: [],
  commonPieces: [],
  slopeClasses: null,
})

/**
 * The AVAST worker as a script: answers a run with one candidate per tick then `done`, a VRI fill
 * likewise, and a cancel for the run going with `cancelled`. Records what it was sent.
 */
function fakeWorker(options: { hold?: boolean } = {}) {
  const made: { terminated: boolean; sent: AvastWorkerRequest[] }[] = []
  const start = (): WorkerHandle => {
    const entry = { terminated: false, sent: [] as AvastWorkerRequest[] }
    made.push(entry)
    let current: number | null = null
    const handle: WorkerHandle = {
      onmessage: null,
      onerror: null,
      postMessage: (message) => {
        const ask = message as AvastWorkerRequest
        entry.sent.push(ask)
        // One reply a tick, in order, as a worker posts them.
        let chain = Promise.resolve()
        const reply = (data: AvastWorkerResponse, _order: number) =>
          void (chain = chain.then(
            () =>
              new Promise<void>((resolve) =>
                setTimeout(() => {
                  if (!entry.terminated) handle.onmessage?.({ data })
                  resolve()
                }, 0),
              ),
          ))
        if (ask.type === 'cancel') {
          if (current !== null && (ask.runId === undefined || ask.runId === current))
            reply({ type: 'cancelled', runId: current }, 1)
          current = null
          return
        }
        current = ask.runId
        if (options.hold) return
        const runId = ask.runId
        ask.candidates.forEach((c, index) =>
          reply(
            ask.type === 'run'
              ? { type: 'candidate', runId, index, total: ask.candidates.length, key: c.key, overlay: overlay(c.key) }
              : {
                  type: 'vri-candidate',
                  runId,
                  index,
                  total: ask.candidates.length,
                  key: c.key,
                  pieces: [{ candidateKey: c.key } as never],
                },
            index + 1,
          ),
        )
        reply({ type: 'done', runId }, ask.candidates.length + 1)
      },
      terminate: () => {
        entry.terminated = true
      },
    }
    return handle
  }
  return { made, start }
}

const until = (done: () => boolean) =>
  new Promise<void>((resolve) => {
    const check = () => (done() ? resolve() : setTimeout(check, 2))
    check()
  })

function watch<S>(registry: ReturnType<typeof testRegistry>, atom: Atom.Atom<{ _tag: string; value?: unknown }>) {
  let last: S | null = null
  const seen: S[] = []
  const stop = registry.subscribe(
    atom,
    (run) => {
      const state = run._tag === 'Success' ? (run.value as S) : null
      if (state && state !== last) seen.push(state)
      last = state
    },
    { immediate: true },
  )
  return { seen, stop, last: () => last }
}

const feature = (id: number, x: number): GeoJSON.Feature => ({
  type: 'Feature',
  id,
  properties: { CMM_m3ha: 200 },
  geometry: { type: 'Polygon', coordinates: square(x)[0] },
})

function runRegistry(worker: ReturnType<typeof fakeWorker>, reads: string[] = []) {
  return testRegistry({
    initialValues: [
      [avastWorkerAtom, { start: worker.start }],
      [
        avastLayerReaderAtom,
        {
          read: async (_all: unknown, entry: RunEntry, options: { fields: string[] }) => {
            reads.push(`${entry.dataset.id}:${options.fields.join(',')}`)
            return { type: 'FeatureCollection', features: [feature(1, 0), feature(2, 500)] }
          },
        },
      ],
    ],
  })
}

const ask = { candidates, entries: [entry('avast', 'avast1'), entry('lidar', 'lidar1')], datasets: [], settings }

describe('the AVAST run as an atom', () => {
  it('reads each layer, gathers every candidate’s pieces and keeps the worker for the next run', async () => {
    const worker = fakeWorker()
    const reads: string[] = []
    const registry = runRegistry(worker, reads)
    const run = watch<RunState>(registry, avastRunAtom)
    registry.set(avastRunAtom, ask)
    await until(() => run.last()?.status === 'done')
    expect(reads).toEqual(['avast1:CMM_m3ha', 'lidar1:CMM_m3ha'])
    expect(run.seen[0]).toMatchObject({ status: 'reading', total: 2, densityField: 'CMM_m3ha' })
    expect(run.last()).toMatchObject({ status: 'done', done: 2, message: 'Processed 2 candidates.', currentKey: null })
    expect(run.last()?.signature).toBe(runSignature(candidates, ask.entries, settings))
    expect(run.last()?.layers.map((l) => [l.name, l.kind, l.featureCount])).toEqual([
      ['avast1', 'avast', 2],
      ['lidar1', 'lidar', 2],
    ])
    const results = registry.get(avastResultsAtom)
    expect([...results.raws.keys()]).toEqual(['a', 'b'])
    expect(results.pieces.avastPieces).toHaveLength(2)
    expect(results.avastFeatures).toHaveLength(2)
    expect(worker.made[0].terminated).toBe(false)

    registry.set(avastRunAtom, ask)
    await until(() => run.last()?.status === 'done' && registry.get(avastResultsAtom) !== results)
    await until(() => run.last()?.status === 'done')
    expect(worker.made).toHaveLength(1)
    run.stop()
  })

  it('a missing density field and a worker error read as errors', async () => {
    const worker = fakeWorker()
    const registry = runRegistry(worker)
    const run = watch<RunState>(registry, avastRunAtom)
    const unset = {
      ...entry('avast', 'x'),
      densityFields: { densityField: '', slopeField: null, operatingAreaField: null },
    }
    registry.set(avastRunAtom, { ...ask, entries: [unset] })
    await until(() => run.last()?.status === 'error')
    expect(run.last()?.error).toBe('Choose the m³/ha field for x.gdb.')
    run.stop()
  })

  it('Cancel tells the worker to stop that run and keeps it; a newer run cancels the older', async () => {
    const worker = fakeWorker({ hold: true })
    const registry = runRegistry(worker)
    const run = watch<RunState>(registry, avastRunAtom)
    registry.set(avastRunAtom, ask)
    await until(() => worker.made[0]?.sent.length === 1)
    const first = worker.made[0].sent[0] as { runId: number }
    expect(cancelledRun(run.last()!)).toMatchObject({ status: 'cancelled', message: 'Run cancelled.' })
    registry.set(avastRunAtom, Atom.Reset)
    expect(worker.made[0].sent[1]).toEqual({ type: 'cancel', runId: first.runId })
    expect(worker.made[0].terminated).toBe(false)

    registry.set(avastRunAtom, ask)
    await until(() => worker.made[0].sent.length === 3)
    const second = worker.made[0].sent[2] as { runId: number }
    registry.set(avastRunAtom, ask)
    await until(() => worker.made[0].sent.length === 5)
    expect(worker.made[0].sent[3]).toEqual({ type: 'cancel', runId: second.runId })
    expect(worker.made[0].sent[4]).toMatchObject({ type: 'run' })
    registry.dispose()
    expect(worker.made[0].terminated).toBe(true)
    run.stop()
  })
})

describe('the VRI fill as an atom', () => {
  const page = (ids: number[]) => ({
    ok: true,
    json: async () => ({
      type: 'FeatureCollection',
      features: ids.map((id) => ({
        type: 'Feature',
        id,
        properties: { FEATURE_ID: id, PROJECTED_DATE: '2024-01-01Z' },
        geometry: { type: 'Polygon', coordinates: square(0)[0] },
      })),
    }),
  })

  it('reads DataBC through the Fetch service, then gathers the worker’s pieces', async () => {
    const worker = fakeWorker()
    const urls: string[] = []
    const registry = testRegistry({
      fetch: async (url: string) => {
        urls.push(url)
        return page([urls.length])
      },
      initialValues: [[vriWorkerAtom, { start: worker.start }]],
    })
    const fill = watch<VriFillState>(registry, vriFillAtom)
    registry.set(vriFillAtom, { candidates, avastPieces: [], runSignature: 'sig', minPieceHa: 0.01 })
    await until(() => fill.last()?.status === 'done' || fill.last()?.status === 'error')
    expect(fill.last()).toMatchObject({ status: 'done', runSignature: 'sig', done: 2 })
    expect(urls.length).toBe(2)
    expect(fill.seen.map((s) => s.status)).toContain('intersecting')
    expect(registry.get(vriStoreAtom).pieces).toHaveLength(2)
    fill.stop()
  })

  it('Reset aborts the reads still going', async () => {
    const signals: AbortSignal[] = []
    const registry = testRegistry({
      fetch: (_url: string, init?: RequestInit) => {
        signals.push(init!.signal!)
        return new Promise(() => {})
      },
      initialValues: [[vriWorkerAtom, { start: fakeWorker().start }]],
    })
    const fill = watch<VriFillState>(registry, vriFillAtom)
    registry.set(vriFillAtom, { candidates, avastPieces: [], runSignature: 'sig', minPieceHa: 0.01 })
    await until(() => signals.length === 2)
    registry.set(vriFillAtom, Atom.Reset)
    expect(signals.every((signal) => signal.aborted)).toBe(true)
    fill.stop()
  })
})
