import { memo, useMemo, useRef } from 'react'
import { StyleSheet, View, type GestureResponderEvent } from 'react-native'
import { gestures, type InputProps } from './gestures'
const touches = (e: GestureResponderEvent) => e.nativeEvent.touches.map((t) => ({ x: t.locationX, y: t.locationY }))
export default memo(function Input({ control, label }: InputProps) {
  const latest = useRef(control)
  latest.current = control
  const g = useMemo(() => gestures(() => latest.current), [])
  return (
    <View
      accessible
      accessibilityLabel={label + ' map'}
      accessibilityHint="Slide to inspect. Pinch to zoom."
      style={StyleSheet.absoluteFill}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(e) => g.begin(touches(e), true)}
      onResponderMove={(e) => g.update(touches(e), true)}
      onResponderRelease={() => g.end(true)}
      onResponderTerminate={() => g.end(true, true)}
    />
  )
})
