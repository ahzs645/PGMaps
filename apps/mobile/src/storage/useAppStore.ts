/**
 * The app's kept state in React: loaded once from the phone, and written back after every edit,
 * one write at a time in edit order.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { commitQueue } from './commitQueue'
import { loadState, saveState } from './expoStorage'
import { readPacks, type AppState } from './state'

export function useAppStore() {
  const [state, setState] = useState<AppState | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const queue = useRef<ReturnType<typeof commitQueue<AppState>> | null>(null)

  useEffect(() => {
    loadState()
      .then(({ state: loaded, notice: n }) => {
        queue.current = commitQueue(loaded, saveState, setState)
        setState(loaded)
        if (n) setNotice(n)
      })
      .catch((error: Error) => setNotice(`Saved data could not be opened: ${error.message}`))
  }, [])

  const update = useCallback(async (edit: (s: AppState) => AppState) => {
    if (!queue.current) throw Error('Still opening saved data.')
    await queue.current.update(edit)
  }, [])

  const packs = useMemo(() => (state ? readPacks(state) : { packs: [], unreadable: [] }), [state])

  /** Resolves once every edit made so far is written (before a restart into an update). */
  const flush = useCallback(() => queue.current?.flush() ?? Promise.resolve(), [])

  return { state, packs, update, notice, setNotice, flush }
}
