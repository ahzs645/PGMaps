import * as Effect from 'effect/Effect'
import * as Clock from 'effect/Clock'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import { loadLayer, type Layer } from '../data'

// Each read keeps its own last success. A missing reference layer cannot block the schedule.
function scheduleLayer<K extends Layer>(layer: K) {
  return toolRuntime
    .atom(
      Effect.gen(function* () {
        const { fetch } = yield* Fetch
        const rows = yield* Effect.tryPromise({
          try: (signal) => loadLayer(layer, signal, fetch),
          catch: (error) => (error instanceof Error ? error : Error('Unavailable')),
        }).pipe(Effect.timeout('45 seconds'))
        return { rows, loaded: new Date(yield* Clock.currentTimeMillis) }
      }),
    )
    .pipe(Atom.withLabel('bcts-sales:' + layer))
}
export const salesAtom = scheduleLayer('blocks')
export const officesAtom = scheduleLayer('offices')
export const areasAtom = scheduleLayer('areas')
