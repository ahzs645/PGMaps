import { memo, useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactElement } from 'react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Host, Spacer, TabView } from '@expo/ui/swift-ui'
import { background, frame, shapes } from '@expo/ui/swift-ui/modifiers'
import { AccessibilityInfo, Animated, View, useWindowDimensions } from 'react-native'
import { useTheme } from '../theme'
import { MapPageTransition } from '../../navigation/MapPage'
import { useMapMotion, useReduceMotion } from '../useMapMotion'
import { destinations, nativeTab, type MapNavigationProps } from './MapNavigation.types'

// Map gestures and download progress shouldn't rebuild the hidden library.
const LibraryTab = memo(
  function LibraryTab({ children }: { active: boolean; children: ReactElement }) {
    return children
  },
  (last, next) => !next.active || last.children === next.children,
)

// Explore and Field share one fixed MapLibre host, including while SwiftUI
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
  // An empty label makes the native bar icon-only. With VoiceOver on,
  // give the tab its actual destination name instead of the SF Symbol name.
  const [titles, showTitles] = useState(false)
  const [ready, warm] = useState(false)
  useEffect(() => {
    let pending = true
    const listener = AccessibilityInfo.addEventListener('screenReaderChanged', (enabled) => {
      pending = false
      showTitles(enabled)
    })
    void AccessibilityInfo.isScreenReaderEnabled().then((enabled) => {
      if (pending) showTitles(enabled)
    })
    const request = requestIdleCallback(() => warm(true))
    return () => {
      pending = false
      listener.remove()
      cancelIdleCallback(request)
    }
  }, [])
  const { width, height } = useWindowDimensions()
  const safe = useSafeAreaInsets()
  const reduced = useReduceMotion()
  const landscape = height < 540 && width > height
  const barHeight = safe.bottom + (landscape ? 54 : 64)
  useLayoutEffect(() => onHeight(barHeight), [barHeight, onHeight])
  const scale = useMapMotion(compact ? 0.84 : 1, reduced)
  const widthAvailable = width - safe.left - safe.right
  // SwiftUI switches to a short, centred bar in compact vertical size
  // classes. Keep the full landscape proposal so it can choose that layout.
  const hostWidth = landscape ? width : Math.min(widthAvailable, 440)
  const blurWidth = landscape ? Math.min(hostWidth - 44, 284) : hostWidth - 44
  const blurHeight = landscape ? 42 : 62
  const bar = {
    position: 'absolute' as const,
    bottom: 0,
    left: landscape ? 0 : safe.left + (widthAvailable - hostWidth) / 2,
    width: hostWidth,
    height: barHeight,
    transform: [{ scale }],
  }
  const inLibrary = selected === 'maps' || selected === 'saved'
  const dark = inLibrary ? theme.dark : (mapDark ?? theme.dark)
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
        <>
          {/* TabView owns the only glass rim, selection and gestures. Keep the
              borderless material and blended tab host as siblings so the
              empty SwiftUI page blends with the map even while scaled. */}
          <Animated.View style={bar} pointerEvents="none" accessibilityElementsHidden>
            <View
              style={{
                position: 'absolute',
                bottom: 21,
                left: (hostWidth - blurWidth) / 2,
                width: blurWidth,
                height: blurHeight,
              }}
            >
              <Host colorScheme={dark ? 'dark' : 'light'} ignoreSafeArea="container" style={{ flex: 1 }}>
                <Spacer
                  modifiers={[
                    frame({ maxWidth: Infinity, maxHeight: Infinity }),
                    background({ type: 'material', material: 'thin' }, shapes.capsule()),
                  ]}
                />
              </Host>
            </View>
          </Animated.View>
          <Animated.View
            style={[bar, { mixBlendMode: dark ? 'screen' : 'multiply' }]}
            testID={compact ? 'map-tabs-compact' : 'map-tabs-expanded'}
            onTouchEnd={activity.expand}
          >
            <Host colorScheme={dark ? 'dark' : 'light'} ignoreSafeArea="container" style={{ flex: 1 }}>
              <TabView
                selection={selected}
                onSelectionChange={(value) => {
                  const tab = nativeTab(value)
                  if (tab) onSelect(tab)
                }}
              >
                {destinations.map((item) => (
                  <TabView.Tab key={item.id} value={item.id} label={titles ? item.title : ''} systemImage={item.ios}>
                    <Spacer />
                  </TabView.Tab>
                ))}
              </TabView>
            </Host>
          </Animated.View>
        </>
      )}
    </View>
  )
}
