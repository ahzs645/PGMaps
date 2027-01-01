import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { localDay } from '@/lib/state/clock'
import { readFailure } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles } from '@/lib/state/services'
import { readIntervals } from '../analysis'
import type { ReportInput } from '../document'
import source from '../intervals.json?url'

/** One versioned file for the entire report. Changing a figure never reads the network. */
export const intervalsAtom = toolRuntime
  .atom(
    Effect.flatMap(DataFiles, (files) =>
      Effect.tryPromise({
        try: async (signal) => readIntervals(await files.json(source, signal)),
        catch: readFailure,
      }),
    ),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('tree-turnover:intervals'))

export const reportAtom = toolRuntime
  .fn((input: ReportInput) =>
    Effect.gen(function* () {
      // A second edit to the title cancels the pending render.
      yield* Effect.sleep('180 millis')
      const day = yield* localDay
      return yield* Effect.tryPromise({
        try: async () => (await import('../files')).reportFiles(input, day),
        catch: readFailure,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('tree-turnover:report'))
