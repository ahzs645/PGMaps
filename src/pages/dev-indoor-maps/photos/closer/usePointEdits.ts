/** What a person did to the points of each pair, for as long as the page is open, and the way back from it. */
import { useCallback, useState } from 'react'
import type { PairedPoint } from './points'

/** By pair, the last on top. */
export type Edits = ReadonlyMap<string, readonly (readonly PairedPoint[])[]>
const STEPS_BACK = 50

export const withEdit = (edits: Edits, key: string, points: readonly PairedPoint[]): Edits =>
  new Map(edits).set(key, [...(edits.get(key) ?? []), points].slice(-STEPS_BACK))
/** Before the last change, or before them all. */
export function withoutEdit(edits: Edits, key: string, all = false): Edits {
  const next = new Map(edits)
  const left = all ? [] : (edits.get(key) ?? []).slice(0, -1)
  if (left.length) next.set(key, left)
  else next.delete(key)
  return next
}

export function usePointEdits() {
  const [edits, setEdits] = useState<Edits>(new Map())
  return {
    /** As they are now, or nothing where the automatic ones were left as they came. */
    of: (key: string) => edits.get(key)?.at(-1),
    put: useCallback(
      (key: string, points: readonly PairedPoint[]) => setEdits((was) => withEdit(was, key, points)),
      [],
    ),
    back: useCallback((key: string, all?: boolean) => setEdits((was) => withoutEdit(was, key, all)), []),
  }
}
export type PointEdits = ReturnType<typeof usePointEdits>
