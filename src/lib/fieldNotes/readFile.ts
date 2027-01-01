import { Atom } from 'effect/reactivity'
import { Effect } from 'effect'
import { toolRuntime } from '@/lib/state/runtime'
import { LocalFiles, type LocalFile } from '@/lib/state/services'
import { readNotes, maxFile, maxImage, largeFile, imageHint, photoData } from '@/lib/fieldNotes/notebook'

import { openMappingFile } from '@/lib/fieldNotes/interchange'
import { readForm } from '@/lib/fieldNotes/forms'
type Read = {
  file: LocalFile
  photo: boolean
  newId?: () => string
  at?: string
  form?: boolean
  fieldOnly?: boolean
  binary?: (data: ArrayBuffer) => Promise<import('./notebook').FieldNote[]>
  capture?: (data: ArrayBuffer) => Promise<import('./alignment').Capture | undefined>
  decode: (data: ArrayBuffer) => string
}
export const readFieldFileAtom = toolRuntime
  .fn((ask: Read) =>
    Effect.gen(function* () {
      if (ask.file.size > (ask.photo ? maxImage : ask.form ? 500000 : maxFile))
        return yield* Effect.fail(Error(ask.photo ? imageHint : largeFile))
      const { bytes } = yield* LocalFiles
      const data = yield* bytes(ask.file)
      return yield* Effect.tryPromise({
        try: async () =>
          ask.form
            ? { form: readForm(ask.decode(data)) }
            : ask.photo
              ? { image: photoData(ask.decode(data)), capture: await ask.capture?.(data) }
              : {
                  notes: ask.fieldOnly
                    ? readNotes(ask.decode(data))
                    : ask.binary
                      ? await ask.binary(data)
                      : openMappingFile(ask.decode(data), ask.newId!, ask.at!),
                },
        catch: (e) => (e instanceof Error ? e : Error('Cannot read this field file.')),
      })
    }),
  )
  .pipe(Atom.withLabel('explorer:read-field-file'))
