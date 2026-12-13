import { Button, Host, HStack, Image, VStack } from '@expo/ui/swift-ui'
import {
  accessibilityAddTraits,
  accessibilityLabel,
  animation,
  Animation,
  background,
  buttonStyle,
  contentShape,
  foregroundStyle,
  frame,
  shapes,
} from '@expo/ui/swift-ui/modifiers'
import { PlatformColor } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Glass } from '../Glass'
import { useTheme } from '../theme'
import { destinations, type MapNavigationProps } from './MapNavigation.types'

const height = 54
const inset = 4

/** The map already owns the content, so only the controls need a surface. */
export function MapNavigation({ selected, onSelect }: MapNavigationProps) {
  const { bottom } = useSafeAreaInsets()
  const theme = useTheme()
  const selectedIndex = destinations.findIndex((item) => item.id === selected)
  return (
    <Glass
      style={{
        alignSelf: 'center',
        width: '100%',
        maxWidth: 306,
        marginBottom: Math.max(10, bottom - 12),
        borderRadius: height / 2,
        padding: inset,
      }}
    >
      <Host ignoreSafeArea="container" style={{ height: height - 2 * inset }}>
        <HStack
          spacing={0}
          modifiers={[
            accessibilityAddTraits(['isTabBar']),
            animation(Animation.snappy({ duration: 0.22 }), selectedIndex),
          ]}
        >
          {destinations.map((item, index) => {
            const active = index === selectedIndex
            return (
              <Button
                key={item.id}
                onPress={() => onSelect(item.id)}
                modifiers={[
                  buttonStyle('plain'),
                  accessibilityLabel(item.title),
                  accessibilityAddTraits(active ? ['isSelected'] : []),
                ]}
              >
                <VStack
                  spacing={0}
                  modifiers={[
                    frame({ maxWidth: Infinity, maxHeight: Infinity }),
                    foregroundStyle(theme.label),
                    background(active ? PlatformColor('secondarySystemFill') : 'transparent', shapes.capsule()),
                    contentShape(shapes.rectangle()),
                  ]}
                >
                  <Image systemName={active ? `${item.ios}.fill` : item.ios} size={24} />
                </VStack>
              </Button>
            )
          })}
        </HStack>
      </Host>
    </Glass>
  )
}
