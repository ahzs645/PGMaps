import { Atom } from 'effect/reactivity'
import * as Effect from 'effect/Effect'
import { capabilityAtom, refusing } from '@/lib/state/capability'
import type { ProvincialDataset, ProvincialStreamData, StreamQueryBounds } from '../provincialStreamData'
import type { ContextFeature } from '../types'

export interface ProvincialProgress {
  pending: ProvincialDataset[]
  failures: Partial<Record<ProvincialDataset, string>>
}

export interface StreamLoad {
  bounds: StreamQueryBounds
  resume?: ProvincialStreamData
  publish: (data: ProvincialStreamData, streams?: ContextFeature[]) => void
}

interface Reader {
  load(ask: StreamLoad, signal: AbortSignal, report: (next: ProvincialProgress) => void): Promise<void>
}

export const provincialReaderAtom = capabilityAtom<Reader>('road-design:provincial-reader', {
  load: refusing('No provincial stream reader was given.'),
})

export const provincialProgressAtom = Atom.make<ProvincialProgress | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('road-design:stream-progress'),
)

/** The workspace owns the load, so opening a crossing while the other sources arrive is safe. */
export const provincialRunAtom = Atom.fn((ask: StreamLoad | null, get) => {
  const reader = get(provincialReaderAtom)
  const report = (next: ProvincialProgress | null) => get.registry.set(provincialProgressAtom, next)
  report(null)
  if (!ask) return Effect.void
  return Effect.tryPromise({
    try: (signal) =>
      reader.load(ask, signal, (progress) => {
        if (!signal.aborted) report(progress)
      }),
    catch: (e) => (e instanceof Error ? e.message : 'Stream load failed.'),
  }).pipe(Effect.catch((message) => Effect.sync(() => report({ pending: [], failures: { streams: message } }))))
}).pipe(Atom.keepAlive, Atom.withLabel('road-design:stream-load'))
