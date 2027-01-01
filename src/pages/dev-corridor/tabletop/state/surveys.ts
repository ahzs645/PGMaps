import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { notAsked, requestAtoms, readFailure } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles } from '@/lib/state/services'
import type { Grid } from '../catalogue'
import { checkedPair, type SurveyPair, type SurveyFile } from '../surveys/pair'

export const noSurvey = notAsked<SurveyPair, ReturnType<typeof readFailure>>('corridor:tabletop:no-surveys')

/** Keep the already loaded 2025 terrain by reference. It verifies every shared
 * height in the small paired extract without serialising a terrain grid as a key. */
export const surveyRead = requestAtoms(({ grid, url }: { grid: Grid; url: string }) =>
  toolRuntime
    .atom(
      Effect.gen(function* () {
        const files = yield* DataFiles
        return yield* Effect.tryPromise({
          try: async (signal) => checkedPair(grid, await files.json<SurveyFile>(url, signal)),
          catch: readFailure,
        })
      }),
    )
    .pipe(Atom.withLabel('corridor:tabletop:surveys')),
)
