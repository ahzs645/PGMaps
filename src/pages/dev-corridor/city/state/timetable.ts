import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { notAsked, readFailure } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles } from '@/lib/state/services'
import { checkedSchedule, type Schedule } from '../departures'

/** One optional edition per city visit. Moving between stops reuses the checked schedule. */
export const timetable = Atom.family((url: string) =>
  toolRuntime
    .atom(
      Effect.gen(function* () {
        const files = yield* DataFiles
        return yield* Effect.tryPromise({
          try: async (signal) => checkedSchedule(await files.json<unknown>(url, signal)),
          catch: readFailure,
        })
      }),
    )
    .pipe(Atom.keepAlive, Atom.withLabel('corridor:city-timetable')),
)
export const noTimetable = notAsked<Schedule, ReturnType<typeof readFailure>>('corridor:no-timetable')
