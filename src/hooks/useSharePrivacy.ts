import { useSyncExternalStore } from 'react'
import { SHARE_ALL, readSharePrivacy, type SharePrivacy } from '@/lib/share/privacy'

const KEY = 'pgmaps-share-privacy-v1'
const listeners = new Set<() => void>()
let current: SharePrivacy | undefined

function read(): SharePrivacy {
  if (current) return current
  try {
    current = readSharePrivacy(JSON.parse(window.localStorage.getItem(KEY) ?? 'null'))
  } catch {
    current = SHARE_ALL
  }
  return current
}

function write(next: SharePrivacy) {
  current = next
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // The choice still holds for this visit.
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The person's one choice of what their shares leave out, kept in this browser. */
export function useSharePrivacy(): [SharePrivacy, (next: SharePrivacy) => void] {
  return [useSyncExternalStore(subscribe, read, () => SHARE_ALL), write]
}
