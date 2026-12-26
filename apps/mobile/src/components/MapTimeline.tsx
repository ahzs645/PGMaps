/**
 * The timeline above the tab bar: the days on the map, a scrubber, play, and the window choice. One panel
 * for every map in `mapTimelines.ts`, drawn from what `useMapWorkspace` gives it.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Host, RNHostView } from '@expo/ui'
import { SymbolView, type SymbolViewProps } from 'expo-symbols'
import { formatTimelineWindow, timelineWindow } from '@pgmaps/geo-toolkit/calculations/timeline'
import { calculatePercentageChange, formatPercentChange } from '@pgmaps/geo-toolkit/calculations/timelineChange'
import { dayOf, encodeTimelineDate, mapTimeline, TIMELINE_ANCHOR, TO_DATE } from '@/lib/mapApps/mapTimelines'
import { timelineStyles as styleNames, type TimelineStyle } from '@/lib/mapApps/controls'
import { offeredWindows, timelineStyle, timelineStyles } from '../maps/timelineLayout'
import type { Workspace } from '../maps/useMapWorkspace'
import { Glass } from './Glass'
import { haptic } from './haptics'
import { MapEntry } from './native/MapEntry'
import type { MapEntryProps } from './native/MapEntry.types'
import { useMapTheme } from './theme'
import { BarScrubber, DialScrubber, YearScrubber } from './TimelineScrubbers'
import { useReduceMotion } from './useMapMotion'

const SYMBOLS = {
  back: { ios: 'chevron.left', android: 'chevron_left' },
  forward: { ios: 'chevron.right', android: 'chevron_right' },
  play: { ios: 'play.fill', android: 'play_arrow' },
  pause: { ios: 'pause.fill', android: 'pause' },
  options: { ios: 'ellipsis', android: 'more_horiz' },
  close: { ios: 'xmark', android: 'close' },
} satisfies Record<string, SymbolViewProps['name']>
const RATES = [0.5, 1, 2, 4]
/** A map redraws for each date, so a drag tells it where it is at this pace, and at once when it ends. */
const DRAG_MS = 120
const SCRUBBERS = { bars: BarScrubber, dial: DialScrubber, years: YearScrubber }

function IconButton(p: {
  name: keyof typeof SYMBOLS
  label: string
  onPress(): void
  disabled?: boolean
  narrow?: boolean
  testID?: string
}) {
  const theme = useMapTheme()
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.label}
      accessibilityState={{ disabled: !!p.disabled }}
      disabled={p.disabled}
      onPress={p.onPress}
      hitSlop={4}
      style={({ pressed }) => [p.narrow ? styles.step : styles.icon, { opacity: p.disabled ? 0.3 : pressed ? 0.5 : 1 }]}
    >
      <SymbolView name={SYMBOLS[p.name]} size={18} tintColor={theme.label} weight="medium" />
    </Pressable>
  )
}
function PanelMenu({ children, ...entry }: Omit<MapEntryProps, 'children'> & { children: ReactNode }) {
  return (
    <Host matchContents>
      <MapEntry {...entry}>
        <RNHostView matchContents>
          <View pointerEvents="none">{children}</View>
        </RNHostView>
      </MapEntry>
    </Host>
  )
}

export function MapTimeline({ w, active, short }: { w: Workspace; active: boolean; short: boolean }) {
  const { timeline } = w
  if (!timeline?.open) return null
  // A map's own panel: nothing of one map's playback reaches the next.
  return <Panel key={timeline.id} w={w} timeline={timeline} active={active} short={short} />
}

function Panel({
  w,
  timeline,
  active,
  short,
}: {
  w: Workspace
  timeline: NonNullable<Workspace['timeline']>
  active: boolean
  short: boolean
}) {
  const theme = useMapTheme()
  const reduced = useReduceMotion()
  const [width, measure] = useState(0)
  const [rate, setRate] = useState(1)
  const [playing, play] = useState(false)
  const { id, view, counts, parts, window: size, setDate, setWindow } = timeline
  const { windows, change } = mapTimeline(id)
  const buckets = view?.buckets
  const last = (buckets?.length ?? 1) - 1

  // Where the finger is, ahead of the map while it redraws.
  const [draft, setDraft] = useState<number>()
  const waiting = useRef<{ timer?: ReturnType<typeof setTimeout>; index?: number }>({})
  const index = draft ?? view?.index ?? 0
  const range = useMemo(
    () =>
      timelineWindow(last + 1, index, timeline.single ? 1 : size === TO_DATE ? 'cumulative' : size, TIMELINE_ANCHOR),
    [last, index, size, timeline.single],
  )
  const seek = (i: number) => {
    const bucket = buckets?.[i]
    if (view && bucket) setDate(encodeTimelineDate(view.step, dayOf(bucket.start)))
  }
  const live = useRef(seek)
  useEffect(() => {
    live.current = seek
  })
  useEffect(() => {
    const { current } = waiting
    return () => clearTimeout(current.timer)
  }, [])
  function scrub(i: number, done: boolean) {
    play(false)
    if (i !== index) haptic.select()
    const state = waiting.current
    state.index = i
    if (done) {
      clearTimeout(state.timer)
      state.timer = undefined
      setDraft(undefined)
      seek(i)
      return
    }
    setDraft(i)
    state.timer ??= setTimeout(() => {
      state.timer = undefined
      if (state.index !== undefined) live.current(state.index)
    }, DRAG_MS)
  }
  function step(by: number) {
    play(false)
    haptic.select()
    setDraft(undefined)
    seek(index + by)
  }

  // Under a sheet or a page the panel is out of sight, and playing on would move a map no one can see.
  if (playing && !active) play(false)
  const at = view?.index ?? 0
  // The next date follows the last one's redraw, so a slow map never falls behind.
  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => {
      if (at < last) live.current(at + 1)
      else play(false)
    }, 1000 / rate)
    return () => clearTimeout(timer)
  }, [playing, at, last, rate])

  const style = view && timelineStyle(w.timelineStyle, view.step, last + 1, width || 320)
  const Scrubber = style && SCRUBBERS[style]
  const choices = timeline.single ? [] : offeredWindows(windows, last + 1, size)
  const title =
    buckets && view
      ? formatTimelineWindow(buckets, range, {
          cumulative: !timeline.single && size === TO_DATE,
          compact: true,
          granularity: view.step,
        })
      : 'Timeline'
  const value = buckets ? counts?.get(buckets[index]?.key ?? '') : undefined
  const before = buckets ? counts?.get(buckets[index - 1]?.key ?? '') : undefined
  const moved =
    change && !timeline.single && range.start === range.end && value !== undefined && before
      ? calculatePercentageChange(before, value).percentChange
      : null
  const others = view ? timelineStyles(view.step, last + 1) : []
  const note = timeline.failed ? 'The dated records could not be read.' : view ? timeline.summary : timeline.loading
  const spoken = [title, note].filter(Boolean).join(', ')

  const transport = view ? (
    <View style={styles.row}>
      <IconButton
        narrow
        name="back"
        label="Previous date"
        disabled={index <= 0}
        onPress={() => step(-1)}
        testID="timeline-back"
      />
      <IconButton
        name={playing ? 'pause' : 'play'}
        label={playing ? 'Pause' : 'Play timeline'}
        testID="timeline-play"
        onPress={() => {
          haptic.press()
          if (!playing && at >= last) seek(0)
          play(!playing)
        }}
      />
      <IconButton
        narrow
        name="forward"
        label="Next date"
        disabled={index >= last}
        onPress={() => step(1)}
        testID="timeline-forward"
      />
      {choices.length > 1 ? (
        <ScrollView
          // On a narrow phone the last choice is past the edge, so show it when it is the one chosen.
          ref={(row) => {
            if (row && size === choices[choices.length - 1].value) row.scrollToEnd({ animated: false })
          }}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexShrink: 1 }}
          contentContainerStyle={styles.choices}
        >
          {choices.map((choice) => {
            const on = choice.value === size
            return (
              <Pressable
                key={choice.value}
                testID={'timeline-window-' + choice.value}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={choice.value === TO_DATE ? 'Everything to date' : 'Window, ' + choice.label}
                hitSlop={{ top: 5, bottom: 5 }}
                onPress={() => {
                  haptic.select()
                  setWindow(choice.value)
                }}
                style={[styles.choice, on && { backgroundColor: theme.tint }]}
              >
                <Text
                  maxFontSizeMultiplier={1.3}
                  style={{ fontSize: 13, fontWeight: on ? '600' : '500', color: on ? theme.onTint : theme.label }}
                >
                  {choice.label}
                </Text>
              </Pressable>
            )
          })}
        </ScrollView>
      ) : null}
    </View>
  ) : null

  return (
    <Glass style={styles.panel}>
      <View testID="map-timeline-panel" style={{ gap: 2 }}>
        <View style={styles.row}>
          <View style={styles.heading} accessibilityLiveRegion={playing ? 'none' : 'polite'}>
            <Text testID="timeline-title" numberOfLines={1} style={[styles.title, { color: theme.label }]}>
              {title}
              {moved === null ? null : (
                <Text style={[styles.note, { fontWeight: '400', color: theme.secondaryLabel }]}>
                  {'  ' + formatPercentChange(moved) + ' ' + change}
                </Text>
              )}
            </Text>
            {note ? (
              <Text testID="timeline-summary" numberOfLines={1} style={[styles.note, { color: theme.secondaryLabel }]}>
                {note}
              </Text>
            ) : null}
          </View>
          {!view && !timeline.failed ? <ActivityIndicator color={theme.tint} /> : null}
          {timeline.failed && timeline.retry ? (
            <Pressable accessibilityRole="button" onPress={timeline.retry} style={styles.choice}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: theme.tint }}>Retry</Text>
            </Pressable>
          ) : null}
          {parts ? (
            <PanelMenu
              id="timeline-part"
              title={'Year ' + parts.value}
              actions={parts.options.map((option) => ({
                id: 'timeline-part-' + option,
                label: option,
                selected: option === parts.value,
                onPress: () => {
                  play(false)
                  setDate(option)
                },
              }))}
            >
              <View style={styles.part}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: theme.label }}>{parts.value}</Text>
              </View>
            </PanelMenu>
          ) : null}
          {view ? (
            <PanelMenu
              id="timeline-options"
              title="Timeline options"
              actions={[
                ...(others.length > 1 ? others : []).map((value: TimelineStyle) => ({
                  id: 'timeline-style-' + value,
                  label: styleNames.find((item) => item.value === value)?.label ?? value,
                  selected: value === style,
                  onPress: () => w.setTimelineStyle(value),
                })),
                ...RATES.map((value) => ({
                  id: 'timeline-rate-' + value,
                  label: 'Play at ' + value + '×',
                  selected: value === rate,
                  onPress: () => setRate(value),
                })),
              ]}
            >
              <View style={styles.icon}>
                <SymbolView name={SYMBOLS.options} size={18} tintColor={theme.label} weight="medium" />
              </View>
            </PanelMenu>
          ) : null}
          <IconButton name="close" label="Close timeline" onPress={timeline.close} testID="timeline-close" />
        </View>
        {view && Scrubber && buckets ? (
          <View
            onLayout={({ nativeEvent }) => measure(Math.floor(nativeEvent.layout.width))}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel="Timeline date"
            accessibilityValue={{ text: spoken }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={({ nativeEvent }) => {
              const next = index + (nativeEvent.actionName === 'increment' ? 1 : -1)
              if (next >= 0 && next <= last) step(next - index)
            }}
            style={{ minHeight: short ? 60 : 74 }}
          >
            {width ? (
              <Scrubber
                buckets={buckets}
                counts={counts}
                range={range}
                index={index}
                size={size}
                windows={choices}
                width={width}
                reduced={reduced}
                short={short}
                onIndex={scrub}
                onWindow={(next) => {
                  if (next === size) return
                  haptic.select()
                  setWindow(next)
                }}
              />
            ) : null}
          </View>
        ) : null}
        {transport}
      </View>
    </Glass>
  )
}

const styles = StyleSheet.create({
  panel: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    borderRadius: 24,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  row: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
  heading: { flex: 1, minHeight: 44, justifyContent: 'center', paddingLeft: 4 },
  title: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  note: { fontSize: 13, fontVariant: ['tabular-nums'] },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  step: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  part: { height: 44, paddingHorizontal: 8, justifyContent: 'center' },
  choices: { alignItems: 'center', gap: 1, paddingLeft: 4 },
  choice: {
    height: 34,
    minWidth: 34,
    paddingHorizontal: 6,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
