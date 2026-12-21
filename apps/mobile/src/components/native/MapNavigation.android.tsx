import { useSyncExternalStore } from 'react'
import { Host, NavigationBar, NavigationBarItem, RNHostView, Text } from '@expo/ui/jetpack-compose'
import { SafeAreaView } from 'react-native-safe-area-context'
import { SymbolView } from 'expo-symbols'
import { Animated, View } from 'react-native'
import { useMapMotion, useReduceMotion } from '../useMapMotion'
import { MapPageTransition } from '../../navigation/MapPage'
import { useTheme } from '../theme'
import { destinations, type MapNavigationProps } from './MapNavigation.types'

export function MapNavigation({
  selected,
  activity,
  onSelect,
  children,
  visible,
  onHeight,
  pages,
}: MapNavigationProps) {
  const compact = useSyncExternalStore(activity.subscribe, activity.snapshot)
  const theme = useTheme()
  const reduced = useReduceMotion()
  const scale = useMapMotion(compact ? 22 / 24 : 1, reduced)
  return (
    <View style={{ flex: 1 }}>
      {children}
      <MapPageTransition
        browser={selected === 'maps' ? pages.maps : null}
        saved={selected === 'saved' ? pages.saved : null}
      />
      {/* On the theme's surface down to the screen edge: through a transparent bar, map labels and
          markers ran under the tab labels, which could not be read on imagery. */}
      <SafeAreaView
        edges={['bottom', 'left', 'right']}
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          opacity: visible ? 1 : 0,
          backgroundColor: theme.surface,
        }}
        pointerEvents={visible ? 'box-none' : 'none'}
        importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
        onLayout={(e) => onHeight(Math.ceil(e.nativeEvent.layout.height))}
      >
        <Host matchContents={{ vertical: true }}>
          <NavigationBar containerColor={theme.surface}>
            {destinations.map((d) => (
              <NavigationBarItem key={d.id} selected={d.id === selected} onClick={() => onSelect(d.id)}>
                <NavigationBarItem.Icon>
                  <RNHostView matchContents>
                    <Animated.View style={{ transform: [{ scale }] }}>
                      <SymbolView
                        size={24}
                        name={{ android: d.android, ios: d.ios }}
                        tintColor={d.id === selected ? theme.tint : theme.label}
                      />
                    </Animated.View>
                  </RNHostView>
                </NavigationBarItem.Icon>
                <NavigationBarItem.Label>
                  <Text>{d.title}</Text>
                </NavigationBarItem.Label>
              </NavigationBarItem>
            ))}
          </NavigationBar>
        </Host>
      </SafeAreaView>
    </View>
  )
}
