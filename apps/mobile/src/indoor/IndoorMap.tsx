import { useEffect, useLayoutEffect, useMemo, useState, useRef, type RefObject, type ReactNode } from 'react'
import { useLiveAction } from '../components/useLiveAction'
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button, Host, RNHostView } from '@expo/ui'
import { guideColumn } from '@/pages/dev-indoor-maps/stepCamera'
import { placeDescription } from '@/pages/dev-indoor-maps/modelNumbers'
import { accessNote } from '@/pages/dev-indoor-maps/facilityRoutes'
import {
  drawingAppearance,
  indoorLegend,
  indoorMap,
  slopeColours,
  type BuildingLook,
} from '@/pages/dev-indoor-maps/presentation'
import { slopeLegend } from '@/pages/dev-indoor-maps/campusGround'
import {
  groupColour,
  groupIds,
  markGroups,
  markKinds,
  noDirections,
  plainMarks,
  type LabelGroup,
} from '@/pages/dev-indoor-maps/campusMarks'
import { legendColour } from '@/pages/dev-indoor-maps/indoorPalette'
import { statTargets } from '@/pages/dev-indoor-maps/campusStatsTypes'
import { profileName } from '@/pages/dev-indoor-maps/campusStatsView'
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
import type { CampusChoices } from './catalogue'
import { CampusSheet, detail, studyOf } from './CampusSheet'
import { useStudyTimes, type StudyTimes } from './useStudyTimes'
import { loadVisitor, loadDetails, loadGround, loadSteps } from './archive'
import { ManeuverCard, TripActions, TripCard } from './TripCards'
import { useCampus, useFollowing, type CampusController } from './useCampus'
import {
  buildingOf,
  floorGroups,
  isMainFloor,
  levelOf,
  levelTitle,
  type FieldMark,
  type IndoorLink,
  type XY,
} from './model'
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
  /** How the campus is drawn and the labels left off it, which the phone remembers. */
  choices?: CampusChoices
  choose(next: { look?: BuildingLook; labelsOff?: LabelGroup[] }): void
}
type Props = IndoorShell & {
  map: RefObject<MapRef | null>
  campusView: CampusCamera
  /** The map's own scale. It goes over the shared floor drawing, and is not for a drawing with a camera of its own. */
  scaleBar: ReactNode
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

function Screen({
  close,
  info,
  publish,
  retry,
  map,
  campusView,
  scaleBar,
  link,
  choices,
  ...shell
}: Props & { retry(): void }) {
  const c = useCampus(link, shell.mapDark)
  const theme = useMapTheme()
  const { height, width, fontScale } = useWindowDimensions()
  const small = height < 520 && width > height
  const { mode, data, level, trip, index, to } = c
  const campus = mode === 'campus'
  const grades = campus && c.slopes && c.grades ? c.grades : undefined
  const integrated = campus || !c.drawing
  const floor = !campus ? c.native : undefined
  const handle = useRef<FloorHandle | null>(null)
  const real = choices?.look === 'real'
  // The materials are the web page's own drawing, from above too. The native floor waits under it.
  const webMesh = !campus && !c.drawing && (real || (mode === '3d' && c.webMesh))
  const covered = webMesh && c.rendered === level && !!floor
  const cameraActive = webMesh && !!data && shell.active
  useEffect(() => {
    if (!cameraActive || !map.current) return
    return followFloorCamera(map.current, campusView.watch, (frame) => handle.current?.camera?.(frame))
  }, [cameraActive, map, campusView, width, height])
  const { mark, tinted } = c
  const left = choices?.labelsOff
  const labelsOff = useMemo(() => new Set(left), [left])
  const studying = c.panel === 'study' || c.panel === 'room' || tinted === 'study'
  const study = useStudyTimes(
    shell.active && (studying || !!c.here?.rows.some((row) => row.booking)),
    shell.mapDark,
    link?.query,
  )
  const studied = tinted === 'study' ? study.map : undefined
  /** Room fills that take the place of the colours of what the rooms are for. */
  const fills = useMemo(() => {
    const own = studied ? studied.tint.get(level) : undefined
    return own ? [...own] : tinted === 'study' ? [] : c.colours?.rooms.find((r) => r.level === level)?.colours
  }, [studied, tinted, c.colours, level])
  const marks = useMemo(
    () =>
      (trip ? [] : ((data && plainMarks(data.marks, mark?.id, c.safety, labelsOff)) as FieldMark[] | undefined)) ?? [],
    [data, trip, mark, c.safety, labelsOff],
  )
  const building = !campus && c.building ? data?.buildings.find((b) => b.id === c.building)?.at : undefined
  const number = trip ? undefined : (c.inspection ?? c.location?.number ?? (to && ('key' in to ? to.name : to.id)))
  const target = mark
    ? mark.place
    : campus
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
  const materials = real && covered
  // Paths stay off the map until they are asked for, as on the web, or something on show is on them.
  const onPath = !!to && !mark && !levelOf(to)
  const paths = c.outdoorPaths || !!grades || onPath
  const legend =
    following || (!campus && !c.facility && !floor && !c.rooms)
      ? []
      : indoorLegend(mode, {
          dark: !materials && (integrated ? shell.mapDark : shell.dark),
          route: !!trip,
          facility: !!c.facility,
          lockers: floor?.level === '1',
        }).filter(
          (entry) =>
            (entry.id !== 'route-current' || index !== undefined) &&
            !(entry.id === 'path' && (grades || !paths)) &&
            !(entry.id === 'approach' && (trip || !paths)) &&
            // In real materials the buildings have no one colour.
            !(entry.id === 'building' && real),
        )
  // The materials are found by the drawing's light colours, and have dark ones of their own.
  if (!following && floor && !fills && c.facility)
    legend.push(...facilityLegend(c.facility, shell.mapDark && !materials))
  if (materials) for (const entry of legend) entry.colour = legendColour(entry.colour, shell.mapDark)
  // As on the web, the key of the room colours takes the place of what the rooms are for.
  if (floor && fills) legend.splice(0, legend.length, ...(studied?.legend ?? c.colours?.legend ?? []))
  if (!following && !trip && (campus || floor))
    for (const group of groupIds)
      if (marks.some((item) => item.level === (campus ? undefined : level) && markKinds[item.kind].group === group))
        legend.push({
          id: 'marks-' + group,
          label: markGroups[group].label,
          colour: groupColour(group, shell.mapDark),
          symbol: 'point',
        })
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
  const roomHeight = height - insets.top - mapHeader.top - above
  const column = following ? guideColumn(width - sideWidth - insets.left - insets.right, height) : 0
  // In landscape the two cards share one scroller. A new instruction starts with its cue.
  const guidePane = useRef<ScrollViewInstance>(null)
  function revealCue() {
    guidePane.current?.scrollTo({ y: 0, animated: false })
  }
  useLayoutEffect(revealCue, [index])
  const compact = following && (roomHeight < 570 || fontScale > 1.2)
  // Reserve the fit buttons and, on tall screens, the place row. Bound both cards so text can scroll
  // inside them without hiding the opposite card or the map between them.
  const toolsHeight = mapControlSize + 12 + (compact ? 0 : mapControlSize + mapHeader.gap)
  const cardSpace = Math.max(0, roomHeight - toolsHeight - Math.min(140, roomHeight * 0.2))
  // A comparison, an outage and a threshold can all be present in the same overview.
  const overviewSpace = Math.max(
    2 * mapControlSize,
    height - header - above - mapControlSize - 12 - Math.min(100, height * 0.12),
  )
  const drawingLeft = column ? sideWidth + insets.left + column : 0
  const cards = useMemo(
    () =>
      column
        ? { top: insets.top + mapHeader.top, bottom: above, left: drawingLeft - insets.right }
        : { top: header, bottom: footer },
    [column, insets.top, above, drawingLeft, insets.right, header, footer],
  )
  const padding = useMemo(
    () => ({
      top: Math.min(header + 24, height * 0.35),
      bottom: Math.min(footer + 40, height * 0.4),
      left: insets.left + sideWidth + 26,
      right: insets.right + 26,
    }),
    [header, footer, height, insets.left, insets.right, sideWidth],
  )
  useFollowing(c, cards, reduced)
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
  const pickMark = useLiveAction((id: string) => c.chooseMark(id))
  const hit = useLiveAction(async (target: FloorHit) => {
    if ('mark' in target) pickMark(target.mark.id)
    else if ('go' in target) c.showFloor(target.go)
    else if ('room' in target && target.storey === level) room(target.room)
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
      grounds: c.grounds,
      real,
      paths,
      labelsOff,
      buildingNotes: studied?.notes,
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
      marks,
      mark: mark?.id,
      pickMark,
      fills: floor ? fills : undefined,
      enter,
      path,
      visible: integrated,
      footer,
      padding,
      cards: following ? cards : undefined,
    })
  }, [
    publish,
    data,
    c.grounds,
    real,
    paths,
    labelsOff,
    studied?.notes,
    grades,
    trip,
    index,
    reset,
    reframe,
    following,
    cards,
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
    marks,
    mark,
    pickMark,
    fills,
  ])
  useLayoutEffect(() => () => publish(undefined), [publish])
  const cue = following ? (
    <ManeuverCard
      trip={trip}
      index={index}
      level={c.level}
      compact={compact}
      previewFloor={c.previewFloor}
      overview={() => c.show()}
    />
  ) : null
  const actions = <Footer c={c} study={study} compact={compact} revealCue={revealCue} />
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Only the separate visitor needs paper. The shared mesh sits on
          transparent pixels so every gesture still belongs to MapLibre. */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          !integrated && !!drawingLeft && { left: drawingLeft, right: insets.right },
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
            real,
            dark: shell.mapDark,
            theatre: c.theatre,
            selected: trip ? undefined : (mark?.id ?? number),
            following: index,
            marks: webMesh ? marks.flatMap(({ id, level: on }) => (on === level ? [id] : [])).join(' ') : undefined,
            fills: webMesh && fills ? JSON.stringify(fills) : undefined,
            labelsOff: left?.join(' '),
          }}
          rendered={async (floor) => c.setRendered(floor)}
          hit={hit}
          load={loadVisitor}
          loadDetails={loadDetails}
          loadGround={loadGround}
          loadSteps={loadSteps}
          place={c.place}
          walks={c.walksAsked}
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
      {integrated ? scaleBar : null}
      {c.drawing && c.facility ? (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            !!drawingLeft && { left: drawingLeft, right: insets.right },
            { backgroundColor: drawing.surface, opacity: facilityOpacity },
          ]}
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
            cards={following ? { top: Math.round(cards.top), bottom: Math.round(cards.bottom) } : undefined}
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
      {column ? (
        // One bounded column keeps both cards reachable even with large text or a long instruction.
        <ScrollView
          ref={guidePane}
          testID="indoor-guide-column"
          style={[
            ui.column,
            { width: column, left: sideWidth + insets.left, top: cards.top, bottom: above },
            sheetOpen && ui.hidden,
          ]}
          contentContainerStyle={ui.columnContents}
          pointerEvents={sheetOpen ? 'none' : 'auto'}
          accessibilityElementsHidden={sheetOpen}
          importantForAccessibility={sheetOpen ? 'no-hide-descendants' : 'auto'}
        >
          {cue}
          {actions}
        </ScrollView>
      ) : (
        <SafeAreaView
          edges={['top', 'left', 'right']}
          pointerEvents="box-none"
          style={[ui.top, { left: shell.sideWidth }]}
          onLayout={(e) => setHeader(e.nativeEvent.layout.height)}
        >
          {following ? (
            <ScrollView
              ref={guidePane}
              key={index}
              style={{ flexGrow: 0, maxHeight: cardSpace * 0.45 }}
              bounces={false}
            >
              {cue}
            </ScrollView>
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
          {!small && !compact ? (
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
      )}
      {data && !c.failure ? (
        <SafeAreaView
          edges={['left', 'right']}
          style={[ui.bottom, { bottom: above, left: shell.sideWidth }, sheetOpen && ui.hidden]}
          pointerEvents={sheetOpen ? 'none' : 'box-none'}
          accessibilityElementsHidden={sheetOpen}
          importantForAccessibility={sheetOpen ? 'no-hide-descendants' : 'auto'}
        >
          <View style={[ui.fit, (small || !!trip) && ui.across]} pointerEvents="box-none">
            <RoundButton label={campus ? 'Fit campus' : 'Fit floor'} symbol="area" onPress={c.fit} />
            {/* The credits stay within reach where the cards leave no room for the place's own row. */}
            {column || compact ? info.button(() => c.open('about')) : null}
            {campus && shell.fix ? (
              <RoundButton
                symbol="centre"
                label="Centre on me"
                onPress={() => shell.fix && shell.centre(shell.fix.lon, shell.fix.lat)}
              />
            ) : null}
          </View>
          {!column &&
            (trip ? (
              <ScrollView
                key={following ? 'step' : 'overview'}
                style={{ flexGrow: 0, maxHeight: following ? cardSpace * 0.55 : overviewSpace }}
                bounces={false}
                onLayout={(e) => setFooter(above + e.nativeEvent.layout.height)}
              >
                {actions}
              </ScrollView>
            ) : (
              <View
                onLayout={(e) => setFooter(above + e.nativeEvent.layout.height)}
                style={ui.group}
                pointerEvents="box-none"
              >
                {actions}
              </View>
            ))}
        </SafeAreaView>
      ) : null}
      <CampusSheet
        c={c}
        study={study}
        showAttribution={info.showAttribution}
        home={shell.home}
        makeDefault={shell.makeDefault}
        choices={choices}
        choose={shell.choose}
      />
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
  const { mode, level } = c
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
                onPress: () => c.showFloor(floor.level, floor.step),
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

function Footer({
  c,
  study,
  compact,
  revealCue,
}: {
  c: CampusController
  study: StudyTimes
  compact: boolean
  revealCue(): void
}) {
  const { trip, index, level, to, mode, mark, goal, tinted } = c
  const theme = useMapTheme()
  if (trip && index !== undefined)
    return (
      <TripCard
        compact={compact}
        trip={trip}
        index={index}
        name={trip.service?.destination ?? to?.name}
        revealCue={revealCue}
        steps={() => c.open('steps')}
        help={c.open}
        returnTrip={c.returnTrip}
        previous={() => c.show(index - 1)}
        next={() => (index === trip.steps.length - 1 ? c.end() : c.show(index + 1))}
      />
    )
  const here = c.here?.rows ?? []
  const room = mark?.name ?? to?.name ?? c.location?.number
  const booked = here.length === 1 && study.times ? studyOf(here[0]) : undefined
  // A path has no room to say more about.
  const known = !!mark || !!c.location || (!!to && !!levelOf(to))
  return trip ? (
    <Glass style={ui.card}>
      <View accessible accessibilityLiveRegion="polite">
        <Text style={{ color: theme.secondaryLabel, fontSize: 13 }}>
          {trip.guide[0].left.time + ' · ' + trip.distance + ' · ' + trip.steps.length + ' steps'}
        </Text>
        <Text style={{ color: theme.label, fontSize: 17, fontWeight: '600' }} numberOfLines={3}>
          {c.from?.name + ' → ' + (trip.service?.destination ?? to?.name)}
        </Text>
        {trip.detour ? <Text style={{ color: theme.label }}>{trip.detour}</Text> : null}
        {trip.alternative && trip.overview ? (
          <Text style={{ color: theme.secondaryLabel }}>
            {trip.alternative.current.outside +
              ' · ' +
              trip.alternative.current.via +
              '\nAlternative via ' +
              trip.alternative.via +
              '\n' +
              trip.alternative.detail}
          </Text>
        ) : null}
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
      {trip.alternative ? (
        <Host matchContents={{ vertical: true }}>
          <Button label={trip.alternative.label} variant="text" onPress={c.switchWalk} />
        </Host>
      ) : null}
      <TripActions>
        <Button label="Steps" variant="text" onPress={() => c.open('steps')} />
        <Button label="Start" variant="filled" onPress={() => c.show(0)} />
        <Button label="End" variant="text" onPress={c.end} />
      </TripActions>
    </Glass>
  ) : (
    <View pointerEvents="box-none" style={ui.group}>
      {tinted ? (
        <Chosen
          testID="indoor-colours"
          title={tinted === 'study' ? 'Library study rooms' : 'Rooms by walk to: ' + statTargets[tinted].toLowerCase()}
          words={
            tinted === 'study'
              ? study.times
                ? study.visit.note
                : study.failed
                  ? 'Live times are not available'
                  : 'Asking the library…'
              : c.avoids
                ? profileName.nosteps
                : 'Distances along the hallways'
          }
          hint={tinted === 'study' ? 'Opens the list of rooms' : 'Opens the walking distances'}
          clear="Show what the rooms are for"
          onPress={() => c.open(tinted === 'study' ? 'study' : 'walks')}
          onClear={c.clearTint}
        />
      ) : null}
      {mark || to || c.location ? (
        <Chosen
          testID="indoor-place"
          title={here.length === 1 ? here[0].name : room!}
          words={
            here.length === 1
              ? here[0].detail + (booked ? ' · ' + study.status(booked).text : '')
              : here.length
                ? here.map((row) => row.name).join(', ')
                : mark
                  ? mark.detail
                  : to
                    ? detail(to)
                    : placeDescription(c.location!, !!c.here?.way)
          }
          hint="Shows more about this place"
          clear="Clear place"
          onPress={known ? () => c.open('here') : undefined}
          onClear={c.end}
        />
      ) : null}
      {!isMainFloor(level) && mode !== 'campus' ? (
        <Notice text={accessNote(level.startsWith('14') ? '14' : '11')} />
      ) : null}
      <View style={ui.row}>
        {to || (mark && goal) ? <ActionButton symbol="place" label="Start here" onPress={c.startHere} /> : null}
        {mark && noDirections(mark.kind) ? null : (
          <ActionButton
            primary
            symbol="fit"
            label="Directions"
            onPress={() => (goal ? c.walkTo(goal) : c.open('directions'))}
          />
        )}
      </View>
    </View>
  )
}

/** What is on show over the map: a place, or what the rooms are coloured by. */
function Chosen(props: {
  testID: string
  title: string
  words: string
  hint: string
  clear: string
  onPress?(): void
  onClear(): void
}) {
  const theme = useMapTheme()
  return (
    <Glass style={[ui.row, ui.selected]}>
      <Pressable
        testID={props.testID}
        style={{ flex: 1 }}
        disabled={!props.onPress}
        accessibilityRole={props.onPress ? 'button' : 'text'}
        accessibilityHint={props.onPress ? props.hint : undefined}
        onPress={props.onPress}
      >
        <Text style={{ fontWeight: '600', fontSize: 16, color: theme.label }}>{props.title}</Text>
        <Text style={{ fontSize: 14, color: theme.secondaryLabel }} numberOfLines={2}>
          {props.words}
        </Text>
      </Pressable>
      <RoundButton symbol="cancel" label={props.clear} onPress={props.onClear} />
    </Glass>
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
  column: { position: 'absolute' },
  columnContents: { flexGrow: 1, justifyContent: 'space-between', gap: 8, paddingHorizontal: 8 },
  selected: { paddingLeft: 16, paddingRight: 5, paddingVertical: 5, borderRadius: 28 },
  card: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 24, gap: 8 },
  row: mapHeader.row,
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  loading: { flexDirection: 'row', gap: 10, alignItems: 'center', borderRadius: 20, padding: 12 },
  fit: { alignSelf: 'flex-end', gap: 8, marginBottom: 4 },
})
