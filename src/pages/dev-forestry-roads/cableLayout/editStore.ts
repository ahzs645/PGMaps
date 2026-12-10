/**
 * Adjusting a D-line's support layout by hand, read by the sidebar section and the D-line chart alike,
 * over the designer's registry (`state/cableLayout.ts`, which holds the rules):
 *
 * - the re-check of the edited layout, started `EDIT_CHECK_DELAY_MS` after the last change. A newer
 *   edit interrupts the wait and a check still running (its worker is terminated), so only the latest
 *   edit's result is ever kept as current. The last finished result stays drawn while the next runs.
 * - the row picked in the sidebar to locate on the chart and the plan.
 */
import { useAtomValue } from '@effect/atom-react'
import type { AtomRegistry } from 'effect/reactivity'
import { useEffect, useRef } from 'react'
import { useToolRegistry } from '@/lib/state/web/ToolState'
import {
  editCheckAtom,
  editChecksAtom,
  layoutFocusAtom,
  type EditCheckEntry,
  type LayoutFocusRequest,
} from '../state/cableLayout'
import type { CableLayoutResult } from './cableLayout'

export {
  clearEditCheck,
  clearLayoutFocus,
  editCheckIsCurrent,
  focusLayoutRow,
  scheduleEditCheck,
  setEditCheckError,
  type EditCheckEntry,
  type LayoutFocusRequest,
} from '../state/cableLayout'

/** The D-line's edit check now (outside React). */
export const getEditCheck = (registry: AtomRegistry.AtomRegistry, cableId: string): EditCheckEntry | undefined =>
  registry.get(editChecksAtom).get(cableId)

export function useEditCheck(cableId: string | undefined): EditCheckEntry | undefined {
  return useAtomValue(editCheckAtom(cableId ?? ''))
}

/** The current check's result, else the latest finished one for the same D-line key (drawn as pending). */
export function drawnEditResult(
  entry: EditCheckEntry | undefined,
  lineKey: string,
  checkKey: string,
): { result: CableLayoutResult; pending: boolean } | null {
  if (!entry) return null
  if (entry.status === 'done' && entry.lineKey === lineKey && entry.checkKey === checkKey && entry.result)
    return { result: entry.result, pending: false }
  if (entry.last && entry.last.lineKey === lineKey) return { result: entry.last.result, pending: true }
  return null
}

/** The spans a span row's index points into, as one string: a span row is stale once it changes. */
export const spansKey = (spans: readonly { fromM: number; toM: number }[] | undefined) =>
  spans?.map((s) => `${s.fromM.toFixed(1)}-${s.toM.toFixed(1)}`).join(';') ?? ''

/**
 * Clears a located span row (`span:<index>`) of the D-line once its spans change, so the row no
 * longer reads as pressed nor marks a span that has moved. Other rows re-read the new result.
 */
export function useClearStaleSpanFocus(
  cableId: string | undefined,
  spans: readonly { fromM: number; toM: number }[] | undefined,
) {
  const registry = useToolRegistry()
  const key = spansKey(spans)
  const seen = useRef(key)
  useEffect(() => {
    if (seen.current === key) return
    seen.current = key
    const focus = registry.get(layoutFocusAtom)
    if (cableId && focus?.cableId === cableId && focus.rowId.startsWith('span:')) registry.set(layoutFocusAtom, null)
  }, [registry, cableId, key])
}

/** The row located now (outside React). */
export const getLayoutFocus = (registry: AtomRegistry.AtomRegistry): LayoutFocusRequest | null =>
  registry.get(layoutFocusAtom)

export function useLayoutFocus(cableId: string | undefined): LayoutFocusRequest | null {
  const focus = useAtomValue(layoutFocusAtom)
  return cableId && focus?.cableId === cableId ? focus : null
}

/** Every focus request, for the page that moves the cursors. */
export function useAnyLayoutFocus(): LayoutFocusRequest | null {
  return useAtomValue(layoutFocusAtom)
}
