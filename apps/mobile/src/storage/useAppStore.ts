/**
 * The app's kept state in React: loaded once from the phone, and written back after every edit,
 * one write at a time in edit order.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadState, saveState } from './expoStorage'
import { readPacks, type AppState } from './state'

export function useAppStore() {
  const [state, setState] = useState<AppState | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const writes = useRef(Promise.resolve())
  const latest = useRef<AppState | null>(null)

  useEffect(() => {
    loadState()
      .then(({ state: loaded, notice: n }) => {
        latest.current = loaded
        setState(loaded)
        if (n) setNotice(n)
      })
      .catch((error: Error) => setNotice(`Saved data could not be opened: ${error.message}`))
  }, [])

  /** Applies an edit and saves it. Throws the edit's own error (a refusal) to the caller, saving nothing. */
  const update = useCallback((edit: (s: AppState) => AppState) => {
    if (!latest.current) throw Error('Still opening saved data.')
    const next = edit(latest.current)
    latest.current = next
    setState(next)
    writes.current = writes.current
      .then(() => saveState(next))
      .catch((error: Error) => setNotice(`Could not save on this phone: ${error.message}`))
  }, [])

  const packs = useMemo(() => (state ? readPacks(state) : { packs: [], unreadable: [] }), [state])

  /** Resolves once every edit made so far is written (before a restart into an update). */
  const flush = useCallback(() => writes.current, [])

  return { state, packs, update, notice, setNotice, flush }
}
