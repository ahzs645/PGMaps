/**
 * The colours the app's own chrome is drawn in, following the phone's light or dark appearance.
 *
 * On iOS the text and separator colours are the system's own semantic colours, so they follow the
 * appearance, increased contrast and the glass they sit on without the app choosing a value. On
 * Android they are a Material 3 scheme built on the app's blue. Everything inside a sheet is drawn
 * by the platform's own controls (`@expo/ui`) and needs none of this.
 */
import { Platform, PlatformColor, useColorScheme, type ColorValue } from 'react-native'

export interface Theme {
  dark: boolean
  /** Text and icons on a bar or button. */
  label: ColorValue
  secondaryLabel: ColorValue
  /** The app's accent: the primary action and the selected state. */
  tint: string
  /** Text and icons on the accent. */
  onTint: string
  /** A bar or button where the system's glass is not drawn (Android, iOS before 26). */
  surface: string
  /** The hairline round such a bar or button. */
  outline: string
  /** A notice's background, and the text on it. */
  notice: string
  onNotice: string
}

const TINT = { light: '#1f5fbf', dark: '#8fb4ff' }

const IOS_FALLBACK = {
  light: { surface: 'rgba(255,255,255,0.94)', outline: 'rgba(60,60,67,0.18)' },
  dark: { surface: 'rgba(28,28,30,0.94)', outline: 'rgba(235,235,245,0.2)' },
}

// Material 3 surface container and outline roles for the same blue.
const ANDROID = {
  light: { label: '#1a1b20', secondaryLabel: '#44474f', surface: '#eef0f9', outline: '#c4c6d0', onTint: '#ffffff' },
  dark: { label: '#e3e2e9', secondaryLabel: '#c4c6d0', surface: '#1e2025', outline: '#44474f', onTint: '#002e69' },
}

export function useTheme(): Theme {
  const dark = useColorScheme() === 'dark'
  const mode = dark ? 'dark' : 'light'
  if (Platform.OS === 'ios')
    return {
      dark,
      label: PlatformColor('label'),
      secondaryLabel: PlatformColor('secondaryLabel'),
      tint: TINT[mode],
      onTint: dark ? '#0b1b3a' : '#ffffff',
      ...IOS_FALLBACK[mode],
      notice: dark ? 'rgba(44,44,46,0.96)' : 'rgba(27,29,33,0.94)',
      onNotice: '#ffffff',
    }
  return {
    dark,
    ...ANDROID[mode],
    tint: TINT[mode],
    notice: dark ? '#e3e2e9' : '#2f3036',
    onNotice: dark ? '#2f3036' : '#f1f0f7',
  }
}
