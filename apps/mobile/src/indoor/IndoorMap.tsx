import { useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { StatusBar } from 'expo-status-bar'
import { useLiveAction } from '../components/useLiveAction'
import { ActivityIndicator, Animated, BackHandler, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button, Host, Row, Spacer } from '@expo/ui'
import { levels, accessNote } from '@/pages/dev-indoor-maps/facilityRoutes'
import { useTheme } from '../components/theme'
import { MapBar, ActionButton, RoundButton, Notice, mapHeader, mapControlInset } from '../components/MapChrome'
import { Glass } from '../components/Glass'
import { ChapterStep } from '../components/native/ChapterStep'
import { SegmentedPicker } from '../components/native/SegmentedPicker'
import { Progress } from '../components/native/Progress'
import { useMapMotion, useReduceMotion } from '../components/useMapMotion'
import type { CampusOverlay } from './CampusLayers'
import { CampusSheet, detail, levelTitle } from './CampusSheet'
import { loadVisitor } from './archive'
import { useCampus, type CampusController } from './useCampus'
import { floors, isMainFloor, type Level, type Mode, type XY } from './model'
import IndoorDOM from './IndoorDOM'
import FacilityDOM from './FacilityDOM'

const modes = [
  { label: 'Campus', value: 'campus' },
  { label: '3D', value: '3d' },
  { label: 'Plan', value: 'plan' },
] as const

export type IndoorInfo = { button(onPress: () => void): ReactNode; showAttribution(): void }
type Props = { close(): void; info: IndoorInfo; publish(overlay?: CampusOverlay): void }

export function IndoorMap(props: Props) {
  const [attempt, retry] = useState(0)
  return <Screen key={attempt} {...props} retry={() => retry((a) => a + 1)} />
}

function Screen({ close, info, publish, retry }: Props & { retry(): void }) {
  const c = useCampus()
  const theme = useTheme()
  const { height, width } = useWindowDimensions()
  const small = height < 520 && width > height
  const { mode, data, level, trip, index, to } = c
  const campus = mode === 'campus'
  const reduced = useReduceMotion()
  const opacity = useMapMotion(campus || c.facility ? 0 : 1, reduced)
  const facilityOpacity = useMapMotion(!campus && c.facility && c.facilityReady ? 1 : 0, reduced)
  const hidden = campus || !!c.facility
  const options = isMainFloor(level)
    ? floors.map((value) => ({ label: value, value }))
    : (Object.keys(levels) as (keyof typeof levels)[])
        .filter((key) => key.startsWith(level.slice(0, 2)))
        .map((value) => ({ label: levels[value], value }))
  const insets = useSafeAreaInsets()
  const [footer, setFooter] = useState(insets.bottom + 76)
  const [header, setHeader] = useState(insets.top + 100)
  const padding = useMemo(
    () => ({
      top: Math.min(header + 24, height * 0.35),
      bottom: Math.min(footer + 40, height * 0.4),
      left: insets.left + 26,
      right: insets.right + 26,
    }),
    [header, footer, height, insets.left, insets.right],
  )
  const enter = useLiveAction(c.enter)
  const path = useLiveAction((edge: string, point: XY) => {
    if (!trip && !c.routing) c.send({ type: 'path', edge, point })
  })
  const back = useLiveAction(() => (c.panel ? c.closePanel() : close()))
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back()
      return true
    })
    return () => sub.remove()
  }, [back])
  // Updating the search sheet must not serialize the campus GeoJSON again.
  const reset = c.reset
  useLayoutEffect(() => {
    publish({ data, trip, index, reset, target: to?.coordinate, enter, path, visible: campus, footer, padding })
  }, [publish, data, trip, index, reset, to, enter, path, campus, footer, padding])
  useLayoutEffect(() => () => publish(undefined), [publish])
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {!campus ? <StatusBar style="dark" /> : null}
      <Animated.View
        style={[StyleSheet.absoluteFill, ui.paper, { opacity }]}
        pointerEvents={hidden ? 'none' : 'auto'}
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      >
        <IndoorDOM
          load={loadVisitor}
          report={c.report}
          query={c.query}
          command={c.command}
          plan={c.inside === 'plan'}
          dom={{ style: { flex: 1 }, scrollEnabled: false, unstable_useExpoModulesBridge: false }}
        />
      </Animated.View>
      {c.facility ? (
        <Animated.View
          style={[StyleSheet.absoluteFill, ui.paper, { opacity: facilityOpacity }]}
          pointerEvents={campus ? 'none' : 'auto'}
          accessibilityElementsHidden={campus}
          importantForAccessibility={campus ? 'no-hide-descendants' : 'auto'}
        >
          <FacilityDOM
            level={c.facility}
            plan={c.inside === 'plan'}
            reset={c.refit}
            pick={c.pick}
            ready={c.ready}
            room={!trip && to && 'id' in to ? to.id : undefined}
            section={trip?.steps[index ?? 0]?.facility}
            dom={{ style: { flex: 1 }, scrollEnabled: false, unstable_useExpoModulesBridge: false }}
          />
        </Animated.View>
      ) : null}
      {c.failure ? (
        <View style={[ui.center, { backgroundColor: theme.tableSurface }]}>
          <Text style={{ color: theme.label }}>{c.failure}</Text>
          <ActionButton symbol="retry" label="Try again" onPress={retry} />
        </View>
      ) : !data || (c.loading && !campus) ? (
        <View pointerEvents="none" style={ui.center}>
          <Glass style={ui.loading}>
            <ActivityIndicator color={theme.tint} />
            <Text style={{ color: theme.label }}>{data ? 'Opening floor…' : 'Opening UNBC…'}</Text>
          </Glass>
        </View>
      ) : null}
      <SafeAreaView
        edges={['top', 'left', 'right']}
        pointerEvents="box-none"
        style={ui.top}
        onLayout={(e) => setHeader(e.nativeEvent.layout.height)}
      >
        <View style={mapHeader.row} pointerEvents="box-none">
          <RoundButton symbol="cancel" label="Close indoor map" onPress={close} />
          <View style={{ flex: 1 }}>
            {small ? (
              <ViewPicker c={c} />
            ) : (
              <MapBar
                title="UNBC campus"
                subtitle={
                  campus
                    ? 'Prince George'
                    : isMainFloor(level)
                      ? levelTitle(level)
                      : level.startsWith('14')
                        ? 'Northern Sport Centre'
                        : 'Forestry Laboratory'
                }
                disclosure={false}
              />
            )}
          </View>
          {data && !c.failure ? (
            <RoundButton symbol="search" label="Find a place" onPress={() => c.open('search')} />
          ) : null}
        </View>
        {!small ? <ViewPicker c={c} /> : null}
      </SafeAreaView>
      {data && !c.failure ? (
        <SafeAreaView edges={['bottom', 'left', 'right']} style={ui.bottom} pointerEvents="box-none">
          <View style={ui.fit} pointerEvents="box-none">
            {info.button(() => c.open('about'))}
            <RoundButton label={campus ? 'Fit campus' : 'Fit floor'} symbol="area" onPress={c.fit} />
          </View>
          <View
            onLayout={(e) => setFooter(insets.bottom + e.nativeEvent.layout.height)}
            style={ui.group}
            pointerEvents="box-none"
          >
            {!campus && !trip ? (
              <Glass style={ui.selector}>
                <Host matchContents={{ vertical: true }}>
                  <SegmentedPicker<Level> label="Floor" options={options} value={level} onChange={c.changeLevel} />
                </Host>
              </Glass>
            ) : null}
            <Footer c={c} />
          </View>
        </SafeAreaView>
      ) : null}
      <CampusSheet c={c} showAttribution={info.showAttribution} />
    </View>
  )
}

function ViewPicker({ c }: { c: CampusController }) {
  return (
    <Glass style={ui.selector}>
      <Host matchContents={{ vertical: true }}>
        <SegmentedPicker<Mode>
          label="Map view"
          options={modes}
          value={c.mode}
          onChange={c.changeMode}
          disabled={!c.data || c.routing}
        />
      </Host>
    </Glass>
  )
}

function Footer({ c }: { c: CampusController }) {
  const { trip, index, level, to, mode } = c
  const theme = useTheme()
  const step = trip && index !== undefined ? trip.steps[index] : undefined
  return trip ? (
    <Glass style={ui.card}>
      <View accessible accessibilityLiveRegion="polite">
        <Text style={{ color: theme.secondaryLabel, fontSize: 13 }}>
          {trip.distance +
            ' · ' +
            (index === undefined
              ? trip.steps.length + ' steps'
              : index + 1 + ' of ' + trip.steps.length + ' · ' + (step?.level ? levelTitle(step.level) : 'Campus'))}
        </Text>
        <Text style={{ color: theme.label, fontSize: 17, fontWeight: '600' }} numberOfLines={3}>
          {step?.message ?? c.from?.name + ' → ' + to?.name}
        </Text>
        {trip.warnings.length && !step ? (
          <Text style={{ color: theme.secondaryLabel }} numberOfLines={2}>
            {trip.warnings[0] + ' See Steps for details.'}
          </Text>
        ) : null}
      </View>
      <Host matchContents={{ vertical: true }}>
        {index !== undefined ? <Progress value={(index + 1) / trip.steps.length} /> : null}
        <Row alignment="center">
          {index !== undefined ? (
            <ChapterStep subject="step" direction="previous" disabled={!index} onPress={() => c.show(index - 1)} />
          ) : null}
          <Button label="Steps" variant="text" onPress={() => c.open('steps')} />
          <Spacer />
          {index === undefined ? (
            <Button label="Follow steps" variant="filled" onPress={() => c.show(0)} />
          ) : (
            <Button label="Overview" variant="text" onPress={() => c.show()} />
          )}
          <Spacer />
          <Button label="End" variant="text" onPress={c.end} />
          {index !== undefined ? (
            <ChapterStep
              subject="step"
              direction="next"
              disabled={index === trip.steps.length - 1}
              onPress={() => c.show(index + 1)}
            />
          ) : null}
        </Row>
      </Host>
    </Glass>
  ) : (
    <View pointerEvents="box-none" style={ui.group}>
      {to ? (
        <Glass style={[ui.row, ui.selected]}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '600', fontSize: 16, color: theme.label }}>{to.name}</Text>
            <Text style={{ fontSize: 14, color: theme.secondaryLabel }} numberOfLines={2}>
              {detail(to)}
            </Text>
          </View>
          <RoundButton symbol="cancel" label="Clear place" onPress={c.end} />
        </Glass>
      ) : null}
      {!isMainFloor(level) && mode !== 'campus' ? (
        <Notice text={accessNote(level.startsWith('14') ? '14' : '11')} />
      ) : null}
      <View style={ui.row}>
        {to ? <ActionButton symbol="place" label="Start here" onPress={c.startHere} /> : null}
        <ActionButton primary symbol="fit" label="Directions" onPress={() => c.open('directions')} />
      </View>
    </View>
  )
}

const ui = StyleSheet.create({
  // The visitor is transparent at overview zoom. Its local floor coordinates
  // are independent of the geographic basemap below it.
  paper: { backgroundColor: '#f6f8fa' },
  top: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    paddingHorizontal: mapControlInset,
    paddingTop: mapHeader.top,
    gap: mapHeader.gap,
  },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: mapControlInset, gap: 8 },
  selector: { padding: 4, borderRadius: 24 },
  group: { gap: 8 },
  selected: { paddingLeft: 16, paddingRight: 5, paddingVertical: 5, borderRadius: 28 },
  card: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 24, gap: 8 },
  row: mapHeader.row,
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  loading: { flexDirection: 'row', gap: 10, alignItems: 'center', borderRadius: 20, padding: 12 },
  fit: { alignSelf: 'flex-end', gap: 8, marginBottom: 4 },
})
