import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { FieldGroup, ListItem, Switch, Text as FormText } from '@expo/ui'
import {
  Camera,
  GeoJSONSource,
  Images,
  ImageSource,
  Layer,
  Map,
  RasterDEMSource,
  RasterSource,
  VectorSource,
  type CameraRef,
} from '@maplibre/maplibre-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { TerrainCamera } from '@/lib/geo/terrainFraming'
import { skiLegend, hillView, skiHillPlace, panLimits, ROUTE_COLOR, type SkiItem } from '@/pages/dev-ski-hills/skiHill'
import { ActionButton, mapHeader, PackBar, RoundButton } from '../components/MapChrome'
import { FullScreen } from '../components/native/FullScreen'
import { Glass } from '../components/Glass'
import { Sheet, useSheetSearch } from '../components/native/Sheet'
import { SATELLITE_SOURCE } from '@/lib/geo/satellite'
import { uphillView } from '@/lib/geo/terrainFraming'
import { canRaiseTerrain, useNativeTerrain } from '../maps/useNativeTerrain'
import { bundledGlyphs, prepareGlyphs } from '../maps/bundledGlyphs'
import { reportDate } from '@/pages/dev-ski-hills/runReport'
import { NO_GO } from '@/pages/dev-ski-hills/badgePaths'
import { AROUND, AROUND_URL, aroundLayers } from './around'
import { streetCreditLinks } from '../basemap/styles'
import { hillCover, mapSigns, standingForest } from './scenery'
import { Supporting } from '../components/native/Supporting'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { useLiveAction } from '../components/useLiveAction'
import { PROFILE_SHEET_HEIGHT } from '../components/ProfileSummary'
import { useReduceMotion } from '../components/useMapMotion'
import { MapDark, useMapTheme, useSurfaceTheme } from '../components/theme'
import { CompactLegend } from '../maps/Legend'
import type { SkiSelection, SkiTool } from '@/pages/dev-ski-hills/fieldMap'
import type { Workspace } from '../maps/useMapWorkspace'
import { hasRide, skiDestinations } from '@/pages/dev-ski-hills/skiDestinations'
import { skiSettings, type ChooseSki, type SkiChoices } from './choices'
import { HillsSheet } from './HillsSheet'
import { useHill, type OpenHill } from './useHill'
import type { SkiId } from './catalogue'
import { OnlineSkiMap } from './OnlineSkiMap'
import {
  ONLINE_GLYPHS,
  skiDem,
  skiElevation,
  skiRelief,
  snowLayer,
  trailCamera,
  trailMap,
  winterLayers,
  winterPaper,
} from './style'
import { WINTER, WINTER_NIGHT } from '@/pages/dev-ski-hills/winterStyle'
import { details, skiProfile, SkiDetails, SkiMarker } from './SkiDetails'
import { SkiPlanner, useSkiPlanner } from './SkiPlanner'
import type { PlannedRide } from './loadRide'
import { RideScreen } from './RideScreen'
import { RIDE_ENGINES } from '@/pages/dev-ski-hills/rideEngines'
import { rendererInfo } from '@/lib/engines/catalogue'
import { preferRideEngine } from './rideControls'
import { RideWeather } from './RideSettings'
import { useHillOptions, useSkiTerrain, SkiTerrainControls, SkiTerrainLayers } from './SkiTerrain'
import { useHillForecast, SkiForecastControls, SkiForecastLayer } from './SkiForecast'
import { HillCredits } from './HillCredits'

/** Terrain tiles from the website, over a slow mobile connection. */
const ONLINE_GROUND_MS = 20000

type Props = Pick<Workspace, 'skiFiles' | 'openSki'> & {
  previewOriginal(): void
  hill: NonNullable<Workspace['ski']>
  close(): void
  tabHeight: number
  sideWidth: number
  active: boolean
  /** The map's own appearance, which the phone's menus need not share. */
  dark: boolean
  /** What the person chose on earlier visits. */
  choices?: SkiChoices
  choose: ChooseSki
}

/** Nordic terrain and conditions live on the hosted map. The site publishes no downhill files for them. */
export function SkiMap(props: Props) {
  const { id } = props.hill
  if (!hasRide(id))
    return (
      <MapDark value={undefined}>
        <OnlineSkiMap
          initial={{ hill: id }}
          tool="conditions"
          close={({ hill }) => (hasRide(hill) ? props.openSki(hill) : props.close())}
        />
      </MapDark>
    )
  return <DownhillMap {...props} hill={{ ...props.hill, id }} />
}

type DownhillProps = Props & { hill: { id: SkiId } }

/** The first map of all waits a moment for its bundled lettering to be put in place. */
function useGlyphs() {
  const [glyphs, setGlyphs] = useState(bundledGlyphs)
  useEffect(() => {
    if (glyphs) return
    // Online lettering rather than no map, if the files cannot be written.
    const giveUp = setTimeout(() => setGlyphs(ONLINE_GLYPHS), 3000)
    void prepareGlyphs().then(setGlyphs, () => setGlyphs(ONLINE_GLYPHS))
    return () => clearTimeout(giveUp)
  }, [glyphs])
  return glyphs
}

/** Opens the hill, from its saved copy or the website, and keeps the list of hills over whatever is showing. */
function DownhillMap(props: DownhillProps) {
  const { hill, skiFiles, openSki, active, choose: keep } = props
  const glyphs = useGlyphs()
  const [busy, setBusy] = useState(false)
  const [listed, list] = useState(hill.downloads)
  const saved = skiFiles.copies.find((copy) => copy.id === hill.id)?.version
  const { hill: open, error, retry } = useHill(hill.id, saved, busy)
  // Shown at once; the phone's own copy of the choices follows when it has been written.
  const [choices, setChoices] = useState(props.choices ?? {})
  const choose = useCallback<ChooseSki>(
    (edit) => {
      setChoices(edit)
      keep(edit)
    },
    [keep],
  )
  // What the online map had selected on another hill, for when that hill has opened.
  const arriving = useRef<SkiSelection | undefined>(undefined)
  useEffect(() => list(active && hill.downloads), [active, hill])
  function closeList() {
    list(false)
    if (hill.downloads) openSki(hill.id)
  }
  return (
    <>
      {open && glyphs ? (
        <HillMap
          {...props}
          key={hill.id}
          open={open}
          glyphs={glyphs}
          choices={choices}
          choose={choose}
          arriving={arriving}
          setBusy={setBusy}
          listed={listed}
          list={() => list(true)}
          closeList={closeList}
        />
      ) : (
        <OpeningHill
          {...props}
          id={hill.id}
          error={error}
          retry={retry}
          list={() => list(true)}
          close={listed ? closeList : props.close}
        />
      )}
      <HillsSheet
        id={hill.id}
        open={open}
        copies={skiFiles}
        visible={listed}
        close={closeList}
        choose={(id) => {
          if (!hill.downloads) list(false)
          openSki(id, hill.downloads)
        }}
        openOnline={(id) => openSki(id)}
      />
    </>
  )
}

function OpeningHill({
  id,
  error,
  retry,
  dark,
  close,
  list,
  skiFiles,
  openSki,
  sideWidth,
  tabHeight,
}: Props & { id: SkiId; error?: string; retry(): void; list(): void }) {
  const { name, place } = skiDestinations[id]
  const safe = useSafeAreaInsets()
  const inset = { left: sideWidth + safe.left + 12, right: safe.right + 12 }
  return (
    <FullScreen dark={dark} onClose={close}>
      <View
        style={{
          ...StyleSheet.absoluteFill,
          backgroundColor: (dark ? WINTER_NIGHT : WINTER).snow,
          paddingTop: safe.top + mapHeader.top,
          paddingBottom: Math.max(safe.bottom, tabHeight) + 8,
          paddingLeft: inset.left,
          paddingRight: inset.right,
        }}
      >
        <View style={mapHeader.row}>
          <RoundButton symbol="cancel" label="Close ski hills" onPress={close} />
          <View style={{ flex: 1 }}>
            <PackBar title={name} subtitle={place} onPress={list} />
          </View>
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 20 }}>
          <OpeningStatus name={name} error={error} />
          {error && (
            <>
              <ActionButton primary symbol="retry" label="Try again" onPress={retry} />
              {skiFiles.copies
                .filter((copy) => copy.id !== id)
                .map((copy) => (
                  <ActionButton
                    key={copy.id}
                    symbol="ski"
                    label={copy.name + ' · Offline'}
                    onPress={() => openSki(copy.id)}
                  />
                ))}
            </>
          )}
        </View>
      </View>
    </FullScreen>
  )
}

function OpeningStatus({ name, error }: { name: string; error?: string }) {
  const theme = useMapTheme()
  if (!error)
    return (
      <>
        <ActivityIndicator color={theme.tint} />
        <Text style={{ color: theme.label }}>{'Opening ' + name + '…'}</Text>
      </>
    )
  return (
    <>
      <Text testID="ski-failed" style={{ color: theme.label, fontSize: 17, fontWeight: '600', textAlign: 'center' }}>
        {'Could not open ' + name}
      </Text>
      <Text style={{ color: theme.secondaryLabel, textAlign: 'center' }}>
        {error + ' Hills open from the internet unless you save them for offline.'}
      </Text>
    </>
  )
}

function HillMap({
  hill,
  open,
  previewOriginal,
  openSki,
  close,
  tabHeight,
  sideWidth,
  active,
  dark,
  glyphs,
  choices,
  choose,
  arriving,
  setBusy,
  listed,
  list,
  closeList,
}: Omit<DownhillProps, 'choices'> & {
  open: OpenHill
  glyphs: string
  choices: SkiChoices
  arriving: RefObject<SkiSelection | undefined>
  setBusy(busy: boolean): void
  listed: boolean
  list(): void
  closeList(): void
}) {
  const { id } = hill
  const { files, content } = open
  // A hill saved while it is open changes to its own copy, on a fresh map: MapLibre keeps tiles by address.
  const view = id + (files.elevation ?? '')
  const palette = dark ? WINTER_NIGHT : WINTER
  // The first paint is already the right colour. After that only `snowLayer` changes.
  const [paper] = useState(() => winterPaper(palette, glyphs))
  // GeoJSONSource serializes object props on every render. Keep just the wire
  // representation of the full hill when sheets, filters or terrain change.
  const { data, items, destination, report, shapes } = useMemo(() => {
    const { shapes, ...hill } = trailMap(id, content)
    return { ...hill, shapes: JSON.stringify(shapes) }
  }, [id, content])
  const bounds = useMemo(() => {
    const [[west, south], [east, north]] = panLimits(data)
    return [west, south, east, north] as [number, number, number, number]
  }, [data])
  const { satellite, engine, conditions, trees, names, shading: relief, surroundings, avalanche } = skiSettings(choices)
  const preferEngine = preferRideEngine && engine
  const pick = (next: Partial<SkiChoices>) => choose((now) => ({ ...now, ...next }))
  const changeConditions = (next: typeof conditions) => pick({ conditions: next })
  const settings = useHillOptions(id, choices, choose)
  const { contours, terrainAnalysis } = settings.options
  // The contours read the planner's ground. Open it once the hill has been drawn, not before.
  const [settled, setSettled] = useState<string>()
  const terrain = !!terrainAnalysis || settings.relief.on || (contours && !satellite && settled === view)
  const planner = useSkiPlanner(files, items, terrain, hill.shared)
  const place = useMemo(() => skiHillPlace(data), [data])
  const overlays = useSkiTerrain(planner, settings, place, satellite, palette)
  const forecast = useHillForecast(place, avalanche, (on) => pick({ avalanche: on }))
  const { plan, path, show: showPlan } = planner
  const planned = !!path
  const legend = useMemo(() => {
    const [difficulty, features] = skiLegend(data, planned)
    if (!report) return [difficulty, features]
    const closed = { label: 'Closed on ' + reportDate(report), color: NO_GO.color, symbol: 'no-go' as const }
    return [{ ...difficulty, entries: [...difficulty.entries, closed] }, features]
  }, [data, planned, report])
  const planning = plan.open && !plan.picking
  const nextRide = useRef<PlannedRide | undefined>(undefined)
  const camera = useRef<CameraRef>(null)
  // The React ref can be set before the native map has attached its camera.
  const [ready, setReady] = useState<string>()
  const [prefer3D, setPrefer3D] = useState(true)
  const [failedHill, setFailedHill] = useState<string>()
  const requested3D = useRef<string | undefined>(undefined)
  const forest = useCallback(() => standingForest(files, dark), [files, dark])
  useEffect(() => {
    setFailedHill(undefined)
    requested3D.current = undefined
  }, [view])
  // A saved hill has its own ground. Online, the shape of the land comes from the website's terrain.
  const dem = useMemo(() => (files.elevation ? skiElevation(files.elevation) : skiDem), [files])

  // The ride and the online tools own full-screen renderers. Release the
  // native map and wait for a fresh style before reattaching terrain on return.
  const [tool, setTool] = useState<SkiTool>()
  const [ride, start] = useState<{ run: string | null; plan?: PlannedRide }>()
  const covered = !!(ride || tool)
  if (covered && ready !== undefined) setReady(undefined)
  const cameraReady = ready === view && !covered
  // Start locally even on unsupported devices. A failed default must never
  // open a network view over the trails without a request for 3D.
  const native3D = canRaiseTerrain && failedHill !== view
  const raised = prefer3D && native3D
  const { container, raised: terrainRaised } = useNativeTerrain(
    skiDem.id,
    cameraReady ? view : undefined,
    raised ? destination.exaggeration : 0,
    {
      waitForGround: true,
      patience: files.offline ? undefined : ONLINE_GROUND_MS,
      loadForest: trees && !satellite ? forest : undefined,
      onUnavailable: () => {
        // A slow connection can be tried again. A second failure, or one on the phone, goes to the online map.
        if (files.offline || requested3D.current === view) setFailedHill(view)
        else setPrefer3D(false)
      },
    },
  )
  const drawn = cameraReady && (terrainRaised || !raised)
  useEffect(() => {
    if (!drawn) return
    const timer = setTimeout(() => setSettled(view), 700)
    return () => clearTimeout(timer)
  }, [drawn, view])
  const [cover, setCover] = useState<{ files: typeof files } & Awaited<ReturnType<typeof hillCover>>>()
  useEffect(() => {
    let current = true
    // Without the picture the hill keeps its mapped woods.
    void hillCover(files).then(
      (value) => current && setCover({ files, ...value }),
      () => {},
    )
    return () => {
      current = false
    }
  }, [files])
  const mapTheme = useSurfaceTheme(dark)
  const reduced = useReduceMotion()
  const safe = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const [panel, show] = useState<'runs' | 'options' | 'details' | 'forecast' | null>(null)
  const [selection, select] = useState<SkiItem>()
  useEffect(() => {
    if (requested3D.current !== view || (native3D && !terrainRaised)) return
    requested3D.current = undefined
    if (!native3D) setTool('map')
  }, [view, native3D, terrainRaised])
  function toggleTerrain() {
    if (!native3D) return setTool('map')
    requested3D.current = raised ? undefined : view
    setPrefer3D(!raised)
  }
  const pendingTool = useRef<SkiTool | undefined>(undefined)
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
  const found = useMemo(
    () => items.filter((i) => i.type !== 'boundary' && (i.title + ' ' + i.subtitle).toLowerCase().includes(queryText)),
    [items, queryText],
  )
  const bottom = Math.max(safe.bottom, tabHeight) + 8
  const left = sideWidth + safe.left + 12
  const right = safe.right + 12
  const top = safe.top + mapHeader.top
  const layers = useMemo(
    () => winterLayers(data, selection?.id, names, palette, destination.boundarySign),
    [data, selection?.id, names, palette, destination],
  )
  const around = useMemo(() => aroundLayers(surroundings && !satellite, palette), [surroundings, satellite, palette])
  const shading = useMemo(() => skiRelief(destination.shading, relief, palette), [destination, relief, palette])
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
  // The saved copy takes over only while the map itself is in view and still.
  const engaged = covered || planning || !!plan.picking || !!panel
  useEffect(() => {
    setBusy(engaged)
    return () => setBusy(false)
  }, [engaged, setBusy])
  const [drawnView, setDrawnView] = useState(view)
  if (drawnView !== view) {
    setDrawnView(view)
    setReady(undefined)
  }
  useEffect(() => {
    // The fresh map opens where the last one was left.
    return () => {
      resume.current = moved.current ? lastView.current : undefined
      lastPitch.current = 0
    }
  }, [view])
  useEffect(() => {
    moved.current = false
  }, [terrainRaised, path, covered])
  useEffect(() => {
    if (active) return
    show(null)
    showPlan(false)
  }, [active, showPlan])
  const resetView = useLiveAction(() => {
    moved.current = false
    resume.current = undefined
    const fromMap = arriving.current
    arriving.current = undefined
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
  }
  function openList() {
    closePanel()
    list()
  }
  function openFromSheet(next: SkiTool) {
    // Wait for the platform sheet to finish dismissing before presenting a modal.
    pendingTool.current = next
    closePanel()
  }
  function presentTool() {
    const next = pendingTool.current
    pendingTool.current = undefined
    if (next === 'plan') {
      select(undefined)
      showPlan(true)
    } else if (next) setTool(next)
  }
  function returnToTrails(next: SkiSelection) {
    setTool(undefined)
    if (!hasRide(next.hill)) return
    if (next.hill !== id) {
      arriving.current = next
      openSki(next.hill)
    } else if (next.item !== selection?.id) {
      focus(items.find((item) => item.id === next.item))
    }
  }
  const rideHere = () => start({ run: selection?.type === 'run' ? selection.id : null })
  // Both cover the map with a page of their own.
  if (tool)
    return (
      <MapDark value={undefined}>
        <OnlineSkiMap initial={{ hill: id, item: selection?.id }} tool={tool} close={returnToTrails} />
      </MapDark>
    )
  if (ride)
    return (
      <MapDark value={undefined}>
        <RideScreen
          place={place}
          {...ride}
          files={files}
          credits={content.credits}
          preferEngine={preferEngine}
          conditions={conditions}
          changeConditions={changeConditions}
          close={() => start(undefined)}
        />
      </MapDark>
    )
  const sheetOpen = (panel === 'details' ? !!selection : !!panel) || planning || listed
  const action = selection?.type === 'run' ? 'Ride this run' : 'Free ride'
  const dimension = raised ? '2D' : '3D'
  const terrainAction = width - left - right < 350 ? dimension : dimension + (native3D ? ' map' : ' online')
  return (
    <FullScreen dark={dark} onClose={panel ? closePanel : listed ? closeList : close}>
      <View collapsable={false} style={StyleSheet.absoluteFill} ref={container}>
        <Map
          key={view}
          mapStyle={paper}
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
          onDidFinishLoadingStyle={() => setReady(view)}
          onDidFailLoadingMap={() => setFailedHill(view)}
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
            minZoom={Math.max(5, Math.min(10, (initial?.zoom ?? 8) - 1))}
            maxZoom={19}
          />

          <Images images={mapSigns} />
          <Layer {...snowLayer(palette)} />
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
          <VectorSource id={AROUND} url={AROUND_URL}>
            {around.ground.map((layer) => (
              <Layer key={layer.id} {...layer} beforeId="ski-woods" />
            ))}
            {around.over.map((layer) => (
              <Layer key={layer.id} {...layer} beforeId="ski-road" />
            ))}
            {around.names.map((layer) => (
              <Layer key={layer.id} {...layer} beforeId="ski-area" />
            ))}
          </VectorSource>
          <RasterDEMSource {...dem}>
            <Layer {...shading} beforeId={AROUND + '-water'} />
          </RasterDEMSource>
          {cover?.files === files && (
            <ImageSource id="ski-cover" url={dark ? cover.night : cover.day} coordinates={cover.coordinates}>
              <Layer
                id="ski-cover"
                type="raster"
                beforeId="ski-hillshade"
                layout={{ visibility: satellite ? 'none' : 'visible' }}
                paint={{ 'raster-fade-duration': 0 }}
              />
            </ImageSource>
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
        <View style={mapHeader.row}>
          <RoundButton symbol="cancel" label="Close ski hills" onPress={close} />
          <View style={{ flex: 1 }}>
            <PackBar title={destination.name} subtitle={destination.place} onPress={openList} />
          </View>
          <RoundButton symbol="search" label="Find runs and lifts" onPress={() => show('runs')} />
        </View>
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
          <View style={{ gap: mapHeader.gap }}>
            <RoundButton
              symbol="area"
              label="Show whole hill"
              onPress={() => {
                closePanel()
                focus()
              }}
            />
            <RoundButton symbol="options" label="Map options and credits" onPress={() => show('options')} />
          </View>
        </View>
      </View>
      {/* A sheet at rest covers these, and its glass would show the filled button through. */}
      <View
        pointerEvents={sheetOpen ? 'none' : 'box-none'}
        accessibilityElementsHidden={sheetOpen}
        importantForAccessibility={sheetOpen ? 'no-hide-descendants' : 'auto'}
        onLayout={(e) => setFooter(e.nativeEvent.layout.height)}
        style={{
          position: 'absolute',
          bottom,
          left,
          right,
          gap: 8,
          alignItems: 'center',
          opacity: sheetOpen ? 0 : 1,
        }}
      >
        {forecast.enabled && (
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Read the forecast for this hill"
            onPress={() => show('forecast')}
          >
            <Glass style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14 }}>
              <Text style={{ color: mapTheme.label, textAlign: 'center', fontSize: 13 }}>
                {(forecast.name || 'Avalanche Canada') + ' · ' + forecast.note}
              </Text>
            </Glass>
          </Pressable>
        )}
        {satellite && (
          <Glass style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 9 }}>
            <Text style={{ fontSize: 11, color: mapTheme.label, textAlign: 'center' }}>
              {SATELLITE_SOURCE.attribution}
            </Text>
          </Glass>
        )}
        {plan.picking ? (
          <Glass style={{ padding: 10, borderRadius: 18 }}>
            <Text style={{ color: mapTheme.label }}>Tap the map to set the {plan.picking}</Text>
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
                  <Text style={{ color: mapTheme.label, fontSize: 17, fontWeight: '600' }} numberOfLines={2}>
                    {selection.title}
                  </Text>
                  <Text style={{ color: mapTheme.secondaryLabel, fontSize: 14 }}>{details(selection)}</Text>
                </View>
                <RowIcon name={selection.type === 'area' ? ROW_ICONS.forward : ROW_ICONS.chart} />
              </Glass>
            </Pressable>
          )
        )}
        {plan.picking ? (
          <ActionButton symbol="cancel" label="Back to route" onPress={() => plan.setPicking(null)} />
        ) : (
          <View style={mapHeader.row}>
            <ActionButton symbol="list" label="Trails" onPress={() => show('runs')} />
            <ActionButton symbol="terrain" testID="ski-3d" label={terrainAction} onPress={toggleTerrain} />
            <ActionButton primary testID="ski-ride" symbol="ski" label={action} onPress={rideHere} />
          </View>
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
          if (planned) start({ run: null, plan: planned })
        }}
      >
        <SkiPlanner
          state={planner}
          previewOriginal={previewOriginal}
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
        onDismiss={presentTool}
        onRest={setSheetTop}
        compactHeight={PROFILE_SHEET_HEIGHT}
      >
        {selection && (
          <SkiDetails
            item={selection}
            items={items}
            hill={data}
            report={report}
            profile={profile}
            select={focus}
            fallLine={() => openFromSheet('fall-line')}
          />
        )}
      </Sheet>
      <Sheet visible={panel === 'forecast'} title="Avalanche forecast" onClose={closePanel}>
        <SkiForecastControls state={forecast} full />
      </Sheet>
      <Sheet visible={panel === 'options'} title="Map options" onClose={closePanel} onDismiss={presentTool}>
        <FieldGroup.Section title={destination.name}>
          <Switch
            testID="ski-satellite"
            label="Satellite imagery"
            value={satellite}
            onValueChange={(on) => pick({ satellite: on })}
          />
          <ListItem
            testID="ski-plan"
            onPress={() => openFromSheet('plan')}
            supportingText={<Supporting>Connect runs and lifts, see the profile and ride your route</Supporting>}
          >
            Plan a route
          </ListItem>
          {native3D && !satellite && (
            <Switch
              testID="ski-trees"
              label="Standing trees in 3D"
              value={trees}
              onValueChange={(on) => pick({ trees: on })}
            />
          )}
          <Switch label="Terrain shading" value={relief} onValueChange={(on) => pick({ shading: on })} />
          <Switch label="Names" value={names} onValueChange={(on) => pick({ names: on })} />
          {!satellite && (
            <Switch
              testID="ski-surroundings"
              label="Lakes, forest and roads nearby"
              value={surroundings}
              onValueChange={(on) => pick({ surroundings: on })}
            />
          )}
          <FieldGroup.SectionFooter>
            <FormText>
              Satellite imagery and the lakes, forest and roads nearby use the internet. Zoom in for run names.
            </FormText>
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
              onValueChange={(on) => pick({ engine: on })}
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
            testID="ski-online-fall-line"
            leading={<RowIcon name={ROW_ICONS.online} />}
            supportingText={<Supporting>See where the slope pulls left or right on each run</Supporting>}
            onPress={() => openFromSheet('fall-line')}
          >
            Explore fall lines
          </ListItem>
          <ListItem
            testID="ski-online-conditions"
            leading={<RowIcon name={ROW_ICONS.online} />}
            supportingText={<Supporting>Sun, wind, snow maps and the 7-day forecast</Supporting>}
            onPress={() => openFromSheet('conditions')}
          >
            Snow and weather
          </ListItem>
          <ListItem
            leading={<RowIcon name={ROW_ICONS.online} />}
            supportingText={<Supporting>Explore the online trail map and alternative terrain coverage</Supporting>}
            onPress={() => openFromSheet('map')}
          >
            Full online map
          </ListItem>
          <ListItem testID="ski-online-ride" onPress={() => openFromSheet('ride')}>
            Online ride
          </ListItem>
        </FieldGroup.Section>
        <FieldGroup.Section title="Surrounding map">
          <ListItem
            onPress={() =>
              void Linking.openURL('https://mapterhorn.com/attribution').catch(() =>
                Alert.alert('Could not open the source'),
              )
            }
          >
            Terrain © Mapterhorn
          </ListItem>
          {streetCreditLinks.map(({ title, url }) => (
            <ListItem
              key={url}
              onPress={() => void Linking.openURL(url).catch(() => Alert.alert('Could not open the source'))}
            >
              {title}
            </ListItem>
          ))}
        </FieldGroup.Section>
        <HillCredits credits={content.credits} />
      </Sheet>
      <Sheet
        visible={panel === 'runs'}
        title="Runs and lifts"
        onClose={closePanel}
        search={{ value, hasText: !!query, prompt: 'Search names or difficulty', onChange: search }}
      >
        <FieldGroup.Section title={destination.name}>
          {!found.length && <FormText>No matching trails or lifts.</FormText>}
          {found.map((item) => (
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
