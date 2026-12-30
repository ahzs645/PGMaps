import * as Effect from 'effect/Effect'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles } from '@/lib/state/services'

interface Source {
  id: string
  title: string
  provider: string
  url: string
  more?: string
  layers: string[]
  use: string
  tested: string
  browser: string
  notes: string
  rights: string
  endpoint: string
}

export const powerSourcesAtom = toolRuntime.atom(
  Effect.gen(function* () {
    const files = yield* DataFiles
    return yield* Effect.tryPromise({
      try: (signal) => files.json<{ checked: string; sources: Source[] }>('/data/bc-power/sources.json', signal),
      catch: () => Error('The source catalogue could not be loaded.'),
    })
  }),
)
