import * as Effect from 'effect/Effect'
import * as Clock from 'effect/Clock'
import { Atom } from 'effect/reactivity'
import { notAsked, readFailure } from '@/lib/state/reads'
import { DataFiles, Fetch } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import { requestStatus, type StatusFeed } from '../fire/current'

/** A finite set of bundled, immutable registers. Fetch the active ones only.
 * Keep a parsed register in this explorer until the user leaves the tool. */
export const registerAtom = Atom.family((url: string) =>
  toolRuntime
    .atom(
      Effect.gen(function* () {
        const files = yield* DataFiles
        return yield* Effect.tryPromise({
          try: (signal) => files.json<unknown>(url, signal),
          catch: readFailure,
        })
      }),
    )
    .pipe(Atom.keepAlive, Atom.withLabel('corridor:register:' + url)),
)
export const noRegisterAtom = notAsked<unknown, ReturnType<typeof readFailure>>('corridor:register-off')

/** Dynamic BCWS reports share the registry but never the historical data cache. */
export const statusAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const time = yield* Clock.currentTimeMillis
      return yield* Effect.tryPromise({
        try: (signal) => requestStatus(fetch, signal, new Date(time)),
        catch: readFailure,
      }).pipe(Effect.timeout('12 seconds'))
    }),
  )
  .pipe(Atom.withLabel('corridor:fire-status'))
export const noStatusAtom = notAsked<StatusFeed, never>('corridor:fire-status-off')
