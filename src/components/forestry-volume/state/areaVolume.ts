/**
 * The inventory (VRI) read of one area, as a function atom (`docs/state-atoms.md`, **Async reads**):
 * written an area, it reads DataBC's VRI under it through `readVriForArea` (the `fetch` from the
 * `Fetch` service), reporting the stands counted so far, and ends with what was read or the error. A
 * newer area, a reset or the reader going aborts the read. Each reader makes its own
 * (`vriAreaReadAtom()`), so two maps' tools never share a read. Portable.
 */
import * as Effect from 'effect/Effect'
import * as Queue from 'effect/Queue'
import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import type { Shape } from '@/lib/geo/albersOverlay'
import { readVriForArea } from '@/lib/forestry/timberVolume/vriArea'
import type { RawFeature } from '@/lib/forestry/wfsReads'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'

export interface VriRead {
  key: string
  value: { features: RawFeature[]; truncated: boolean } | null
  error: string | null
  loading: boolean
}

/** A read in hand: `VriRead` with the stands counted so far. */
export type VriReadState = VriRead & { count: number }

export const IDLE_VRI_READ: VriReadState = { key: '', value: null, error: null, loading: false, count: 0 }

export interface VriAreaAsk {
  shape: Shape
  /** Names the area (and the attempt); the read is reported under it. */
  key: string
}

/** A new read atom, for one reader. */
export const vriAreaReadAtom = () =>
  toolRuntime
    .fn((ask: VriAreaAsk) =>
      Stream.callback<VriReadState, never, Fetch>((queue) =>
        Effect.gen(function* () {
          const { fetch } = yield* Fetch
          const loading: VriReadState = { key: ask.key, value: null, error: null, loading: true, count: 0 }
          Queue.offerUnsafe(queue, loading)
          yield* Effect.tryPromise({
            try: (signal) =>
              readVriForArea(ask.shape, fetch, {
                signal,
                onPage: (count) => {
                  if (!signal.aborted) Queue.offerUnsafe(queue, { ...loading, count })
                },
              }),
            catch: (e) => e,
          }).pipe(
            Effect.match({
              onSuccess: (value): VriReadState => ({ ...loading, value, loading: false, count: value.features.length }),
              onFailure: (e): VriReadState => ({
                ...loading,
                loading: false,
                error: e instanceof Error ? e.message : 'The inventory could not be read from DataBC.',
              }),
            }),
            Effect.flatMap((last) =>
              Effect.sync(() => {
                Queue.offerUnsafe(queue, last)
                Queue.endUnsafe(queue)
              }),
            ),
            Effect.forkScoped,
          )
        }),
      ),
    )
    .pipe(Atom.withLabel('forestry-volume:vri-area-read'))
