import { record } from '../features/diagnostics/log'
/**
 * The app's kept state in React: loaded once from the phone, and written back after every edit,
 * one write at a time in edit order.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { commitQueue } from './commitQueue'
import { loadState } from './expoStorage'
import { readPacks, type AppState } from './state'

export function useAppStore() {
  const [state, setState] = useState<AppState | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const queue = useRef<ReturnType<typeof commitQueue<AppState>> | null>(null)

  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    let release: (() => void) | undefined
    loadState()
      .then(({ state: loaded, notice: n, save, close, recovered }) => {
        const dispose = () => close().catch(() => {})
        if (!active) return dispose()
        const edits = commitQueue(loaded, save, setState)
        queue.current = edits
        release = () => {
          void edits.flush().then(dispose)
        }
        setState(loaded)
        if (n) setNotice(n)
        if (recovered) record('recovery')
      })
      .catch((error: Error) => {
        if (!active) return
        record('open')
        setNotice(`Saved data could not be opened: ${error.message}`)
      })
    return () => {
      active = false
      release?.()
      queue.current = null
    }
  }, [attempt])

  const update = useCallback(async (edit: (s: AppState) => AppState) => {
    if (!queue.current) throw Error('Still opening saved data.')
    try {
      await queue.current.update(edit)
    } catch (error) {
      record('save')
      throw error
    }
  }, [])

  const packs = useMemo(() => (state ? readPacks(state) : { packs: [], unreadable: [] }), [state])

  /** Resolves once every edit made so far is written (before a restart into an update). */
  const flush = useCallback(() => queue.current?.flush() ?? Promise.resolve(), [])

  return {
    state,
    packs,
    update,
    notice,
    setNotice,
    flush,
    reopen: () => {
      setNotice(null)
      retry((n) => n + 1)
    },
  }
}
