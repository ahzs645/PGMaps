import * as Effect from 'effect/Effect'
import { notAsked, readFailure, readFamily } from '@/lib/state/reads'
import { DataFiles } from '@/lib/state/services'
import { checkArchive, type ArchiveFrame, type BuildingArchive } from '..'

export const noBuildingArchive = notAsked<BuildingArchive, ReturnType<typeof readFailure>>(
  'corridor:no-building-archive',
)
export const buildingArchiveRead = readFamily(
  'corridor:building-archive',
  ({ url, origin, bounds }: ArchiveFrame & { url: string }) =>
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => checkArchive(await files.json<unknown>(url, signal), { origin, bounds }),
        catch: readFailure,
      })
    }),
)
