import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { notAsked, requestAtoms, readFailure } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles } from '@/lib/state/services'
import type { Grid } from '../catalogue'
import { checkedBedrock, type Bedrock, type BedrockFile } from '../bedrock/grid'

export const noBedrock = notAsked<Bedrock, ReturnType<typeof readFailure>>('corridor:tabletop:no-bedrock')

/** Each extract must match the dimensions and projection of the displayed plate.
 * A site that has no unit at a point has no inferred class there. */
export const bedrockRead = requestAtoms(({ grid, url }: { grid: Grid; url: string }) =>
  toolRuntime
    .atom(
      Effect.gen(function* () {
        const files = yield* DataFiles
        return yield* Effect.tryPromise({
          try: async (signal) => checkedBedrock(grid, await files.json<BedrockFile>(url, signal)),
          catch: readFailure,
        })
      }),
    )
    .pipe(Atom.withLabel('corridor:tabletop:bedrock')),
)
