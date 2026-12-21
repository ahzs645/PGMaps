import { RNHostView } from '@expo/ui'
import { ChapterScroll } from '../components/native/ChapterScroll'
import { type ComponentRef, useCallback, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { StyleSheet, ScrollView, Text, View, useWindowDimensions } from 'react-native'
import { chapterSwipe, READING_LINE_FRACTION, type ChapterBox } from '@/lib/mapApps/storyNavigation'
import type { StoryChapter } from '@/lib/mapApps/insights'
import { useStoryTheme } from '../components/theme'
import { useLiveAction } from '../components/useLiveAction'
import { StoryGallery, StoryText } from './StoryArticle'
import { articleSteps } from './storyCopy'
import { StoryFigure } from './StoryFigure'
import type { Book } from './book'
import type { StoryAction } from './documents'
import { localStoryAsset, type DocumentArchive } from '../offline/storyMedia'
import { readingChoice, storyLinks, storyPosition, type ReadingPosition, type SceneAction } from './reading'

type Props = {
  presentation?: import('@/lib/mapApps/storyNavigation').StoryLayout
  chapters: StoryChapter[]
  index: number
  initialStep?: number
  go: (i: number) => void
  fill: boolean
  hasBasemap: boolean
  book?: Book
  measureSlides?: (height: number) => void
  savedCover?: Book['cover']
  savedDocument?: DocumentArchive
  selected: string | null
  choose: (id: string | null) => void
  chooseView: SceneAction
  jumpRef: React.Ref<(choice?: number) => void>
  readingRef: React.RefObject<ReadingPosition | undefined>
}

/** The recognizer only lives on the narrative. The map and sheet keep their gestures. */
export function ChapterReader({
  presentation,
  chapters,
  index,
  initialStep,
  go,
  fill,
  hasBasemap,
  book,
  measureSlides,
  savedCover,
  savedDocument,
  selected,
  choose,
  chooseView,
  readingRef,
  jumpRef,
}: Props) {
  const theme = useStoryTheme(presentation?.theme)
  const floating = presentation?.layout === 'scrolly'
  const paged = presentation?.paged
  const slides = presentation?.layout === 'slides'
  const sidecar = presentation?.layout === 'sidecar'
  const { height, width, fontScale } = useWindowDimensions()
  const [available, measure] = useState(0)
  const [position, setPosition] = useState(0)
  const [figureWidth, setFigureWidth] = useState(0)
  const anchors = useRef<number[][]>([])
  // A document section may be a photograph or a diagram with no map choice.
  const sectionTops = useRef<number[][]>([])
  const restoreStep = useRef<number | undefined>(undefined)
  const lastAnchor = useRef(-1)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const boxes = useRef<ChapterBox[]>([])
  const driven = useRef<number | undefined>(undefined)
  const tracking = useRef(false)
  const viewport = fill ? available : Math.max(128, Math.min(480, Math.floor(height * (width >= 680 ? 0.5 : 0.3))))
  const onSwipe = useCallback(
    (dx: number, dy: number) => {
      const step = chapterSwipe(dx, dy)
      if (step && index + step >= 0 && index + step < chapters.length) go(index + step)
    },
    [index, chapters.length, go],
  )
  // Re-anchor once after a jump, a resize or rotation. A chapter change
  // coming from the scroll itself must never move the text under the finger.
  const align = useLiveAction(() => {
    if (tracking.current) return
    const saved = readingRef.current
    const offset = saved?.chapters === chapters && saved.index === index ? saved.offset : 0
    const box = boxes.current[index]
    if (box) scroll.current?.scrollTo({ y: Math.max(0, box.top + offset), animated: false })
  })
  useLayoutEffect(() => {
    tracking.current = false
    driven.current = undefined
    align()
  }, [width, height, fontScale, chapters, presentation?.layout, align])
  // Showing or hiding the stop strip changes only the text viewport. Keep
  // tracking a drag across this boundary, even while the scroll decelerates.
  useLayoutEffect(align, [viewport, align])
  useLayoutEffect(() => {
    if (index !== driven.current) {
      tracking.current = false
      lastAnchor.current = -1
      if (readingRef.current?.index !== index || readingRef.current.chapters !== chapters) {
        restoreStep.current = initialStep
        readingRef.current = { chapters, index, offset: 0, step: initialStep }
      }
      align()
    }
    driven.current = undefined
  }, [index, chapters, readingRef, align, initialStep])
  useImperativeHandle(
    jumpRef,
    () => (choice) => {
      const box = boxes.current[index]
      const anchor = choice == null ? 0 : anchors.current[index]?.[choice]
      if (!box || anchor == null) return
      tracking.current = false
      restoreStep.current = undefined
      lastAnchor.current = choice ?? -1
      const offset = Math.max(0, anchor - 14)
      const step = choice == null ? undefined : sectionTops.current[index]?.indexOf(anchor)
      readingRef.current = { chapters, index, offset, step }
      scroll.current?.scrollTo({ y: box.top + offset, animated: false })
      chooseView(index, choice ?? 0, true)
    },
    [chapters, index, chooseView, readingRef],
  )
  function paragraph(scene: StoryChapter, i: number) {
    const cover = i === 0 && !sidecar ? (book?.cover ?? savedCover) : undefined
    const poster =
      book?.cover?.poster ??
      (savedDocument?.poster && localStoryAsset(savedDocument, savedDocument.poster) ? savedDocument.poster : undefined)
    const kicker = scene.kicker || (slides ? scene.label : undefined)
    const measuring = slides && i !== index
    const steps = (book ?? savedDocument)?.steps?.[i]
    const actions = book?.scenes[i]?.mapActions
    const interaction = book?.scenes[i]?.interaction
    const links = interaction && book ? storyLinks(book.scenes, interaction) : []
    const mediaTop = position - (boxes.current[i]?.top ?? (i === index ? 0 : Infinity))
    const inset = floating ? 16 : fill ? 22 : 3
    const figure = { width: figureWidth, top: mediaTop, viewport, selected, choose, savedDocument }
    const activate = (action: StoryAction) => {
      if ('choice' in action) chooseView(i, action.choice)
      else if ('category' in action) choose(action.category)
      else go(action.chapter)
    }
    const link = (label: string, action: StoryAction, key: number) => (
      <Text
        key={key}
        accessibilityRole="link"
        style={{ color: theme.tint, fontSize: 17, fontWeight: '600', paddingVertical: 8 }}
        onPress={() => activate(action)}
      >
        {label}
      </Text>
    )
    return (
      <View
        key={i + '-' + fontScale}
        testID={'story-chapter-' + i}
        pointerEvents={measuring ? 'none' : 'auto'}
        accessibilityElementsHidden={measuring}
        importantForAccessibility={measuring ? 'no-hide-descendants' : 'auto'}
        onLayout={({ nativeEvent: { layout } }) => {
          boxes.current[i] = { top: layout.y, bottom: layout.y + layout.height }
          if (slides && boxes.current.length >= chapters.length && chapters.every((_, j) => !!boxes.current[j])) {
            measureSlides?.(
              Math.ceil(Math.max(...chapters.map((_, j) => boxes.current[j].bottom - boxes.current[j].top))),
            )
          }
          if (layout.width > 0 && layout.height > 0) {
            if (steps || poster) setFigureWidth(Math.max(1, Math.floor(layout.width) - 2 * inset))
          }
          if (i === index) align()
        }}
        style={{
          ...(measuring && { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0 }),
          ...(floating && { justifyContent: 'center', paddingHorizontal: 16 }),
          ...(!floating && { paddingHorizontal: inset }),
          paddingTop: floating ? 14 : 0,
          paddingBottom: slides ? 16 : paged || i === chapters.length - 1 ? 54 : 10,
          gap: 13,
          // Leave enough room to bring even a short last chapter to the reading line.
          minHeight: paged
            ? undefined
            : floating || sidecar || i === chapters.length - 1
              ? viewport
              : Math.ceil(viewport * READING_LINE_FRACTION) + 1,
        }}
      >
        <View
          style={
            floating
              ? {
                  backgroundColor: theme.surface,
                  borderColor: theme.outline,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderRadius: 16,
                  padding: inset,
                  gap: 12,
                }
              : { gap: 13, paddingTop: paged || !i ? 14 : 24 }
          }
        >
          {cover ? (
            <>
              {poster && figureWidth ? (
                <StoryFigure {...figure} key={poster} cover item={{ type: 'image', src: poster, label: cover.title }} />
              ) : null}
              <Text
                accessibilityRole="header"
                style={{ color: theme.label, fontSize: 26, lineHeight: 31, fontWeight: '700' }}
              >
                {cover.title}
              </Text>
              {cover.summary ? (
                <Text style={{ color: theme.label, fontSize: 17, lineHeight: 25 }}>{cover.summary}</Text>
              ) : null}
              {cover.byline ? <Text style={{ color: theme.secondaryLabel, fontSize: 15 }}>{cover.byline}</Text> : null}
              <View style={{ borderBottomWidth: 1, borderColor: theme.outline, marginVertical: 8 }} />
            </>
          ) : null}
          {kicker && kicker !== scene.title ? (
            <Text style={{ color: theme.secondaryLabel, fontWeight: '600' }}>{kicker}</Text>
          ) : null}
          <Text
            accessibilityRole="header"
            style={{
              color: theme.label,
              fontSize: 23,
              lineHeight: 28,
              fontWeight: '700',
            }}
          >
            {scene.title}
          </Text>
          {steps?.length ? (
            articleSteps(steps).map((step, j) => {
              if (step.type === 'action') return savedDocument ? null : link(step.label, step.action, j)
              if (step.type === 'figure')
                return figureWidth ? <StoryFigure key={j} {...figure} item={step.item} /> : null
              if (step.type === 'gallery')
                return figureWidth ? <StoryGallery key={j} {...figure} items={step.items} theme={theme} /> : null
              return (
                <StoryText
                  key={j}
                  step={step}
                  theme={theme}
                  onAction={activate}
                  onLayout={
                    step.follow == null && !step.sectionId
                      ? undefined
                      : ({ nativeEvent }) => {
                          const y = nativeEvent.layout.y
                          if (step.follow != null) (anchors.current[i] ??= [])[step.follow] = y
                          if (step.sectionId) (sectionTops.current[i] ??= [])[j] = y
                          // Later media measurements can move the destination.
                          // Stop correcting it as soon as the reader takes over.
                          if (i === index && restoreStep.current === j) {
                            readingRef.current = { chapters, index, step: j, offset: Math.max(0, y - 14) }
                            lastAnchor.current = step.follow ?? -1
                            align()
                          }
                        }
                  }
                />
              )
            })
          ) : (
            <>
              {[
                scene.text,
                ...(scene.paragraphs ?? []),
                ...(!book && scene.document
                  ? scene.document.filter((text) => text !== scene.text && text !== scene.title)
                  : []),
              ]
                .filter(Boolean)
                .map((p, j) => (
                  <Text key={j} style={{ fontSize: 17, lineHeight: 25, color: theme.label }}>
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
              {actions?.map((item, j) => link(item.label, { choice: j + 1 }, j))}
            </>
          )}
          {interaction && links.length ? (
            <View style={{ gap: 4 }}>
              <Text accessibilityRole="header" style={{ color: theme.label, fontSize: 18, fontWeight: '600' }}>
                {interaction.title}
              </Text>
              {interaction.description ? (
                <Text style={{ color: theme.secondaryLabel, fontSize: 16, lineHeight: 22 }}>
                  {interaction.description}
                </Text>
              ) : null}
              {links.map((item, j) => {
                const percent = item.share == null ? undefined : Math.round(item.share * 1000) / 10 + '%'
                const label = [item.group, item.label, percent, item.detail].filter(Boolean).join(' · ')
                return link(label, { chapter: item.chapter }, j)
              })}
            </View>
          ) : null}
          {scene.focus &&
          scene.focus !== scene.title &&
          scene.focus !== kicker &&
          (slides || !scene.camera || !hasBasemap) ? (
            <Text style={{ color: theme.secondaryLabel, fontSize: 15 }}>{scene.focus}</Text>
          ) : null}
        </View>
      </View>
    )
  }
  return (
    <RNHostView matchContents={fill ? undefined : { vertical: true }}>
      {/* A flex child in this host can measure the expanded sheet even at half height. */}
      <View
        testID="story-narrative"
        collapsable={false}
        style={fill ? { height: '100%' } : { height: viewport }}
        onLayout={(event) => {
          if (fill) measure(Math.floor(event.nativeEvent.layout.height))
        }}
      >
        <ChapterScroll
          key={slides ? 'slides' : paged ? 'page-' + index : 'scroll'}
          chapter={index}
          onSwipe={onSwipe}
          ref={scroll}
          nestedScrollEnabled
          scrollEventThrottle={32}
          style={{ flex: 1 }}
          onContentSizeChange={align}
          onScrollBeginDrag={() => {
            restoreStep.current = undefined
            tracking.current = true
          }}
          onScroll={({ nativeEvent: e }) => {
            const y = e.contentOffset.y
            if (savedDocument || book?.steps || book?.cover?.poster)
              setPosition((prev) => (Math.abs(prev - y) > 90 ? y : prev))
            if (!tracking.current) return
            if (paged) {
              readingRef.current = { chapters, index, offset: Math.max(0, y) }
              return
            }
            const current = storyPosition(
              boxes.current,
              anchors.current,
              y,
              e.layoutMeasurement.height,
              e.contentSize.height,
            )
            if (!current) return
            const { index: next, offset, choice } = current
            const tops = sectionTops.current[next]
            const step =
              tops &&
              readingChoice(tops, offset, e.layoutMeasurement.height, e.contentSize.height - boxes.current[next].top)
            readingRef.current = { chapters, index: next, offset, step }
            const changed = next !== (driven.current ?? index)
            if (changed) {
              driven.current = next
              lastAnchor.current = -1
            }
            if (choice >= 0 && choice !== lastAnchor.current) chooseView(next, choice, true)
            else if (changed) go(next)
            else if (choice < 0 && lastAnchor.current > 0) chooseView(next, 0, true)
            lastAnchor.current = choice
          }}
        >
          {slides ? (
            <View style={{ overflow: 'hidden' }}>{chapters.map(paragraph)}</View>
          ) : paged ? (
            paragraph(chapters[index], index)
          ) : (
            chapters.map(paragraph)
          )}
        </ChapterScroll>
      </View>
    </RNHostView>
  )
}
