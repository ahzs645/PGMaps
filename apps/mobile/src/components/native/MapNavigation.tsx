import { Host, TabView, Spacer } from '@expo/ui/swift-ui'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { destinations, type MapNavigationProps } from './MapNavigation.types'

/** Only the platform's tab strip lives in this host. The map stays mounted behind all four tabs. */
export function MapNavigation({ selected, onSelect }: MapNavigationProps) {
  const { bottom } = useSafeAreaInsets()
  // TabView contributes the home-indicator clearance. Keep its unused content surface off the map.
  return (
    <View style={{ marginHorizontal: 18, marginBottom: Math.max(10, bottom - 14), height: 62, borderRadius: 31, overflow: 'hidden' }}>
      <Host style={{ height: 80, marginHorizontal: -18 }}>
        <TabView
          selection={selected}
          onSelectionChange={(value) => {
            const next = destinations.find((x) => x.id === value)
            if (next) onSelect(next.id)
          }}
        >
          {destinations.map((d) => (
            <TabView.Tab key={d.id} value={d.id} label={d.title} systemImage={d.ios}>
              <Spacer />
            </TabView.Tab>
          ))}
        </TabView>
      </Host>
    </View>
  )
}
