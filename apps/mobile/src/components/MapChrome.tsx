/**
 * What floats over the map: the pack bar, a notice, the position line and the actions.
 *
 * Each piece is a `Glass` surface (Liquid Glass on iOS 26 and later, a Material surface on Android)
 * with the platform's own symbols (`expo-symbols`: SF Symbols on iOS, Material Symbols on Android).
 * The primary action carries the app's tint; the two camera controls are round buttons at the
 * right edge, where a thumb reaches them, as the platforms' own map apps place theirs.
 */
import { Host, RNHostView } from '@expo/ui'
import { MapEntry } from './native/MapEntry'
import type { MapEntryProps } from './native/MapEntry.types'
import { usePreview } from '../dev/usePreview'
import { ActivityIndicator } from 'react-native'
import { SymbolView, type SymbolViewProps } from 'expo-symbols'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Glass } from './Glass'
import { MapCredits } from './MapCredits'
import { haptic } from './haptics'
import { useMapTheme } from './theme'

type SymbolName = SymbolViewProps['name']

export const mapControlInset = 12
export const mapControlSize = 48
export const mapHeader = {
  top: 4,
  gap: 8,
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
} as const

const SYMBOLS = {
  burst: { ios: 'cloud.rain', android: 'cloud' },
  pour: { ios: 'drop', android: 'water_drop' },
  soak: { ios: 'cloud.heavyrain', android: 'waves' },
  options: { ios: 'ellipsis', android: 'more_horiz' },
  pause: { ios: 'pause.fill', android: 'pause' },
  play: { ios: 'play.fill', android: 'play_arrow' },
  ski: { ios: 'figure.skiing.downhill', android: 'downhill_skiing' },
  terrain: { ios: 'mountain.2', android: 'terrain' },
  search: { ios: 'magnifyingglass', android: 'search' },
  info: { ios: 'info.circle', android: 'info' },
  loop: { ios: 'point.topleft.down.to.point.bottomright.curvepath', android: 'route' },
  table: { ios: 'tablecells', android: 'table_chart' },
  timeline: { ios: 'calendar', android: 'calendar_month' },
  layers: { ios: 'square.3.layers.3d', android: 'layers' },
  retry: { ios: 'arrow.clockwise', android: 'refresh' },
  measure: { ios: 'ruler', android: 'straighten' },
  undo: { ios: 'arrow.uturn.backward', android: 'undo' },
  save: { ios: 'checkmark', android: 'check' },
  pack: { ios: 'map', android: 'map' },
  more: { ios: 'chevron.down', android: 'expand_more' },
  record: { ios: 'plus', android: 'add' },
  place: { ios: 'mappin.and.ellipse', android: 'pin_drop' },
  cancel: { ios: 'xmark', android: 'close' },
  list: { ios: 'list.bullet', android: 'format_list_bulleted' },
  examples: { ios: 'books.vertical', android: 'menu_book' },
  dining: { ios: 'fork.knife', android: 'restaurant' },
  expand: { ios: 'arrow.up.left.and.arrow.down.right', android: 'fullscreen' },
  area: { ios: 'viewfinder', android: 'center_focus_strong' },
  centre: { ios: 'location.fill', android: 'my_location' },
  heading: { ios: 'location.north.line.fill', android: 'navigation' },
  fit: { ios: 'point.topleft.down.to.point.bottomright.curvepath', android: 'route' },
} satisfies Record<string, SymbolName>

function Symbol(props: { name: SymbolName; size?: number; color: SymbolViewProps['tintColor'] }) {
  return <SymbolView name={props.name} size={props.size ?? 20} tintColor={props.color} weight="medium" />
}

/** Explorer and imported maps share the same glass, text and disclosure alignment. */
export function MapBar({
  title,
  subtitle,
  preview,
  disclosure,
  testID,
}: {
  title: string
  subtitle?: string
  preview?: boolean
  disclosure: boolean
  testID?: string
}) {
  const theme = useMapTheme()
  return (
    <Glass style={styles.bar} interactive={disclosure}>
      {preview ? <ActivityIndicator color={theme.tint} /> : <Symbol name={SYMBOLS.pack} size={22} color={theme.tint} />}
      <View style={styles.barText}>
        <Text
          testID={testID}
          style={[styles.barTitle, { color: theme.label }]}
          numberOfLines={subtitle || preview ? 1 : 2}
        >
          {title}
        </Text>
        {subtitle || preview ? (
          <Text style={[styles.barSub, { color: theme.secondaryLabel }]} numberOfLines={1}>
            {preview ? 'Updating preview…' : subtitle}
          </Text>
        ) : null}
      </View>
      {disclosure ? <Symbol name={SYMBOLS.more} size={16} color={theme.secondaryLabel} /> : null}
    </Glass>
  )
}

/** The bar at the top: the selected pack, and the way to packs and basemaps. */
export function PackBar(props: { title: string; subtitle: string; onPress(): void }) {
  const preview = usePreview()
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityLabel={`${props.title}. ${props.subtitle}`}
    >
      <MapBar title={props.title} subtitle={props.subtitle} preview={preview} disclosure />
    </Pressable>
  )
}

/** A line the crew must read: what just happened, or what to do next. A press dismisses it. */
export function Notice(props: { text: string; onDismiss?: () => void }) {
  const theme = useMapTheme()
  const body = (
    <View style={[styles.notice, { backgroundColor: theme.notice }]}>
      <Text style={[styles.noticeText, { color: theme.onNotice }]}>{props.text}</Text>
      {props.onDismiss ? <Symbol name={SYMBOLS.cancel} size={14} color={theme.onNotice} /> : null}
    </View>
  )
  if (!props.onDismiss) return body
  return (
    <Pressable onPress={props.onDismiss} accessibilityRole="alert" accessibilityHint="Dismisses this notice">
      {body}
    </Pressable>
  )
}

/** The phone's position, or why there is none. */
export function PositionLine(props: { text: string; centered?: boolean }) {
  const theme = useMapTheme()
  return (
    <Glass style={[styles.position, props.centered && { alignSelf: 'center' }]}>
      <Text
        testID={props.centered ? 'field-position-status' : undefined}
        style={[styles.positionText, props.centered && { textAlign: 'center' }, { color: theme.label }]}
        numberOfLines={props.centered ? 3 : 2}
      >
        {props.text}
      </Text>
    </Glass>
  )
}

export function RoundMenu({
  symbol,
  title,
  id,
  actions,
}: Pick<MapEntryProps, 'title' | 'id' | 'actions'> & { symbol: keyof typeof SYMBOLS }) {
  const theme = useMapTheme()
  return (
    <Host matchContents>
      <MapEntry title={title} id={id} actions={actions}>
        <RNHostView matchContents>
          <View pointerEvents="none">
            <Glass style={styles.round}>
              <Symbol name={SYMBOLS[symbol]} color={theme.label} />
            </Glass>
          </View>
        </RNHostView>
      </MapEntry>
    </Host>
  )
}

/** A round camera control at the map's right edge. `active` draws its symbol in the tint (a mode that is on). */
export function RoundButton(props: { symbol: keyof typeof SYMBOLS; label: string; onPress(): void; active?: boolean }) {
  const theme = useMapTheme()
  const info = props.symbol === 'info'
  const icon = <Symbol name={SYMBOLS[props.symbol]} color={props.active ? theme.tint : theme.label} />
  return (
    <Pressable
      onPress={() => {
        haptic.press()
        props.onPress()
      }}
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={props.active === undefined ? undefined : { selected: props.active }}
      hitSlop={6}
    >
      <Glass style={info ? styles.info : styles.round} interactive>
        {info && <MapCredits />}
        {info ? <View style={styles.round}>{icon}</View> : icon}
      </Glass>
    </Pressable>
  )
}

export function StoryModeButton({ expanded, toggle }: { expanded?: boolean; toggle(): void }) {
  return (
    <ActionButton
      symbol={expanded ? 'examples' : 'expand'}
      testID="story-mode"
      label={expanded ? 'Story' : 'Full map'}
      onPress={toggle}
    />
  )
}

/** A labelled action at the foot of the map. `primary` carries the app's tint. */
export function ActionButton(props: {
  symbol: keyof typeof SYMBOLS
  label: string
  onPress(): void
  primary?: boolean
  disabled?: boolean
  /** A count shown after the label, as the list's. */
  count?: number
  testID?: string
}) {
  const theme = useMapTheme()
  const colour = props.primary ? theme.onTint : theme.label
  return (
    <Pressable
      testID={props.testID}
      disabled={props.disabled}
      onPress={() => {
        haptic.press()
        props.onPress()
      }}
      accessibilityRole="button"
      accessibilityLabel={props.count === undefined ? props.label : `${props.label} (${props.count})`}
      accessibilityState={{ disabled: !!props.disabled }}
      style={[props.primary && styles.grow, props.disabled && styles.disabled]}
    >
      <Glass style={styles.action} interactive={!props.disabled} tint={props.primary ? theme.tint : undefined}>
        <Symbol name={SYMBOLS[props.symbol]} size={18} color={colour} />
        <Text style={[styles.actionText, { color: colour }]} numberOfLines={1}>
          {props.label}
        </Text>
        {props.count === undefined ? null : (
          <Text style={[styles.count, { color: theme.secondaryLabel }]} numberOfLines={1}>
            {props.count}
          </Text>
        )}
      </Glass>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: mapControlSize,
    paddingHorizontal: 16,
    paddingVertical: 3,
    borderRadius: mapControlSize / 2,
  },
  barText: { flex: 1 },
  barTitle: { fontSize: 16, fontWeight: '600' },
  barSub: { fontSize: 13, marginTop: 1 },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 18,
  },
  noticeText: { flex: 1, fontSize: 15, lineHeight: 20 },
  position: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, maxWidth: '100%' },
  positionText: { fontSize: 13, fontVariant: ['tabular-nums'] },
  info: { borderRadius: mapControlSize / 2, flexDirection: 'row', alignItems: 'center' },
  round: {
    width: mapControlSize,
    height: mapControlSize,
    borderRadius: mapControlSize / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 50,
    paddingHorizontal: 10,
    borderRadius: 25,
  },
  actionText: { fontSize: 16, fontWeight: '600' },
  count: { fontSize: 15, fontVariant: ['tabular-nums'] },
  grow: { flexGrow: 1 },
  disabled: { opacity: 0.45 },
})
