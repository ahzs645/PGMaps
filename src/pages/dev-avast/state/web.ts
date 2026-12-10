/**
 * AVAST's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): the browser's
 * worker and layer reader, given to the portable atoms through `ToolState`, and the hooks the page
 * reads them with. Everything else in `state/` is portable.
 *
 * Keep each `new Worker(new URL('…', import.meta.url))` written out here: Vite finds workers only by
 * that literal. The run and the VRI fill each keep a worker of their own, as before.
 */
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import * as Cause from 'effect/Cause'
import * as Effect from 'effect/Effect'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useToolRegistry } from '@/lib/state/web/ToolState'
import type { WorkerStarter } from '@/lib/state/worker'
import { detectDatasets, expandZips, listLayers, readLayer, type DetectedDataset, type SourceFile } from '../gdal'
import { defaultLayer, type InputEntry, type InputRole } from '../inputEntries'
import {
  candidatesFromGeoJson,
  guessCandidateFields,
  guessDensityFields,
  type CandidateFields,
  type DensityFields,
} from '../inputs'
import type { Candidate, GeometrySettings, Piece } from '../types'
import {
  avastLayerReaderAtom,
  avastResultsAtom,
  avastRunAtom,
  avastRunRestingAtom,
  avastWorkerAtom,
  cancelledRun,
  type LayerReader,
  type RunEntry,
  type RunState,
} from './run'
import { INITIAL_VRI, vriFillAtom, vriRestingAtom, vriStoreAtom, vriWorkerAtom, type VriFillState } from './vriFill'

const runWorker: WorkerStarter = {
  start: () => new Worker(new URL('../avast.worker.ts', import.meta.url), { type: 'module' }),
}
const vriWorker: WorkerStarter = {
  start: () => new Worker(new URL('../avast.worker.ts', import.meta.url), { type: 'module' }),
}
const layerReader: LayerReader = {
  read: (datasets, entry, options) =>
    readLayer(datasets as DetectedDataset[], entry.dataset as DetectedDataset, entry.layer, options),
}

/** The browser's workers and reader, as `ToolState`'s initial values. */
export const avastBindings = [
  [avastWorkerAtom, runWorker],
  [vriWorkerAtom, vriWorker],
  [avastLayerReaderAtom, layerReader],
] as const

/**
 * A counter the page's heavy memos follow: bumped at once when `state` settles or starts, at most
 * every `ms` while it runs. A timer rather than requestAnimationFrame: the browser pauses animation
 * frames in a background tab, and the run should keep reporting there.
 */
function useVersion(state: { status: string }, running: (status: string) => boolean, ms: number) {
  const [version, setVersion] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (running(state.status)) {
      if (timer.current !== null) return
      timer.current = setTimeout(() => {
        timer.current = null
        setVersion((value) => value + 1)
      }, ms)
      return
    }
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    setVersion((value) => value + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])
  useEffect(() => () => void (timer.current !== null && clearTimeout(timer.current)), [])
  return version
}

/** The run as the page uses it: its state, its pieces, the memo counter, Run and Cancel. */
export function useAvastRun() {
  const result = useAtomValue(avastRunAtom)
  const setRun = useAtomSet(avastRunAtom)
  const resting = useAtomValue(avastRunRestingAtom)
  const setResting = useAtomSet(avastRunRestingAtom)
  const results = useAtomValue(avastResultsAtom)
  const registry = useToolRegistry()
  useEffect(() => () => setRun(Atom.Reset), [setRun])
  const state: RunState = Option.getOrElse(AsyncResult.value(result), () => resting)
  const version = useVersion(state, (status) => status === 'running', 120)

  const cancel = useCallback(() => {
    const now = Option.getOrElse(AsyncResult.value(registry.get(avastRunAtom)), () => registry.get(avastRunRestingAtom))
    setResting(cancelledRun(now))
    setRun(Atom.Reset)
  }, [registry, setResting, setRun])
  const run = useCallback(
    (options: {
      candidates: Candidate[]
      entries: RunEntry[]
      datasets: DetectedDataset[]
      settings: GeometrySettings
    }) => setRun(options),
    [setRun],
  )
  return { state, results, version, run, cancel }
}

/** The VRI fill as the panel uses it: its state, pieces and stands, the memo counter, Run and Reset. */
export function useVriFill() {
  const result = useAtomValue(vriFillAtom)
  const setFill = useAtomSet(vriFillAtom)
  const resting = useAtomValue(vriRestingAtom)
  const setResting = useAtomSet(vriRestingAtom)
  const store = useAtomValue(vriStoreAtom)
  const setStore = useAtomSet(vriStoreAtom)
  useEffect(() => () => setFill(Atom.Reset), [setFill])
  const state: VriFillState = Option.getOrElse(AsyncResult.value(result), () => resting)
  const version = useVersion(state, (status) => status === 'intersecting', 150)

  const reset = useCallback(() => {
    setFill(Atom.Reset)
    setStore({ pieces: [], byFid: new Map() })
    setResting(INITIAL_VRI)
  }, [setFill, setResting, setStore])
  const run = useCallback(
    (candidates: Candidate[], avastPieces: Piece[], runSignature: string, minPieceHa: number) =>
      setFill({ candidates, avastPieces, runSignature, minPieceHa }),
    [setFill],
  )
  return { state, version, pieces: store.pieces, byFid: store.byFid, run, reset }
}

// The inputs. They hold the files the person picked, so they are web state: a phone would give its
// own. Every gdal3.js call still goes through `gdal.ts`'s `exclusive` queue.

/** The inputs added, in the order they were added. */
export const avastEntriesAtom = Atom.make<InputEntry[]>([]).pipe(Atom.keepAlive, Atom.withLabel('avast:entries'))

const EMPTY_CANDIDATE_FIELDS: CandidateFields = {
  idField: '',
  operatingAreaField: null,
  areaField: null,
  sourceTypeField: null,
}
const EMPTY_DENSITY_FIELDS: DensityFields = { densityField: '', slopeField: null, operatingAreaField: null }

let datasetCounter = 0

/** The page's inputs and what changes them. */
export function useAvastInputs() {
  const entries = useAtomValue(avastEntriesAtom)
  const setEntries = useAtomSet(avastEntriesAtom)
  const registry = useToolRegistry()

  const update = useCallback(
    (id: string, patch: Partial<InputEntry> | ((entry: InputEntry) => Partial<InputEntry>)) => {
      setEntries((current) =>
        current.map((entry) =>
          entry.dataset.id === id ? { ...entry, ...(typeof patch === 'function' ? patch(entry) : patch) } : entry,
        ),
      )
    },
    [setEntries],
  )

  const setLayer = useCallback(
    (id: string, layerName: string) => {
      update(id, (entry) => {
        const layer = entry.layers.find((item) => item.name === layerName)
        const fields = layer?.fields.map((field) => field.name) ?? []
        return {
          layer: layerName,
          candidateFields: guessCandidateFields(fields),
          densityFields: guessDensityFields(fields),
        }
      })
    },
    [update],
  )

  const addFiles = useCallback(
    async (role: InputRole, files: SourceFile[]) => {
      datasetCounter += 1
      const detected = await expandZips(detectDatasets(files, `${role}${datasetCounter}`))
      if (!detected.length) return 0
      const added: InputEntry[] = detected.map((dataset) => ({
        dataset,
        role,
        status: 'reading',
        layers: [],
        layer: '',
        candidateFields: EMPTY_CANDIDATE_FIELDS,
        densityFields: EMPTY_DENSITY_FIELDS,
      }))
      setEntries((current) => [...current, ...added])
      const all = registry.get(avastEntriesAtom).map((entry) => entry.dataset)
      for (const dataset of detected) {
        try {
          const layers = await listLayers(all, dataset)
          const layer = defaultLayer(role, layers)
          const fields = layer?.fields.map((field) => field.name) ?? []
          update(dataset.id, {
            status: layer ? 'ready' : 'error',
            error: layer ? undefined : 'No polygon layer found.',
            layers,
            layer: layer?.name ?? '',
            candidateFields: guessCandidateFields(fields),
            densityFields: guessDensityFields(fields),
          })
        } catch (error) {
          update(dataset.id, { status: 'error', error: error instanceof Error ? error.message : String(error) })
        }
      }
      return detected.length
    },
    [registry, setEntries, update],
  )

  const remove = useCallback(
    (id: string) => setEntries((current) => current.filter((entry) => entry.dataset.id !== id)),
    [setEntries],
  )

  const datasets = useMemo(() => entries.map((entry) => entry.dataset), [entries])
  return { entries, datasets, addFiles, remove, update, setLayer }
}

/** What the candidate read depends on: the ready candidate inputs, compared by their layer and fields. */
interface CandidateInput {
  ready: InputEntry[]
  signature: string
}
const candidateInputAtom = Atom.make((get): CandidateInput => {
  const entries = get(avastEntriesAtom)
  const ready = entries.filter((entry) => entry.role === 'candidates' && entry.status === 'ready' && entry.layer)
  return {
    ready,
    signature: JSON.stringify(ready.map((entry) => [entry.dataset.id, entry.layer, entry.candidateFields])),
  }
}).pipe(
  Atom.withEquality((a: CandidateInput, b: CandidateInput) => a.signature === b.signature),
  Atom.withLabel('avast:candidate-input'),
)

/** Each candidate layer read once for the page, by dataset and layer; a failed read is dropped. */
const candidateLayersAtom = Atom.make(() => new Map<string, Promise<GeoJSON.FeatureCollection>>()).pipe(
  Atom.keepAlive,
  Atom.withLabel('avast:candidate-layers'),
)

export interface CandidateSet {
  candidates: Candidate[]
  skipped: number
}

/** Candidate polygons from every candidate input, re-mapped in memory when a field choice changes. */
export const candidatesAtom = Atom.make((get) => {
  const { ready } = get(candidateInputAtom)
  const cache = get(candidateLayersAtom)
  if (!ready.length) return Effect.succeed<CandidateSet>({ candidates: [], skipped: 0 })
  // The datasets as they stand now: adding another input must not read the candidates again.
  const datasets = get.once(avastEntriesAtom).map((entry) => entry.dataset)
  return Effect.tryPromise({
    try: async () => {
      const candidates: Candidate[] = []
      let skipped = 0
      for (const entry of ready) {
        const key = `${entry.dataset.id}:${entry.layer}`
        let pending = cache.get(key)
        if (!pending) {
          pending = readLayer(datasets, entry.dataset, entry.layer, { fields: [] })
          cache.set(key, pending)
          pending.catch(() => cache.delete(key))
        }
        const result = candidatesFromGeoJson(
          await pending,
          entry.candidateFields,
          entry.dataset.label,
          entry.dataset.id,
        )
        candidates.push(...result.candidates)
        skipped += result.skipped
      }
      return { candidates, skipped }
    },
    catch: (error) => (error instanceof Error ? error : Error(String(error))),
  })
}).pipe(Atom.keepAlive, Atom.withLabel('avast:candidates'))

/** The candidates as the page shows them: the last set while the next is read. */
export function useCandidates() {
  const result = useAtomValue(candidatesAtom)
  return useMemo(() => {
    if (AsyncResult.isFailure(result) && !result.waiting) {
      const error = Cause.squash(result.cause)
      return {
        candidates: [],
        skipped: 0,
        loading: false,
        error: error instanceof Error ? error.message : String(error),
      }
    }
    const set = Option.getOrElse(AsyncResult.value(result), (): CandidateSet => ({ candidates: [], skipped: 0 }))
    return { ...set, loading: result.waiting || AsyncResult.isInitial(result), error: null as string | null }
  }, [result])
}
