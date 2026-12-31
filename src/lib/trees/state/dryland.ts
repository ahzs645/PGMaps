import { Atom } from 'effect/reactivity'
import * as Effect from 'effect/Effect'
import { DataFiles } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import { readFailure } from '@/lib/state/reads'
import { decodeDryland, type PackedBank } from '../dryland'

/** The client resolves the local file URL. The reader has no browser dependencies. */
export const drylandPathAtom = Atom.make('').pipe(Atom.keepAlive, Atom.withLabel('trees:drylandPath'))
export const drylandBankAtom = toolRuntime
  .atom((get) => {
    const path = get(drylandPathAtom)
    return Effect.gen(function* () {
      const data = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => decodeDryland(await data.json<PackedBank>(path, signal)),
        catch: readFailure,
      })
    })
  })
  .pipe(Atom.keepAlive, Atom.withLabel('trees:drylandBank'))
