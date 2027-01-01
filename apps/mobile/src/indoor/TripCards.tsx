import type { ReactNode } from 'react'
import { AccessibilityInfo, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { Button, Column, Host, Picker, Row, Spacer } from '@expo/ui'
import { spokenCue } from '@/pages/dev-indoor-maps/routeHelp'
import { SymbolView, type SymbolViewProps } from 'expo-symbols'
import type { Move } from '@/pages/dev-indoor-maps/tripGuide'
import { Glass } from '../components/Glass'
import { RoundButton } from '../components/MapChrome'
import { StepButtons } from '../components/native/StepButtons'
import { useMapTheme } from '../components/theme'
import type { Level, Trip } from './model'

type SymbolName = SymbolViewProps['name']
/** The web page's cards show the same moves (`TripCards.tsx` there). */
const MOVES: Record<Move, SymbolName> = {
  start: { ios: 'figure.walk', android: 'directions_walk' },
  straight: { ios: 'arrow.up', android: 'straight' },
  left: { ios: 'arrow.turn.up.left', android: 'turn_left' },
  right: { ios: 'arrow.turn.up.right', android: 'turn_right' },
  'bear-left': { ios: 'arrow.up.left', android: 'turn_slight_left' },
  'bear-right': { ios: 'arrow.up.right', android: 'turn_slight_right' },
  around: { ios: 'arrow.uturn.down', android: 'u_turn_left' },
  lift: { ios: 'arrow.up.arrow.down.square.fill', android: 'elevator' },
  stairs: { ios: 'figure.stairs', android: 'stairs' },
  ramp: { ios: 'figure.roll', android: 'accessible_forward' },
  enter: { ios: 'door.left.hand.open', android: 'door_open' },
  exit: { ios: 'door.right.hand.open', android: 'door_open' },
  path: { ios: 'figure.walk', android: 'directions_walk' },
  desk: { ios: 'person.fill', android: 'concierge' },
  arrive: { ios: 'mappin.and.ellipse', android: 'pin_drop' },
}

/** What to do now, largest, with what follows it. */
export function ManeuverCard({
  trip,
  index,
  level,
  compact = false,
  previewFloor,
  overview,
}: {
  trip: Trip
  index: number
  level: Level
  compact?: boolean
  previewFloor(level: Level): void
  overview(): void
}) {
  const theme = useMapTheme()
  const step = trip.guide[index]
  const next = trip.guide[index + 1]
  return (
    <Glass style={[ui.maneuver, compact && ui.tight]}>
      <View style={[ui.heading, compact && ui.tightHeading]}>
        <View style={[ui.move, compact && ui.smallMove, { backgroundColor: theme.tint }]}>
          <SymbolView name={MOVES[step.move]} size={compact ? 20 : 28} tintColor={theme.onTint} weight="bold" />
        </View>
        <View style={ui.words} accessible accessibilityLiveRegion="polite" testID="indoor-maneuver">
          {step.distance ? (
            <Text maxFontSizeMultiplier={1.3} style={[compact ? ui.alone : ui.distance, { color: theme.label }]}>
              {step.distance}
            </Text>
          ) : null}
          <Text
            maxFontSizeMultiplier={1.4}
            style={[step.distance || compact ? ui.title : ui.alone, { color: theme.label }]}
          >
            {step.title.replace(/ (\S{1,3})$/, '\u00a0$1')}
          </Text>
          {!next && trip.service ? <Text style={{ color: theme.secondaryLabel }}>{trip.service.name}</Text> : null}
          {step.transition ? (
            <Text style={{ color: theme.secondaryLabel }}>
              {[step.lift, step.transition].filter(Boolean).join(' · ')}
            </Text>
          ) : null}
          {next && !compact ? (
            <View style={ui.then}>
              <SymbolView name={MOVES[next.move]} size={14} tintColor={theme.secondaryLabel} weight="semibold" />
              <Text
                maxFontSizeMultiplier={1.3}
                numberOfLines={1}
                style={{ color: theme.secondaryLabel, fontSize: 14, flexShrink: 1 }}
              >
                {'Then ' + next.title[0].toLowerCase() + next.title.slice(1)}
              </Text>
            </View>
          ) : null}
        </View>
        <RoundButton symbol="cancel" label="Route overview" onPress={overview} />
      </View>
      {/* The native menu needs the whole card width on a narrow phone. Keep it outside the spoken cue. */}
      {step.landings ? (
        <Host matchContents={{ vertical: true }}>
          <Picker accessibilityLabel="Preview floors" selectedValue={level} onValueChange={previewFloor}>
            {step.landings.map((item) => (
              <Picker.Item key={item.level} label={'Preview ' + item.label} value={item.level} />
            ))}
          </Picker>
        </Host>
      ) : null}
    </Glass>
  )
}

/** In large type, keep the step arrows above the longer list of actions in the scrolling card. */
export function TripActions({ children, arrows }: { children: [ReactNode, ReactNode, ReactNode]; arrows?: ReactNode }) {
  const stacked = useWindowDimensions().fontScale > 1.2
  return (
    <>
      {stacked && arrows}
      <Host matchContents={{ vertical: true }}>
        {stacked ? (
          <Column alignment="center" spacing={12}>
            {children}
          </Column>
        ) : (
          <Row alignment="center">
            {children[0]}
            <Spacer flexible />
            {children[1]}
            <Spacer flexible />
            {children[2]}
          </Row>
        )}
      </Host>
      {!stacked && arrows}
    </>
  )
}

/** How far along the trip is, what is left, and the way back and on. */
export function TripCard({
  trip,
  index,
  name,
  compact = false,
  steps,
  revealCue,
  help,
  returnTrip,
  previous,
  next,
}: {
  trip: Trip
  index: number
  name?: string
  compact?: boolean
  steps(): void
  revealCue(): void
  help(mode: 'sign' | 'report'): void
  returnTrip(): void
  previous(): void
  next(): void
}) {
  const theme = useMapTheme()
  const { left } = trip.guide[index]
  return (
    <Glass style={[ui.trip, compact && ui.tight]}>
      {!compact && <ProgressLine trip={trip} index={index} />}
      <Pressable
        testID="indoor-steps"
        accessibilityRole="button"
        accessibilityHint={'Lists every step to ' + (name ?? 'your stop')}
        onPress={steps}
        style={ui.summary}
      >
        <View style={{ flex: 1 }}>
          {!compact && (
            <Text numberOfLines={1} style={{ color: theme.label, fontSize: 17, fontWeight: '600' }}>
              {'Directions to ' + (name ?? 'your stop')}
            </Text>
          )}
          <Text style={{ color: theme.secondaryLabel, fontSize: 15 }}>
            {left.time + ' · ' + Math.round(left.metres) + ' m left · Step ' + (index + 1) + ' of ' + trip.guide.length}
          </Text>
        </View>
        <SymbolView
          name={{ ios: 'list.bullet', android: 'format_list_bulleted' }}
          size={20}
          tintColor={theme.secondaryLabel}
        />
      </Pressable>
      <TripActions
        arrows={
          <Host matchContents={{ vertical: true }}>
            <StepButtons first={!index} last={index === trip.guide.length - 1} onPrevious={previous} onNext={next} />
          </Host>
        }
      >
        {index === trip.guide.length - 1 ? (
          <Button testID="indoor-return" label="Return" variant="text" onPress={returnTrip} />
        ) : (
          <Button testID="indoor-recover" label="I’m lost" variant="text" onPress={() => help('sign')} />
        )}
        <Button
          testID="indoor-repeat"
          label="Repeat"
          variant="text"
          onPress={() => {
            revealCue()
            AccessibilityInfo.announceForAccessibility(spokenCue(trip.guide, index))
          }}
        />
        <Button testID="indoor-report" label="Report" variant="text" onPress={() => help('report')} />
      </TripActions>
    </Glass>
  )
}

/** The trip end to end: a dot for each step, a picture where a floor or a door is crossed. */
function ProgressLine({ trip, index }: { trip: Trip; index: number }) {
  const theme = useMapTheme()
  const { guide } = trip
  const at = guide[index].at
  return (
    <View style={ui.line} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[ui.rail, { backgroundColor: theme.secondaryLabel, opacity: 0.3 }]} />
      <View style={[ui.rail, { right: undefined, width: `${at * 100}%`, backgroundColor: theme.tint }]} />
      {guide.map((step, i) => {
        const done = i <= index
        const big = step.landmark || i === guide.length - 1 || i === index
        const size = big ? 22 : 7
        return (
          <View
            key={i}
            style={[
              ui.stop,
              {
                left: `${step.at * 100}%`,
                width: size,
                height: size,
                marginLeft: -size / 2,
                marginTop: -size / 2,
                borderRadius: size / 2,
                backgroundColor: done ? theme.tint : theme.card,
                borderColor: done ? theme.tint : theme.secondaryLabel,
                borderWidth: big ? 1.5 : 1,
                zIndex: i === index ? 2 : big ? 1 : 0,
              },
            ]}
          >
            {big ? (
              <SymbolView
                name={MOVES[step.move]}
                size={12}
                tintColor={done ? theme.onTint : theme.secondaryLabel}
                weight="bold"
              />
            ) : null}
          </View>
        )
      })}
    </View>
  )
}

const ui = StyleSheet.create({
  maneuver: { gap: 12, borderRadius: 26, padding: 12, paddingRight: 8 },
  heading: { flexDirection: 'row', gap: 12 },
  tightHeading: { gap: 6 },
  tight: { paddingVertical: 8, paddingHorizontal: 8, gap: 6, borderRadius: 20 },
  smallMove: { width: 32, height: 36, borderRadius: 12 },
  move: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, justifyContent: 'center', minHeight: 52 },
  distance: { fontSize: 28, fontWeight: '700', lineHeight: 32 },
  title: { fontSize: 17, fontWeight: '500' },
  alone: { fontSize: 21, fontWeight: '700' },
  then: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  trip: { borderRadius: 28, paddingHorizontal: 16, paddingVertical: 14, gap: 12 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  line: { height: 22, marginHorizontal: 12 },
  rail: { position: 'absolute', left: 0, right: 0, top: 9, height: 4, borderRadius: 2 },
  stop: { position: 'absolute', top: 11, alignItems: 'center', justifyContent: 'center' },
})
