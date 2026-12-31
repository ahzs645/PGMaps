import { View } from 'react-native'
import { RNHostView } from '@expo/ui'
import type { ScaleSettings } from '@/lib/mapApps/scale'
import { useMapTheme } from './theme'

/** Use the map's own geometry and colours for the menu samples. */
export function ScaleMark({ design, pixels }: { design: ScaleSettings['style']; pixels: number }) {
  const theme = useMapTheme()
  return design === 'line' ? (
    <View
      style={{
        height: 5,
        borderLeftWidth: 2,
        borderRightWidth: 2,
        borderBottomWidth: 2,
        width: pixels,
        borderColor: theme.label,
      }}
    />
  ) : (
    <View
      style={{
        flexDirection: 'row',
        width: pixels,
        height: 6,
        borderColor: theme.label,
        borderWidth: 1,
      }}
    >
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={{ flex: 1, backgroundColor: i % 2 ? theme.tableSurface : theme.label }} />
      ))}
    </View>
  )
}
export function ScaleSample({ design }: { design: ScaleSettings['style'] }) {
  return (
    <RNHostView matchContents>
      <View pointerEvents="none" accessible={false}>
        <ScaleMark design={design} pixels={52} />
      </View>
    </RNHostView>
  )
}
