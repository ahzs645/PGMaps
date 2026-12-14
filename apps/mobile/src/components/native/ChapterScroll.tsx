import { useRef } from 'react'
import { ScrollView } from 'react-native'
import type { ChapterScrollProps } from './ChapterScroll.types'

// UIKit owns the drag inside a SwiftUI sheet. Read the horizontal displacement
// at release, before the rubber band settles. Content travels opposite the finger.
export function ChapterScroll({ chapter, onSwipe, onScrollBeginDrag, ...props }: ChapterScrollProps) {
  const start = useRef({ y: 0, chapter })
  return (
    <ScrollView
      {...props}
      alwaysBounceHorizontal
      directionalLockEnabled
      onScrollBeginDrag={(event) => {
        start.current = { y: event.nativeEvent.contentOffset.y, chapter }
        onScrollBeginDrag?.(event)
      }}
      onScrollEndDrag={({ nativeEvent: { contentOffset } }) => {
        if (start.current.chapter === chapter && contentOffset.x !== 0)
          onSwipe(-contentOffset.x, start.current.y - contentOffset.y)
      }}
    />
  )
}
