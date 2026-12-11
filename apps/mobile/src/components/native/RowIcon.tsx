import { SymbolView, type SymbolViewProps } from 'expo-symbols'
import { useTheme } from '../theme'

/**
 * An icon at the start or end of a form row: an SF Symbol on iOS, a Material Symbol on Android
 * (`expo-symbols` draws both). It is a React Native view, which is what `ListItem`'s `leading` and
 * `trailing` take.
 */
export function RowIcon(props: { name: SymbolViewProps['name']; tone?: 'tint' | 'muted' }) {
  const theme = useTheme()
  return <SymbolView name={props.name} size={20} tintColor={props.tone === 'muted' ? theme.secondaryLabel : theme.tint} />
}

export const ROW_ICONS = {
  selected: { ios: 'checkmark', android: 'check' },
  open: { ios: 'folder', android: 'folder_open' },
  add: { ios: 'plus', android: 'add' },
  share: { ios: 'square.and.arrow.up', android: 'share' },
  camera: { ios: 'camera', android: 'photo_camera' },
  photos: { ios: 'photo.on.rectangle', android: 'photo_library' },
  place: { ios: 'mappin.and.ellipse', android: 'pin_drop' },
  online: { ios: 'globe', android: 'public' },
  offline: { ios: 'internaldrive', android: 'sd_card' },
  update: { ios: 'arrow.down.circle', android: 'system_update' },
  restart: { ios: 'arrow.clockwise', android: 'restart_alt' },
} satisfies Record<string, SymbolViewProps['name']>
