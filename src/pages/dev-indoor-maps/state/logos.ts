import * as Effect from 'effect/Effect'
import { AsyncResult, Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles, Fetch } from '@/lib/state/services'
import {
  changeLogos,
  listsText,
  readDraft,
  redoLogos,
  savedLists,
  startLogos,
  undoLogos,
  type LogoDraft,
  type LogoEdit,
  type LogoFile,
  type LogoHistory,
} from '../logoDraft'
import { pictureTypes, readRecords, type Picture, type PictureType } from '../logoSizes'
import sizesUrl from '../logos/sizes.json?url&no-inline'
import sourcesUrl from '../logos/sources.json?url&no-inline'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('The logos could not be opened.'))
type SavedLogos = LogoFile & { hash: string }
const read = (records: string, sources: string): LogoFile => ({
  records: readRecords(JSON.parse(records)),
  sources: JSON.parse(sources),
})

const readLogosAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal): Promise<SavedLogos> => {
          const [records, sources] = (
            await Promise.all([sizesUrl, sourcesUrl].map((url) => files.bytes(url, signal)))
          ).map((bytes) => new TextDecoder().decode(bytes))
          const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(listsText(records, sources)))
          return {
            hash: Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join(''),
            ...read(records, sources),
          }
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:logos-read'))
/** What this page has saved. Its pictures are in the project, but not in the page until it is opened again. */
const savedLogosAtom = Atom.make<{ file?: SavedLogos; done: LogoDraft }>({ done: {} }).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:logos-saved'),
)

const key = 'pgmaps-indoor-logos'
const keptLogosAtom = Atom.writable(
  (): { history: LogoHistory; saved: boolean } => {
    try {
      const stored = localStorage.getItem(key)
      return { history: startLogos(stored ? readDraft(JSON.parse(stored)) : {}), saved: true }
    } catch {
      return { history: startLogos(), saved: false }
    }
  },
  (ctx, history: LogoHistory) => {
    let saved = true
    try {
      if (Object.keys(history.now).length) localStorage.setItem(key, JSON.stringify(history.now))
      else localStorage.removeItem(key)
    } catch {
      // Several scanned logos can be more than a browser keeps.
      saved = false
    }
    ctx.setSelf({ history, saved })
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:logo-changes'))

export type LogoEditing = LogoFile & {
  hash: string
  draft: LogoDraft
  /** Saved from this page, and newer than its own pictures. */
  done: LogoDraft
  history: LogoHistory
  kept: boolean
}
export type LogoAct = 'undo' | 'redo' | 'settle' | { edit: (draft: LogoDraft) => LogoDraft; field?: string }

/** The logos with this browser's changes. */
export const logosAtom = Atom.writable(
  (get): AsyncResult.AsyncResult<LogoEditing, Error> => {
    const { file, done } = get(savedLogosAtom)
    const { history, saved } = get(keptLogosAtom)
    return AsyncResult.map(get(readLogosAtom), (own) => ({
      ...(file ?? own),
      draft: history.now,
      done,
      history,
      kept: saved,
    }))
  },
  (ctx, act: LogoAct) => {
    const { history } = ctx.get(keptLogosAtom)
    if (act === 'undo' || act === 'redo')
      return ctx.set(keptLogosAtom, act === 'undo' ? undoLogos(history) : redoLogos(history))
    if (act === 'settle') {
      if (history.field) ctx.set(keptLogosAtom, { ...history, field: undefined })
      return
    }
    const next = changeLogos(history, act.edit(history.now), act.field)
    if (next !== history) ctx.set(keptLogosAtom, next)
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:logos'))

/** The logo that is open in the editor, by its name. */
export const logoOpenAtom = Atom.make<string | undefined>(undefined).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:logo-open'),
)

/** A logo of the project, to cut a small size from. */
export const projectPictureAtom = Atom.family((url: string) =>
  toolRuntime
    .atom(
      Effect.gen(function* () {
        const files = yield* DataFiles
        return yield* Effect.tryPromise({
          try: async (signal): Promise<Picture> => {
            const bytes = await files.bytes(url, signal)
            const ending = /\.(\w+)(\?|$)/.exec(url)?.[1] as PictureType | undefined
            const type = ending && pictureTypes.includes(ending) ? ending : 'svg'
            if (type === 'svg') return { type, data: new TextDecoder().decode(bytes) }
            let text = ''
            for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
            return { type, data: btoa(text) }
          },
          catch: failed,
        })
      }),
    )
    .pipe(Atom.withLabel('indoor-maps:logo-picture')),
)

/** For a logo that is not read from the project. */
export const projectPictureIdle = Atom.make(AsyncResult.initial<Picture, Error>()).pipe(
  Atom.withLabel('indoor-maps:logo-picture-idle'),
)

/** Writes the project's own files. Only the local dev server can. */
export const saveLogosAtom = toolRuntime
  .fn(({ hash, draft, records, sources }: Pick<LogoEditing, 'hash' | 'draft' | 'records' | 'sources'>, get) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const files = yield* DataFiles
      const saved = yield* Effect.tryPromise({
        try: async (signal): Promise<string | undefined> => {
          if (!import.meta.env.DEV) throw Error('Only the local dev server can save to the project.')
          const reply = await fetch(files.url('/__dev_indoor_logos'), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hash, draft }),
            signal,
          })
          if (reply.status === 409) return undefined
          const answer = (await reply.json().catch(() => ({}))) as { hash?: string; error?: string }
          if (!reply.ok || !answer.hash) throw Error(answer.error || 'The project was not saved.')
          return answer.hash
        },
        catch: failed,
      })
      if (!saved) {
        const { done } = get(savedLogosAtom)
        get.set(savedLogosAtom, { done })
        get.refresh(readLogosAtom)
        return 'stale' as const
      }
      const lists = savedLists({ records, sources }, draft)
      const { done } = get(savedLogosAtom)
      const over = Object.entries(draft).map(([name, { added: _new, ...edit }]): [string, LogoEdit] => [
        name,
        { ...edit, files: { ...done[name]?.files, ...edit.files } },
      ])
      get.set(savedLogosAtom, {
        file: { hash: saved, ...read(lists.records, lists.sources) },
        done: { ...done, ...Object.fromEntries(over) },
      })
      // Changes made while it was being saved stay. A step back would undo files that are written.
      const { history } = get(keptLogosAtom)
      const left = Object.entries(history.now).filter(([name, edit]) => edit !== draft[name])
      get.set(keptLogosAtom, startLogos(Object.fromEntries(left)))
      return 'saved' as const
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:save-logos'))
