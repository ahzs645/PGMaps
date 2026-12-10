import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { useCallback } from 'react'
import { rememberMapping, type ImportMapping, type SavedMapping } from './importMapping'
import { savedMappingsAtom } from './state/preferences'

/**
 * Import mappings saved in this browser (guide `exports-and-project-files.md`, **Mapping a layer's
 * fields**), kept by `savedMappingsAtom` (`state/preferences.ts`). Never in a project file: a mapping
 * describes the person's files, not the project.
 */
export function useSavedMappings(): {
  saved: readonly SavedMapping[]
  /** Records the mappings an import used; storage that refuses (private mode, full) only loses the memory. */
  remember: (
    entries: readonly { key: string; fileName: string; mapping: ImportMapping; guess: ImportMapping }[],
  ) => void
  /** Forgets the mapping saved for `key`, so the next file of that shape starts from the guess. */
  forget: (key: string) => void
} {
  const saved = useAtomValue(savedMappingsAtom)
  const set = useAtomSet(savedMappingsAtom)
  const remember = useCallback(
    (entries: readonly { key: string; fileName: string; mapping: ImportMapping; guess: ImportMapping }[]) => {
      if (!entries.length) return
      const now = new Date().toISOString()
      set((list) => entries.reduce((next, entry) => rememberMapping(next, entry, now), [...list]))
    },
    [set],
  )
  const forget = useCallback((key: string) => set((list) => list.filter((item) => item.key !== key)), [set])
  return { saved, remember, forget }
}
