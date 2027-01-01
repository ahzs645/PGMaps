import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { LocalFiles, LocalStore, type LocalFile, type StorePlace } from '@/lib/state/services'
import { readFailure } from '@/lib/state/reads'
import { afterQuiet } from '@/lib/state/quiet'
import { parseProject, styleBook, type Project, type SavedStyle } from '../model'

const place: StorePlace = { database: 'pgmaps-site-diagrams-v1', store: 'library', version: 1, stores: ['library'] }
const library = Effect.map(LocalStore, (service) => service.open(place))
const prefix = 'diagram-'
export const libraryAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const store = yield* library
      const keys = yield* store.keys
      const data = yield* store.get<unknown>('styles')
      const styles = yield* Effect.try({ try: () => (data ? styleBook.parse(data) : []), catch: readFailure })
      return {
        projects: keys.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)),
        styles,
        hasDraft: keys.includes('draft'),
      }
    }),
  )
  .pipe(Atom.withLabel('corridor:diagram-library'))
// Recovery has its own slot so an automatic save can never overwrite a named diagram.
export const draftAtom = toolRuntime
  .fn((project: Project) =>
    afterQuiet(
      800,
      Effect.gen(function* () {
        const store = yield* library
        yield* store.set('draft', project)
        return project.name
      }),
    ),
  )
  .pipe(Atom.withLabel('corridor:diagram-recovery'))
type Write = { styles: SavedStyle[] } | { name: string; project?: Project } | { dropDraft: true }
export const saveAtom = toolRuntime
  .fn((value: Write) =>
    Effect.gen(function* () {
      const store = yield* library
      if ('styles' in value) yield* store.set('styles', value.styles)
      else if ('dropDraft' in value) yield* store.remove('draft')
      else if (value.project) yield* store.set(prefix + value.name, value.project)
      else yield* store.remove(prefix + value.name)
    }),
  )
  .pipe(Atom.withLabel('corridor:diagram-save'))
export const openAtom = toolRuntime
  .fn((name: string | null) =>
    Effect.gen(function* () {
      const store = yield* library
      const data = yield* store.get<unknown>(name === null ? 'draft' : prefix + name)
      return yield* Effect.try({ try: () => parseProject(data), catch: readFailure })
    }),
  )
  .pipe(Atom.withLabel('corridor:diagram-open'))
export const readFileAtom = toolRuntime
  .fn((file: LocalFile) =>
    Effect.gen(function* () {
      const files = yield* LocalFiles
      return yield* files.bytes(file)
    }),
  )
  .pipe(Atom.withLabel('corridor:diagram-file'))
