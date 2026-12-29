import * as Effect from 'effect/Effect'
import { notAsked, readFamily } from '@/lib/state/reads'
import { DataFiles } from '@/lib/state/services'
import { parseBasin, parseStations } from '../sources'

// Each outlet has its own read. A slow boundary can only appear on the reach that asked for it.
function source<Input, Output>(label: string, parse: (input: Input) => Output) {
  const read = readFamily('cambio:' + label, (url: string) =>
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => parse(await files.json<Input>(url, signal)),
        catch: (e) => (e instanceof Error ? e : new Error(String(e))),
      }).pipe(Effect.timeout('20 seconds'))
    }),
  )
  const idle = notAsked<Output, Error>('cambio:' + label + '-off')
  return (url: string | null) => (url ? read(url) : idle)
}

export const stationsAtom = source('gauges', parseStations)
export const basinAtom = source('basin', parseBasin)
