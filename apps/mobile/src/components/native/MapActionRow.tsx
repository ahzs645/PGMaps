import { Button, HStack, Image } from '@expo/ui/swift-ui'
import { accessibilityLabel, buttonStyle, contentShape, frame, shapes } from '@expo/ui/swift-ui/modifiers'
import type { MapActionRowProps } from './MapActionRow.types'

// Two independent buttons in the form row. A trailing button inside a ListItem
// would also trigger the place's detail action.
export function MapActionRow({ children, onLocate }: MapActionRowProps) {
  return (
    <HStack spacing={8}>
      {children}
      <Button
        testID="locate-winner"
        onPress={onLocate}
        modifiers={[buttonStyle('borderless'), accessibilityLabel('Show on map')]}
      >
        <Image
          systemName="mappin.and.ellipse"
          size={21}
          modifiers={[frame({ width: 44, height: 44 }), contentShape(shapes.rectangle())]}
        />
      </Button>
    </HStack>
  )
}
