import { useRef, useState, type ComponentRef, type ComponentProps } from 'react'
import { Modal, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { readableStoryColor } from '@pgmaps/geo-toolkit/stories/readableStoryColor'
import type { Theme } from '../components/theme'
import { SpecialistWorkspace, type OnlinePage } from '../outdoors/SpecialistWorkspace'
import { projectLink } from '../tools/story'
import type { StoryStep, StoryAction } from './documents'
import { StoryFigure } from './StoryFigure'
import { linkGroups, type Gallery, type StoryRun } from './storyCopy'

function formatted(run: StoryRun, i: number, theme: Theme) {
  if (typeof run === 'string') return run
  const color = run.color && (theme.dark ? '#' + run.color : readableStoryColor(run.color))
  return (
    <Text
      key={i}
      style={{
        ...(color && { color }),
        ...(run.strong && { fontWeight: '700' }),
        ...(run.emphasis && { fontStyle: 'italic' }),
        ...(run.underline && { textDecorationLine: 'underline' }),
        ...(run.strike && { textDecorationLine: 'line-through' }),
      }}
    >
      {run.text}
    </Text>
  )
}

/** Keep onLayout on the outermost node, relative to the chapter's reading line. */
export function StoryText({
  step,
  theme,
  onAction,
  onLayout,
}: {
  step: Extract<StoryStep, { type: 'text' }>
  theme: Theme
  onAction: (action: StoryAction) => void
  onLayout?: (e: LayoutChangeEvent) => void
}) {
  const [link, open] = useState<OnlinePage>()
  const close = () => open(undefined)
  if (step.kind === 'separator')
    return (
      <View
        onLayout={onLayout}
        style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderColor: theme.outline, marginVertical: 8 }}
      />
    )
  const quote = step.kind === 'quote'
  const large = step.kind === 'large-paragraph' || quote
  return (
    <>
      <Text
        accessibilityRole={step.heading ? 'header' : undefined}
        onLayout={onLayout}
        style={{
          fontSize: step.credit ? 15 : step.heading ? 20 : large ? 19 : 17,
          lineHeight: step.heading || large ? 27 : 25,
          marginTop: step.heading ? 10 : 0,
          color: step.credit ? theme.secondaryLabel : theme.label,
          fontWeight: step.heading ? '700' : '400',
          ...(quote && { fontStyle: 'italic', paddingHorizontal: 14 }),
          ...(step.kind === 'list' && { paddingLeft: 8 }),
        }}
      >
        {step.runs
          ? linkGroups(step.runs).map(({ parts, action, href }, j) => {
              const uri = href && projectLink(href)
              const children = parts.map((p, k) => formatted(p, k, theme))
              if (!action && !uri) return <Text key={j}>{children}</Text>
              return (
                <Text
                  key={j}
                  accessibilityRole="link"
                  style={{ color: theme.tint, textDecorationLine: 'underline' }}
                  onPress={() => {
                    if (action) onAction(action)
                    else if (uri) open({ title: new URL(uri).hostname, uri })
                  }}
                >
                  {children}
                </Text>
              )
            })
          : step.value}
      </Text>
      {link ? (
        <Modal animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
          <SafeAreaProvider style={{ backgroundColor: theme.tableSurface }}>
            <SpecialistWorkspace tool={link} close={close} />
          </SafeAreaProvider>
        </Modal>
      ) : null}
    </>
  )
}

type GalleryProps = Omit<ComponentProps<typeof StoryFigure>, 'item'> & { items: Gallery['items']; theme: Theme }

export function StoryGallery({ items, theme, ...figure }: GalleryProps) {
  const { width, top } = figure
  const [y, place] = useState<number>()
  const [page, select] = useState(0)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const move = (next: number) => {
    if (next >= 0 && next < items.length) scroll.current?.scrollTo({ x: next * width, animated: true })
  }
  return (
    <View onLayout={({ nativeEvent }) => place(nativeEvent.layout.y)}>
      <ScrollView
        ref={scroll}
        key={width}
        style={{ width }}
        horizontal
        pagingEnabled
        directionalLockEnabled
        contentOffset={{ x: page * width, y: 0 }}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={({ nativeEvent }) =>
          select(Math.max(0, Math.min(items.length - 1, Math.round(nativeEvent.contentOffset.x / width))))
        }
      >
        {items.map((item, i) => (
          <View key={i} style={{ width }} accessibilityElementsHidden={i !== page}>
            <StoryFigure {...figure} top={y != null && Math.abs(i - page) <= 1 ? top - y : -Infinity} item={item} />
          </View>
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Text
          accessibilityRole="link"
          accessibilityState={{ disabled: !page }}
          disabled={!page}
          onPress={() => move(page - 1)}
          style={{ color: page ? theme.tint : theme.secondaryLabel, paddingVertical: 12 }}
        >
          Previous
        </Text>
        <Text style={{ color: theme.secondaryLabel }}>
          {page + 1} of {items.length}
        </Text>
        <Text
          accessibilityRole="link"
          accessibilityState={{ disabled: page === items.length - 1 }}
          disabled={page === items.length - 1}
          onPress={() => move(page + 1)}
          style={{ color: page < items.length - 1 ? theme.tint : theme.secondaryLabel, paddingVertical: 12 }}
        >
          Next
        </Text>
      </View>
    </View>
  )
}
