/**
 * The colours the app's own chrome is drawn in, following the phone's light or dark appearance.
 *
 * On iOS the text and separator colours are the system's own semantic colours, so they follow the
 * appearance, increased contrast and the glass they sit on without the app choosing a value. On
 * Android they are a Material 3 scheme built on the app's blue. Everything inside a sheet is drawn
 * by the platform's own controls (`@expo/ui`) and needs none of this.
 */
import { createContext, useContext } from 'react'
import { accents, type Accent } from '@/lib/mapApps/controls'
import { Platform, PlatformColor, useColorScheme, type ColorValue } from 'react-native'

export interface Theme {
  dark: boolean
  /** Text and icons on a bar or button. */
  label: ColorValue
  secondaryLabel: ColorValue
  card: string
  /** A card set in a page's list: the tone of the list's own rows, so it shows on the page. */
  pageCard: string
  tableSurface: ColorValue
  tableHeader: ColorValue
  /** The app's accent: the primary action and the selected state. */
  tint: string
  /** Text and icons on the accent. */
  onTint: string
  /** A bar or button where the system's glass is not drawn (Android, iOS before 26). */
  surface: string
  /** Keep controls legible when the map and the phone use opposite appearances. */
  mapGlassTint?: string
  /** The hairline round such a bar or button. */
  outline: string
  /** A notice's background, and the text on it. */
  notice: string
  onNotice: string
}

export const AccentContext = createContext<Accent>('blue')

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
  const accent = useContext(AccentContext)
  const tint = accents.find((item) => item.value === accent) ?? accents[0]
  const mode = dark ? 'dark' : 'light'
  if (Platform.OS === 'ios')
    return {
      dark,
      label: PlatformColor('label'),
      card: dark ? '#1c1c1e' : '#ffffff',
      pageCard: dark ? '#1c1c1e' : '#ffffff',
      tableSurface: PlatformColor('systemBackground'),
      tableHeader: PlatformColor('secondarySystemBackground'),
      secondaryLabel: PlatformColor('secondaryLabel'),
      tint: tint[mode],
      mapGlassTint: dark ? 'rgba(28,28,30,0.78)' : 'rgba(255,255,255,0.78)',
      onTint: dark ? '#0b1b3a' : '#ffffff',
      ...IOS_FALLBACK[mode],
      notice: dark ? 'rgba(44,44,46,0.96)' : 'rgba(27,29,33,0.94)',
      onNotice: '#ffffff',
    }
  return {
    dark,
    ...ANDROID[mode],
    card: dark ? '#272830' : '#ffffff',
    // Material's surface container, which the list's rows are drawn in: white barely shows on the
    // light page surface.
    pageCard: dark ? '#272830' : '#eeedf4',
    tableSurface: ANDROID[mode].surface,
    tableHeader: dark ? '#292b31' : '#e2e5ee',
    tint: tint[mode],
    notice: dark ? '#e3e2e9' : '#2f3036',
    onNotice: dark ? '#2f3036' : '#f1f0f7',
  }
}

// Match the regular segmented control in each native toolkit. Filters use
// this as a minimum so large text is free to increase the row height.
export const filterControlHeight = Platform.select({ ios: 32, default: 48 })

// Both sides' margins round a bare form row (`BareRow`) in a page as wide as the window: iOS's
// grouped list insets, or on Android the page's 12 dp and the list's 16 dp each side.
export const formRowMargins = (windowWidth: number) => (Platform.OS === 'ios' ? (windowWidth >= 620 ? 64 : 44) : 56)

// MapLibre iOS positions ornaments inside the safe area. Android uses the map's bounds.
export const ornamentsRespectSafeArea = Platform.OS === 'ios'

// A sidecar selects paper or ink independently of the map style and the
// phone's appearance. Other readers keep the user's semantic colours.
export function useStoryTheme(palette?: 'paper' | 'ink'): Theme {
  const theme = useTheme()
  if (!palette) return theme
  const dark = palette === 'ink'
  const card = dark ? '#101719' : '#faf9f5'
  return {
    ...theme,
    dark,
    card,
    tableSurface: card,
    label: dark ? '#f4f4ee' : '#152f35',
    secondaryLabel: dark ? '#bfcacb' : '#50656a',
    outline: dark ? '#354347' : '#d5dedc',
    tint: dark ? '#82d9c3' : '#107562',
  }
}
