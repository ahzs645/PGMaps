import { createContext, useSyncExternalStore } from 'react'
import { mapPreferences, usesDarkMap, type MapAction, type MapPreferences } from '@/lib/mapApps/controls'
import { useTheme } from '@/lib/theme/ThemeProvider'

// Explorer already hosts the notebook. Other maps mount it on first use.
export type CreateAction = MapAction | 'notes'
export const ExplorerCommands = createContext<{
  open(action: CreateAction): void
  editing: boolean
  local: boolean
  field: boolean
} | null>(null)

const key = 'pgmaps-map-display-v1'
const listeners = new Set<() => void>()
const empty: MapPreferences = {}
function read() {
  try {
    return mapPreferences(JSON.parse(localStorage.getItem(key) ?? '{}'))
  } catch {
    return empty
  }
}
let current: MapPreferences = read()
function subscribe(run: () => void) {
  listeners.add(run)
  return () => {
    listeners.delete(run)
  }
}
function change(patch: MapPreferences) {
  current = { ...current, ...patch }
  try {
    localStorage.setItem(key, JSON.stringify(current))
  } catch {
    // Session-only controls still work with storage disabled.
  }
  listeners.forEach((run) => run())
}

export function useMiniDisplay() {
  const theme = useTheme()
  const settings = useSyncExternalStore(
    subscribe,
    () => current,
    () => empty,
  )
  const mode = theme.forcedTheme ?? theme.resolvedTheme ?? 'light'
  const mapTheme: 'dark' | 'light' = !theme.forcedTheme
    ? usesDarkMap(settings.mapAppearance, mode === 'dark')
      ? 'dark'
      : 'light'
    : mode
  return { settings, change, mapTheme, theme }
}
