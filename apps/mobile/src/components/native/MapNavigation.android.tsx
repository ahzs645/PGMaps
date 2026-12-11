import { Host, NavigationBar, NavigationBarItem, RNHostView, Text } from '@expo/ui/jetpack-compose'
import { SafeAreaView } from 'react-native-safe-area-context'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '../theme'
import { destinations, type MapNavigationProps } from './MapNavigation.types'

export function MapNavigation({ selected, onSelect }: MapNavigationProps) {
  const theme = useTheme()
  return (
    <SafeAreaView edges={['bottom']} style={{ marginHorizontal: -12 }}>
      <Host matchContents={{ vertical: true }}>
        <NavigationBar>
          {destinations.map((d) => (
            <NavigationBarItem key={d.id} selected={d.id === selected} onClick={() => onSelect(d.id)}>
              <NavigationBarItem.Icon>
                <RNHostView matchContents>
                  <SymbolView
                    size={24}
                    name={{ android: d.android, ios: d.ios }}
                    tintColor={d.id === selected ? theme.tint : theme.label}
                  />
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
  )
}
