/**
 * The BCER tab's read (`docs/state-atoms.md`, **Async reads**). Portable.
 *
 * Opening the tab reads the wells once for the page's life (`bcerWellsAtom`); leaving it before the
 * read ends interrupts the read, and a failed read is tried again the next time the tab opens, as
 * the hook's `loaded` flag did.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { BCER_DATA_BASE } from '@/lib/bcer/data'
import { toolRuntime } from '@/lib/state/runtime'
import { readBcerWells, type BcerWells } from '../bcerData'
import { failureMessage, miscTabAtom, pgDataReadsAtom } from './reads'

export const bcerWellsAtom = Atom.make<BcerWells | null>(null).pipe(Atom.keepAlive, Atom.withLabel('pgdata:bcer-wells'))

const bcerActiveAtom = Atom.make((get) => get(miscTabAtom) === 'bcer').pipe(Atom.withLabel('pgdata:bcer-active'))

/** `true` once the wells are read; `false` while the tab is closed or they were read before. */
export const bcerReadAtom = toolRuntime
  .atom((get) => {
    if (!get(bcerActiveAtom) || get.once(bcerWellsAtom)) return Effect.succeed(false)
    const reads = get(pgDataReadsAtom)
    return Effect.gen(function* () {
      const wells = yield* Effect.tryPromise({
        try: (signal) => readBcerWells(reads.json, BCER_DATA_BASE, signal),
        catch: failureMessage('Unable to load BCER well data'),
      })
      get.set(bcerWellsAtom, wells)
      return true
    })
  })
  .pipe(Atom.withLabel('pgdata:bcer-read'))
