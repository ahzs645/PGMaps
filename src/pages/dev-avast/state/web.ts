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
import { useCallback, useEffect, useRef, useState } from 'react'
import { useToolRegistry } from '@/lib/state/web/ToolState'
import type { WorkerStarter } from '@/lib/state/worker'
import { readLayer, type DetectedDataset } from '../gdal'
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
