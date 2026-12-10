/**
 * PG Data's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): the
 * browser's data readers and workers, given to the portable atoms through `ToolState`, and the hook a
 * section reads a read's state through. Everything else in `state/` is portable.
 *
 * Keep each `new Worker(new URL('…', import.meta.url))` written out here: Vite finds workers only by
 * that literal.
 */
import { useAtomValue } from '@effect/atom-react'
import * as Cause from 'effect/Cause'
import { AsyncResult, type Atom } from 'effect/reactivity'
import type { ReactNode } from 'react'
import { fetchJson } from '@/lib/fetchJson'
import { withBase } from '@/lib/dataUrl'
import { ToolState } from '@/lib/state/web/ToolState'
import { BC_RFC_ARCGIS_ROOT, loadStudyAreaRegions, studyAreaRegionsToFeatureCollection } from '@/lib/studyArea'
import type { FloodBasinCollection } from '../floodData'
import { pgDataReadsAtom, type PgDataReads } from './reads'
import { warsWinterRangeWorkerAtom, type WinterRangeWorker } from './warsWinterRange'

const browserReads: PgDataReads = {
  url: withBase,
  json: (path, signal) => fetchJson(path, signal),
  floodBasins: async (signal) =>
    studyAreaRegionsToFeatureCollection(
      await loadStudyAreaRegions('bcRfc', 'rfcSnowBasin', signal),
    ) as FloodBasinCollection,
  rfcRoot: BC_RFC_ARCGIS_ROOT,
}

const winterRangeWorker: WinterRangeWorker = {
  start: () => new Worker(new URL('../warsWinterRange.worker.ts', import.meta.url), { type: 'module' }),
  release: (url) => URL.revokeObjectURL(url),
}

const browserBindings = [
  [pgDataReadsAtom, browserReads],
  [warsWinterRangeWorkerAtom, winterRangeWorker],
] as const

/** PG Data's registry, with the browser's readers. Each of the two routes (`/pgdata`, `/misc`) mounts one. */
export function PgDataState({ children }: { children: ReactNode }) {
  return <ToolState initialValues={browserBindings}>{children}</ToolState>
}

/** A read's state as the sections print it: whether it is going and the failure's message. */
export function useReadStatus<A, E>(atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>) {
  const result = useAtomValue(atom)
  return readStatus(result)
}

export function readStatus<A, E>(result: AsyncResult.AsyncResult<A, E>) {
  const loading = AsyncResult.isInitial(result) || result.waiting
  const failure = AsyncResult.isFailure(result) && !result.waiting ? Cause.squash(result.cause) : null
  const error = failure === null ? null : failure instanceof Error ? failure.message : String(failure)
  return { result, loading, error }
}
