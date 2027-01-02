import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { inflated } from '@/lib/fetchJson'
import { sha256Hex } from '@/lib/sha256'
import { readFamily } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles, type DataFilesApi } from '@/lib/state/services'
import { decodeSchedule, type Term, type Snapshot } from '../classes/schedule'

export const scheduleBase = '/data/unbc-schedule/'
const validHash = (hash: string) => /^[a-f0-9]{64}$/.test(hash)
const failed = (error: unknown) => (error instanceof Error ? error : new Error('The timetable could not be read.'))

type Index = { version: number; terms: Term[] }
export const termsAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => {
          const index = await files.json<Index>(scheduleBase + 'index.json', signal)
          if (
            index.version !== 1 ||
            !index.terms.length ||
            index.terms.some((t) => !/^20\d\d0[135]$/.test(t.term) || !validHash(t.sha256))
          ) {
            throw new Error('Unknown schedule format')
          }
          return index.terms
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:class-terms'))

/** A host can send the file with Content-Encoding, in which case the browser already unzipped it. */
async function verified<T>(files: DataFilesApi, name: string, hash: string, signal: AbortSignal) {
  const bytes = await files.bytes(scheduleBase + name + '.json.gz?v=' + hash, signal)
  const raw = bytes[0] === 31 && bytes[1] === 139 ? await inflated(bytes) : bytes
  if ((await sha256Hex(raw)) !== hash) throw new Error('The timetable changed. Reload for the latest version.')
  return JSON.parse(new TextDecoder().decode(raw)) as T
}

export const meetingsAtom = readFamily('indoor-maps:classes', (terms: Pick<Term, 'term' | 'sha256'>[]) =>
  Effect.gen(function* () {
    const files = yield* DataFiles
    const rows = yield* Effect.tryPromise({
      try: (signal) =>
        Promise.all(
          terms.map(async ({ term, sha256 }) =>
            decodeSchedule(term, await verified<Snapshot>(files, term, sha256, signal)),
          ),
        ),
      catch: failed,
    })
    return rows.flat()
  }),
)

type Catalogue = { retrieved: string; subjects: Record<string, string>; terms: string[] }
type Version = { course: string; terms: string[]; level: string; description: string }

const catalogueAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: (signal) => files.json<Catalogue>(scheduleBase + 'catalogue/index.json', signal),
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:catalogue'))

/** Only opening a description asks for the index and that subject's dated catalogue entries. */
export const subjectAtom = Atom.family((subject: string) =>
  toolRuntime
    .atom((get) =>
      Effect.gen(function* () {
        const files = yield* DataFiles
        const index = yield* get.result(catalogueAtom)
        const hash = index.subjects[subject]
        const versions =
          /^[A-Z]+$/.test(subject) && validHash(hash)
            ? yield* Effect.tryPromise({
                try: (signal) => verified<Version[]>(files, 'catalogue/' + subject, hash, signal),
                catch: failed,
              })
            : []
        return { versions, retrieved: index.retrieved }
      }),
    )
    .pipe(Atom.withLabel('indoor-maps:catalogue-' + subject)),
)
