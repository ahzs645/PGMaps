import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { readFailure } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import { decodeLandscape } from '../review/landscapeArchive'
import url from '../../../../packages/legal-rules/observations/pg-history.bin?url'

// Fetch the static archive on first use. No block geometry or event data leaves the planner.
export const landscapeArchiveAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      return yield* Effect.tryPromise({
        try: async (signal) => {
          const response = await fetch(url, { signal })
          if (!response.ok) throw Error('Could not load the dated inventory maps.')
          return decodeLandscape(new Uint8Array(await response.arrayBuffer()))
        },
        catch: readFailure,
      })
    }),
  )
  // Editing a date temporarily unmounts the panel. Reuse the decoded map across edits.
  .pipe(Atom.setIdleTTL('1 minute'), Atom.withLabel('block-planning.landscapeArchive'))
