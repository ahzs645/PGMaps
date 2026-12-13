import { StatusBar } from 'expo-status-bar'
import { useEffect, type ReactNode } from 'react'
import { BackHandler, StyleSheet, View } from 'react-native'
import { useTheme } from '../theme'

/** A screen in the existing map navigation stack. Presenting another modal
 * while the results sheet dismisses can leave its first frame behind that sheet. */
export function FullScreen({ children, onClose }: { children: ReactNode; onClose(): void }) {
  const theme = useTheme()
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose()
      return true
    })
    return () => back.remove()
  }, [onClose])
  return (
    <View accessibilityViewIsModal style={[StyleSheet.absoluteFill, { backgroundColor: theme.tableSurface }]}>
      <StatusBar style="auto" />
      {children}
    </View>
  )
}
