import { useAtomValue } from '@effect/atom-react'
import { useCallback, useEffect, useMemo, type SetStateAction } from 'react'
import { useToolRegistry } from '@/lib/state/web/ToolState'
import { shownRead } from '@/lib/state/results'
import { noRead } from './state/reads'
import { pinnedCropsAtom, pinRestoreAtom } from './state/trees'
import type { TreeCrop, TreeIsolation } from './treeIsolation'
import { isolateTreeReturns } from './useTreeIsolation'
import { useKeyedState } from './useKeyedState'
import { emptyInspection, readInspection, type InspectionState } from './treeInspection'

type EditState = Pick<InspectionState, 'reviews' | 'assignments'>

export function useTreeInspection(data: TreeIsolation | null, crop: TreeCrop | null, base: string, cloudUrl: string) {
  const key = data ? `pgmaps-tree-inspection-${data.source_sha256}-${data.label_grid_sha256}` : ''
  const sourceKey = useMemo(() => [key, data], [key, data])
  const [session, setSession] = useKeyedState(sourceKey, () => {
    if (!data || !key) return { state: emptyInspection(), loadedKey: '', message: '' }
    try {
      const saved = localStorage.getItem(key)
      return {
        state: saved ? readInspection(saved, data) : emptyInspection(data),
        loadedKey: key,
        message: 'Review and comparison IDs save in this browser.',
      }
    } catch (error) {
      return {
        state: emptyInspection(data),
        loadedKey: key,
        message: `Saved review unavailable: ${String(error)}. Import a backup or export new changes.`,
      }
    }
  })
  const { state, loadedKey, message } = session
  const setState = useCallback(
    (action: SetStateAction<InspectionState>) => {
      setSession((current) => ({ ...current, state: typeof action === 'function' ? action(current.state) : action }))
    },
    [setSession],
  )
  const setMessage = useCallback((message: string) => setSession((current) => ({ ...current, message })), [setSession])
  const [past, setPast] = useKeyedState<EditState[]>(sourceKey, () => [])
  const [future, setFuture] = useKeyedState<EditState[]>(sourceKey, () => [])
  // The crops kept for the pinned comparisons, by review, and the restore of the ones a saved review
  // names (`state/trees.ts`): an atom family and a read keyed by its request, in place of a store
  // and an effect.
  const registry = useToolRegistry()
  const cropsAtom = pinnedCropsAtom(key)
  const cachedCrops = useAtomValue(cropsAtom)
  useEffect(() => {
    if (!key || loadedKey !== key) return
    try {
      localStorage.setItem(key, JSON.stringify(state))
    } catch {
      // Browser storage can fail synchronously; report the failed external write immediately.
      setMessage('Browser storage unavailable or full. Export the review manifest before leaving.')
    }
  }, [state, key, loadedKey, setMessage])
  useEffect(() => {
    if (!crop || crop.source_sha256 !== state.source_sha256) return
    registry.update(cropsAtom, (current) => {
      const next = new Map(current).set(crop.id, crop)
      for (const id of next.keys()) if (id !== crop.id && !state.pins.includes(id)) next.delete(id)
      return next
    })
  }, [crop, state.pins, state.source_sha256, registry, cropsAtom])
  const restoreRequest = useMemo(
    () =>
      data && loadedKey === key && state.pins.length
        ? { data, key, pins: state.pins, base, cloudUrl, isolate: isolateTreeReturns }
        : null,
    [data, key, loadedKey, state.pins, base, cloudUrl],
  )
  const restore = useAtomValue(restoreRequest ? pinRestoreAtom(restoreRequest) : noRead)
  // Each message the restore reports replaces the one shown, as its `setMessage` calls did.
  useEffect(() => {
    const { data: said, error } = shownRead(restore)
    if (error) setMessage(error)
    else if (said) setMessage(said)
  }, [restore, setMessage])
  const pinned = useMemo(
    () => state.pins.map((id) => cachedCrops.get(id)).filter((c): c is TreeCrop => !!c),
    [state.pins, cachedCrops],
  )
  const commit = (next: InspectionState) => {
    if (JSON.stringify(next).length > 3000000) {
      setMessage(
        'Review manifest reached its 3 MB limit. Export a backup before reducing old notes or edits. The last change was not saved.',
      )
      return false
    }
    setPast((p) => [...p, { reviews: state.reviews, assignments: state.assignments }].slice(-20))
    setFuture([])
    setState(next)
    return true
  }
  const undo = () => {
    const last = past.at(-1)
    if (!last) return
    setFuture((f) => [{ reviews: state.reviews, assignments: state.assignments }, ...f])
    setPast((p) => p.slice(0, -1))
    setState((s) => ({ ...s, ...last }))
  }
  const redo = () => {
    const next = future[0]
    if (!next) return
    setPast((p) => [...p, { reviews: state.reviews, assignments: state.assignments }].slice(-20))
    setFuture((f) => f.slice(1))
    setState((s) => ({ ...s, ...next }))
  }
  const importReview = (text: string) => {
    if (!data) throw Error('Crown source is not loaded')
    const next = readInspection(text, data)
    commit(next)
    setMessage('Source-checked review imported.')
  }
  return {
    state,
    setState,
    commit,
    undo,
    redo,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    pinned,
    message,
    setMessage,
    importReview,
    ready: !!key && loadedKey === key,
  }
}
export type TreeInspectionController = ReturnType<typeof useTreeInspection>
