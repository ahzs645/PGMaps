import { useSyncExternalStore } from 'react'
import type { MapChoice, SavedMiniMap } from '@/pages/mini-apps/library'

interface Snapshot {
  maps: SavedMiniMap[]
  preferred?: MapChoice
  error?: string
}
const empty: Snapshot = { maps: [] }
let snapshot = empty
const listeners = new Set<() => void>()
let stop: (() => void) | undefined

// Read only when Home, search or the library asks. Keep Dexie, Effect and the
// tile reader out of the application shell. Dexie also observes other tabs.
function observe() {
  let active = true
  let subscription: { unsubscribe(): void } | undefined
  function publish(value: Snapshot) {
    if (!active) return
    snapshot = value
    for (const listener of listeners) listener()
  }
  const error = () => publish({ ...empty, error: 'Browser storage is unavailable. You can still open a map.' })
  import('@/pages/mini-apps/library')
    .then(({ library }) => {
      if (active) subscription = library.subscribe({ next: publish, error })
    })
    .catch(error)
  return () => {
    active = false
    subscription?.unsubscribe()
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  stop ??= observe()
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      stop?.()
      stop = undefined
      snapshot = empty
    }
  }
}

const idle = () => () => {}
export function useSavedMaps(active = true) {
  return useSyncExternalStore(
    active ? subscribe : idle,
    () => (active ? snapshot : empty),
    () => empty,
  )
}
