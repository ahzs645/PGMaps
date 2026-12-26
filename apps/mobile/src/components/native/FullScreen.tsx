import { StatusBar } from 'expo-status-bar'
import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { BackHandler, StyleSheet, View } from 'react-native'
import { MapDark, useTheme } from '../theme'
import { useLiveAction } from '../useLiveAction'

export const PageActive = createContext(true)

/** A screen in the existing map navigation stack. Presenting another modal
 * while the results sheet dismisses can leave its first frame behind that sheet. */
export function FullScreen({
  children,
  onClose,
  transparent,
  dark,
}: {
  children: ReactNode
  onClose(): void
  transparent?: boolean
  /** What is behind the status bar and the controls, when it is a map and not the theme's own surface. */
  dark?: boolean
}) {
  const theme = useTheme()
  const active = useContext(PageActive)
  // The newest listener runs first: re-adding this one on each render would put it before a screen opened inside.
  const close = useLiveAction(onClose)
  useEffect(() => {
    if (!active) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      close()
      return true
    })
    return () => back.remove()
  }, [active, close])
  return (
    <View
      accessibilityViewIsModal
      style={[StyleSheet.absoluteFill, { backgroundColor: transparent ? 'transparent' : theme.tableSurface }]}
    >
      {/* The library pages stay mounted off screen, and the last status bar mounted wins. */}
      {active && <StatusBar style={dark === undefined ? 'auto' : dark ? 'light' : 'dark'} />}
      <MapDark value={dark}>{children}</MapDark>
    </View>
  )
}
