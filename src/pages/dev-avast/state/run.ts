/**
 * The AVAST run (Part 2's overlay), as atoms (`docs/state-atoms.md`, **Workers**). Writing a run's
 * inputs to `avastRunAtom` reads the AVAST and LiDAR layers round the candidates (every gdal3.js
 * call still through `gdal.ts`'s `exclusive` queue, given here as `avastLayerReaderAtom`), then asks
 * the page's AVAST worker for each candidate's overlay. The pieces are gathered in
 * `avastResultsAtom`'s object as they arrive, as the hook's ref did; the value is the run's state.
 * A newer run, Cancel or the page going stops the run; the worker is kept for the next, which keeps
 * its DEM tiles. Portable: the worker and the reader come from `state/web.ts`.
 */
import * as Cause from 'effect/Cause'
import * as Effect from 'effect/Effect'
import * as Queue from 'effect/Queue'
import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import { noWorker, workerConnection, type WorkerStarter } from '@/lib/state/worker'
import { clusterBoxes } from '../geometry'
import { densityFeaturesFromGeoJson, type DensityFields } from '../inputs'
import type {
  BBox,
  Candidate,
  CandidateRaw,
  DensityFeature,
  GeometrySettings,
  RunPieces,
  VolumeLayerSummary,
} from '../types'
import { isLastAvastReply, type AvastAsk, type AvastWorkerResponse } from '../workerProtocol'

export type RunStatus = 'idle' | 'reading' | 'running' | 'done' | 'cancelled' | 'error'

export type RunState = {
  status: RunStatus
  message: string
  done: number
  total: number
  error: string | null
  /** Settings and inputs the current results were computed from, to flag stale results. */
  signature: string | null
  currentKey: string | null
  layers: VolumeLayerSummary[]
  densityField: string
  lidarDensityField: string | null
  slopeAssessed: boolean
}

export type RunResults = {
  raws: Map<string, CandidateRaw>
  pieces: RunPieces
  avastFeatures: DensityFeature[]
  lidarFeatures: DensityFeature[]
}

/** What a run needs of an input (`InputEntry` is one). */
export interface RunEntry {
  role: 'candidates' | 'avast' | 'lidar'
  status: 'reading' | 'ready' | 'error'
  layer: string
  densityFields: DensityFields
  dataset: { id: string; label: string }
}

export interface RunAsk {
  candidates: Candidate[]
  entries: RunEntry[]
  /** Every dataset added, for the reader (`DetectedDataset`s in the browser). */
  datasets: readonly unknown[]
  settings: GeometrySettings
}

/** Reads one input's layer round the boxes: `readLayer` in the browser. */
export interface LayerReader {
  readonly read: (
    datasets: readonly unknown[],
    entry: RunEntry,
    options: { fields: string[]; boxes?: BBox[] },
  ) => Promise<GeoJSON.FeatureCollection>
}

export const emptyResults = (): RunResults => ({
  raws: new Map(),
  pieces: {
    avastPieces: [],
    avastSlopePieces: [],
    lidarPieces: [],
    lidarSlopePieces: [],
    commonPieces: [],
    slopeClasses: new Map(),
  },
  avastFeatures: [],
  lidarFeatures: [],
})

export const INITIAL_RUN: RunState = {
  status: 'idle',
  message: '',
  done: 0,
  total: 0,
  error: null,
  signature: null,
  currentKey: null,
  layers: [],
  densityField: '',
  lidarDensityField: null,
  slopeAssessed: false,
}

/** Spatial filters around the candidates: one per cluster of nearby blocks, 250 m of margin. */
const READ_PADDING_METRES = 250

export function runSignature(candidates: Candidate[], entries: RunEntry[], settings: GeometrySettings) {
  return JSON.stringify({
    candidates: candidates.map((candidate) => candidate.key),
    inputs: entries
      .filter((entry) => entry.role !== 'candidates')
      .map((entry) => [entry.dataset.id, entry.layer, entry.densityFields]),
    settings,
  })
}

/** How the AVAST worker is started: the browser's from `state/web.ts`, a test's fake. */
export const avastWorkerAtom = Atom.make<WorkerStarter>(noWorker('the AVAST overlay')).pipe(
  Atom.keepAlive,
  Atom.withLabel('avast:worker'),
)

export const avastLayerReaderAtom = Atom.make<LayerReader>({
  read: () => Promise.reject(Error('No layer reader was given.')),
}).pipe(Atom.keepAlive, Atom.withLabel('avast:layer-reader'))

/** The run's worker, kept between runs and terminated when the page goes. */
export const avastRunSessionAtom = Atom.make((get) => {
  const session = workerConnection<AvastAsk, AvastWorkerResponse>(get(avastWorkerAtom).start, {
    idOf: (reply) => reply.runId,
    last: isLastAvastReply,
    post: (ask, runId) => ({ ...ask, runId }),
    // A run its page no longer waits for (Cancel, a newer run) is stopped in the worker, which is kept.
    cancel: (runId) => ({ type: 'cancel', runId }),
    startFailure: 'The analysis worker failed.',
  })
  get.addFinalizer(() => session.stop())
  return session
}).pipe(Atom.keepAlive, Atom.withLabel('avast:run-session'))

/** The last run's pieces, gathered as the run goes; a new object for each run. */
export const avastResultsAtom = Atom.make<RunResults>(emptyResults()).pipe(
  Atom.keepAlive,
  Atom.withLabel('avast:results'),
)

/** What the page shows when no run is going (a run cancelled keeps what it had). */
export const avastRunRestingAtom = Atom.make<RunState>(INITIAL_RUN).pipe(
  Atom.keepAlive,
  Atom.withLabel('avast:run-resting'),
)

class RunCancelled {
  readonly _tag = 'RunCancelled'
}

export const avastRunAtom = Atom.fn((ask: RunAsk, get) => {
  const session = get(avastRunSessionAtom)
  const { read } = get(avastLayerReaderAtom)
  const results = emptyResults()
  get.set(avastResultsAtom, results)
  const { candidates, entries, datasets, settings } = ask
  const avastEntries = entries.filter((entry) => entry.role === 'avast' && entry.status === 'ready' && entry.layer)
  const lidarEntries = entries.filter((entry) => entry.role === 'lidar' && entry.status === 'ready' && entry.layer)

  return Stream.callback<RunState>((queue) => {
    let state: RunState = {
      ...INITIAL_RUN,
      status: 'reading',
      message: 'Reading AVAST around the candidates…',
      total: candidates.length,
      signature: runSignature(candidates, entries, settings),
      densityField: avastEntries[0]?.densityFields.densityField ?? '',
      lidarDensityField: lidarEntries[0]?.densityFields.densityField ?? null,
      slopeAssessed: settings.slopeSource !== 'none',
    }
    const emit = (patch: Partial<RunState>) => {
      state = { ...state, ...patch }
      Queue.offerUnsafe(queue, state)
    }
    const end = (patch: Partial<RunState>) => {
      emit(patch)
      Queue.endUnsafe(queue)
    }
    emit({})

    const boxes = clusterBoxes(
      candidates.map((candidate) => candidate.bbox),
      READ_PADDING_METRES,
    )
    const layers: VolumeLayerSummary[] = []
    const readEntry = (entry: RunEntry, layerIndex: number, kind: 'avast' | 'lidar') =>
      Effect.gen(function* () {
        const fields = entry.densityFields
        if (!fields.densityField) return yield* Effect.fail(Error(`Choose the m³/ha field for ${entry.dataset.label}.`))
        emit({
          message: `Reading ${entry.dataset.label} · ${entry.layer} (${boxes.length} area${boxes.length === 1 ? '' : 's'})…`,
        })
        const wanted = [fields.densityField, fields.slopeField, fields.operatingAreaField].filter(
          (field): field is string => !!field,
        )
        const collection = yield* Effect.tryPromise({
          try: () => read(datasets, entry, { fields: [...new Set(wanted)], boxes }),
          catch: (cause) => cause,
        })
        const { features, nullDensityCount } = densityFeaturesFromGeoJson(collection, fields, layerIndex)
        layers.push({
          name: entry.dataset.label.replace(/\.gdb$/i, ''),
          kind,
          featureCount: features.length,
          nullDensityCount,
        })
        return features
      })

    const run = Effect.gen(function* () {
      const avast: DensityFeature[] = []
      for (const [index, entry] of avastEntries.entries()) avast.push(...(yield* readEntry(entry, index, 'avast')))
      const lidar: DensityFeature[] = []
      for (const [index, entry] of lidarEntries.entries()) lidar.push(...(yield* readEntry(entry, index, 'lidar')))
      results.avastFeatures = avast
      results.lidarFeatures = lidar
      emit({ status: 'running', layers, message: `Intersecting ${candidates.length} candidates…` })
      emit({ currentKey: candidates[0]?.key ?? null })
      yield* session.ask({ type: 'run', candidates, avast, lidar, settings }).pipe(
        Stream.runForEach((reply): Effect.Effect<void, Error | RunCancelled> => {
          if (reply.type === 'candidate') {
            const { overlay } = reply
            results.raws.set(reply.key, overlay.raw)
            results.pieces.avastPieces.push(...overlay.avastPieces)
            results.pieces.avastSlopePieces.push(...overlay.avastSlopePieces)
            results.pieces.lidarPieces.push(...overlay.lidarPieces)
            results.pieces.lidarSlopePieces.push(...overlay.lidarSlopePieces)
            results.pieces.commonPieces.push(...overlay.commonPieces)
            if (overlay.slopeClasses) results.pieces.slopeClasses.set(reply.key, overlay.slopeClasses)
            emit({ done: reply.index + 1, currentKey: candidates[reply.index + 1]?.key ?? null })
            return Effect.void
          }
          if (reply.type === 'cancelled') return Effect.fail(new RunCancelled())
          if (reply.type === 'error') return Effect.fail(Error(reply.message))
          return Effect.void
        }),
      )
      end({ status: 'done', currentKey: null, message: `Processed ${candidates.length} candidates.` })
    })

    return run.pipe(
      Effect.catchCause((cause) =>
        Effect.sync(() => {
          const error = Cause.squash(cause)
          if (error instanceof RunCancelled) end({ status: 'cancelled', currentKey: null, message: 'Run cancelled.' })
          else end({ status: 'error', currentKey: null, error: error instanceof Error ? error.message : String(error) })
        }),
      ),
      Effect.forkScoped,
    )
  })
}).pipe(Atom.withLabel('avast:run'))

/** The state a Cancel leaves: a run reading or running reads cancelled, anything else stays. */
export const cancelledRun = (current: RunState): RunState =>
  current.status === 'reading' || current.status === 'running'
    ? { ...current, status: 'cancelled', message: 'Run cancelled.', currentKey: null }
    : current
