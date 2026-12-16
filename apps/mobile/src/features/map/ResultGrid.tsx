import { RNHostView } from '@expo/ui'
import { SymbolView } from 'expo-symbols'
import { type Ref, useImperativeHandle, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  FlatList,
  Pressable,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { nextSortDirection } from '@/lib/mapApps/table'
import type { DisplayedColumns, ResultRow, ResultSort } from '@/lib/mapApps/resultTable'
import { useTheme } from '../../components/theme'
import { useReduceMotion } from '../../components/useMapMotion'
import { resultGridLayout, rowFields } from './resultGridLayout'

type GridProps = {
  anchor: { current: { row: number; field: number } }
  formatValue?(id: string, value: number): string | number
  jumpToField?: Ref<(index: number) => void>
  emptyMessage: string
  columns: DisplayedColumns
  rows: ResultRow[]
  sort?: ResultSort
  onSort(sort?: ResultSort): void
  onSelect(row: ResultRow): void
}

/** One horizontal surface for the header and the list. The native scroll offset
 * holds Name in place without synchronizing JS scroll handlers across rows. */
export function ResultGrid({
  anchor,
  columns,
  rows,
  sort,
  onSort,
  onSelect,
  emptyMessage,
  jumpToField,
  formatValue,
}: GridProps) {
  const theme = useTheme()
  // The native sheet offers the remaining space below search and the tabs.
  // A flex-only child here takes the intrinsic height of the entire inventory.
  const [viewport, resize] = useState(0)
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  function measure(width: number, height: number) {
    // During presentation SwiftUI proposes intermediate sizes (including
    // zero height). Mounting paragraphs then can deadlock Fabric's text
    // measurement on the main and JS threads. Wait only for the first stable
    // width. Native layout tracks height throughout the sheet animation.
    cancelAnimationFrame(frame.current)
    if (viewport === width) return
    if (!(Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0)) return
    frame.current = requestAnimationFrame(() => {
      frame.current = requestAnimationFrame(() => {
        resize(width)
      })
    })
  }
  const list = useRef<FlatList<ResultRow>>(null)
  const horizontal = useRef<ScrollViewInstance>(null)
  const reduced = useReduceMotion()
  const [x] = useState(() => new Animated.Value(0))
  const [group, setGroup] = useState(0)
  const { fontScale, height } = useWindowDimensions()
  const compact = viewport >= 560 && height < 450
  const rowHeight = Math.ceil(40 * Math.max(1, fontScale) + (compact ? 6 : 12))
  const firstRow = useRef(anchor.current.row)
  const previousRows = useRef(rows)
  const layout = useMemo(() => resultGridLayout(columns, viewport, fontScale), [columns, viewport, fontScale])
  const { width, step, ranges } = layout
  const range = ranges[group]
  const scrollable = ranges.length > 1
  function jump(next: number) {
    anchor.current.field = ranges[next]?.start ?? 1
    setGroup(next)
    horizontal.current?.scrollTo({ x: step * next, animated: !reduced })
  }
  useImperativeHandle(jumpToField, () => (index) => {
    const field = columns.findIndex((column) => column.index === index)
    const group = ranges.findIndex(({ start, end }) => field >= start && field <= end)
    if (group >= 0) jump(group)
  })
  useEffect(() => {
    if (previousRows.current === rows) return
    previousRows.current = rows
    anchor.current.row = 0
    if (!rows.length) {
      x.setValue(0)
      setGroup(0)
    }
    firstRow.current = 0
    list.current?.scrollToOffset({ offset: 0, animated: false })
  }, [rows, x, anchor])
  // Keep the same record and field on screen when the phone rotates.
  useLayoutEffect(() => {
    list.current?.scrollToOffset({ offset: firstRow.current * rowHeight, animated: false })
  }, [rowHeight, viewport])
  const previousRanges = useRef<typeof ranges>([])
  useLayoutEffect(() => {
    if (!viewport) return
    const first = previousRanges.current[group]?.start ?? anchor.current.field
    previousRanges.current = ranges
    const next = Math.max(
      0,
      ranges.findIndex((r) => first >= r.start && first <= r.end),
    )
    anchor.current.field = ranges[next]?.start ?? 1
    if (next !== group) setGroup(next)
    // A new native view can restore the scroll position before its animation
    // listener attaches. Seed the frozen column with the same offset.
    const offset = step * next
    x.setValue(offset)
    horizontal.current?.scrollTo({ x: offset, animated: false })
  }, [layout, x])
  const pin = {
    flexDirection: 'row' as const,
    zIndex: 1,
    borderColor: theme.outline,
    borderRightWidth: StyleSheet.hairlineWidth,
    transform: [{ translateX: x }],
  }
  const arrows =
    !jumpToField && scrollable && range ? (
      <View
        style={[
          compact ? styles.inline : styles.footer,
          { backgroundColor: theme.tableHeader, borderColor: theme.outline },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous columns"
          disabled={group === 0}
          onPress={() => jump(group - 1)}
          style={compact ? styles.compactArrow : styles.arrow}
        >
          <SymbolView
            name={{ ios: 'chevron.left', android: 'chevron_left' }}
            size={18}
            tintColor={group === 0 ? theme.outline : theme.tint}
          />
        </Pressable>
        {!compact ? (
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.range, { color: theme.secondaryLabel }]}>
            {range.start === range.end ? 'Field ' + range.start : 'Fields ' + range.start + '–' + range.end} of{' '}
            {columns.length - 1}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next columns"
          disabled={group === ranges.length - 1}
          onPress={() => jump(group + 1)}
          style={compact ? styles.compactArrow : styles.arrow}
        >
          <SymbolView
            name={{ ios: 'chevron.right', android: 'chevron_right' }}
            size={18}
            tintColor={group === ranges.length - 1 ? theme.outline : theme.tint}
          />
        </Pressable>
      </View>
    ) : null
  function line(row?: ResultRow, position?: number) {
    const cells = row?.cells
    const backgroundColor = row ? theme.tableSurface : theme.tableHeader
    return (
      <View
        style={[
          styles.row,
          { backgroundColor, height: row ? rowHeight : Math.max(44, rowHeight - 10), borderColor: theme.outline },
        ]}
      >
        {rowFields(layout, row?.missing).map(({ label, id, index, numeric, width }) => {
          const name = index === 0
          const active = sort?.index === index ? sort.direction : null
          const value = cells?.[index]
          const reason = row?.missing?.[id]
          const cell = row ? (
            <Pressable
              testID={name ? 'table-row-' + position : undefined}
              accessibilityRole="button"
              accessibilityLabel={
                name ? row.place.title : row.place.title + ', ' + label + ', ' + (value ?? reason ?? 'No data')
              }
              onPress={() => onSelect(row)}
              style={({ pressed }) => [styles.cell, name && styles.name, pressed && { backgroundColor: theme.outline }]}
            >
              {name && row.color ? <View style={[styles.dot, { backgroundColor: row.color }]} /> : null}
              <Text
                numberOfLines={numeric && !reason ? 1 : 2}
                adjustsFontSizeToFit={numeric}
                minimumFontScale={0.86}
                style={[
                  styles.value,
                  {
                    color: value == null ? theme.secondaryLabel : theme.label,
                    fontWeight: active && value != null ? '600' : name ? '500' : '400',
                    textAlign: reason ? 'center' : numeric ? 'right' : 'left',
                  },
                ]}
              >
                {typeof value === 'number'
                  ? (formatValue?.(id, value) ?? Number(value.toFixed(5)))
                  : (value ?? reason ?? '—')}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={'Sort by ' + label}
              accessibilityValue={{
                text: active === 'asc' ? 'Ascending' : active === 'desc' ? 'Descending' : 'Unsorted',
              }}
              onPress={() => {
                const direction = nextSortDirection(active)
                onSort(direction ? { index, direction } : undefined)
              }}
              style={[styles.cell, name && styles.name]}
            >
              <Text
                numberOfLines={label.includes(' ') ? 2 : 1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={[
                  styles.heading,
                  { color: active ? theme.tint : theme.label, textAlign: numeric ? 'right' : 'left' },
                ]}
              >
                {label}
                {active === 'asc' ? ' ↑' : active === 'desc' ? ' ↓' : ''}
              </Text>
            </Pressable>
          )
          return name ? (
            <Animated.View key={id} style={[{ width, backgroundColor }, pin]}>
              {cell}
              {!row && compact ? arrows : null}
            </Animated.View>
          ) : (
            <View key={id} style={{ width }}>
              {cell}
            </View>
          )
        })}
      </View>
    )
  }
  // Keep the native host alive through rotation. Expo attaches touches to
  // its first native child. Renew that child once the sheet has a real width
  // so the new grid handles taps as well as native scroll gestures.
  return (
    <RNHostView
      onLayout={({ nativeEvent: { layout } }) => measure(Math.floor(layout.width), Math.floor(layout.height))}
    >
      <View
        key={compact ? 'wide' : 'tall'}
        collapsable={false}
        style={{ width: viewport, height: '100%', overflow: 'hidden', backgroundColor: theme.tableSurface }}
      >
        {!viewport ? null : rows.length ? (
          <>
            <Animated.ScrollView
              ref={horizontal}
              style={styles.grid}
              horizontal
              scrollEnabled={scrollable}
              bounces={false}
              alwaysBounceHorizontal={false}
              overScrollMode="never"
              contentInsetAdjustmentBehavior="never"
              showsHorizontalScrollIndicator={false}
              snapToInterval={scrollable ? step : undefined}
              disableIntervalMomentum
              decelerationRate="fast"
              onMomentumScrollEnd={({ nativeEvent }) => {
                if (!scrollable || !step) return
                const index = Math.max(0, Math.min(ranges.length - 1, Math.round(nativeEvent.contentOffset.x / step)))
                anchor.current.field = ranges[index].start
                setGroup(index)
              }}
              directionalLockEnabled
              nestedScrollEnabled
              testID="table-columns"
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.stretch}
              scrollEventThrottle={16}
              onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], { useNativeDriver: true })}
            >
              <View style={{ width, flexGrow: 1 }}>
                {line()}
                <FlatList
                  ref={list}
                  style={{ flex: 1 }}
                  data={rows}
                  testID="table-rows"
                  scrollEventThrottle={32}
                  onScroll={({ nativeEvent }) => {
                    anchor.current.row = firstRow.current = Math.max(0, nativeEvent.contentOffset.y / rowHeight)
                  }}
                  alwaysBounceHorizontal={false}
                  nestedScrollEnabled
                  directionalLockEnabled
                  keyboardDismissMode="on-drag"
                  keyboardShouldPersistTaps="handled"
                  initialScrollIndex={
                    firstRow.current >= 1 ? Math.min(rows.length - 1, Math.floor(firstRow.current)) : undefined
                  }
                  initialNumToRender={10}
                  maxToRenderPerBatch={8}
                  windowSize={5}
                  getItemLayout={(_, index) => ({ index, length: rowHeight, offset: rowHeight * index })}
                  renderItem={({ item, index }) => line(item, index)}
                />
              </View>
            </Animated.ScrollView>
            {compact ? null : arrows}
          </>
        ) : (
          <Text style={[styles.empty, { color: theme.secondaryLabel }]}>{emptyMessage}</Text>
        )}
      </View>
    </RNHostView>
  )
}

const styles = StyleSheet.create({
  grid: { flex: 1 },
  stretch: { flexGrow: 1, height: '100%' },
  row: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  cell: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 8 },
  name: { paddingLeft: 16 },
  value: { flex: 1, fontSize: 15, fontVariant: ['tabular-nums'] },
  heading: { flex: 1, fontWeight: '600', fontSize: 14 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  empty: { textAlign: 'center', margin: 30, fontSize: 16 },
  inline: { flexDirection: 'row' },
  compactArrow: { width: 44, alignItems: 'center', justifyContent: 'center' },
  footer: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  arrow: { height: 44, width: 56, alignItems: 'center', justifyContent: 'center' },
  range: {
    height: 44,
    lineHeight: 44,
    minWidth: 126,
    textAlign: 'center',
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
})
