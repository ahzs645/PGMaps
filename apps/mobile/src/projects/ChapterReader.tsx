import { RNHostView } from '@expo/ui'
import { ChapterScroll } from '../components/native/ChapterScroll'
import { type ComponentRef, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { ScrollView, Text, View, useWindowDimensions } from 'react-native'
import { chapterSwipe, readingChapter, type ChapterBox } from '@/lib/mapApps/storyNavigation'
import type { StoryChapter } from '@/lib/mapApps/insights'
import { useTheme } from '../components/theme'
import {
  chapterBodyHeight,
  compactLineHeight,
  headlineInset,
  type chapterPeekLayout,
  type ReadingMode,
} from './reading'

type Props = {
  chapters: StoryChapter[]
  index: number
  go: (i: number) => void
  mode: ReadingMode
  sheetHeight?: number
  continuous: boolean
  headline: ReturnType<typeof chapterPeekLayout>
  measureHeadline: (height: number) => void
}

/** The recognizer only lives on the narrative. The map and sheet keep their gestures. */
export function ChapterReader({
  chapters,
  index,
  go,
  mode,
  continuous,
  headline,
  sheetHeight,
  measureHeadline,
}: Props) {
  const theme = useTheme()
  const { height, width, fontScale } = useWindowDimensions()
  const [textHeight, setTextHeight] = useState<number>()
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const boxes = useRef<ChapterBox[]>([])
  const driven = useRef<number | undefined>(undefined)
  const tracking = useRef(false)
  const peek = mode === 'peek'
  const follow = continuous && !peek
  const viewport = peek
    ? headline.viewport
    : sheetHeight !== undefined
      ? chapterBodyHeight(sheetHeight, fontScale)
      : Math.max(128, Math.min(480, Math.floor(height * (mode === 'full' || width >= 680 ? 0.5 : 0.3))))
  const onSwipe = useCallback(
    (dx: number, dy: number) => {
      const step = chapterSwipe(dx, dy)
      if (step && index + step >= 0 && index + step < chapters.length) go(index + step)
    },
    [index, chapters.length, go],
  )
  // Re-anchor once after a jump, a detent change or rotation. A chapter change
  // coming from the scroll itself must never move the text under the finger.
  function align() {
    if (!tracking.current)
      scroll.current?.scrollTo({ y: follow ? (boxes.current[index]?.top ?? 0) : 0, animated: false })
  }
  useLayoutEffect(() => {
    tracking.current = false
    driven.current = undefined
    align()
  }, [width, viewport, fontScale, peek, follow, chapters])
  useLayoutEffect(() => {
    if (index !== driven.current) {
      tracking.current = false
      align()
    }
    driven.current = undefined
  }, [index])
  useLayoutEffect(() => {
    if (peek && headline.overflow) scroll.current?.flashScrollIndicators()
  }, [peek, index, headline.overflow])
  function paragraph(scene: StoryChapter, i: number) {
    return (
      <View
        key={i + '-' + fontScale}
        onLayout={({ nativeEvent: { layout } }) => {
          boxes.current[i] = { top: layout.y, bottom: layout.y + layout.height }
          if (layout.width > 0 && layout.height > 0) {
            if (peek) measureHeadline(Math.ceil(layout.height))
            else if (!follow) setTextHeight(Math.ceil(layout.height))
          }
          if (i === index) align()
        }}
        style={{
          paddingHorizontal: 3,
          paddingTop: headlineInset,
          paddingBottom: follow ? 20 : headlineInset,
          gap: 8,
          minHeight: follow && i === chapters.length - 1 ? viewport : undefined,
        }}
      >
        {!peek && scene.kicker && scene.kicker !== scene.title ? (
          <Text style={{ color: theme.secondaryLabel, fontWeight: '600' }}>{scene.kicker}</Text>
        ) : null}
        <Text
          accessibilityRole="header"
          style={{
            color: theme.label,
            fontSize: peek ? 19 : 20,
            lineHeight: peek ? compactLineHeight : 26,
            fontWeight: '700',
          }}
        >
          {scene.title}
        </Text>
        {!peek ? (
          <>
            {[scene.text, ...(scene.paragraphs ?? [])].filter(Boolean).map((p, j) => (
              <Text key={j} style={{ fontSize: 17, lineHeight: 23, color: theme.label }}>
                {p}
              </Text>
            ))}
            {scene.callout ? (
              <Text
                style={{
                  color: theme.label,
                  fontWeight: '600',
                  fontSize: 15,
                  lineHeight: 21,
                  paddingLeft: 12,
                  borderLeftWidth: 3,
                  borderColor: theme.tint,
                }}
              >
                {scene.callout}
              </Text>
            ) : null}
          </>
        ) : null}
      </View>
    )
  }
  return (
    <RNHostView matchContents={{ vertical: true }}>
      <View testID="story-narrative">
        <ChapterScroll
          chapter={index}
          onSwipe={onSwipe}
          alwaysBounceVertical={!peek}
          snapToInterval={peek && headline.overflow ? headline.line : undefined}
          ref={scroll}
          nestedScrollEnabled
          scrollEventThrottle={32}
          style={{ height: peek || follow ? viewport : Math.min(viewport, textHeight ?? viewport) }}
          onContentSizeChange={align}
          onScrollBeginDrag={() => {
            tracking.current = true
          }}
          onScroll={({ nativeEvent: e }) => {
            if (!tracking.current || !follow) return
            const next = readingChapter(boxes.current, e.contentOffset.y, e.layoutMeasurement.height)
            if (next >= 0 && next !== (driven.current ?? index)) {
              driven.current = next
              go(next)
            }
          }}
        >
          {follow ? chapters.map(paragraph) : paragraph(chapters[index], index)}
        </ChapterScroll>
      </View>
    </RNHostView>
  )
}
