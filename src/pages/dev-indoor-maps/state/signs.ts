import * as Effect from 'effect/Effect'
import { AsyncResult, Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles, Fetch } from '@/lib/state/services'
import { sha256Hex } from '@/lib/sha256'
import { readDesigns } from '../signs/signArt'
import designsUrl from '../signs/sign-designs.json?url'
import {
  changeSigns,
  ontoSigns,
  redoSigns,
  signChanges,
  startSigns,
  undoSigns,
  type Designs,
  type SignSteps,
} from '../signs/signDraft'
import type { SignUse } from '../signs/signUses'
import { marksAtom } from './web'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('The signs could not be opened.'))
type SavedSigns = { hash: string; designs: Designs }

const readSignsAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal): Promise<SavedSigns> => {
          const bytes = await files.bytes(designsUrl, signal)
          const designs = readDesigns(JSON.parse(new TextDecoder().decode(bytes)))
          return { hash: await sha256Hex(bytes), designs }
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:signs-read'))
/** The file as this page last saved it. */
const savedSignsAtom = Atom.make<SavedSigns | undefined>(undefined).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:signs-saved'),
)

const key = 'pgmaps-campus-signs'
/** `was` is the project's file that the changes were made to. */
type Kept = { was: Designs; steps: SignSteps }
/** What is half typed is no design yet, so only its bones are looked at. */
function readDraft(value: unknown): Designs {
  if (!Array.isArray(value) || !value.every((d) => typeof d?.id === 'string' && Array.isArray(d.items)))
    throw Error('These changes cannot be read.')
  return value as Designs
}
/** The changes as this browser keeps them. */
const keptSignsAtom = Atom.writable(
  (): { kept?: Kept; saved: boolean } => {
    try {
      const stored = localStorage.getItem(key)
      if (!stored) return { saved: true }
      const { was, now } = JSON.parse(stored) as { was?: unknown; now?: unknown }
      return { kept: { was: readDraft(was), steps: startSigns(readDraft(now)) }, saved: true }
    } catch {
      return { saved: false }
    }
  },
  (ctx, kept: Kept) => {
    let saved = true
    try {
      if (!signChanges(kept.was, kept.steps.now).length) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify({ was: kept.was, now: kept.steps.now }))
    } catch {
      saved = false
    }
    ctx.setSelf({ kept, saved })
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:sign-changes'))

export type SignEditing = {
  designs: Designs
  /** The project's own. */
  file: Designs
  hash: string
  steps: SignSteps
  kept: boolean
  /** The project's file is newer than the changes. These were changed in both. */
  both?: string[]
}
export type SignAct =
  | 'undo'
  | 'redo'
  /** Ends a drag or a run of typing, so the next is a step of its own. */
  | 'settle'
  /** Goes on from the newer project file. */
  | 'accept'
  | { edit: (designs: Designs) => Designs; field?: string }

/** The campus's sign designs with this browser's changes. */
export const signsAtom = Atom.writable(
  (get): AsyncResult.AsyncResult<SignEditing, Error> => {
    const saved = get(savedSignsAtom)
    const { kept, saved: keeps } = get(keptSignsAtom)
    return AsyncResult.map(get(readSignsAtom), (read) => {
      const { hash, designs: file } = saved ?? read
      const desk = { file, hash, kept: keeps }
      if (!kept) return { ...desk, designs: file, steps: startSigns(file) }
      if (!signChanges(kept.was, file).length) return { ...desk, designs: kept.steps.now, steps: kept.steps }
      // Steps made to an older file cannot be taken on this one.
      const { designs, both } = ontoSigns(kept.was, kept.steps.now, file)
      return { ...desk, designs, both, steps: startSigns(designs) }
    })
  },
  (ctx, act: SignAct) => {
    const result = ctx.get(signsAtom)
    if (!AsyncResult.isSuccess(result)) return
    const { steps, file: was, both } = result.value
    const keep = (next: SignSteps) => ctx.set(keptSignsAtom, { was, steps: next })
    if (act === 'undo') keep(undoSigns(steps))
    else if (act === 'redo') keep(redoSigns(steps))
    else if (act === 'accept') keep(steps)
    else if (act === 'settle') {
      if (steps.field && !both) keep({ ...steps, field: undefined })
    } else {
      const next = changeSigns(steps, act.edit(steps.now), act.field)
      if (next !== steps) keep(next)
    }
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:signs'))

/** Where each design stands on campus. The halls and the buildings are large, so they come after the drawings. */
export const signUsesAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const marks = yield* get.result(marksAtom)
      return yield* Effect.tryPromise({
        try: async (): Promise<SignUse[]> => {
          const [{ signUses }, { outsideGroups }, { halls }] = await Promise.all([
            import('../signs/signUses'),
            import('../outsideGroups'),
            import('../indoorMaterials'),
          ])
          return signUses(marks, outsideGroups, halls)
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:sign-uses'))

/** Writes the project's own file. Only the local dev server can. */
export const saveSignsAtom = toolRuntime
  .fn(({ hash, designs }: SavedSigns, get) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const files = yield* DataFiles
      const saved = yield* Effect.tryPromise({
        try: async (signal): Promise<SavedSigns | undefined> => {
          if (!import.meta.env.DEV) throw Error('Only the local dev server can save to the project.')
          const reply = await fetch(files.url('/__dev_indoor_signs'), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hash, designs }),
            signal,
          })
          if (reply.status === 409) return undefined
          const answer = (await reply.json().catch(() => ({}))) as Partial<SavedSigns> & { error?: string }
          if (!reply.ok || !answer.hash || !answer.designs) throw Error(answer.error || 'The project was not saved.')
          return { hash: answer.hash, designs: answer.designs }
        },
        catch: failed,
      })
      get.set(savedSignsAtom, saved)
      if (!saved) {
        get.refresh(readSignsAtom)
        return 'stale' as const
      }
      // Steps back stay possible, and so do changes made while it was being saved.
      const { kept } = get(keptSignsAtom)
      if (kept) get.set(keptSignsAtom, { was: saved.designs, steps: kept.steps })
      return 'saved' as const
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:save-signs'))
