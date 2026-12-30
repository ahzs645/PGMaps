import * as Effect from 'effect/Effect'
import { inflated } from '@/lib/fetchJson'
import { readFailure, readFamily } from '@/lib/state/reads'
import { DataFiles } from '@/lib/state/services'
import { decode } from '../model'

/** Static hosts can serve a .gz directly or decode it as a content encoding. */
export const gridRead = readFamily('corridor:screening', (path: string) =>
  Effect.gen(function* () {
    const files = yield* DataFiles
    return yield* Effect.tryPromise({
      try: async (signal) => {
        const bytes = await files.bytes(path, signal)
        return decode(bytes[0] === 31 && bytes[1] === 139 ? await inflated(bytes) : bytes)
      },
      catch: readFailure,
    })
  }),
)
