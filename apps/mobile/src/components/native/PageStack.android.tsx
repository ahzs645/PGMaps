import { useLayoutEffect, useRef, useState } from 'react'
import { Animated, Easing, I18nManager, StyleSheet, View } from 'react-native'
import { FullScreen } from './FullScreen'
import { useReduceMotion } from '../useMapMotion'
import { useTheme } from '../theme'
import type { PageStackProps } from './PageStack.types'

// Use Android's system Back via FullScreen. Never intercept the system edge gesture.
export function PageStack({ children, destinations, onClose, overMap }: PageStackProps) {
  const depth = destinations.length
  return (
    <FullScreen transparent={overMap} onClose={destinations.at(-1)?.onBack ?? onClose}>
      <View
        style={StyleSheet.absoluteFill}
        pointerEvents={depth ? 'none' : 'auto'}
        importantForAccessibility={depth ? 'no-hide-descendants' : 'auto'}
      >
        {overMap ? null : children}
      </View>
      {/* Leave one empty level to animate out a popped page without remounting its parent. */}
      {Array.from({ length: depth + 1 }, (_, i) => (
        <Layer key={i} destination={destinations[i]} top={i === depth - 1} />
      ))}
    </FullScreen>
  )
}

type Destination = PageStackProps['destinations'][number]
function Layer({ destination, top }: { destination?: Destination; top: boolean }) {
  const reduced = useReduceMotion()
  const theme = useTheme()
  const [progress] = useState(() => new Animated.Value(destination ? 1 : 0))
  const last = useRef<Destination | undefined>(undefined)
  const [present, setPresent] = useState(!!destination)
  const pushed = !!destination
  useLayoutEffect(() => {
    if (destination) last.current = destination
  }, [destination])
  useLayoutEffect(() => {
    if (pushed) setPresent(true)
    function dismiss() {
      last.current = undefined
      setPresent(false)
    }
    if (reduced) {
      progress.setValue(pushed ? 1 : 0)
      if (!pushed) dismiss()
      return
    }
    const slide = Animated.timing(progress, {
      toValue: pushed ? 1 : 0,
      duration: pushed ? 220 : 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    })
    slide.start(({ finished }) => {
      if (finished && !pushed) dismiss()
    })
    return () => slide.stop()
  }, [pushed, progress, reduced])
  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [I18nManager.isRTL ? -32 : 32, 0] })
  return pushed || present ? (
    <Animated.View
      pointerEvents={top ? 'auto' : 'none'}
      importantForAccessibility={top ? 'auto' : 'no-hide-descendants'}
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: theme.tableSurface, opacity: progress, transform: [{ translateX }] },
      ]}
    >
      {(destination ?? last.current)?.content}
    </Animated.View>
  ) : null
}
