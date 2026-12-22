import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { FieldGroup, ListItem, Switch, Text as FormText } from '@expo/ui'
import { GlassContainer } from 'expo-glass-effect'
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map,
  RasterDEMSource,
  RasterSource,
  type CameraRef,
} from '@maplibre/maplibre-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { TerrainCamera } from '@/lib/geo/terrainFraming'
import { skiLegend, hillView, skiHillPlace, panLimits, ROUTE_COLOR, type SkiItem } from '@/pages/dev-ski-hills/skiHill'
import { ActionButton, mapHeader, PackBar } from '../components/MapChrome'
import { FullScreen } from '../components/native/FullScreen'
import { Glass } from '../components/Glass'
import { Sheet, useSheetSearch } from '../components/native/Sheet'
import { SATELLITE_SOURCE } from '@/lib/geo/satellite'
import { uphillView } from '@/lib/geo/terrainFraming'
import { canRaiseTerrain, useNativeTerrain } from '../maps/useNativeTerrain'
import { elevationUri, standingForest } from './bundle'
import { Supporting } from '../components/native/Supporting'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { useLiveAction } from '../components/useLiveAction'
import { useReduceMotion } from '../components/useMapMotion'
import { useTheme } from '../components/theme'
import { CompactLegend } from '../maps/Legend'
import type { SkiSelection, SkiTool } from '@/pages/dev-ski-hills/fieldMap'
import type { Workspace } from '../maps/useMapWorkspace'
import { sizeLabel } from '../offline/area'
import { hills } from './catalogue'
import { OnlineSkiMap } from './OnlineSkiMap'
import { openRideFiles, removeRide, type RideSource } from './storage'
import { skiDem, skiElevation, skiRelief, trailCamera, trailMap, winterLayers, winterPaper } from './style'
import { details, skiProfile, SkiDetails, SkiMarker } from './SkiDetails'
import { SkiPlanner, useSkiPlanner } from './SkiPlanner'
import type { PlannedRide } from './loadRide'
import { RideScreen } from './RideScreen'
import { RIDE_DEFAULT_CONDITIONS, RIDE_ENGINES } from '@/pages/dev-ski-hills/rideEngines'
import { rendererInfo } from '@/lib/engines/catalogue'
import { preferRideEngine } from './rideControls'
import { RideWeather } from './RideSettings'
import { useHillOptions, useSkiTerrain, SkiTerrainControls, SkiTerrainLayers } from './SkiTerrain'
import { useHillForecast, SkiForecastControls, SkiForecastLayer } from './SkiForecast'
import { HillCredits } from './HillCredits'
import { RideButton } from '../components/native/RideButton'

type Props = Pick<Workspace, 'skiCopies' | 'refreshSki' | 'openSki'> & {
  hill: NonNullable<Workspace['ski']>
  close(): void
  tabHeight: number
  sideWidth: number
  active: boolean
}
export function SkiMap({ hill, skiCopies, refreshSki, openSki, close, tabHeight, sideWidth, active }: Props) {
  const { id } = hill
  // GeoJSONSource serializes object props on every render. Keep just the wire
  // representation of the full hill when sheets, filters or terrain change.
  const { data, items, destination, shapes } = useMemo(() => {
    const { shapes, ...hill } = trailMap(id)
    return { ...hill, shapes: JSON.stringify(shapes) }
  }, [id])
  const bounds = useMemo(() => {
    const [[west, south], [east, north]] = panLimits(data)
    return [west, south, east, north] as [number, number, number, number]
  }, [data])
  const files = useMemo(() => openRideFiles(id), [id])
  const { pack } = files
  const [satellite, showSatellite] = useState(false)
  const [preferEngine, setPreferEngine] = useState(preferRideEngine)
  const [conditions, changeConditions] = useState(RIDE_DEFAULT_CONDITIONS)
  const settings = useHillOptions(id)
  const { contours, terrainAnalysis } = settings.options
  const terrain = !!terrainAnalysis || settings.relief.on || (contours && !satellite)
  const planner = useSkiPlanner(files, items, terrain)
  const place = useMemo(() => skiHillPlace(data), [data])
  const overlays = useSkiTerrain(planner, settings, place, satellite)
  const forecast = useHillForecast(place)
  const { plan, path, show: showPlan } = planner
  const planned = !!path
  const legend = useMemo(() => skiLegend(data, planned), [data, planned])
  const planning = plan.open && !plan.picking
  const nextRide = useRef<PlannedRide | undefined>(undefined)
  const saved = skiCopies.some((h) => h.id === id)
  const camera = useRef<CameraRef>(null)
  // The React ref can be set before the native map has attached its camera.
  const [ready, setReady] = useState<string>()
  const [elevation, setElevation] = useState<{ id: string; uri: string | null }>()
  const [prefer3D, setPrefer3D] = useState(true)
  const [failedHill, setFailedHill] = useState<string>()
  const requested3D = useRef<string | undefined>(undefined)
  const [trees, showTrees] = useState(true)
  const forest = useCallback(() => standingForest(id), [id])
  useEffect(() => {
    let current = true
    setReady((previous) => (previous === id ? previous : undefined))
    setFailedHill(undefined)
    requested3D.current = undefined
    // The map is immediately usable even if the asset loader never returns.
    const timeout = setTimeout(() => finish(null), 8000)
    function finish(uri: string | null) {
      if (!current) return
      clearTimeout(timeout)
      current = false
      setElevation({ id, uri })
    }
    void elevationUri(id).then(finish, () => finish(null))
    return () => {
      current = false
      clearTimeout(timeout)
    }
  }, [id])
  const dem = useMemo(
    () => (elevation?.id === id ? (elevation.uri ? skiElevation(elevation.uri) : skiDem) : undefined),
    [id, elevation],
  )

  // The ride and the online tools own full-screen renderers. Release the
  // native map and wait for a fresh style before reattaching terrain on return.
  const [tool, setTool] = useState<SkiTool>()
  const [ride, start] = useState<{ run: string | null; source: RideSource; plan?: PlannedRide }>()
  const covered = !!(ride || tool)
  if (covered && ready !== undefined) setReady(undefined)
  const cameraReady = ready === id && !covered
  // Start locally even on unsupported devices. A failed default must never
  // open a network view over the trails without a request for 3D.
  const native3D = canRaiseTerrain && failedHill !== id && !(elevation?.id === id && !elevation.uri)
  const raised = prefer3D && native3D
  const { container, raised: terrainRaised } = useNativeTerrain(
    skiDem.id,
    cameraReady && dem ? id : undefined,
    raised ? destination.exaggeration : 0,
    {
      waitForGround: true,
      loadForest: trees && !satellite ? forest : undefined,
      onUnavailable: () => setFailedHill(id),
    },
  )
  const theme = useTheme()
  const reduced = useReduceMotion()
  const safe = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const [panel, show] = useState<'hills' | 'runs' | 'options' | 'details' | 'forecast' | null>(
    hill.downloads ? 'hills' : null,
  )
  const [names, setNames] = useState(true)
  const [relief, setRelief] = useState(true)
  const [selection, select] = useState<SkiItem>()
  useEffect(() => {
    if (requested3D.current !== id || (native3D && !terrainRaised)) return
    requested3D.current = undefined
    if (!native3D) setTool('map')
  }, [id, native3D, terrainRaised])
  function toggleTerrain() {
    if (!native3D) return setTool('map')
    requested3D.current = raised ? undefined : id
    setPrefer3D(!raised)
  }
  const pendingTool = useRef<SkiTool | undefined>(undefined)
  const returning = useRef<SkiSelection | undefined>(undefined)
  const profile = useMemo(
    () => (panel === 'details' && selection ? skiProfile(selection) : undefined),
    [panel, selection],
  )
  const [sheetTop, setSheetTop] = useState<number>()
  const moved = useRef(false)
  const lastView = useRef<TerrainCamera | undefined>(undefined)
  const resume = useRef<TerrainCamera | undefined>(undefined)

  const [footer, setFooter] = useState(80)
  const [query, search] = useState('')
  const value = useSheetSearch('')
  const queryText = query.trim().toLowerCase()
  const choices = useMemo(
    () => items.filter((i) => i.type !== 'boundary' && (i.title + ' ' + i.subtitle).toLowerCase().includes(queryText)),
    [items, queryText],
  )
  const bottom = Math.max(safe.bottom, tabHeight) + 8
  const left = sideWidth + safe.left + 12
  const right = safe.right + 12
  const top = safe.top + mapHeader.top
  const layers = useMemo(() => winterLayers(selection?.id, names), [selection?.id, names])
  const shading = useMemo(() => skiRelief(destination.shading, relief), [destination, relief])
  const headerBottom = top + 72
  const sheetInset =
    (planning || panel === 'details') && sheetTop && sheetTop - headerBottom >= 160 ? height - sheetTop : 0
  const frame = (item?: SkiItem, route: typeof path | null = path) =>
    trailCamera(
      route?.profile.line ?? item?.points ?? data.boundary,
      {
        width,
        height,
        insets: {
          top: headerBottom,
          left: left + 18,
          right: right + 18,
          bottom: Math.max(sheetInset, bottom + footer) + 16,
        },
      },
      terrainRaised
        ? {
            ...(route ? uphillView(route.profile.line) : item ? uphillView(item.points) : hillView(data)),
            exaggeration: destination.exaggeration,
          }
        : undefined,
    )
  const initial = frame(undefined, null)
  const lastPitch = useRef(0)
  function position(target: NonNullable<typeof initial>, animate = false) {
    const view = camera.current
    if (!cameraReady || !view) return
    // The iOS binding derives altitude from the previous pitch before
    // applying the next pitch. Set tilt first so the shared zoom survives.
    if (canRaiseTerrain && target.pitch !== lastPitch.current) {
      void view.setStop({ pitch: target.pitch, duration: 0 })
    }
    lastPitch.current = target.pitch
    if (animate && !reduced) view.flyTo({ ...target, duration: 420 })
    else view.jumpTo(target)
  }
  function focus(item?: SkiItem) {
    resume.current = undefined
    moved.current = false
    select(item)
    const target = frame(item, null)
    if (target) position(target, true)
  }
  useEffect(() => {
    if (covered) {
      // A manual pan has no run or route from which to reconstruct the view.
      resume.current = moved.current ? lastView.current : undefined
      lastPitch.current = 0
    }
  }, [covered])
  useEffect(() => {
    moved.current = false
  }, [terrainRaised, path, covered])
  useEffect(() => {
    if (!active) {
      show(null)
      showPlan(false)
    } else if (hill.downloads) show('hills')
  }, [active, hill, showPlan])
  const resetView = useLiveAction(() => {
    moved.current = false
    resume.current = undefined
    const fromMap = returning.current
    returning.current = undefined
    const item = fromMap?.hill === id ? items.find((i) => i.id === fromMap.item) : undefined
    select(item)
    search('')
    value.set('')
    lastPitch.current = 0
  })
  useEffect(resetView, [id, resetView])
  const reframe = useLiveAction(() => {
    if (!cameraReady || moved.current) return
    if (resume.current) {
      if (raised && !terrainRaised) return
      const saved = resume.current
      resume.current = undefined
      if (terrainRaised || !saved.pitch) {
        position(saved)
        moved.current = true
        return
      }
    }
    const target = frame(selection)
    if (target) position(target)
  })
  useEffect(reframe, [
    path,
    raised,
    terrainRaised,
    cameraReady,
    width,
    height,
    left,
    right,
    top,
    bottom,
    footer,
    sheetInset,
    reframe,
  ])
  function forecastTap(point: [number, number]) {
    if (panel || planning || plan.picking) return
    const area = forecast.at(point)
    if (!area) return
    select(undefined)
    forecast.choose(area)
    show('forecast')
  }
  function closePanel() {
    if (panel === 'forecast' || panel === 'options') forecast.choose(null)
    show(null)
    if (hill.downloads) openSki(id)
  }
  function openFromOptions(next: SkiTool) {
    // Wait for the platform sheet to finish dismissing before presenting a modal.
    pendingTool.current = next
    closePanel()
  }
  function returnToTrails(next: SkiSelection) {
    setTool(undefined)
    if (next.hill !== id) {
      returning.current = next
      openSki(next.hill)
    } else if (next.item !== selection?.id) {
      focus(items.find((item) => item.id === next.item))
    }
  }
  const rideHere = () => start({ run: selection?.type === 'run' ? selection.id : null, source: 'bundled' })
  function confirmRemove() {
    Alert.alert(
      'Remove the old download for ' + destination.name + '?',
      'This frees ' + sizeLabel(pack.bytes) + '. The map and ride are now included in Field.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            try {
              removeRide(id)
              refreshSki()
            } catch {
              Alert.alert('Could not remove this download.')
            }
          },
        },
      ],
    )
  }
  if (tool) return <OnlineSkiMap initial={{ hill: id, item: selection?.id }} tool={tool} close={returnToTrails} />
  if (ride)
    return (
      <RideScreen
        place={place}
        {...ride}
        files={files}
        preferEngine={preferEngine}
        conditions={conditions}
        changeConditions={changeConditions}
        close={() => start(undefined)}
      />
    )
  const action = selection?.type === 'run' ? 'Ride this run' : 'Free ride'
  const dimension = raised ? '2D' : '3D'
  const terrainAction = width - left - right < 350 ? dimension : dimension + (native3D ? ' map' : ' online')
  return (
    <FullScreen onClose={panel ? closePanel : close}>
      <View collapsable={false} style={StyleSheet.absoluteFill} ref={container}>
        <Map
          key={id}
          mapStyle={winterPaper}
          onPress={({ nativeEvent }) => {
            if (plan.picking) plan.pick(...nativeEvent.lngLat)
            else forecastTap(nativeEvent.lngLat)
          }}
          onRegionDidChange={({ nativeEvent: { center, zoom, pitch, bearing } }) => {
            lastPitch.current = pitch
            lastView.current = { center, zoom, pitch, bearing }
          }}
          onRegionWillChange={({ nativeEvent }) => {
            if (nativeEvent.userInteraction) {
              resume.current = undefined
              moved.current = true
            }
          }}
          onDidFinishLoadingStyle={() => setReady(id)}
          onDidFailLoadingMap={() => setFailedHill(id)}
          style={StyleSheet.absoluteFill}
          logo={false}
          compass={false}
          attribution={false}
          touchPitch={terrainRaised}
          touchRotate={terrainRaised}
          scaleBar={false}
        >
          <Camera
            ref={camera}
            initialViewState={initial ?? undefined}
            maxBounds={bounds}
            minZoom={Math.max(5, (initial?.zoom ?? 8) - 1)}
            maxZoom={19}
          />

          <GeoJSONSource
            id="ski-trails"
            data={shapes}
            onPress={(event) => {
              event.stopPropagation()
              if (plan.picking) {
                plan.pick(...event.nativeEvent.lngLat)
                return
              }
              const hit = event.nativeEvent.features.find((feature) => feature.properties?.id)
              const item = items.find((i) => i.id === hit?.properties?.id)
              if (item) focus(item)
              else forecastTap(event.nativeEvent.lngLat)
            }}
          >
            {layers.map((layer) => (
              <Layer key={layer.id} {...layer} />
            ))}
          </GeoJSONSource>
          {dem && (
            <RasterDEMSource {...dem}>
              <Layer {...shading} beforeId="ski-woods" />
            </RasterDEMSource>
          )}
          {satellite && (
            <RasterSource id="ski-imagery" {...SATELLITE_SOURCE}>
              <Layer id="ski-satellite" type="raster" beforeId="ski-area" />
            </RasterSource>
          )}
          <SkiTerrainLayers state={overlays} />
          <SkiForecastLayer state={forecast} />
          {path && (
            <GeoJSONSource id="ski-route" data={path.shape}>
              <Layer id="ski-route-halo" type="line" paint={{ 'line-color': 'white', 'line-width': 9 }} />
              <Layer id="ski-route-line" type="line" paint={{ 'line-color': ROUTE_COLOR, 'line-width': 5 }} />
            </GeoJSONSource>
          )}
          {plan.drawnRoute && (
            <GeoJSONSource id="ski-route-ends" data={planner.ends}>
              <Layer
                id="ski-route-ends"
                type="circle"
                paint={{
                  'circle-radius': 8,
                  'circle-color': ['get', 'color'],
                  'circle-stroke-color': '#fff',
                  'circle-stroke-width': 2.5,
                }}
              />
            </GeoJSONSource>
          )}
          {path && <SkiMarker profile={path.profile} />}
          {profile && <SkiMarker profile={profile} />}
        </Map>
      </View>
      <View pointerEvents="box-none" style={{ position: 'absolute', left, right, top, gap: mapHeader.gap }}>
        <GlassContainer spacing={0} style={mapHeader.row}>
          <RideButton action="cancel" label="Close ski hills" onPress={close} />
          <View style={{ flex: 1 }}>
            <PackBar title={destination.name} subtitle={destination.place} onPress={() => show('hills')} />
          </View>
          <RideButton action="search" label="Find runs and lifts" onPress={() => show('runs')} />
        </GlassContainer>
        <View
          style={{ ...mapHeader.row, alignItems: 'flex-start', justifyContent: 'space-between' }}
          pointerEvents="box-none"
        >
          <CompactLegend
            testID="ski-legend"
            label="Ski map legend"
            sections={[
              { title: 'Avalanche Canada', entries: forecast.entries },
              { title: 'Terrain', entries: overlays.entries },
              ...legend,
            ]}
            maxHeight={Math.max(64, height - bottom - top - footer - 190)}
          />
          <GlassContainer spacing={0} style={{ gap: mapHeader.gap }}>
            <RideButton
              action="area"
              label="Show whole hill"
              onPress={() => {
                closePanel()
                focus()
              }}
            />
            <RideButton action="options" label="Map options and credits" onPress={() => show('options')} />
          </GlassContainer>
        </View>
      </View>
      <View
        pointerEvents="box-none"
        onLayout={(e) => setFooter(e.nativeEvent.layout.height)}
        style={{ position: 'absolute', bottom, left, right, gap: 8, alignItems: 'center' }}
      >
        {forecast.enabled && (
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Read the forecast for this hill"
            onPress={() => show('forecast')}
          >
            <Glass style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14 }}>
              <Text style={{ color: theme.label, textAlign: 'center', fontSize: 13 }}>
                {(forecast.name || 'Avalanche Canada') + ' · ' + forecast.note}
              </Text>
            </Glass>
          </Pressable>
        )}
        {satellite && (
          <Glass style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 9 }}>
            <Text style={{ fontSize: 11, color: theme.label, textAlign: 'center' }}>
              {SATELLITE_SOURCE.attribution}
            </Text>
          </Glass>
        )}
        {plan.picking ? (
          <Glass style={{ padding: 10, borderRadius: 18 }}>
            <Text style={{ color: theme.label }}>Tap the map to set the {plan.picking}</Text>
          </Glass>
        ) : (
          selection && (
            <Pressable
              testID="ski-details"
              accessibilityRole="button"
              accessibilityLabel={selection.title + ', ' + details(selection) + ', show details'}
              onPress={() => show('details')}
              style={{ maxWidth: '100%' }}
            >
              <Glass
                interactive
                style={{ padding: 12, gap: 12, borderRadius: 18, flexDirection: 'row', alignItems: 'center' }}
              >
                <View style={{ flexShrink: 1, gap: 4 }}>
                  <Text style={{ color: theme.label, fontSize: 17, fontWeight: '600' }} numberOfLines={2}>
                    {selection.title}
                  </Text>
                  <Text style={{ color: theme.secondaryLabel, fontSize: 14 }}>{details(selection)}</Text>
                </View>
                <RowIcon name={selection.type === 'area' ? ROW_ICONS.forward : ROW_ICONS.chart} />
              </Glass>
            </Pressable>
          )
        )}
        {plan.picking ? (
          <ActionButton symbol="cancel" label="Back to route" onPress={() => plan.setPicking(null)} />
        ) : (
          <GlassContainer spacing={0} style={mapHeader.row}>
            <ActionButton symbol="list" label="Trails" onPress={() => show('runs')} />
            <ActionButton symbol="terrain" testID="ski-3d" label={terrainAction} onPress={toggleTerrain} />
            <ActionButton primary testID="ski-ride" symbol="ski" label={action} onPress={rideHere} />
          </GlassContainer>
        )}
      </View>
      <Sheet
        visible={planning}
        title="Plan a route"
        compactHeight={400}
        onRest={setSheetTop}
        onClose={() => showPlan(false)}
        onDismiss={() => {
          const planned = nextRide.current
          nextRide.current = undefined
          if (planned) start({ run: null, source: 'bundled', plan: planned })
        }}
      >
        <SkiPlanner
          state={planner}
          ride={(value) => {
            nextRide.current = value
            showPlan(false)
          }}
          select={(item) => {
            showPlan(false)
            focus(items.find((i) => i.id === item))
          }}
        />
      </Sheet>
      <Sheet
        visible={panel === 'details' && !!selection}
        title={selection?.title ?? 'Trail details'}
        onClose={closePanel}
        onRest={setSheetTop}
        containerColor={theme.card}
        compactHeight={370}
      >
        {selection && <SkiDetails item={selection} items={items} hill={data} profile={profile} select={focus} />}
      </Sheet>
      <Sheet visible={panel === 'forecast'} title="Avalanche forecast" onClose={closePanel}>
        <SkiForecastControls state={forecast} full />
      </Sheet>
      <Sheet
        visible={panel === 'options'}
        title="Map options"
        onClose={closePanel}
        onDismiss={() => {
          if (pendingTool.current === 'plan') {
            select(undefined)
            showPlan(true)
          } else if (pendingTool.current) setTool(pendingTool.current)
          pendingTool.current = undefined
        }}
      >
        <FieldGroup.Section title={destination.name}>
          <Switch testID="ski-satellite" label="Satellite imagery" value={satellite} onValueChange={showSatellite} />
          <ListItem
            testID="ski-plan"
            onPress={() => openFromOptions('plan')}
            supportingText={<Supporting>Connect runs and lifts, see the profile and ride your route</Supporting>}
          >
            Plan a route
          </ListItem>
          {native3D && !satellite && <Switch label="Standing trees in 3D" value={trees} onValueChange={showTrees} />}
          <Switch label="Terrain shading" value={relief} onValueChange={setRelief} />
          <Switch label="Run and lift names" value={names} onValueChange={setNames} />
          <FieldGroup.SectionFooter>
            <FormText>Satellite imagery and labels use the internet. Zoom in for names.</FormText>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
        <SkiTerrainControls state={overlays} satellite={satellite} />
        <SkiForecastControls state={forecast} />
        {preferRideEngine && (
          <FieldGroup.Section title="Free Ride renderer">
            <Switch
              testID="ski-engine"
              label={'Prefer ' + rendererInfo(RIDE_ENGINES[0]).label}
              value={preferEngine}
              onValueChange={setPreferEngine}
            />
            <FieldGroup.SectionFooter>
              <FormText>
                Applies to your next ride. Three.js runs locally when this is off or the online renderer is unavailable.
              </FormText>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        )}
        <RideWeather conditions={conditions} changeConditions={changeConditions} />
        <FieldGroup.Section title="Online alternatives">
          <ListItem
            leading={<RowIcon name={ROW_ICONS.online} />}
            supportingText={<Supporting>Explore the online trail map and alternative terrain coverage</Supporting>}
            onPress={() => openFromOptions('map')}
          >
            Full online map
          </ListItem>
          <ListItem testID="ski-online-ride" onPress={() => openFromOptions('ride')}>
            Online ride
          </ListItem>
        </FieldGroup.Section>
        <FieldGroup.Section title="Online layers">
          <ListItem
            onPress={() =>
              void Linking.openURL('https://mapterhorn.com/attribution').catch(() =>
                Alert.alert('Could not open the source'),
              )
            }
          >
            Terrain © Mapterhorn
          </ListItem>
          <ListItem
            onPress={() =>
              void Linking.openURL('https://openfreemap.org/').catch(() => Alert.alert('Could not open the source'))
            }
          >
            Fonts from OpenFreeMap
          </ListItem>
        </FieldGroup.Section>
        <HillCredits id={id} />
      </Sheet>
      <Sheet visible={panel === 'hills'} title="Ski Hills" onClose={closePanel}>
        <FieldGroup.Section title="Choose a hill">
          {hills.map((h) => (
            <ListItem
              key={h.id}
              testID={'ski-hill-' + h.id}
              leading={<RowIcon name={h.id === id ? ROW_ICONS.selected : ROW_ICONS.trail} />}
              supportingText={<Supporting>{h.place + ' · Included'}</Supporting>}
              onPress={() => {
                if (!hill.downloads) show(null)
                openSki(h.id, hill.downloads)
              }}
            >
              {h.name}
            </ListItem>
          ))}
        </FieldGroup.Section>
        <FieldGroup.Section title={destination.name}>
          <FormText>{data.runs.length + ' runs · ' + data.lifts.length + ' lifts'}</FormText>
          {saved && (
            <ListItem
              testID="ski-remove"
              leading={<RowIcon name={ROW_ICONS.offline} />}
              onPress={confirmRemove}
              supportingText={<Supporting>{sizeLabel(pack.bytes) + ' · Already included in Field'}</Supporting>}
            >
              Remove old download
            </ListItem>
          )}
          <FieldGroup.SectionFooter>
            <FormText>
              {'The trail map, terrain and ride are included. OpenStreetMap contributors (ODbL) · ' +
                data.osmDate +
                '. Terrain and trees © NRCan. Check local signs for closures.'}
            </FormText>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      </Sheet>
      <Sheet
        visible={panel === 'runs'}
        title="Runs and lifts"
        onClose={closePanel}
        search={{ value, hasText: !!query, prompt: 'Search names or difficulty', onChange: search }}
      >
        <FieldGroup.Section title={destination.name}>
          {!choices.length && <FormText>No matching trails or lifts.</FormText>}
          {choices.map((item) => (
            <ListItem
              key={item.id}
              testID={'ski-' + item.id}
              supportingText={<Supporting>{details(item)}</Supporting>}
              onPress={() => {
                closePanel()
                focus(item)
              }}
            >
              {item.title}
            </ListItem>
          ))}
        </FieldGroup.Section>
      </Sheet>
    </FullScreen>
  )
}
