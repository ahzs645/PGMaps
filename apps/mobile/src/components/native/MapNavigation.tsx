import { memo, useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactElement } from 'react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { requireNativeView } from 'expo'
import { Animated, View, useWindowDimensions, type NativeSyntheticEvent, type ViewProps } from 'react-native'
import { useTheme } from '../theme'
import { MapPageTransition } from '../../navigation/MapPage'
import { useMapMotion, useReduceMotion } from '../useMapMotion'
import { destinations, nativeTab, type MapNavigationProps } from './MapNavigation.types'

const MapTabs = requireNativeView<
  ViewProps & {
    tabs: typeof destinations
    selectedTab: MapNavigationProps['selected']
    selectedColor: string
    dark: boolean
    onSelectionChange(event: NativeSyntheticEvent<{ tab: string }>): void
  }
>('PGMapsMapTabs')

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
  const hostWidth = Math.min(widthAvailable, 440)
  const bar = {
    position: 'absolute' as const,
    bottom: 0,
    left: safe.left + (widthAvailable - hostWidth) / 2,
    width: hostWidth,
    height: 128,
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
        <Animated.View
          style={bar}
          pointerEvents="box-none"
          testID={compact ? 'map-tabs-compact' : 'map-tabs-expanded'}
          onTouchEnd={activity.expand}
        >
          <MapTabs
            style={{ flex: 1 }}
            tabs={destinations}
            selectedTab={selected}
            selectedColor={theme.tint}
            dark={dark}
            onSelectionChange={({ nativeEvent }) => {
              const tab = nativeTab(nativeEvent.tab)
              if (tab) onSelect(tab)
            }}
          />
        </Animated.View>
      )}
    </View>
  )
}
