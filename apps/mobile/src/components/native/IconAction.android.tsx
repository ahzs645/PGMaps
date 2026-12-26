import { Pressable } from 'react-native'
import { RNHostView } from '@expo/ui/jetpack-compose'
import { useMapTheme } from '../theme'
import { RowIcon } from './RowIcon'
import type { SymbolViewProps } from 'expo-symbols'

/**
 * An icon button for a Compose form. Not Compose's `IconButton` around a `RowIcon`: in a sheet, which
 * has a window of its own, the hosted React Native icon takes the touches on it, so a press on the
 * icon itself did nothing. One React Native button takes the press in a sheet and on a page alike.
 */
export function IconAction({
  name,
  label,
  onPress,
  disabled,
  size = 48,
}: {
  name: SymbolViewProps['name']
  label: string
  onPress(): void
  disabled?: boolean
  size?: number
}) {
  const theme = useMapTheme()
  return (
    <RNHostView matchContents>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: !!disabled }}
        disabled={disabled}
        onPress={onPress}
        android_ripple={{ color: theme.tint + '33', borderless: true, radius: size / 2 }}
        style={{
          width: size,
          height: size,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.38 : 1,
        }}
      >
        <RowIcon name={name} />
      </Pressable>
    </RNHostView>
  )
}
