/**
 * A floating bar or button over the map.
 *
 * On iOS 26 and later it is the system's Liquid Glass (`expo-glass-effect`), which bends the map
 * under it and answers a touch itself. Where the system has no glass (earlier iOS, Android) it is a
 * plain surface in the theme's colour with a hairline and, on Android, Material's elevation.
 */
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect'
import { createContext, useContext, type ReactNode } from 'react'
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { useTheme } from './theme'
import { PageActive } from './native/FullScreen'

// Asked once: it reads the system version and the app's build settings, which do not change.
const GLASS = Platform.OS === 'ios' && isLiquidGlassAvailable()

// Against an opposite-brightness map the system glass alone can leave white labels on pale roads.
const MapTint = createContext<string | undefined>(undefined)

export function MapSurface({
  dark,
  children,
  overlay,
  suspendOverlay,
}: {
  dark?: boolean
  children: ReactNode
  overlay?: ReactNode
  suspendOverlay?: boolean
}) {
  const covered = !!overlay && !suspendOverlay
  const theme = useTheme()
  const tint = dark !== undefined && dark !== theme.dark ? theme.mapGlassTint : undefined
  return (
    <MapTint value={tint}>
      <View
        style={{ flex: 1 }}
        pointerEvents={covered ? 'none' : 'auto'}
        accessibilityElementsHidden={covered}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
      >
        {children}
      </View>
      {overlay ? (
        <PageActive value={covered}>
          <View style={[StyleSheet.absoluteFill, !covered && { display: 'none' }]}>{overlay}</View>
        </PageActive>
      ) : null}
    </MapTint>
  )
}

export function Glass(props: {
  children?: ReactNode
  style?: StyleProp<ViewStyle>
  /** Tints the glass, for the primary action. */
  tint?: string
  /** A control: the glass reacts to a touch. */
  interactive?: boolean
  clear?: boolean
}) {
  const theme = useTheme()
  const mapTint = useContext(MapTint)
  if (GLASS)
    return (
      <GlassView
        style={props.style}
        glassEffectStyle={props.clear ? 'clear' : 'regular'}
        isInteractive={props.interactive}
        tintColor={props.tint ?? (props.clear ? undefined : mapTint)}
      >
        {props.children}
      </GlassView>
    )
  return (
    <View
      style={[
        props.style,
        styles.plain,
        { backgroundColor: props.tint ?? theme.surface, borderColor: props.tint ? 'transparent' : theme.outline },
      ]}
    >
      {props.children}
    </View>
  )
}

const styles = StyleSheet.create({
  plain: {
    borderWidth: StyleSheet.hairlineWidth,
    ...Platform.select({
      android: { elevation: 3 },
      default: { shadowColor: '#000000', shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
    }),
  },
})
