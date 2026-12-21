import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { gunzipSync } from 'fflate'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles } from '@/lib/state/services'
import { readDecisions, readReview, type Decisions } from '../floorReview'

export const reviewFileAtom = Atom.family((queue: 'vestibules' | 'surfaces' | 'floor') =>
  toolRuntime
    .atom(
      Effect.gen(function* () {
        const files = yield* DataFiles
        return yield* Effect.tryPromise({
          try: async (signal) => {
            if (!import.meta.env.DEV) throw new Error('Local review only.')
            const bytes = await files.bytes(
              queue === 'surfaces'
                ? '/__indoor/surface-review.bin'
                : queue === 'vestibules'
                  ? '/__indoor/vestibule-review.bin'
                  : '/__indoor/floor-review.bin',
              signal,
            )
            return readReview(JSON.parse(new TextDecoder().decode(gunzipSync(bytes))))
          },
          catch: () => new Error('Open the local review server with the latest floor scan.'),
        })
      }),
    )
    .pipe(Atom.withLabel('indoor-maps:' + queue + '-review')),
)

// An answer belongs to the exact source and geometry inspected on this device.
export const decisionsAtom = Atom.family((revision: string) => {
  const key = 'pgmaps-indoor-decisions-' + revision
  return Atom.writable(
    (): { values: Decisions; saved: boolean } => {
      try {
        return { values: readDecisions(localStorage.getItem(key)), saved: true }
      } catch {
        return { values: {}, saved: false }
      }
    },
    (ctx, values: Decisions) => {
      let saved = true
      try {
        localStorage.setItem(key, JSON.stringify(values))
      } catch {
        saved = false
      }
      ctx.setSelf({ values, saved })
    },
  ).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:decisions'))
})
