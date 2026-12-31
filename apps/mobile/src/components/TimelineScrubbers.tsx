/**
 * What moves a map's timeline: bars to drag across, a dial that turns under a fixed mark, or a grid of
 * years and months. Each reports the bucket under the finger as it moves; the panel tells the map.
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { PanResponder, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native'
import { Path, Rect, Svg } from 'react-native-svg'
import {
  TIMELINE_MONTH_LABELS,
  type TimelineBucket,
  type TimelineWindowRange,
} from '@pgmaps/geo-toolkit/calculations/timeline'
import type { TimelineChoice } from '@/lib/mapApps/mapTimelines'
import {
  axisTicks,
  bucketAt,
  DIAL_PITCH,
  dialIndex,
  gridIndex,
  gridPlace,
  gripAt,
  holdsGrip,
  tickLabel,
  windowFrom,
} from '../maps/timelineLayout'
import { useMapTheme, type Theme } from './theme'

export type ScrubberProps = {
  buckets: readonly TimelineBucket[]
  counts?: ReadonlyMap<string, number>
  range: TimelineWindowRange
  index: number
  size: number
  windows: readonly TimelineChoice[]
  width: number
  reduced: boolean
  /** `done` when the finger lifts. */
  onIndex(index: number, done: boolean): void
  onWindow(size: number): void
  /** Nested in a landscape panel, where height is short. */
  short: boolean
}

const AXIS = 16
const BAR_ALPHA = 0.3

/** One path for many bars: a food record has 200 months. */
function bars(heights: readonly number[], from: number, to: number, pitch: number, tall: number) {
  const gap = pitch > 20 ? 4 : pitch > 6 ? 1.5 : pitch > 3 ? 0.6 : 0
  let path = ''
  for (let i = from; i <= to; i++) {
    const h = heights[i] * tall
    path += `M${i * pitch + gap / 2} ${tall}V${tall - h}h${pitch - gap}V${tall}Z`
  }
  return path
}
function useHeights({ buckets, counts }: Pick<ScrubberProps, 'buckets' | 'counts'>) {
  return useMemo(() => {
    const values = buckets.map(({ key }) => counts?.get(key) ?? 0)
    const most = Math.max(...values, 1)
    return values.map((value) => (value > 0 ? Math.max(0.08, value / most) : 0.02))
  }, [buckets, counts])
}

function Axis({ buckets, pitch, theme }: { buckets: readonly TimelineBucket[]; pitch: number; theme: Theme }) {
  const ticks = useMemo(() => axisTicks(buckets, pitch), [buckets, pitch])
  const width = pitch * buckets.length
  return (
    <View style={{ height: AXIS }}>
      {ticks.map((i) => {
        const x = (i + 0.5) * pitch
        if (x < 14 || x > width - 14) return null
        return (
          <Text
            key={buckets[i].key}
            style={[styles.tick, { left: x - 30, color: theme.secondaryLabel }]}
            maxFontSizeMultiplier={1.2}
            numberOfLines={1}
          >
            {tickLabel(buckets, i)}
          </Text>
        )
      })}
    </View>
  )
}

export function BarScrubber(props: ScrubberProps) {
  const { buckets, range, index, size, windows, width, short } = props
  const theme = useMapTheme()
  const heights = useHeights(props)
  const tall = short ? 34 : 48
  const pitch = width / buckets.length
  const grip = windows.length > 1 ? gripAt(range, size, width, buckets.length) : undefined
  // The responder outlives a render, so it reads the latest props.
  const live = useRef({ ...props, grip })
  useEffect(() => {
    live.current = { ...props, grip }
  })
  const [pan] = useState(() => {
    let start = 0
    let resizing = false
    const move = (x: number, done: boolean) => {
      const { buckets, width, range, windows, onIndex, onWindow } = live.current
      const at = bucketAt(x, width, buckets.length)
      if (resizing) onWindow(windowFrom(at, range.end, windows))
      else onIndex(at, done)
    }
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: ({ nativeEvent }) => {
        start = nativeEvent.locationX
        resizing = holdsGrip(start, live.current.grip)
        if (!resizing) move(start, false)
      },
      onPanResponderMove: (_, { dx }) => move(start + dx, false),
      onPanResponderRelease: (_, { dx }) => move(start + dx, true),
      onPanResponderTerminate: (_, { dx }) => move(start + dx, true),
    })
  })
  const all = useMemo(() => bars(heights, 0, heights.length - 1, pitch, tall), [heights, pitch, tall])
  const lit = useMemo(() => bars(heights, range.start, range.end, pitch, tall), [heights, range, pitch, tall])
  const left = range.start * pitch
  const right = (range.end + 1) * pitch
  return (
    <View {...pan.panHandlers} style={{ paddingTop: 4 }} testID="timeline-bars">
      <View pointerEvents="none">
        <Svg width={width} height={tall}>
          <Rect x={left} y={0} width={right - left} height={tall} rx={4} fill={theme.tint} opacity={0.14} />
          <Path d={all} fill={theme.label} opacity={BAR_ALPHA} />
          <Path d={lit} fill={theme.tint} />
          {pitch < 20 ? <Rect x={(index + 0.5) * pitch - 1} y={0} width={2} height={tall} fill={theme.label} /> : null}
        </Svg>
        <View style={[styles.thumb, { left: (index + 0.5) * pitch - 7, top: tall - 5, backgroundColor: theme.tint }]} />
        {grip === undefined ? null : (
          <View style={[styles.grip, { left: grip - 3, height: tall, backgroundColor: theme.tint }]}>
            <View style={{ width: 1.5, height: 14, borderRadius: 1, backgroundColor: theme.onTint }} />
          </View>
        )}
        <View style={{ height: 5 }} />
        <Axis buckets={buckets} pitch={pitch} theme={theme} />
      </View>
    </View>
  )
}

const CHUNK = 24
/** A stretch of the dial. A long record is wider than one drawing surface may be. */
const DialChunk = memo(function DialChunk(p: {
  buckets: readonly TimelineBucket[]
  heights: readonly number[]
  from: number
  litFrom: number
  litTo: number
  tall: number
  tint: string
  label: Theme['label']
  secondary: Theme['label']
}) {
  const count = Math.min(CHUNK, p.buckets.length - p.from)
  const own = p.heights.slice(p.from, p.from + count)
  return (
    <View style={{ width: count * DIAL_PITCH }}>
      <Svg width={count * DIAL_PITCH} height={p.tall}>
        <Path d={bars(own, 0, count - 1, DIAL_PITCH, p.tall)} fill={p.label} opacity={BAR_ALPHA} />
        {p.litTo >= p.litFrom ? <Path d={bars(own, p.litFrom, p.litTo, DIAL_PITCH, p.tall)} fill={p.tint} /> : null}
      </Svg>
      <View style={{ height: AXIS + 5 }}>
        {p.buckets.slice(p.from, p.from + count).map((bucket, i) => {
          const starts = bucket.periodStart || !p.buckets.some((b) => b.periodStart)
          if (!starts || (DIAL_PITCH < 30 && !bucket.periodStart && (p.from + i) % 4)) return null
          return (
            <Text
              key={bucket.key}
              style={[styles.tick, { left: (i + 0.5) * DIAL_PITCH - 30, top: 4, color: p.secondary }]}
              maxFontSizeMultiplier={1.2}
              numberOfLines={1}
            >
              {tickLabel(p.buckets, p.from + i)}
            </Text>
          )
        })}
      </View>
    </View>
  )
})

/** The dates turn under a mark that stays put, so one month is as easy to land on in 200 as in 20. */
export function DialScrubber(props: ScrubberProps) {
  const { buckets, range, index, width, short, reduced, onIndex } = props
  const theme = useMapTheme()
  const heights = useHeights(props)
  const tall = short ? 34 : 48
  const scroll = useRef<ScrollViewInstance>(null)
  const held = useRef(false)
  const shown = useRef(-1)
  useEffect(() => {
    if (held.current || shown.current === index) return
    const first = shown.current < 0
    shown.current = index
    scroll.current?.scrollTo({ x: index * DIAL_PITCH, animated: !first && !reduced })
  }, [index, reduced])
  function turn(x: number, done: boolean) {
    const at = dialIndex(x, buckets.length)
    shown.current = at
    onIndex(at, done)
  }
  const chunks = Array.from({ length: Math.ceil(buckets.length / CHUNK) }, (_, i) => i * CHUNK)
  const side = width / 2 - DIAL_PITCH / 2
  return (
    <View style={{ paddingTop: 4 }} testID="timeline-dial">
      <ScrollView
        ref={scroll}
        horizontal
        contentOffset={{ x: index * DIAL_PITCH, y: 0 }}
        showsHorizontalScrollIndicator={false}
        snapToInterval={DIAL_PITCH}
        decelerationRate="fast"
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: side }}
        onScrollBeginDrag={() => {
          held.current = true
        }}
        onScroll={({ nativeEvent }) => {
          if (held.current) turn(nativeEvent.contentOffset.x, false)
        }}
        onScrollEndDrag={({ nativeEvent }) => {
          // Without a throw no momentum follows, and nothing else says the turn is over.
          if (Math.abs(nativeEvent.velocity?.x ?? 0) < 0.05) {
            turn(nativeEvent.contentOffset.x, true)
            held.current = false
          }
        }}
        onMomentumScrollEnd={({ nativeEvent }) => {
          if (held.current) turn(nativeEvent.contentOffset.x, true)
          held.current = false
        }}
      >
        {chunks.map((from) => (
          <DialChunk
            key={from}
            buckets={buckets}
            heights={heights}
            from={from}
            litFrom={Math.max(0, range.start - from)}
            litTo={Math.min(CHUNK - 1, buckets.length - 1 - from, range.end - from)}
            tall={tall}
            tint={theme.tint}
            label={theme.label}
            secondary={theme.secondaryLabel}
          />
        ))}
      </ScrollView>
      <View
        pointerEvents="none"
        style={[styles.mark, { left: width / 2 - 1, height: tall + 4, backgroundColor: theme.label }]}
      />
    </View>
  )
}

const YEAR_LABEL = 44
/** Years down, months across: the same month of every year stands in one column. */
export function YearScrubber(props: ScrubberProps) {
  const { buckets, counts, range, index, width, short, onIndex } = props
  const theme = useMapTheme()
  const row = 24
  const cell = (width - YEAR_LABEL) / 12
  const rows = gridPlace(buckets, buckets.length - 1).row + 1
  const at = gridPlace(buckets, index)
  const visible = short ? 2 : 4.5
  const scroll = useRef<ScrollViewInstance>(null)
  const first = useRef(true)
  useEffect(() => {
    scroll.current?.scrollTo({ y: (at.row - (visible - 1) / 2) * row, animated: !first.current })
    first.current = false
  }, [at.row, visible])
  const cells = useMemo(() => {
    const most = Math.max(...buckets.map(({ key }) => counts?.get(key) ?? 0), 1)
    return buckets.map((bucket, i) => ({
      ...gridPlace(buckets, i),
      key: bucket.key,
      depth: 0.07 + 0.63 * Math.sqrt((counts?.get(bucket.key) ?? 0) / most),
    }))
  }, [buckets, counts])
  const year = buckets[0].start.getFullYear()
  return (
    <View testID="timeline-years">
      <View style={{ height: AXIS, flexDirection: 'row', paddingLeft: YEAR_LABEL }}>
        {TIMELINE_MONTH_LABELS.map((month, i) => (
          <Text
            key={month}
            maxFontSizeMultiplier={1.2}
            style={{
              width: cell,
              textAlign: 'center',
              fontSize: 11,
              fontWeight: i === at.column ? '700' : '400',
              color: i === at.column ? theme.label : theme.secondaryLabel,
            }}
          >
            {month[0]}
          </Text>
        ))}
      </View>
      <ScrollView
        ref={scroll}
        nestedScrollEnabled
        style={{ height: Math.min(rows, visible) * row }}
        contentOffset={{ x: 0, y: Math.max(0, (at.row - (visible - 1) / 2) * row) }}
      >
        <Pressable
          onPress={({ nativeEvent: { locationX, locationY } }) => {
            const found = gridIndex(buckets, Math.floor(locationY / row), Math.floor((locationX - YEAR_LABEL) / cell))
            if (locationX >= YEAR_LABEL && found !== undefined) onIndex(found, true)
          }}
        >
          <View pointerEvents="none" style={{ height: rows * row }}>
            <Svg width={width} height={rows * row}>
              {cells.map(({ key, column, row: line, depth }, i) => {
                const lit = i >= range.start && i <= range.end
                return (
                  <Rect
                    key={key}
                    x={YEAR_LABEL + column * cell + 1}
                    y={line * row + 1}
                    width={cell - 2}
                    height={row - 2}
                    rx={4}
                    fill={lit ? theme.tint : theme.label}
                    fillOpacity={lit ? Math.max(0.4, Math.min(1, depth + 0.3)) : depth}
                    stroke={i === index ? theme.label : undefined}
                    strokeWidth={i === index ? 2 : 0}
                  />
                )
              })}
            </Svg>
            {Array.from({ length: rows }, (_, i) => (
              <Text
                key={i}
                maxFontSizeMultiplier={1.2}
                style={[
                  styles.year,
                  {
                    top: i * row + 4,
                    fontWeight: i === at.row ? '700' : '400',
                    color: i === at.row ? theme.label : theme.secondaryLabel,
                  },
                ]}
              >
                {year + i}
              </Text>
            ))}
          </View>
        </Pressable>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  tick: { position: 'absolute', width: 60, textAlign: 'center', fontSize: 11, fontVariant: ['tabular-nums'] },
  thumb: { position: 'absolute', width: 14, height: 14, borderRadius: 7 },
  grip: {
    position: 'absolute',
    top: 0,
    width: 6,
    borderRadius: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mark: { position: 'absolute', top: 0, width: 2, borderRadius: 1 },
  year: { position: 'absolute', left: 0, width: YEAR_LABEL - 8, fontSize: 12, fontVariant: ['tabular-nums'] },
})
