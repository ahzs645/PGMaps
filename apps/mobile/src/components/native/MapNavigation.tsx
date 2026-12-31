import { memo, useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactElement } from 'react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { requireNativeView, requireOptionalNativeModule } from 'expo'
import { Host, Spacer, TabView } from '@expo/ui/swift-ui'
import {
  AccessibilityInfo,
  Animated,
  View,
  useWindowDimensions,
  type NativeSyntheticEvent,
  type ViewProps,
} from 'react-native'
import { useSurfaceTheme, useTheme } from '../theme'
import { MapPageTransition } from '../../navigation/MapPage'
import { useMapMotion, useReduceMotion } from '../useMapMotion'
import { destinations, nativeTab, type MapNavigationProps } from './MapNavigation.types'

type MapTabProps = ViewProps & {
  tabs: typeof destinations
  selectedTab: MapNavigationProps['selected']
  selectedColor: string
  dark: boolean
  onSelectionChange(event: NativeSyntheticEvent<{ tab: string }>): void
}

// Metro can serve current JS to an older Field Dev client. Registering an
// absent native view fails at mount time, before a React boundary can help.
const MapTabs = requireOptionalNativeModule('PGMapsMapTabs') ? requireNativeView<MapTabProps>('PGMapsMapTabs') : null

// Older clients still need iOS to handle the sliding indicator and drag
// selection. Only expose text to the tab controller when VoiceOver needs it.
function LegacyTabs({
  selected,
  onSelect,
  dark,
}: Pick<MapNavigationProps, 'selected' | 'onSelect'> & { dark: boolean }) {
  const [voiceOver, setVoiceOver] = useState(false)
  useEffect(() => {
    let pending = true
    const listener = AccessibilityInfo.addEventListener('screenReaderChanged', (enabled) => {
      pending = false
      setVoiceOver(enabled)
    })
    void AccessibilityInfo.isScreenReaderEnabled().then((enabled) => {
      if (pending) setVoiceOver(enabled)
    })
    return () => {
      pending = false
      listener.remove()
    }
  }, [])
  return (
    <Host colorScheme={dark ? 'dark' : 'light'} ignoreSafeArea="container" style={{ flex: 1 }}>
      <TabView
        selection={selected}
        onSelectionChange={(value) => {
          const tab = nativeTab(value)
          if (tab) onSelect(tab)
        }}
      >
        {destinations.map((item) => (
          <TabView.Tab key={item.id} value={item.id} label={voiceOver ? item.title : ''} systemImage={item.ios}>
            <Spacer />
          </TabView.Tab>
        ))}
      </TabView>
    </Host>
  )
}

// Map gestures and download progress shouldn't rebuild the hidden library.
const LibraryTab = memo(
  function LibraryTab({ children }: { active: boolean; children: ReactElement }) {
    return children
  },
  (last, next) => !next.active || last.children === next.children,
)

// Explore and Field share one fixed MapLibre host, including while UIKit
// is tracking a finger across tabs. Only the bottom control changes size.
export function MapNavigation({
  selected,
  mapDark,
  pages,
  activity,
  onSelect,
  children,
  visible,
  onHeight,
}: MapNavigationProps) {
  const compact = useSyncExternalStore(activity.subscribe, activity.snapshot)
  const theme = useTheme()
  const [ready, warm] = useState(false)
  useEffect(() => {
    const request = requestIdleCallback(() => warm(true))
    return () => cancelIdleCallback(request)
  }, [])
  const { width, height } = useWindowDimensions()
  const safe = useSafeAreaInsets()
  const reduced = useReduceMotion()
  const landscape = height < 540 && width > height
  const barHeight = safe.bottom + (landscape ? 54 : 64)
  useLayoutEffect(() => onHeight(barHeight), [barHeight, onHeight])
  const scale = useMapMotion(compact ? 0.84 : 1, reduced)
  const widthAvailable = width - safe.left - safe.right
  // UIKit sizes the floating bar and handles safe-area changes inside this transparent host.
  const hostWidth = !MapTabs && landscape ? width : Math.min(widthAvailable, 440)
  const bar = {
    position: 'absolute' as const,
    bottom: 0,
    left: safe.left + (widthAvailable - hostWidth) / 2,
    width: hostWidth,
    height: MapTabs ? 128 : barHeight,
    transform: [{ scale }],
  }
  const inLibrary = selected === 'maps' || selected === 'saved'
  const dark = inLibrary ? theme.dark : (mapDark ?? theme.dark)
  const { tint } = useSurfaceTheme(dark)
  const maps = <LibraryTab active={selected === 'maps'}>{pages.maps}</LibraryTab>
  const saved = <LibraryTab active={selected === 'saved'}>{pages.saved}</LibraryTab>
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }} pointerEvents={inLibrary ? 'none' : 'auto'} accessibilityElementsHidden={inLibrary}>
        {children}
      </View>
      <MapPageTransition
        browser={selected === 'maps' ? maps : null}
        saved={selected === 'saved' ? saved : null}
        warm={ready ? { maps, saved } : undefined}
      />
      {visible && (
        <Animated.View
          // SwiftUI's tab controller adds an opaque black or white backing.
          // Blend it away only on clients without the transparent UIKit host.
          style={MapTabs ? bar : [bar, { mixBlendMode: dark ? 'screen' : 'multiply' }]}
          pointerEvents="box-none"
          testID={compact ? 'map-tabs-compact' : 'map-tabs-expanded'}
          onTouchEnd={activity.expand}
        >
          {MapTabs ? (
            <MapTabs
              style={{ flex: 1 }}
              tabs={destinations}
              selectedTab={selected}
              selectedColor={tint}
              dark={dark}
              onSelectionChange={({ nativeEvent }) => {
                const tab = nativeTab(nativeEvent.tab)
                if (tab) onSelect(tab)
              }}
            />
          ) : (
            <LegacyTabs selected={selected} onSelect={onSelect} dark={dark} />
          )}
        </Animated.View>
      )}
    </View>
  )
}
