import { useTheme } from '@/lib/theme/ThemeProvider'

/** Whether the app is drawn dark, as the shared `Map` reads it. */
export function useDark() {
  const { resolvedTheme, forcedTheme } = useTheme()
  return (forcedTheme ?? resolvedTheme) === 'dark'
}
