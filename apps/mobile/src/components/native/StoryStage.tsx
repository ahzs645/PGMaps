import { type ComponentRef, useMemo, useEffect, useRef, useState, useLayoutEffect } from 'react'
import { StatusBar } from 'expo-status-bar'
import { StyleSheet, View, ScrollView as TabStrip, Text as Label, Pressable } from 'react-native'
import {
  BottomSheet,
  Group,
  Button,
  HStack,
  Host,
  Image,
  Menu,
  ScrollView,
  Text,
  VStack,
  useNativeState,
} from '@expo/ui/swift-ui'
import {
  disabled,
  presentationDetents,
  presentationBackgroundInteraction,
  presentationDragIndicator,
  interactiveDismissDisabled,
  accessibilityLabel,
  buttonStyle,
  fixedSize,
  font,
  foregroundStyle,
  frame,
  id,
  labelStyle,
  lineLimit,
  onAppear,
  padding,
  scrollPosition,
  scrollTargetLayout,
  minimumScaleFactor,
} from '@expo/ui/swift-ui/modifiers'
import { useLiveAction } from '../useLiveAction'
import { stopColors } from '../../projects/StoryPins'
import { stopGroup, type StoryStop } from '../../projects/reading'
import { type Theme, useStoryTheme } from '../theme'
import { Sheet } from './Sheet'

import type { StoryStageProps } from './StoryStage.types'

// Position a deep link after the labels and viewport are both measured.
// SwiftUI can reset the initial scroll target while the chapter list loads.
function ChapterTabs({
  chapters,
  index,
  go,
  layout,
  theme,
  mapOnly,
}: Pick<StoryStageProps, 'chapters' | 'index' | 'go' | 'layout' | 'mapOnly'> & { theme: Theme }) {
  const strip = useRef<ComponentRef<typeof TabStrip>>(null)
  const centers = useRef<number[]>([])
  const width = useRef(0)
  function reveal() {
    const center = centers.current[index]
    if (center != null && width.current)
      strip.current?.scrollTo({ x: Math.max(0, center - width.current / 2), animated: false })
  }
  useLayoutEffect(reveal, [index, chapters])
  return (
    <TabStrip
      horizontal
      ref={strip}
      showsHorizontalScrollIndicator={false}
      accessibilityElementsHidden={mapOnly}
      style={{ height: layout.tabs, flexShrink: 0 }}
      contentContainerStyle={{ paddingHorizontal: 18, gap: 22 }}
      onLayout={(e) => {
        width.current = e.nativeEvent.layout.width
        reveal()
      }}
      onContentSizeChange={reveal}
    >
      {chapters?.map((chapter, i) => (
        <Pressable
          key={i}
          testID={'story-tab-' + i}
          accessibilityRole="button"
          accessibilityLabel={'Chapter ' + (i + 1) + ' of ' + chapters.length + ', ' + chapter.label}
          accessibilityState={{ selected: i === index }}
          onLayout={({ nativeEvent: { layout: rect } }) => {
            centers.current[i] = rect.x + rect.width / 2
            if (i === index) reveal()
          }}
          onPress={() => go(i)}
          style={({ pressed }) => ({
            justifyContent: 'center',
            opacity: pressed ? 0.6 : 1,
            borderBottomColor: i === index ? theme.tint : 'transparent',
            borderBottomWidth: 3,
          })}
        >
          <Label
            numberOfLines={1}
            style={{
              fontSize: 15,
              fontWeight: i === index ? '600' : '400',
              color: i === index ? theme.tint : theme.label,
            }}
          >
            {chapter.label}
          </Label>
        </Pressable>
      ))}
    </TabStrip>
  )
}

// Keep the selector attached to the map. Each 34 pt disc has a 44 pt
// hit area. Long tours scroll horizontally without intercepting the map.
function MapStops({
  stops,
  choice,
  jump,
  bottom,
  dark,
}: {
  stops: StoryStop[]
  choice: number
  jump(n: number): void
  bottom?: number
  dark: boolean
}) {
  const rail = useRef<ComponentRef<typeof TabStrip>>(null)
  const width = useRef(0)
  const active = stops.findIndex((stop) => stop.choice === choice)
  const { ink, paper, border } = stopColors(dark)
  const reveal = useLiveAction(() => {
    if (width.current)
      rail.current?.scrollTo({ x: Math.max(0, (active + 0.5) * 44 - width.current / 2), animated: false })
  })
  useLayoutEffect(reveal, [active, stops, reveal])
  const tour = stops.some((s) => s.point)
  return (
    <View
      pointerEvents="box-none"
      style={
        bottom == null
          ? { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 48 }
          : { position: 'absolute', bottom, ...(tour ? { left: 8, maxWidth: '65%' } : { right: 8, maxWidth: '52%' }) }
      }
    >
      {bottom == null ? (
        <Label style={{ color: ink, fontWeight: '600', paddingHorizontal: 10 }}>Saved stops</Label>
      ) : null}
      <TabStrip
        horizontal
        ref={rail}
        showsHorizontalScrollIndicator={false}
        onLayout={(e) => {
          width.current = e.nativeEvent.layout.width
          reveal()
        }}
        onContentSizeChange={reveal}
      >
        {stops.map((stop, i) => {
          const number = stop.number ?? i + 1
          const selected = active === i
          return (
            <Pressable
              key={stop.choice}
              testID={'story-stop-' + i}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={'Stop ' + number + ' of ' + stops.length + ', ' + stop.label}
              style={styles.stopTarget}
              onPress={() => jump(stop.choice)}
            >
              <View
                style={[styles.stop, { backgroundColor: selected ? ink : paper, borderColor: selected ? ink : border }]}
              >
                <Label
                  maxFontSizeMultiplier={1.35}
                  style={{ fontSize: 14, color: selected ? paper : ink, fontWeight: selected ? '700' : '500' }}
                >
                  {number}
                </Label>
              </View>
            </Pressable>
          )
        })}
      </TabStrip>
    </View>
  )
}

/** All story layouts share the same Field map, chapter controls and tools.
 * Only panel stories give the narrative to a resizable native sheet. */
export function StoryStage({
  title,
  cover,
  skipCover,
  actions,
  layout,
  mapOnly,
  toggleMap,
  resize,
  setContinuous,
  chapters,
  index,
  go,
  stops,
  showTour,
  choice,
  jump,
  tools,
  openTools,
  closeTools,
  online,
  form,
  children,
}: StoryStageProps) {
  const { mode, detent, compact, authored } = layout
  const theme = useStoryTheme(mode.theme)
  const scheme = mode.theme ? (theme.dark ? 'dark' : 'light') : undefined
  const count = chapters?.length ?? 0
  const [started, setStarted] = useState(false)
  const intro = mode.layout === 'sidecar' && !started && !skipCover && !index ? cover : undefined
  const navigate = (i: number) => {
    setStarted(true)
    go(i)
  }
  if (index > 0 && !started) setStarted(true)
  const hint = !started && !skipCover && mode.hint !== 'off'
  const panel = !!mode.panel && !mapOnly
  const collapsed = detent === 'collapsed'
  const scene = chapters?.[index]
  const page = useNativeState<string | null>(null)
  const activeStops = useMemo(() => stopGroup(stops, choice), [stops, choice])
  const selectStop = useLiveAction(jump)
  useLayoutEffect(() => {
    if (layout.articleOnly || !activeStops.some((s) => s.point)) return
    showTour({ chapter: index, choice, stops: activeStops, jump: selectStop })
    return () => showTour(undefined)
  }, [activeStops, index, choice, showTour, selectStop, layout.articleOnly])
  useEffect(() => {
    page.set(String(index))
  }, [index, page, chapters, mode.layout, mapOnly])
  const icon = [labelStyle('iconOnly'), buttonStyle('plain'), frame({ width: 44, height: 44 })]
  const step = (direction: -1 | 1) => {
    const next = index + direction
    const label = direction < 0 ? 'Previous chapter' : 'Next chapter'
    return (
      <Button
        label={label}
        systemImage={direction < 0 ? 'chevron.left' : 'chevron.right'}
        testID={direction < 0 ? 'story-prev' : 'story-next'}
        onPress={() => navigate(next)}
        modifiers={[...icon, accessibilityLabel(label), disabled(next < 0 || next >= count)]}
      />
    )
  }
  const steps = (
    <HStack spacing={4} modifiers={[padding({ horizontal: 8 }), frame({ height: 48 })]}>
      {step(-1)}
      {panel ? (
        <Button
          label={scene?.title || title}
          testID="story-expand"
          onPress={() => resize(collapsed ? 'half' : 'collapsed')}
          modifiers={[
            buttonStyle('plain'),
            font({ size: 16, weight: 'semibold' }),
            lineLimit(mode.ticker ? 2 : 1),
            minimumScaleFactor(0.85),
            frame({ maxWidth: Infinity }),
          ]}
        />
      ) : (
        <ScrollView
          axes="horizontal"
          showsIndicators={false}
          modifiers={[
            frame({ height: 44 }),
            scrollPosition(page, { anchor: 'center' }),
            onAppear(() => page.set(String(index))),
          ]}
        >
          <HStack spacing={3} modifiers={[scrollTargetLayout()]}>
            {chapters?.map((c, i) => (
              <Button
                key={i}
                testID={'story-step-' + i}
                label={String(i + 1)}
                modifiers={[
                  id(String(i)),
                  buttonStyle(i === index ? 'borderedProminent' : 'bordered'),
                  frame({ minWidth: 40, minHeight: 44 }),
                  accessibilityLabel(
                    'Chapter ' + (i + 1) + ' of ' + count + ', ' + c.label + (index === i ? ', selected' : ''),
                  ),
                ]}
                onPress={() => navigate(i)}
              />
            ))}
          </HStack>
        </ScrollView>
      )}
      <Text modifiers={[font({ size: 13, weight: 'medium' }), fixedSize({ horizontal: true, vertical: false })]}>
        {index + 1} / {count}
      </Text>
      {step(1)}
    </HStack>
  )
  const toolSheet = (
    <Sheet nested={panel} visible={tools} title={online ? title : 'Map tools'} full={online} onClose={closeTools}>
      {tools ? form : null}
    </Sheet>
  )
  return (
    <>
      {scheme ? <StatusBar style={theme.dark ? 'light' : 'dark'} /> : null}
      <View
        style={[
          styles.header,
          { backgroundColor: theme.tableSurface, height: layout.top, paddingTop: layout.top - layout.header },
        ]}
      >
        <Host
          ignoreSafeArea="container"
          colorScheme={scheme}
          seedColor={theme.tint}
          style={{ height: layout.toolbar, flexShrink: 0 }}
        >
          <VStack spacing={0}>
            <HStack spacing={4} modifiers={[frame({ height: layout.toolbar }), padding({ horizontal: 6 })]}>
              <Button label="Close" systemImage="xmark" modifiers={icon} onPress={actions.close} />
              <Menu
                testID="story-chapters"
                modifiers={[buttonStyle('plain'), accessibilityLabel('Chapters and sharing')]}
                label={
                  <HStack spacing={5} modifiers={[frame({ maxWidth: Infinity, alignment: 'leading' })]}>
                    <Text modifiers={[lineLimit(1), font({ size: 17, weight: 'semibold' }), minimumScaleFactor(0.85)]}>
                      {title}
                    </Text>
                    <Image systemName="chevron.down" modifiers={[font({ size: 11, weight: 'bold' })]} />
                  </HStack>
                }
              >
                <Button label="Share project" systemImage="square.and.arrow.up" onPress={actions.share} />
                {!layout.articleOnly && authored.layout !== 'article' ? (
                  <Button
                    label={layout.continuous ? 'Original layout' : 'Continuous reading'}
                    systemImage={layout.continuous ? 'rectangle.split.1x2' : 'text.alignleft'}
                    onPress={() => setContinuous(!layout.continuous)}
                  />
                ) : null}
                {chapters?.map((c, i) => (
                  <Button
                    key={i}
                    label={i + 1 + ' · ' + c.label}
                    systemImage={i === index ? 'checkmark' : undefined}
                    onPress={() => navigate(i)}
                  />
                ))}
              </Menu>
              <Button
                testID="story-tools"
                label="Map tools"
                systemImage="slider.horizontal.3"
                onPress={openTools}
                modifiers={icon}
              />
            </HStack>
          </VStack>
        </Host>
        {mode.chapters && count ? (
          <ChapterTabs
            chapters={chapters}
            index={index}
            go={navigate}
            layout={layout}
            theme={theme}
            mapOnly={mapOnly}
          />
        ) : null}
      </View>
      {!layout.articleOnly && activeStops.length > 1 && !tools ? (
        <MapStops stops={activeStops} choice={choice} jump={selectStop} bottom={layout.stopBottom} dark={theme.dark} />
      ) : null}
      {panel ? (
        <Host style={styles.panel} pointerEvents="none" seedColor={theme.tint}>
          <BottomSheet
            isPresented
            onIsPresentedChange={(open) => {
              if (!open) toggleMap()
            }}
          >
            <Group
              modifiers={[
                presentationDetents([{ height: compact }, 'medium', 'large'], {
                  selection: collapsed ? { height: compact } : detent === 'full' ? 'large' : 'medium',
                  onSelectionChange: (d) => resize(d === 'large' ? 'full' : d === 'medium' ? 'half' : 'collapsed'),
                }),
                presentationBackgroundInteraction({ type: 'enabledUpThrough', detent: 'medium' }),
                presentationDragIndicator('visible'),
                interactiveDismissDisabled(true),
              ]}
            >
              <VStack spacing={0} modifiers={[padding({ top: 16 })]}>
                {steps}
                {collapsed ? (
                  mode.excerpt && scene?.text ? (
                    <Text
                      modifiers={[
                        padding({ horizontal: 18 }),
                        font({ size: 15 }),
                        lineLimit(3),
                        frame({ maxWidth: Infinity, alignment: 'leading' }),
                      ]}
                    >
                      {scene.text}
                    </Text>
                  ) : null
                ) : (
                  children
                )}
                {toolSheet}
              </VStack>
            </Group>
          </BottomSheet>
        </Host>
      ) : !mapOnly || layout.overlay || mode.layout === 'article' ? (
        <View
          testID="story-article"
          accessibilityElementsHidden={mapOnly}
          pointerEvents={mapOnly ? 'none' : 'auto'}
          style={[
            styles.article,
            mapOnly && { opacity: 0 },
            { top: layout.articleTop, backgroundColor: theme.tableSurface, borderTopColor: theme.outline },
            layout.overlay && { backgroundColor: 'transparent', borderTopWidth: 0 },
          ]}
        >
          {layout.articleOnly && activeStops.length > 1 ? (
            <MapStops stops={activeStops} choice={choice} jump={selectStop} dark={theme.dark} />
          ) : null}
          <Host colorScheme={scheme} ignoreSafeArea="container" seedColor={theme.tint} style={{ flex: 1 }}>
            {intro ? (
              <ScrollView>
                <VStack
                  alignment="leading"
                  spacing={16}
                  modifiers={[
                    padding({ horizontal: 26, vertical: 30 }),
                    frame({ maxWidth: Infinity, alignment: 'leading' }),
                  ]}
                >
                  <Text modifiers={[foregroundStyle(theme.secondaryLabel), font({ size: 14, weight: 'semibold' })]}>
                    {count} chapters
                  </Text>
                  <Text modifiers={[font({ size: 30, weight: 'bold' })]}>{intro.title}</Text>
                  {intro.summary ? <Text modifiers={[font({ size: 18 })]}>{intro.summary}</Text> : null}
                  {intro.byline ? (
                    <Text modifiers={[foregroundStyle(theme.secondaryLabel)]}>{intro.byline}</Text>
                  ) : null}
                  <Button
                    label="Start reading"
                    systemImage="arrow.down"
                    onPress={() => setStarted(true)}
                    modifiers={[buttonStyle(theme.dark ? 'bordered' : 'borderedProminent'), frame({ minHeight: 44 })]}
                  />
                </VStack>
              </ScrollView>
            ) : (
              <VStack spacing={0}>
                {mode.paged && count > 1 ? steps : null}
                {mode.paged && hint ? (
                  <HStack spacing={12} modifiers={[padding({ horizontal: 16 }), frame({ minHeight: 44 })]}>
                    <Image systemName="hand.draw" />
                    <Text modifiers={[font({ size: 15, weight: 'medium' })]}>Swipe to navigate</Text>
                    <Button label="OK" modifiers={[buttonStyle('bordered')]} onPress={() => setStarted(true)} />
                  </HStack>
                ) : null}
                {children}
              </VStack>
            )}
          </Host>
        </View>
      ) : null}
      {!panel ? toolSheet : null}
    </>
  )
}
const styles = StyleSheet.create({
  stopTarget: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stop: {
    width: 34,
    height: 34,
    borderWidth: 1,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.18,
  },
  panel: { position: 'absolute' },
  header: { overflow: 'hidden', position: 'absolute', left: 0, right: 0, top: 0 },
  article: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
})
