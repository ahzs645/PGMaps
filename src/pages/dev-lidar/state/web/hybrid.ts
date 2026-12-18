import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { FileReadFailure, LocalFiles, type LocalFile } from '@/lib/state/services'
import { parseHybrid } from '../../inventory/hybrid'

export const readHybridAtom = toolRuntime
  .fn((file: LocalFile) =>
    Effect.gen(function* () {
      if (file.size > 12_000_000)
        return yield* Effect.fail(new FileReadFailure({ message: 'Use a hybrid inventory below 12 MB.' }))
      const reader = yield* LocalFiles
      const bytes = yield* reader.bytes(file)
      return yield* Effect.try({
        try: () => parseHybrid(new TextDecoder('utf-8', { fatal: true }).decode(bytes)),
        catch: (e) =>
          new FileReadFailure({
            message:
              e instanceof SyntaxError
                ? 'Invalid JSON. Choose PGMaps.inventory.json.'
                : e instanceof Error
                  ? e.message
                  : 'Unable to open hybrid inventory.',
          }),
      })
    }),
  )
  .pipe(Atom.withLabel('lidar:hybrid-import'))
