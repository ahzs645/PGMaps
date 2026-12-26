import type { HostProps } from '@expo/ui/jetpack-compose'
import { useTheme } from '../theme'

/**
 * What a Compose `Host` is not told by itself. It follows the phone's light or dark setting, not the
 * app's own, so with the app set to dark on a light phone its default text was near black on a dark
 * page. And its buttons, switches and sliders take Material's own blue rather than the app's accent,
 * which iOS gives them with `tint`. The chosen segment, tab and chip take a pale tone of their own,
 * which Android 12 and later mix from the phone's wallpaper, so that one is mixed from the accent too.
 */
export function useHostTheme(): Pick<HostProps, 'colorScheme' | 'colorOverrides'> {
  const theme = useTheme()
  return {
    colorScheme: theme.dark ? 'dark' : 'light',
    colorOverrides: {
      primary: hex(theme.tint),
      onPrimary: hex(theme.onTint),
      secondaryContainer: chosenTone(theme.tint, theme.dark),
      onSecondaryContainer: theme.dark ? '#f4f3fa' : '#1a1b20',
    },
  }
}

/** Every tint in `theme.ts` is written as `#rrggbb`, which its type does not say. */
const hex = (color: string) => color as `#${string}`

/** The accent as a pale tone on a light page, or a deep one on a dark page, that text reads on. */
export function chosenTone(tint: string, dark: boolean) {
  const [page, share] = dark ? [0x1e, 0.35] : [0xff, 0.18]
  const parts = [1, 3, 5].map((at) => Math.round(parseInt(tint.slice(at, at + 2), 16) * share + page * (1 - share)))
  return hex('#' + parts.map((part) => part.toString(16).padStart(2, '0')).join(''))
}
