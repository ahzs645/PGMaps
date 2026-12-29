import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { Fetch, type FetchFn } from '@/lib/state/services'
import { notAsked } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { hoursUrl, readLibraryHours, type PlaceHours, type RoomTimes } from '../libraryFeed'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('The library could not be reached.'))
/**
 * LibCal lets other websites read its hours but not its free times, so those come through
 * `scripts/library-worker`. While developing, Vite answers in its place.
 */
export const roomTimesUrl: string | undefined = import.meta.env.DEV
  ? import.meta.env.BASE_URL + '__dev_library'
  : import.meta.env.VITE_LIBRARY_URL || undefined

const json = async (fetch: FetchFn, url: string, signal: AbortSignal): Promise<unknown> => {
  const answer = await fetch(url, { signal, credentials: 'omit' })
  if (!answer.ok) throw Error('The library’s booking site did not answer.')
  return answer.json()
}

/** The library's opening hours for three weeks, straight from its public feed. */
export const libraryHoursAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      return yield* Effect.tryPromise({
        try: async (signal) => readLibraryHours(await json(fetch, hoursUrl(3), signal)),
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:library-hours'))

/** When each study room is free. Undefined where this build has no address to ask. */
export const roomTimesAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      if (!roomTimesUrl) return undefined
      return yield* Effect.tryPromise({
        try: async (signal) => (await json(fetch, roomTimesUrl, signal)) as RoomTimes,
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:room-times'))

/** In its place while nothing shows the times, so the page does not ask for them. */
export const roomTimesIdle = notAsked<RoomTimes | undefined, Error>('indoor-maps:room-times-idle')
export const libraryHoursIdle = notAsked<PlaceHours[], Error>('indoor-maps:library-hours-idle')
