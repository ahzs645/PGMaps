import { useMemo } from 'react'
import { PanResponder, ScrollView, View } from 'react-native'
import type { ChapterScrollProps } from './ChapterScroll.types'

export function ChapterScroll({ chapter: _chapter, onSwipe, ...props }: ChapterScrollProps) {
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) =>
          g.numberActiveTouches === 1 && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderRelease: (_, g) => onSwipe(g.dx, g.dy),
      }),
    [onSwipe],
  )
  return (
    <View style={{ flex: 1 }} {...swipe.panHandlers}>
      <ScrollView {...props} />
    </View>
  )
}
