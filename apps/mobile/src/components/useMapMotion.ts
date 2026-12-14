import { useEffect, useLayoutEffect, useState } from 'react'
import { AccessibilityInfo, Animated } from 'react-native'

export function useReduceMotion() {
  const [reduced, set] = useState(true)
  useEffect(() => {
    let active = true
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      active = false
      set(value)
    })
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (active) set(value)
      })
      .catch(() => {})
    return () => {
      active = false
      listener.remove()
    }
  }, [])
  return reduced
}

/** Move the existing native view from its current position, including when a gesture reverses. */
export function useMapMotion(target: number, reduced: boolean) {
  const [value] = useState(() => new Animated.Value(target))
  useLayoutEffect(() => moveTo(value, target, reduced), [value, target, reduced])
  return value
}

export function moveTo(value: Animated.Value, target: number, reduced: boolean) {
  if (reduced) {
    value.setValue(target)
    return
  }
  const motion = Animated.spring(value, {
    toValue: target,
    damping: 34,
    stiffness: 320,
    mass: 0.9,
    overshootClamping: true,
    useNativeDriver: true,
    isInteraction: false,
  })
  motion.start()
  return () => motion.stop()
}
