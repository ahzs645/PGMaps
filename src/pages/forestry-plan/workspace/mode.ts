import { useSyncExternalStore } from 'react'

/**
 * Whether this browser tab shows the forestry tools as one workspace. The tools and their addresses are the
 * same either way, so turning it on or off never moves or copies work.
 */
const KEY = 'pgmaps-forestry-workspace'
export const WORKSPACE_PATH = '/dev/forestry/workspace'
const listeners = new Set<() => void>()
let on: boolean | undefined

function read() {
  if (on === undefined)
    try {
      on = globalThis.sessionStorage?.getItem(KEY) === 'on'
    } catch {
      on = false
    }
  return on
}
export function setWorkspaceMode(next: boolean) {
  on = next
  try {
    if (next) sessionStorage.setItem(KEY, 'on')
    else sessionStorage.removeItem(KEY)
  } catch {
    // The choice then lasts until the page is reloaded.
  }
  for (const listener of listeners) listener()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
export const useWorkspaceMode = () => useSyncExternalStore(subscribe, read, () => false)
