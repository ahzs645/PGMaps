import type { HostProps } from '@expo/ui/jetpack-compose'
import { useTheme } from '../theme'

/**
 * What a Compose `Host` is not told by itself. It follows the phone's light or dark setting, not the
 * app's own, so with the app set to dark on a light phone its default text was near black on a dark
 * page. And its buttons, switches and sliders take Material's own blue rather than the app's accent,
 * which iOS gives them with `tint`.
 */
export function useHostTheme(): Pick<HostProps, 'colorScheme' | 'colorOverrides'> {
  const theme = useTheme()
  return {
    colorScheme: theme.dark ? 'dark' : 'light',
    colorOverrides: { primary: hex(theme.tint), onPrimary: hex(theme.onTint) },
  }
}

/** Every tint in `theme.ts` is written as `#rrggbb`, which its type does not say. */
const hex = (color: string) => color as `#${string}`
