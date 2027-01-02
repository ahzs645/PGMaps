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

import { dataUrl } from '@/lib/dataUrl'
import { supplements } from '../layerModel'

export const supplementsAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise(async (signal) => {
        const [coverage, markers, references] = await Promise.all(
          ['coverage', 'kilometres', 'references'].map((name) =>
            files.json(dataUrl('road-radio', name + '.json'), signal),
          ),
        )
        return supplements.parse({ coverage, markers, references })
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('road-radio:supplements'))

export const readLocalAtom = toolRuntime
  .fn((file: LocalFile) =>
    Effect.gen(function* () {
      const files = yield* LocalFiles
      return yield* files.bytes(file)
    }),
  )
  .pipe(Atom.withLabel('road-radio:read-local'))
