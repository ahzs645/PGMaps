import { useEffect, useLayoutEffect, useMemo, useState, useRef, type RefObject, type ReactNode } from 'react'
import { useLiveAction } from '../components/useLiveAction'
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button, Host, RNHostView, Row, Spacer } from '@expo/ui'
import { placeDescription } from '@/pages/dev-indoor-maps/modelNumbers'
import { accessNote } from '@/pages/dev-indoor-maps/facilityRoutes'
import { drawingAppearance, indoorLegend, indoorMap, slopeColours } from '@/pages/dev-indoor-maps/presentation'
import { slopeLegend } from '@/pages/dev-indoor-maps/campusGround'
import { facilityLegend } from '@/pages/dev-indoor-maps/facilityPalette'
import { useMapTheme } from '../components/theme'
import {
  MapBar,
  ActionButton,
  RoundButton,
  Notice,
  mapHeader,
  mapControlInset,
  mapControlSize,
} from '../components/MapChrome'
import { Glass } from '../components/Glass'
import { MapEntry } from '../components/native/MapEntry'
import { CompactLegend } from '../maps/Legend'
import type { Fix } from '../location/useLocation'
import { ChoicePopover } from '../components/native/ChoicePopover'
import { RowIcon } from '../components/native/RowIcon'
import { useMapMotion, useReduceMotion } from '../components/useMapMotion'
import type { MapRef } from '@maplibre/maplibre-react-native'
import type { FloorHit } from '@/pages/dev-indoor-maps/floorOverlay'
import { followFloorCamera, type FloorHandle } from './meshCamera'
import type { CampusCamera, CampusOverlay } from './CampusLayers'
import { CampusSheet, detail } from './CampusSheet'
import { loadVisitor, loadDetails, loadGround, loadSteps } from './archive'
import { ManeuverCard, TripCard } from './TripCards'
import { useCampus, useFollowing, type CampusController } from './useCampus'
import { buildingOf, floorGroups, isMainFloor, levelTitle, type IndoorLink, type XY } from './model'
import IndoorDOM from './IndoorDOM'
import FacilityDOM from './FacilityDOM'

export type IndoorInfo = { button(onPress: () => void): ReactNode; showAttribution(): void }
/** What the shell lends the indoor map, which opens over Explorer like a mini map. */
export type IndoorShell = {
  info: IndoorInfo
  /** The place or trip a link opened the map for. */
  link?: IndoorLink
  close(): void
  /** The map's appearance, which the floor drawings follow. */
  dark: boolean
  /** The live basemap's, which the campus layers follow. */
  mapDark: boolean
  tabHeight: number
  /** A side panel's width on a wide screen; the map's controls stand to its right. */
  sideWidth: number
  /** No page of the shell covers the map, so Back is the map's own. */
  active: boolean
  home: boolean
  makeDefault(home: boolean): void
}
type Props = IndoorShell & {
  map: RefObject<MapRef | null>
  campusView: CampusCamera
  publish(overlay?: CampusOverlay): void
  fix: Fix | null
  centre(lon: number, lat: number): void
}

export function IndoorMap(props: Props) {
  const [attempt, retry] = useState(0)
  // Another link is another visit: the map starts again at what it asks for.
  const [link, follow] = useState(props.link)
  if (props.link && props.link !== link) {
    follow(props.link)
    retry((a) => a + 1)
  }
  return <Screen key={attempt} {...props} retry={() => retry((a) => a + 1)} />
}

function Screen({ close, info, publish, retry, map, campusView, link, ...shell }: Props & { retry(): void }) {
  const c = useCampus(link)
  const theme = useMapTheme()
  const { height, width } = useWindowDimensions()
  const small = height < 520 && width > height
  const { mode, data, level, trip, index, to } = c
  const campus = mode === 'campus'
  const grades = campus && c.slopes && c.grades ? c.grades : undefined
  const integrated = campus || !c.drawing
  const floor = !campus ? c.native : undefined
  const handle = useRef<FloorHandle | null>(null)
  const webMesh = mode === '3d' && !c.drawing && c.webMesh
  const covered = webMesh && c.rendered === level && !!floor
  const cameraActive = webMesh && !!data && shell.active
  useEffect(() => {
    if (!cameraActive || !map.current) return
    return followFloorCamera(map.current, campusView.watch, (frame) => handle.current?.camera?.(frame))
  }, [cameraActive, map, campusView, width, height])
  const building = !campus && c.building ? data?.buildings.find((b) => b.id === c.building)?.at : undefined
  const number = trip ? undefined : (c.inspection ?? c.location?.number ?? (to && ('key' in to ? to.name : to.id)))
  const target = campus
    ? to && 'marker' in to
      ? (to.marker ?? to.coordinate)
      : to?.coordinate
    : number
      ? (floor?.anchors[number] ?? floor?.unlisted[number]?.at ?? (to && 'key' in to ? to.coordinate : undefined))
      : building
  // While a step is followed its cards take the place of the title, the search and the legend.
  const following = !!trip && index !== undefined
  const drawing = drawingAppearance(shell.dark)
  // The main campus drawing has a key only once its rooms, not just the outline, are drawn,
  // and marks a current step only while one is followed.
  const legend =
    following || (!campus && !c.facility && !floor && !c.rooms)
      ? []
      : indoorLegend(mode, {
          dark: integrated ? shell.mapDark : shell.dark,
          route: !!trip,
          facility: !!c.facility,
          lockers: floor?.level === '1',
        }).filter(
          (entry) =>
            (entry.id !== 'route-current' || index !== undefined) &&
            !(grades && entry.id === 'path') &&
            !(trip && entry.id === 'approach'),
        )
  if (!following && floor && c.facility) legend.push(...facilityLegend(c.facility, shell.mapDark))
  if (grades && !following)
    legend.push(...slopeLegend(), {
      id: 'unmeasured',
      label: 'Not measured',
      colour: slopeColours.unmeasured,
      symbol: 'line',
    })
  const insets = useSafeAreaInsets()
  // Like a mini map's, the controls at the foot stand above the tab bar and give way to a sheet.
  const above = Math.max(insets.bottom, shell.tabHeight) + mapControlInset
  const sheetOpen = !!c.panel
  const reduced = useReduceMotion()
  const opacity = useMapMotion(integrated || c.facility ? 0 : 1, reduced)
  const facilityOpacity = useMapMotion(!integrated && c.facility && c.facilityReady ? 1 : 0, reduced)
  const hidden = integrated || !!c.facility
  const [footer, setFooter] = useState(above + 76)
  const [header, setHeader] = useState(insets.top + 100)
  const sideWidth = shell.sideWidth
  const padding = useMemo(
    () => ({
      top: Math.min(header + 24, height * 0.35),
      bottom: Math.min(footer + 40, height * 0.4),
      left: insets.left + sideWidth + 26,
      right: insets.right + 26,
    }),
    [header, footer, height, insets.left, insets.right, sideWidth],
  )
  useFollowing(c, { top: header, bottom: footer }, reduced)
  const enter = useLiveAction(c.enter)
  const room = useLiveAction((number: string) => {
    if (trip || c.routing || c.loading) return
    if (floor?.unlisted[number]) return c.inspect(number)
    if (isMainFloor(level)) c.send({ type: 'room', number, level })
    else void c.pick(number)
  })
  const tap = useLiveAction((point: XY) => {
    if (!c.loading) handle.current?.tap?.(point)
  })
  const hit = useLiveAction(async (target: FloorHit) => {
    if ('go' in target) {
      if (!trip) c.changeLevel(target.go)
      else {
        const step = trip.steps.findIndex((step) => step.level === target.go)
        if (step >= 0) c.show(step)
      }
    } else if ('room' in target && target.storey === level) room(target.room)
  })
  const path = useLiveAction((edge: string, point: XY) => {
    if (campus && !trip && !c.routing) c.send({ type: 'path', edge, point })
  })
  const back = useLiveAction(() => (c.panel ? c.closePanel() : following ? c.show() : close()))
  useEffect(() => {
    if (!shell.active) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back()
      return true
    })
    return () => sub.remove()
  }, [back, shell.active])
  // Updating the search sheet must not serialize the campus GeoJSON again.
  const { reset, reframe } = c
  useLayoutEffect(() => {
    // Hold the previous floor and camera until the new source is complete.
    if (!campus && !c.drawing && !floor && data) return
    publish({
      data,
      grades,
      trip,
      index,
      reset: reset + reframe,
      target,
      floor,
      plan: campus ? !c.exterior || following : mode === 'plan',
      room,
      transfer: hit,
      mesh: covered ? tap : undefined,
      building: !!building,
      number,
      enter,
      path,
      visible: integrated,
      footer,
      padding,
      cards: following ? { top: header, bottom: footer } : undefined,
    })
  }, [
    publish,
    data,
    grades,
    trip,
    index,
    reset,
    reframe,
    following,
    header,
    target,
    enter,
    path,
    integrated,
    campus,
    c.drawing,
    footer,
    padding,
    floor,
    mode,
    room,
    c.exterior,
    hit,
    covered,
    tap,
    building,
    number,
  ])
  useLayoutEffect(() => () => publish(undefined), [publish])
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Only the separate visitor needs paper. The shared mesh sits on
          transparent pixels so every gesture still belongs to MapLibre. */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: integrated ? 'transparent' : drawing.surface, opacity: webMesh ? 1 : opacity },
        ]}
        pointerEvents={hidden ? 'none' : 'auto'}
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      >
        <IndoorDOM
          ref={handle}
          mesh={{
            enabled: webMesh,
            dark: shell.mapDark,
            steps: c.theatre,
            selected: trip ? undefined : number,
            following: index,
          }}
          rendered={async (floor) => c.setRendered(floor)}
          hit={hit}
          load={loadVisitor}
          loadDetails={loadDetails}
          loadGround={loadGround}
          loadSteps={loadSteps}
          place={c.place}
          slopes={c.slopes && c.grades === undefined}
          level={level}
          drawing={c.drawing}
          report={c.report}
          query={c.query}
          command={c.command}
          plan={c.inside === 'plan'}
          dark={shell.dark}
          dom={{
            style: { flex: 1, backgroundColor: 'transparent' },
            scrollEnabled: false,
            unstable_useExpoModulesBridge: false,
          }}
        />
      </Animated.View>
      {c.drawing && c.facility ? (
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: drawing.surface, opacity: facilityOpacity }]}
          pointerEvents={campus ? 'none' : 'auto'}
          accessibilityElementsHidden={campus}
          importantForAccessibility={campus ? 'no-hide-descendants' : 'auto'}
        >
          <FacilityDOM
            level={c.facility}
            plan={c.inside === 'plan'}
            dark={shell.dark}
            reset={c.refit}
            pick={c.pick}
            ready={c.ready}
            room={!trip && to && 'id' in to ? to.id : undefined}
            section={trip?.steps[index ?? 0]?.facility}
            cards={following ? { top: Math.round(header), bottom: Math.round(footer) } : undefined}
            dom={{ style: { flex: 1 }, scrollEnabled: false, unstable_useExpoModulesBridge: false }}
          />
        </Animated.View>
      ) : null}
      {c.failure ? (
        <View style={[ui.center, { backgroundColor: theme.tableSurface }]}>
          <Text style={{ color: theme.label }}>{c.failure}</Text>
          <ActionButton symbol="retry" label="Try again" onPress={retry} />
          {data && c.drawing ? <ActionButton symbol="area" label="Use campus map" onPress={c.toggleDrawing} /> : null}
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
        style={[ui.top, { left: shell.sideWidth }]}
        onLayout={(e) => setHeader(e.nativeEvent.layout.height)}
      >
        {following ? (
          <View style={small && ui.half}>
            <ManeuverCard trip={trip} index={index} overview={() => c.show()} />
          </View>
        ) : (
          <View style={mapHeader.row} pointerEvents="box-none">
            <RoundButton symbol="cancel" label="Close indoor map" onPress={close} />
            <View style={{ flex: 1 }}>{small ? <Place c={c} /> : <TitleMenu c={c} {...shell} />}</View>
            {data && !c.failure ? (
              <RoundButton symbol="search" label="Find a place" onPress={() => c.open('search')} />
            ) : null}
            {small && data && !c.failure ? info.button(() => c.open('about')) : null}
          </View>
        )}
        {!small || following ? (
          <View style={mapHeader.row} pointerEvents="box-none">
            <View style={{ flex: 1 }}>
              <Place c={c} />
            </View>
            {data && !c.failure ? info.button(() => c.open('about')) : null}
          </View>
        ) : null}
        {legend.length && !c.failure ? (
          <CompactLegend
            testID="indoor-legend"
            label="Legend"
            maxHeight={Math.max(64, height - header - footer - 24)}
            entries={legend.map((entry) => ({
              label: entry.label,
              color: entry.colour,
              symbol: entry.symbol === 'dash' ? undefined : entry.symbol,
              dashed: entry.symbol === 'dash',
            }))}
          />
        ) : null}
      </SafeAreaView>
      {data && !c.failure ? (
        <SafeAreaView
          edges={['left', 'right']}
          style={[ui.bottom, { bottom: above, left: shell.sideWidth }, sheetOpen && ui.hidden]}
          pointerEvents={sheetOpen ? 'none' : 'box-none'}
          accessibilityElementsHidden={sheetOpen}
          importantForAccessibility={sheetOpen ? 'no-hide-descendants' : 'auto'}
        >
          <View style={[ui.fit, small && ui.across]} pointerEvents="box-none">
            <RoundButton label={campus ? 'Fit campus' : 'Fit floor'} symbol="area" onPress={c.fit} />
            {campus && shell.fix ? (
              <RoundButton
                symbol="centre"
                label="Centre on me"
                onPress={() => shell.fix && shell.centre(shell.fix.lon, shell.fix.lat)}
              />
            ) : null}
          </View>
          <View
            onLayout={(e) => setFooter(above + e.nativeEvent.layout.height)}
            style={[ui.group, small && following && ui.half]}
            pointerEvents="box-none"
          >
            <Footer c={c} />
          </View>
        </SafeAreaView>
      ) : null}
      <CampusSheet c={c} showAttribution={info.showAttribution} home={shell.home} makeDefault={shell.makeDefault} />
    </View>
  )
}

function subtitle({ mode, level }: CampusController) {
  return mode === 'campus' || isMainFloor(level) ? indoorMap.place : buildingOf(level)
}

/** The title is the map's menu, as a mini map's is. */
function TitleMenu({ c, home, makeDefault }: { c: CampusController } & Pick<IndoorShell, 'home' | 'makeDefault'>) {
  const bar = <MapBar testID="indoor-title" title={indoorMap.title} subtitle={subtitle(c)} disclosure />
  return (
    <Host style={{ height: mapControlSize, width: '100%' }}>
      <MapEntry
        id="indoor-menu"
        title={indoorMap.title + ', ' + subtitle(c)}
        actions={[
          {
            id: 'indoor-default',
            label: home ? 'Use Explorer as default' : 'Make default',
            icon: home ? ('starred' as const) : ('star' as const),
            onPress: () => makeDefault(!home),
          },
        ]}
      >
        <RNHostView>
          <View pointerEvents="none">{bar}</View>
        </RNHostView>
      </MapEntry>
    </Host>
  )
}

/** Where the map is, as on the web page: the floor, with the outdoors in its list, and the angle. */
function Place({ c }: { c: CampusController }) {
  const theme = useMapTheme()
  const { mode, level, trip } = c
  const campus = mode === 'campus'
  const locked = !c.data || c.routing
  const name = campus ? 'Campus' : levelTitle(level)
  const other = campus ? (c.exterior ? '2D' : '3D') : c.inside === 'plan' ? '3D' : '2D'
  return (
    <View style={mapHeader.row} pointerEvents="box-none">
      <Host matchContents>
        <ChoicePopover
          testID="indoor-floor"
          label={'Floor, ' + name}
          disabled={locked}
          groups={[
            ...floorGroups(c).map(({ title, floors }) => ({
              id: title,
              title,
              choices: floors.map((floor) => ({
                id: floor.level,
                label: levelTitle(floor.level),
                selected: floor.selected,
                onPress: () => (trip ? c.show(floor.step) : c.changeLevel(floor.level)),
              })),
            })),
            {
              id: 'outdoors',
              choices: [
                {
                  id: 'campus',
                  label: 'Campus outdoors',
                  selected: campus,
                  onPress: () => c.changeMode('campus'),
                },
              ],
            },
          ]}
        >
          <RNHostView matchContents>
            <View pointerEvents="none">
              <Glass style={ui.place}>
                {campus ? <RowIcon name={{ ios: 'map', android: 'map' }} /> : null}
                <Text maxFontSizeMultiplier={1.35} style={[ui.name, { color: theme.label }]}>
                  {name}
                </Text>
                <RowIcon name={{ ios: 'chevron.up.chevron.down', android: 'unfold_more' }} tone="muted" />
              </Glass>
            </View>
          </RNHostView>
        </ChoicePopover>
      </Host>
      {/* A followed outdoor step keeps the route looking straight down. */}
      {!campus || c.index === undefined ? (
        <Pressable
          testID="indoor-angle"
          disabled={locked}
          accessibilityRole="button"
          accessibilityLabel={'Show in ' + other}
          hitSlop={6}
          onPress={() => (campus ? c.setExterior(!c.exterior) : c.changeMode(c.inside === 'plan' ? '3d' : 'plan'))}
        >
          <Glass style={ui.angle} interactive>
            <Text maxFontSizeMultiplier={1.2} style={[ui.name, { color: theme.label }]}>
              {other}
            </Text>
          </Glass>
        </Pressable>
      ) : null}
    </View>
  )
}

function Footer({ c }: { c: CampusController }) {
  const { trip, index, level, to, mode } = c
  const theme = useMapTheme()
  if (trip && index !== undefined)
    return (
      <TripCard
        trip={trip}
        index={index}
        name={to?.name}
        steps={() => c.open('steps')}
        previous={() => c.show(index - 1)}
        next={() => (index === trip.steps.length - 1 ? c.end() : c.show(index + 1))}
      />
    )
  const here = c.here?.rows ?? []
  const room = to?.name ?? c.location?.number
  const goal = to ?? c.here?.way
  return trip ? (
    <Glass style={ui.card}>
      <View accessible accessibilityLiveRegion="polite">
        <Text style={{ color: theme.secondaryLabel, fontSize: 13 }}>
          {trip.guide[0].left.minutes + ' min · ' + trip.distance + ' · ' + trip.steps.length + ' steps'}
        </Text>
        <Text style={{ color: theme.label, fontSize: 17, fontWeight: '600' }} numberOfLines={3}>
          {c.from?.name + ' → ' + to?.name}
        </Text>
        {trip.notices.map((notice) => (
          <Text key={notice} style={{ color: theme.label }}>
            {notice}
          </Text>
        ))}
        {trip.warnings.length ? (
          <Text style={{ color: theme.secondaryLabel }} numberOfLines={2}>
            {trip.warnings[0] + ' See Steps for details.'}
          </Text>
        ) : null}
      </View>
      <Host matchContents={{ vertical: true }}>
        <Row alignment="center">
          <Button label="Steps" variant="text" onPress={() => c.open('steps')} />
          <Spacer flexible />
          <Button label="Start" variant="filled" onPress={() => c.show(0)} />
          <Spacer flexible />
          <Button label="End" variant="text" onPress={c.end} />
        </Row>
      </Host>
    </Glass>
  ) : (
    <View pointerEvents="box-none" style={ui.group}>
      {to || c.location ? (
        <Glass style={[ui.row, ui.selected]}>
          <Pressable
            testID="indoor-place"
            style={{ flex: 1 }}
            disabled={!here.length}
            accessibilityRole={here.length ? 'button' : 'text'}
            accessibilityHint={here.length ? 'Shows who is here' : undefined}
            onPress={() => c.open('here')}
          >
            <Text style={{ fontWeight: '600', fontSize: 16, color: theme.label }}>
              {here.length === 1 ? here[0].name : room}
            </Text>
            <Text style={{ fontSize: 14, color: theme.secondaryLabel }} numberOfLines={2}>
              {here.length === 1
                ? here[0].detail
                : here.length
                  ? here.map((row) => row.name).join(', ')
                  : to
                    ? detail(to)
                    : placeDescription(c.location!, !!c.here?.way)}
            </Text>
          </Pressable>
          <RoundButton symbol="cancel" label="Clear place" onPress={c.end} />
        </Glass>
      ) : null}
      {!isMainFloor(level) && mode !== 'campus' ? (
        <Notice text={accessNote(level.startsWith('14') ? '14' : '11')} />
      ) : null}
      <View style={ui.row}>
        {to ? <ActionButton symbol="place" label="Start here" onPress={c.startHere} /> : null}
        <ActionButton
          primary
          symbol="fit"
          label="Directions"
          onPress={() => (goal ? c.walkTo(goal) : c.open('directions'))}
        />
      </View>
    </View>
  )
}

const ui = StyleSheet.create({
  top: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    paddingHorizontal: mapControlInset,
    paddingTop: mapHeader.top,
    gap: mapHeader.gap,
  },
  bottom: { position: 'absolute', left: 0, right: 0, paddingHorizontal: mapControlInset, gap: 8 },
  hidden: { opacity: 0 },
  across: { flexDirection: 'row' },
  place: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: mapControlSize,
    borderRadius: mapControlSize / 2,
    paddingHorizontal: 16,
  },
  angle: {
    width: mapControlSize,
    height: mapControlSize,
    borderRadius: mapControlSize / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 16, fontWeight: '600' },
  group: { gap: 8 },
  /** On its side the phone has width to spare and no height. */
  half: { width: '50%' },
  selected: { paddingLeft: 16, paddingRight: 5, paddingVertical: 5, borderRadius: 28 },
  card: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 24, gap: 8 },
  row: mapHeader.row,
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  loading: { flexDirection: 'row', gap: 10, alignItems: 'center', borderRadius: 20, padding: 12 },
  fit: { alignSelf: 'flex-end', gap: 8, marginBottom: 4 },
})
