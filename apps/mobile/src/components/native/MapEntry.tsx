import { Button, Menu } from '@expo/ui/swift-ui'
import { accessibilityLabel, accessibilityHint, buttonStyle, contentShape, shapes } from '@expo/ui/swift-ui/modifiers'
import type { MapEntryProps } from './MapEntry.types'

const icons = {
  open: 'map',
  download: 'arrow.down.circle',
  offline: 'internaldrive',
  manage: 'tray.full',
  remove: 'trash',
  line: 'point.topleft.down.to.point.bottomright.curvepath',
  polygon: 'pentagon',
  settings: 'slider.horizontal.3',
  star: 'star',
  starred: 'star.fill',
} as const

export function MapEntry({ id, title, children, onPress, actions }: MapEntryProps) {
  // In a SwiftUI Form a contextMenu can apply to the entire row. A Menu with a
  // primary action keeps both tap and long press scoped to the individual map.
  return (
    <Menu
      testID={id}
      label={children}
      onPrimaryAction={onPress}
      modifiers={[
        buttonStyle('plain'),
        contentShape(shapes.rectangle()),
        accessibilityLabel(title),
        ...(onPress ? [accessibilityHint('Press and hold for map options')] : []),
      ]}
    >
      {actions.map((item) => (
        <Button
          key={item.id}
          testID={item.id}
          label={item.label}
          role={item.destructive ? 'destructive' : undefined}
          systemImage={item.icon ? icons[item.icon] : item.selected ? 'checkmark' : undefined}
          onPress={item.onPress}
        />
      ))}
    </Menu>
  )
}
