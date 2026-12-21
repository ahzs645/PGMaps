import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '../theme'

export function SidePanel({ width, children }: { width: number; children: ReactNode }) {
  const safe = useSafeAreaInsets()
  const theme = useTheme()
  return (
    <View
      testID="map-side-panel"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width,
        paddingLeft: safe.left,
        paddingTop: safe.top,
        paddingBottom: safe.bottom,
        backgroundColor: theme.tableSurface,
        borderRightWidth: 1,
        borderRightColor: theme.outline,
      }}
    >
      {children}
    </View>
  )
}
