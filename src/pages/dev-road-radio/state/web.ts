import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles, LocalFiles, type LocalFile } from '@/lib/state/services'
import { readCatalogue, readNotes, type Atlas } from '../model'
import snapshot from '../catalogue.json?url'

export const catalogueAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise(async (signal) => readCatalogue(await files.json(snapshot, signal)))
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('road-radio:catalogue'))

export const importNotesAtom = toolRuntime
  .fn(({ file, atlas }: { file: LocalFile; atlas: Atlas }) =>
    Effect.gen(function* () {
      const files = yield* LocalFiles
      const bytes = yield* files.bytes(file)
      return yield* Effect.try({
        try: () => readNotes(JSON.parse(new TextDecoder().decode(bytes)), atlas),
        catch: (err) => (err instanceof Error ? err : new Error('Unreadable notebook.')),
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('road-radio:import-notes'))
