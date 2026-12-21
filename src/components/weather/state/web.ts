import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import { createForecastReader, weatherUnavailable } from '@/lib/mapApps/localWeather'
import { readFamily } from '@/lib/state/reads'
import { Fetch } from '@/lib/state/services'

const read = createForecastReader()

export const localWeatherAtom = readFamily('localWeather', (url: string) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    const now = yield* Clock.currentTimeMillis
    return yield* Effect.tryPromise({
      try: (signal) =>
        read(url, now, async () => {
          const response = await fetch(url, {
            signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            redirect: 'error',
          })
          if (!response.ok) throw Error(weatherUnavailable)
          return response.json()
        }),
      catch: () => Error(weatherUnavailable),
    })
  }),
)
