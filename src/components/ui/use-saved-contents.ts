/**
 * A contents list's saved presets, kept in this browser (`localStorage`, key
 * `pgmaps.documentContents.<listId>`) for a list that has no presets of its own. The rules are
 * `src/lib/documentContents/savedContents.ts`; this is only the store. Every read and write is
 * guarded: a store that cannot be read reads as empty, and a refused write is reported in
 * `writeError`, never thrown, while the change lasts as long as the page is open. Entries that no
 * longer read are kept as stored and listed in `unreadable`.
 */
import { Atom } from 'effect/reactivity'
import { useMemo } from 'react'

import {
  readSavedContents,
  withSavedContents,
  withoutSavedContents,
  type SavedContents,
} from '@/lib/documentContents/savedContents'
import { appRegistry, useAppAtomValue } from '@/lib/state/web/appRegistry'

export const SAVED_CONTENTS_KEY_PREFIX = 'pgmaps.documentContents.'

export type SavedContentsState = {
  saved: readonly SavedContents[]
  unreadable: ReadonlyArray<{ index: number; error: string }>
  /** Why the last write was refused (private window, quota), or null. */
  writeError: string | null
}

/** What one list keeps: the entries as stored, and what they read as. */
type Kept = { raw: unknown[]; state: SavedContentsState }

function keptOf(raw: unknown[], writeError: string | null): Kept {
  const read = readSavedContents(raw)
  return { raw, state: { saved: read.saved, unreadable: read.unreadable, writeError } }
}

function readRaw(key: string): unknown[] {
  try {
    const text = window.localStorage.getItem(key)
    const parsed: unknown = text ? JSON.parse(text) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/**
 * One list's presets, an atom of the web app's registry (`docs/state-atoms.md`, **Stores**). Read
 * from this browser on first use and again when another tab writes them; writing the raw entries
 * keeps them, or keeps them for the visit with `writeError` when the browser refuses.
 */
export const savedContentsAtom = Atom.family((listId: string) => {
  const key = `${SAVED_CONTENTS_KEY_PREFIX}${listId}`
  return Atom.writable(
    (get): Kept => {
      if (typeof window === 'undefined') return keptOf([], null)
      const onStorage = (event: StorageEvent) => {
        if (event.key === key) get.setSelf(keptOf(readRaw(key), null))
      }
      window.addEventListener('storage', onStorage)
      get.addFinalizer(() => window.removeEventListener('storage', onStorage))
      return keptOf(readRaw(key), null)
    },
    (ctx, raw: unknown[]) => {
      let writeError: string | null = null
      try {
        window.localStorage.setItem(key, JSON.stringify(raw))
      } catch (error) {
        writeError = `This browser did not keep your presets (${error instanceof Error ? error.message : 'storage refused'}): they last while the page is open.`
      }
      ctx.setSelf(keptOf(raw, writeError))
    },
  ).pipe(Atom.keepAlive, Atom.withLabel(`pgmaps:saved-contents:${listId}`))
})

function newId() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch {
    // Fall through to a time and random id.
  }
  return `saved-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** The raw entries with the readable ones replaced by `saved`, keeping unreadable entries where they were. */
function rawWith(kept: Kept, saved: readonly SavedContents[]): unknown[] {
  const unreadable = new Set(kept.state.unreadable.map((entry) => entry.index))
  return [...kept.raw.filter((_, index) => unreadable.has(index)), ...saved]
}

export type SavedContentsStore = SavedContentsState & {
  /** Saves the parts' states (and order) under `name`; a name in use is replaced. Returns the preset, or an error. */
  save: (
    name: string,
    states: Record<string, string>,
    order?: readonly string[],
  ) => { preset: SavedContents } | { error: string }
  remove: (id: string) => void
  /** Deletes an entry that no longer reads. */
  removeUnreadable: (index: number) => void
}

/** The saved presets of the contents list `listId`, kept current across tabs. */
export function useSavedContents(listId: string): SavedContentsStore {
  const atom = savedContentsAtom(listId)
  const kept = useAppAtomValue(atom)
  return useMemo(() => {
    const latest = () => appRegistry.get(atom)
    const write = (raw: unknown[]) => appRegistry.set(atom, raw)
    return {
      ...kept.state,
      save: (name, states, order) => {
        const now = latest()
        const result = withSavedContents(now.state.saved, { id: newId(), name, states, order })
        if ('error' in result) return result
        write(rawWith(now, result.saved))
        return { preset: result.preset }
      },
      remove: (id) => {
        const now = latest()
        write(rawWith(now, withoutSavedContents(now.state.saved, id)))
      },
      removeUnreadable: (index) => write(latest().raw.filter((_, at) => at !== index)),
    }
  }, [kept, atom])
}
