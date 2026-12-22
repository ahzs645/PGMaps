import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { Fetch } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import { readFailure } from '@/lib/state/reads'
import { localDay } from '@/lib/state/clock'
import { workerCall, noWorker, type WorkerStarter } from '@/lib/state/worker'
import url from '../basins.json?url'
import type { Basin, Transfer } from '../model'
import type { ColourBy } from '../past'
import { findWatersheds } from '../nearby'

export const choiceAtom = Atom.make(0).pipe(Atom.keepAlive)
export const transferAtom = Atom.make<Transfer | null>(null).pipe(Atom.keepAlive, Atom.withLabel('eca:transfer'))
export const settingsAtom = Atom.make({
  years: 40,
  fire: 100,
  proposal: 0,
  target: null as number | null,
  alongside: true,
}).pipe(Atom.keepAlive)
export const examplesAtom = toolRuntime.atom(
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    return yield* Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch(url, { signal })
        if (!response.ok) throw Error('Could not load watershed examples.')
        return (await response.json()) as Basin[]
      },
      catch: readFailure,
    })
  }),
)

export const nearbyAtom = toolRuntime.fn((input: Transfer) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    return yield* Effect.tryPromise({
      try: (signal) => findWatersheds(input.geometry, fetch, signal),
      catch: readFailure,
    })
  }),
)

export const showMapAtom = Atom.make(false).pipe(Atom.keepAlive)
/** What the map's colours stand for, and what the second panel lists. */
export const colourByAtom = Atom.make<ColourBy>('type').pipe(Atom.keepAlive)
export const figuresAtom = Atom.make<'ahead' | 'past'>('ahead').pipe(Atom.keepAlive)
export const workerAtom = Atom.make<WorkerStarter>(noWorker('watershed history')).pipe(Atom.keepAlive)
export const historyAtom = toolRuntime.fn((request: Pick<Basin, 'geometry' | 'name' | 'ref'>, get) =>
  Effect.gen(function* () {
    const readOn = yield* localDay
    const reply = yield* workerCall<{ basin: Basin } | { error: string }>(get(workerAtom).start, { request, readOn })
    if ('error' in reply) return yield* Effect.fail(readFailure(Error(reply.error)))
    return reply.basin
  }),
)
