/**
 * The crossing panel's modelled-flow read (`WetFlowSection.tsx`) as an atom (`docs/state-atoms.md`):
 * wet's published monthly flow on the FWA segment at a crossing (`src/lib/watershed/wetFlow.ts`).
 * One read per blue line and measure, asked only by the panel's button. Evidence for the reviewer:
 * never in the project file, and it never sizes a culvert. The network is the `Fetch` service.
 */
import * as Effect from 'effect/Effect'
import { decompressParquet } from '@/lib/parquet/zstd'
import { readFailure, readFamily } from '@/lib/state/reads'
import { Fetch } from '@/lib/state/services'
import { readWetFlowAt, type WetFlowRequest } from '@/lib/watershed/wetFlow'

export const wetFlowReadAtom = readFamily('road-design:wet-flow', (request: WetFlowRequest) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    return yield* Effect.tryPromise({
      try: (signal) => readWetFlowAt(request, fetch, decompressParquet, signal),
      catch: readFailure,
    })
  }),
)
