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
import type { GroundFigures } from '../ground'
import type { GroundRequest } from '../ground.worker'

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
export const figuresAtom = Atom.make<'ahead' | 'past' | 'schedules' | 'ground'>('ahead').pipe(Atom.keepAlive)
export const workerAtom = Atom.make<WorkerStarter>(noWorker('watershed history')).pipe(Atom.keepAlive)
export const historyAtom = toolRuntime.fn((request: Pick<Basin, 'geometry' | 'name' | 'ref'>, get) =>
  Effect.gen(function* () {
    const readOn = yield* localDay
    const reply = yield* workerCall<{ basin: Basin } | { error: string }>(get(workerAtom).start, { request, readOn })
    if ('error' in reply) return yield* Effect.fail(readFailure(Error(reply.error)))
    return reply.basin
  }),
)

/** The watershed whose roads, streams and heights are wanted, with the block it came with. */
export const groundOfAtom = Atom.make<{ basin: Basin; block?: Transfer } | null>(null).pipe(Atom.keepAlive)
export const groundWorkerAtom = Atom.make<WorkerStarter>(noWorker('watershed roads and streams')).pipe(Atom.keepAlive)
/** Read once for a watershed and kept while the page is open, so going between the figures reads nothing again. */
export const groundAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const of = get(groundOfAtom)
      if (!of) return null
      const readOn = yield* localDay
      const request: GroundRequest = {
        basin: of.basin.geometry,
        rows: of.basin.rows.map((row) => row.geometry),
        cuts: cutsOf(of.block),
      }
      const reply = yield* workerCall<{ figures: GroundFigures } | { error: string }>(get(groundWorkerAtom).start, {
        request,
        readOn,
      })
      if ('error' in reply) return yield* Effect.fail(readFailure(Error(reply.error)))
      return { of, figures: reply.figures }
    }),
  )
  .pipe(Atom.keepAlive)
/** The block's own shape, then the plan's others: the order the shares on high ground come back in. */
export const cutsOf = (block?: Transfer) =>
  block ? [block.geometry, ...(block.others ?? []).map((cut) => cut.geometry)] : []
