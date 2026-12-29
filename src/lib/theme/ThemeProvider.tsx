import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  COLOUR_SCHEME_STORAGE_KEY,
  COLOUR_SCHEMES,
  SYSTEM_DARK_QUERY,
  applyColourScheme,
  parseColourScheme,
  resolveColourScheme,
} from './colourScheme'
import type { ColourScheme, ResolvedScheme } from './colourScheme'

/**
 * The colour scheme for the whole app: the `dark` or `light` class and `color-scheme` on `<html>`,
 * which the app's and the toolkit's styles read, and `useTheme` for code that draws by it (a map's
 * style). It replaces next-themes with the same hook and the same stored values; the class is set
 * before the first paint by each entry page's boot script (`colourScheme.ts`), because a script
 * rendered by React never runs on the client.
 */
export interface ThemeState {
  /** The choice: light, dark or system. Undefined outside a provider. */
  theme?: ColourScheme
  setTheme: (theme: ColourScheme) => void
  /** Light or dark, the system's own setting read when the choice is system. */
  resolvedTheme?: ResolvedScheme
  systemTheme?: ResolvedScheme
  /** A scheme the provider is held to whatever the choice, as a page that only draws one. */
  forcedTheme?: ResolvedScheme
  themes: readonly ColourScheme[]
}

const OUTSIDE: ThemeState = { setTheme: () => {}, themes: [] }
const ThemeContext = createContext<ThemeState | null>(null)

export const useTheme = (): ThemeState => useContext(ThemeContext) ?? OUTSIDE

const readStored = (key: string, fallback: ColourScheme): ColourScheme => {
  try {
    return parseColourScheme(window.localStorage.getItem(key), fallback)
  } catch {
    return fallback
  }
}
const systemScheme = (): ResolvedScheme => (window.matchMedia(SYSTEM_DARK_QUERY).matches ? 'dark' : 'light')

export function ThemeProvider({
  children,
  storageKey = COLOUR_SCHEME_STORAGE_KEY,
  defaultTheme = 'system',
  forcedTheme,
}: {
  children: ReactNode
  storageKey?: string
  defaultTheme?: ColourScheme
  forcedTheme?: ResolvedScheme
}) {
  const [theme, setThemeState] = useState(() => readStored(storageKey, defaultTheme))
  const [systemTheme, setSystemTheme] = useState(systemScheme)
  const resolvedTheme = resolveColourScheme(theme, systemTheme === 'dark')

  const setTheme = useCallback(
    (next: ColourScheme) => {
      setThemeState(next)
      try {
        window.localStorage.setItem(storageKey, next)
      } catch {
        // Storage can be refused (private windows); the choice still holds for this visit.
      }
    },
    [storageKey],
  )

  useEffect(() => {
    const query = window.matchMedia(SYSTEM_DARK_QUERY)
    const follow = () => setSystemTheme(query.matches ? 'dark' : 'light')
    follow()
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [])

  // Another tab's choice.
  useEffect(() => {
    const follow = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setThemeState(readStored(storageKey, defaultTheme))
    }
    window.addEventListener('storage', follow)
    return () => window.removeEventListener('storage', follow)
  }, [storageKey, defaultTheme])

  // Before the browser paints the change, so a switch never shows a frame of the old scheme.
  useLayoutEffect(() => {
    applyColourScheme(document.documentElement, forcedTheme ?? resolvedTheme)
  }, [forcedTheme, resolvedTheme])

  const value = useMemo<ThemeState>(
    () => ({ theme, setTheme, resolvedTheme, systemTheme, forcedTheme, themes: COLOUR_SCHEMES }),
    [theme, setTheme, resolvedTheme, systemTheme, forcedTheme],
  )
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
