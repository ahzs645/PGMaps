import {
  type ReactNode,
  type Ref,
  useImperativeHandle,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react'
import { FieldGroup, Host, ListItem, RNHostView, Text as FormText } from '@expo/ui'
import { MapEntry } from '../components/native/MapEntry'
import { LibraryLayers } from '../library/LibraryLayers'
import type { LibraryMapData } from '../library/mapData'
import { Sheet } from '../components/native/Sheet'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Alert, Linking, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  Camera,
  Layer,
  Images,
  Map,
  VectorSource,
  type VectorSourceRef,
  type CameraRef,
  type MapRef,
  type LineLayerSpecification,
  type SymbolLayerSpecification,
} from '@maplibre/maplibre-react-native'
import {
  miniMapCamera,
  switchMiniMapView,
  miniMapLocationWait,
  miniMapLocationAge,
  initialHidden,
  miniAppLegend,
  miniAppPaint,
  toggleMiniAppLayer,
} from '@/lib/mapApps/miniApp'
import {
  ratingChoices,
  trailLegend,
  darkTrailEdge,
  miniMapLineLabel,
  miniMapRatingColour,
  miniMapRowColour,
  trailSelectionWidth,
  trailHighlight,
} from '@/lib/mapApps/miniMapStyle'
import { type HikingGroups, miniMapRowTitle, miniMapRowDetails, type MiniMapRow } from '@/lib/mapApps/miniMapIndex'
import { MeasurementLayers, type MeasurementProps } from '../components/MeasurementLayers'
import { MiniMapTools } from './MiniMapTools'
import { mapPickKey, miniMapHits, tapSelection, trailChooser, type MapSelection } from '@/lib/mapApps/miniMapSelection'
import { type LocatedTrail, useTrailCursor } from '@/components/map/useTrailCursor'
import { fromByteArray } from 'base64-js'
import { encode } from 'fast-png'
import { isParking, parkingIcon, parkingLayout, parkingZoom } from '@/lib/mapApps/miniMapParking'
import { ParkingSheet } from './ParkingSheet'
import { TrailMarkers } from './TrailMarkers'
import { TrailSheet } from './TrailSheet'
import { MiniMapKey } from './MiniMapKey'
import { miniMapSummary } from '@/lib/mapApps/miniMapPresentation'
import { PositionLayer } from '../components/PositionLayer'
import { onlineStreets, streetCreditLinks } from '../basemap/styles'
import { Glass, MapSurface } from '../components/Glass'
import { useLoopPlanner } from '@/components/map/useLoopPlanner'
import {
  hikingLocation,
  locationUnavailable,
  loopBounds,
  loopSummary,
  routeSummary,
  tappedPlace,
} from '@/lib/mapApps/loopSuggestion'
import type { RatingId } from '@/lib/mapApps/trailRatings'
import type { WalkRoute } from '@/lib/activity/walkAlerts'
import { LoopPlan, LoopLine } from './LoopPlan'
import { ActionButton, MapBar, mapControlInset, mapControlSize, mapHeader, RoundButton } from '../components/MapChrome'
import { MapScale, type MapScaleHandle } from '../components/MapScale'
import { haptic } from '../components/haptics'
import { FullScreen } from '../components/native/FullScreen'
import { ornamentsRespectSafeArea, useSurfaceTheme, useTheme } from '../components/theme'
import { useReduceMotion } from '../components/useMapMotion'
import { CompactLegend } from '../maps/Legend'
import type { Workspace } from '../maps/useMapWorkspace'
import type { FieldMapHandle } from '../components/FieldMap'
import type { Fix } from '../location/useLocation'
import { openSavedTrailTiles, readSavedHiking, type SavedMiniApp } from './files'
import {
  terrainTarget,
  terrainGroups,
  lookupTerrain,
  withTerrain,
  type TerrainCache,
  type TerrainRequest,
  type TerrainEstimate,
} from '@/lib/mapApps/trailTerrain'
import { useRead } from '../tools/controls'
import type { Reader } from '../maps/source'

async function loadTerrain(reader: Reader, request: TerrainRequest & { onEstimate(value: TerrainEstimate): void }) {
  const estimate = await lookupTerrain(request, reader.json, reader.signal).catch(() => null)
  if (estimate && !reader.signal.aborted) request.onEstimate(estimate)
  return estimate
}

type MiniMapDisplay = Pick<Workspace, 'scale' | 'setScale'> & {
  fix: Fix | null
  defaultKey?: string
  chooseDefault(key?: string): void
  dark: boolean
}

// A tile tap can open details without an index entry or a highlightable ID.

export type MiniMapHandle = Pick<FieldMapHandle, 'fit' | 'centre'> & { showInfo(): void }

type Props = MiniMapDisplay & {
  fitRef: Ref<MiniMapHandle>
  library: LibraryMapData | null
  field?: { controls: ReactNode; notes: ReactNode; footerHeight: number }
  onCamera?: Workspace['onMiniCamera']
  measurements: MeasurementProps
  measureMenu: ReactNode
  sketchActions: ReactNode
  onMapPress(coordinates: [number, number]): void
  /** Starts recording a planned walk; absent while a recording is open. */
  startWalk?: (walk: WalkRoute) => void
  onCancel(): void
  app: NonNullable<Workspace['miniMap']>
  maps: SavedMiniApp[]
  onSwitch: Workspace['switchMiniMap']
  tabHeight: number
  close(): void
}

export function MiniAppViewer({
  fitRef,
  library,
  field,
  onCamera,
  measurements,
  measureMenu,
  sketchActions,
  onMapPress,
  startWalk,
  onCancel,
  app,
  maps,
  onSwitch,
  tabHeight,
  dark,
  close,
  scale,
  setScale,
  fix,
  defaultKey,
  chooseDefault,
}: Props) {
  const { manifest } = app
  const parkingImages = useMemo(
    () =>
      manifest.layers.some(isParking)
        ? {
            'pgmaps-parking':
              'data:image/png;base64,' + fromByteArray(encode({ ...parkingIcon(), channels: 4, depth: 8 })),
          }
        : undefined,
    [manifest],
  )
  const camera = useRef<CameraRef>(null)
  const native = useRef<MapRef>(null)
  const ruler = useRef<MapScaleHandle>(null)
  const [styleRevision, setStyleRevision] = useState(0)
  const [background, setBackground] = useState<'connecting' | 'streets' | 'local'>(
    app.streetsHidden ? 'local' : 'connecting',
  )
  const local = background === 'local'
  const theme = useTheme()
  const mapTheme = useSurfaceTheme(dark)
  const safe = useSafeAreaInsets()
  const reduced = useReduceMotion()
  const drawing = !!measurements.draft
  const [labels, toggleLabels] = useState(true)
  const [selection, setSelection] = useState<MapSelection<LocatedTrail>>()
  const pick = selection?.items[selection.index]
  const [legendKey, resetLegend] = useState(0)
  const vector = useRef<VectorSourceRef>(null)
  const [baseHiking, setBaseHiking] = useState<HikingGroups>()
  const [terrain, remember] = useState<TerrainCache>(() => new globalThis.Map())
  useEffect(() => {
    let active = true
    void readSavedHiking(app).then(
      (value) => {
        if (active) setBaseHiking(value)
      },
      () => {},
    )
    return () => {
      active = false
    }
  }, [app])
  const selected = useMemo(() => pick && withTerrain(pick, terrain), [pick, terrain])
  const target = useMemo(() => terrainTarget(pick, terrain), [pick, terrain])
  const request = useMemo(() => {
    if (!target) return
    return {
      ...target,
      onEstimate(estimate: TerrainEstimate) {
        remember((old) => new globalThis.Map(old).set(estimate.id, estimate))
      },
      lines: async () =>
        (await vector.current?.querySourceFeatures({
          sourceLayer: target.layer,
          filter: ['==', ['id'], target.id],
        })) ?? [],
    }
  }, [target])
  const { value: estimate } = useRead(request, loadTerrain)
  const [chosenRating, setRating] = useState<RatingId>()
  const recorded = useMemo(() => terrainGroups(baseHiking, terrain), [baseHiking, terrain])
  const choices = ratingChoices(manifest, recorded)
  const rating = chosenRating && choices.includes(chosenRating) ? chosenRating : (choices[0] ?? 'effort')
  const hiking = useMemo(() => terrainGroups(recorded, terrain, rating), [recorded, terrain, rating])
  const { height, width, fontScale } = useWindowDimensions()
  const mapZoom = useRef(14)
  const [info, setInfo] = useState(false)
  const [credits, setCredits] = useState(false)
  const home = app.key === defaultKey
  const [streetView, setStreetView] = useState<{
    center: [number, number]
    zoom: number
    bearing: number
    pitch: number
  }>()
  const [hidden, setHidden] = useState(() => initialHidden(manifest))
  const rows = miniAppLegend(manifest, hidden, rating)
  const refreshLegend = useRef<(() => void) | null>(null)
  const key = useMemo(() => trailLegend(manifest, hiking, rating, hidden), [manifest, hiking, rating, hidden])
  function toggleLayer(id: string) {
    haptic.select()
    if (selected?.layer === id) setSelection(undefined)
    setHidden((before) => toggleMiniAppLayer(before, id))
  }
  const left = safe.left + mapControlInset
  const right = safe.right + mapControlInset
  const top = safe.top + mapHeader.top
  const footer = field
    ? Math.max(safe.bottom, field.footerHeight)
    : drawing
      ? safe.bottom + 98
      : Math.max(safe.bottom, tabHeight)
  const bottom = footer + mapControlInset
  const short = height < 530 && width > height
  const padding = { top: top + 80, left: left + 16, right: right + 16, bottom: bottom + 66 }

  // Reuse Field's foreground fix. Move at most once, including on a cold launch.
  const [initial] = useState(() =>
    app.switchedFrom
      ? switchMiniMapView(manifest.bounds, app.switchedFrom)
      : app.focus
        ? undefined
        : miniMapCamera(manifest.bounds, fix, Date.now()),
  )
  const waiting = useRef(!initial && !app.switchedFrom && !app.focus)
  async function switchTo(next: SavedMiniApp) {
    if (next.key === app.key) return
    const instance = native.current
    const view = await instance?.getViewState().catch(() => undefined)
    if (!instance || native.current !== instance) return
    if (!view) return Alert.alert('Map is still loading', 'Try switching maps again in a moment.')
    onSwitch(
      next,
      { center: [view.center[0], view.center[1]], zoom: view.zoom, bearing: view.bearing, pitch: view.pitch },
      local,
    )
  }
  function fit(bounds: MiniMapRow['bounds']) {
    waiting.current = false
    const [w, s, e, n] = bounds
    const dx = Math.max(0, (0.001 - (e - w)) / 2)
    const dy = Math.max(0, (0.0007 - (n - s)) / 2)
    camera.current?.fitBounds(
      [Math.max(-180, w - dx), Math.max(-85.0511, s - dy), Math.min(180, e + dx), Math.min(85.0511, n + dy)],
      {
        padding: {
          ...padding,
          top: Math.min(top + 120, height * 0.34),
          right: right + 60,
          bottom: Math.min(bottom + 92, height * 0.32),
        },
        duration: reduced ? 0 : 450,
      },
    )
  }
  function centre(lon: number, lat: number) {
    waiting.current = false
    setSelection(undefined)
    camera.current?.flyTo({ center: [lon, lat], zoom: 16, duration: reduced ? 0 : 450 })
  }
  function showInfo() {
    setCredits(false)
    setInfo(true)
  }
  useImperativeHandle(fitRef, () => ({ fit, centre, showInfo }))
  function details(features: GeoJSON.Feature[], [longitude, latitude]: number[]) {
    const items = miniMapHits(features, manifest)
      .filter((row) => !hidden.includes(row.layer))
      .map((row) => ({ ...row, longitude: row.parking?.[0] ?? longitude, latitude: row.parking?.[1] ?? latitude }))
    const first = items[0]
    if (!first) return
    if (!first.trail && !first.parking)
      return Alert.alert(first.name, miniMapRowDetails(first) || 'No additional details.')
    setSelection((current) => tapSelection(current, items))
    if (!pick) resetLegend((key) => key + 1)
  }
  function show(row: MiniMapRow) {
    setHidden((old) => old.filter((key) => key !== row.layer))
    const [west, south, east, north] = row.bounds
    setSelection({
      items: [
        { ...row, longitude: (west + east) / 2, latitude: (south + north) / 2, name: miniMapRowTitle(row, manifest) },
      ],
      index: 0,
    })
    // Mount the compact legend already collapsed when switching sheets.
    // A global layout animation here can target native rows being removed.
    resetLegend((key) => key + 1)
    fit(row.bounds)
  }
  // A search result opens this map on one feature, whether the map was already showing or not.
  const showFocus = useEffectEvent((row: MiniMapRow) => show(row))
  useEffect(() => {
    if (app.focus) showFocus(app.focus)
  }, [app.focus])
  const getTiles = useMemo(() => {
    let pending: ReturnType<typeof openSavedTrailTiles> | undefined
    return () => (pending ??= openSavedTrailTiles(app.uri))
  }, [app.uri])
  function frameLoop(loop: Parameters<typeof loopBounds>[0], reviewing: boolean) {
    waiting.current = false
    camera.current?.fitBounds(loopBounds(loop), {
      padding: {
        top: short ? 54 : top + 108,
        left: left + 28,
        right: right + (reviewing ? 28 : 68),
        bottom: short ? 52 : reviewing ? Math.round(height * 0.56) : bottom + 116,
      },
      duration: reduced ? 0 : 360,
    })
  }
  const planner = useLoopPlanner(
    manifest,
    hidden,
    getTiles,
    async () => {
      if (fix && Date.now() - fix.at < miniMapLocationAge) return hikingLocation(fix, Date.now())
      const gps = await import('expo-location')
      if (!(await gps.getForegroundPermissionsAsync()).granted) throw Error(locationUnavailable)
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const result = await Promise.race([
          gps.getCurrentPositionAsync({ accuracy: gps.Accuracy.High }),
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), 8000)
          }),
        ]).catch(() => null)
        return hikingLocation(
          result && {
            lon: result.coords.longitude,
            lat: result.coords.latitude,
            accuracyM: result.coords.accuracy,
            at: result.timestamp,
          },
          Date.now(),
        )
      } finally {
        clearTimeout(timer)
      }
    },
    (loop) => frameLoop(loop, true),
  )
  function openLoop() {
    waiting.current = false
    setSelection(undefined)
    resetLegend((key) => key + 1)
    const walk = planner.loop ?? planner.route
    if (walk) frameLoop(walk, true)
    planner.setOpen(true)
  }
  const { trace, controller } = useTrailCursor(selected, !!selection?.reversed, getTiles, (bounds) => {
    if (short || (selection?.items.length ?? 0) > 1) return
    const dx = Math.max(0, 0.001 - (bounds[2] - bounds[0])) / 2,
      dy = Math.max(0, 0.0007 - (bounds[3] - bounds[1])) / 2
    const side = Math.min(85, Math.floor(width * 0.22))
    camera.current?.fitBounds([bounds[0] - dx, bounds[1] - dy, bounds[2] + dx, bounds[3] + dy], {
      padding: {
        top: Math.min(top + 136, height * 0.24),
        left: side,
        right: side,
        bottom: Math.min(height * 0.56, 334 + safe.bottom + 38),
      },
      duration: reduced ? 0 : 300,
    })
  })
  const chosen = selected && rows.find((l) => l.id === selected.layer)
  const labelLayers = rows.filter((l) => l.geometry === 'line')
  const featureColor = selected && miniMapRowColour(chosen, selected, rating)

  useEffect(() => {
    const timeout = setTimeout(() => {
      waiting.current = false
    }, miniMapLocationWait)
    return () => clearTimeout(timeout)
  }, [])
  useEffect(() => {
    if (!waiting.current || !styleRevision || !camera.current) return
    const target = miniMapCamera(manifest.bounds, fix, Date.now())
    if (!target) return
    waiting.current = false
    camera.current.jumpTo(target)
  }, [fix, manifest.bounds, styleRevision])

  // Local sources need a ready style. An offline style request can stall without a failure callback.
  useEffect(() => {
    if (background !== 'connecting') return
    const timer = setTimeout(() => setBackground('local'), 6000)
    return () => clearTimeout(timer)
  }, [background])
  const style = useMemo(
    () =>
      local
        ? {
            version: 8 as const,
            glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
            sources: {},
            layers: [
              { id: 'paper', type: 'background' as const, paint: { 'background-color': dark ? '#202327' : '#f4f4f2' } },
            ],
          }
        : onlineStreets(dark),
    [dark, local],
  )

  const switchable = maps.length > 1
  const title = (
    <MapBar
      testID="mini-app-title"
      title={manifest.title}
      disclosure={switchable}
      subtitle={local ? 'Offline background' : undefined}
    />
  )
  const sheetOpen = info || planner.open || (!!selected && (!!selected.trail || isParking(chosen)))
  return (
    <FullScreen dark={dark} onClose={drawing ? onCancel : close}>
      <MapSurface dark={dark}>
        <Map
          ref={native}
          key={local ? 'local' : 'streets'}
          style={StyleSheet.absoluteFill}
          mapStyle={style}
          logo={false}
          scaleBar={false}
          attribution={false}
          compassPosition={{
            top: (ornamentsRespectSafeArea ? 0 : safe.top) + 132,
            right: ornamentsRespectSafeArea ? 16 : right,
          }}
          onDidFinishLoadingStyle={() => {
            if (!local) setBackground('streets')
            setStyleRevision((old) => old + 1)
          }}
          onDidFailLoadingMap={() => {
            if (!local) setBackground('local')
            else Alert.alert('Map unavailable', 'Check the map file and try importing the ZIP again.')
          }}
          onRegionWillChange={({ nativeEvent }) => {
            if (nativeEvent.userInteraction) waiting.current = false
          }}
          onPress={({ nativeEvent: { lngLat } }) => {
            waiting.current = false
            setSelection(undefined)
            if (field || drawing) onMapPress([lngLat[0], lngLat[1]])
            else if (planner.placing) planner.place(tappedPlace([], manifest, [lngLat[0], lngLat[1]]))
            else if (planner.open) planner.tap([lngLat[0], lngLat[1]], mapZoom.current)
          }}
          onRegionIsChanging={({ nativeEvent }) => ruler.current?.update(nativeEvent.pitch, true)}
          onRegionDidChange={({ nativeEvent }) => {
            mapZoom.current = nativeEvent.zoom
            onCamera?.(app.uri, { lng: nativeEvent.center[0], lat: nativeEvent.center[1], z: nativeEvent.zoom })
            ruler.current?.update(nativeEvent.pitch)
            refreshLegend.current?.()
          }}
          onDidFinishRenderingMapFully={() => refreshLegend.current?.()}
        >
          <Camera ref={camera} initialViewState={streetView ?? initial ?? { bounds: manifest.bounds, padding }} />
          {parkingImages && <Images images={parkingImages} />}
          <VectorSource
            ref={vector}
            id="mini-app"
            hitbox={{ top: 10, left: 10, bottom: 10, right: 10 }}
            url={'pmtiles://' + app.uri}
            onPress={
              field || drawing || (planner.open && !planner.placing)
                ? undefined
                : (e) => {
                    e.stopPropagation()
                    waiting.current = false
                    const { features, lngLat } = e.nativeEvent
                    if (planner.placing) return planner.place(tappedPlace(features, manifest, [lngLat[0], lngLat[1]]))
                    details(e.nativeEvent.features, e.nativeEvent.lngLat)
                  }
            }
          >
            {/* MapLibre clones every nested child. Omit absent edges entirely. */}
            {rows.flatMap((layer) => {
              const edge = darkTrailEdge(layer)
              if (!edge) return []
              return (
                <Layer
                  key={'edge:' + layer.id}
                  id={'edge:' + layer.id}
                  source-layer={layer.id}
                  type="line"
                  filter={edge.filter as LineLayerSpecification['filter']}
                  layout={{
                    visibility:
                      !layer.hidden && (rating === 'source' || !choices.includes('source')) ? 'visible' : 'none',
                  }}
                  paint={edge.paint as LineLayerSpecification['paint']}
                />
              )
            })}
            {rows.map((layer) => {
              const shared = {
                id: 'mini-' + layer.id,
                'source-layer': layer.id,
                layout: { visibility: layer.hidden ? ('none' as const) : ('visible' as const) },
              }
              if (isParking(layer))
                return (
                  <Layer
                    key={layer.id}
                    {...shared}
                    type="symbol"
                    minzoom={parkingZoom}
                    layout={{ ...parkingLayout, ...shared.layout } as SymbolLayerSpecification['layout']}
                  />
                )
              const paint = miniAppPaint(layer, hiking, rating)
              if (layer.geometry === 'line')
                return <Layer key={layer.id} {...shared} type="line" paint={paint as LineLayerSpecification['paint']} />
              if (layer.geometry === 'point') return <Layer key={layer.id} {...shared} type="circle" paint={paint} />
              return <Layer key={layer.id} {...shared} type="fill" paint={paint} />
            })}
            {selected?.id != null && chosen?.geometry === 'line' && selected.trail ? (
              trailHighlight(featureColor ?? '#145aca').map((stroke) => (
                <Layer
                  key={chosen.id + stroke.suffix}
                  type="line"
                  id={'selected-mini-line:' + chosen.id + stroke.suffix}
                  source-layer={chosen.id}
                  filter={['==', ['id'], selected.id!]}
                  layout={{ 'line-cap': 'round', 'line-join': 'round' }}
                  paint={stroke.paint as LineLayerSpecification['paint']}
                />
              ))
            ) : selected?.id != null && chosen && chosen.geometry !== 'point' ? (
              <Layer
                key={'selected:' + chosen.id}
                type="line"
                id="selected-mini-line"
                source-layer={chosen.id}
                filter={['==', ['id'], selected.id]}
                paint={{ 'line-color': featureColor, 'line-width': trailSelectionWidth, 'line-opacity': 0.52 }}
              />
            ) : null}
            {selected?.id != null && chosen?.geometry === 'point' ? (
              <Layer
                key={'point:' + chosen.id}
                type="circle"
                id="selected-mini-point"
                source-layer={chosen.id}
                filter={['==', ['id'], selected.id]}
                paint={
                  isParking(chosen)
                    ? {
                        'circle-radius': 16,
                        'circle-color': '#145aca',
                        'circle-opacity': 0.16,
                        'circle-stroke-color': '#148cf0',
                        'circle-stroke-width': 2,
                      }
                    : { 'circle-radius': 11, 'circle-color': featureColor, 'circle-opacity': 0.4 }
                }
              />
            ) : null}
            {labelLayers.map((layer) => {
              const label = miniMapLineLabel(layer, hiking, rating)
              return (
                <Layer
                  key={'label:' + layer.id}
                  id={'label:' + layer.id}
                  type="symbol"
                  source-layer={layer.id}
                  filter={['has', 'name']}
                  minzoom={label.minzoom}
                  layout={
                    {
                      ...label.layout,
                      visibility: labels && !layer.hidden ? 'visible' : 'none',
                    } as SymbolLayerSpecification['layout']
                  }
                  paint={label.paint as SymbolLayerSpecification['paint']}
                />
              )
            })}
          </VectorSource>
          {trace && <TrailMarkers trace={trace} controller={controller} color={featureColor ?? '#145aca'} />}
          <LoopLine planner={planner} />
          <MeasurementLayers {...measurements} />
          <LibraryLayers shown={library} />
          {field?.notes}
          <PositionLayer fix={fix} />
        </Map>
        <MapScale
          ref={ruler}
          map={native}
          reduced={reduced}
          left={left}
          footer={footer}
          sheetTop={height}
          settings={scale}
          onChange={setScale}
          styleRevision={styleRevision}
        />
        <MiniMapTools
          rating={rating}
          terrain={terrain}
          app={app}
          hidden={hidden}
          onSelect={show}
          renderButtons={(search, table) =>
            field ? (
              field.controls
            ) : drawing ? (
              sketchActions
            ) : (
              <>
                <View pointerEvents="box-none" style={{ position: 'absolute', left, right, top, gap: mapHeader.gap }}>
                  <View pointerEvents="box-none" style={mapHeader.row}>
                    <RoundButton symbol="cancel" label="Close mini map" onPress={close} />
                    <View style={{ flex: 1 }}>
                      {switchable ? (
                        <Host style={{ height: mapControlSize, width: '100%' }}>
                          <MapEntry
                            id="switch-mini-map"
                            title={'Switch mini map, ' + manifest.title}
                            actions={maps.map((item) => ({
                              id: 'switch-mini-map-' + item.key,
                              label: item.manifest.title,
                              selected: item.key === app.key,
                              onPress: () => void switchTo(item),
                            }))}
                          >
                            <RNHostView>
                              <View pointerEvents="none">{title}</View>
                            </RNHostView>
                          </MapEntry>
                        </Host>
                      ) : (
                        title
                      )}
                    </View>
                    {search}
                  </View>
                  <View
                    pointerEvents="box-none"
                    style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}
                  >
                    <CompactLegend
                      testID="mini-app-legend"
                      label="Legend"
                      key={legendKey}
                      initiallyExpanded={!short && legendKey === 0}
                      footer={
                        <MiniMapKey
                          rating={rating}
                          ratings={key}
                          map={native}
                          refresh={refreshLegend}
                          styleRevision={styleRevision}
                          setRating={setRating}
                          hidden={hidden}
                          toggleLayer={toggleLayer}
                          manifest={manifest}
                          labels={labels}
                          toggle={() => toggleLabels((v) => !v)}
                        />
                      }
                      maxHeight={Math.max(64, Math.min(key.choose ? 424 : 240, height - top - bottom - 188))}
                      entries={rows
                        .filter((l) => l.id !== key.single)
                        .map((l) => ({
                          ...l,
                          layer: l.id,
                          palette: l.swatches,
                          symbol: l.geometry === 'polygon' ? 'area' : l.geometry,
                        }))}
                      layers={{ hidden, toggleLayer }}
                    />
                    <RoundButton symbol="info" label="Mini map information" onPress={showInfo} />
                  </View>
                </View>
                {/* A sheet at rest covers these in part: they come back when it closes. */}
                <View
                  pointerEvents={sheetOpen ? 'none' : 'box-none'}
                  accessibilityElementsHidden={sheetOpen}
                  importantForAccessibility={sheetOpen ? 'no-hide-descendants' : 'auto'}
                  style={{
                    position: 'absolute',
                    bottom,
                    right,
                    gap: 10,
                    flexDirection: short ? 'row' : 'column',
                    opacity: sheetOpen ? 0 : 1,
                  }}
                >
                  <RoundButton
                    symbol="area"
                    label="Fit mini map to screen"
                    onPress={() => {
                      setSelection(undefined)
                      waiting.current = false
                      camera.current?.fitBounds(manifest.bounds, { padding, duration: reduced ? 0 : 450 })
                    }}
                  />

                  {planner.available && <RoundButton symbol="loop" label="Plan a walk" onPress={openLoop} />}
                  {table}
                  {measureMenu}
                  {fix ? (
                    <RoundButton symbol="centre" label="Centre on me" onPress={() => centre(fix.lon, fix.lat)} />
                  ) : null}
                </View>
                {(planner.loop || planner.route) && !planner.open && !selected && !short && (
                  <View
                    style={{
                      position: 'absolute',
                      left,
                      right: right + 60,
                      bottom: bottom + 58,
                      alignItems: 'flex-start',
                    }}
                  >
                    <ActionButton
                      symbol="loop"
                      label={planner.loop ? loopSummary(planner.loop) : routeSummary(planner.route!)}
                      onPress={openLoop}
                    />
                  </View>
                )}
                {selected && !selected.trail && !isParking(chosen) && (
                  <View
                    pointerEvents="box-none"
                    style={{ position: 'absolute', left, right: right + 60, bottom: bottom + 52 }}
                  >
                    <Glass style={{ paddingVertical: 10, paddingHorizontal: 14, borderRadius: 19 }}>
                      <Text numberOfLines={2} style={{ fontWeight: '600', color: mapTheme.label }}>
                        {selected.name}
                      </Text>
                      <Text numberOfLines={2} style={{ fontSize: 13, color: mapTheme.secondaryLabel }}>
                        {miniMapRowDetails(selected, rating)}
                      </Text>
                    </Glass>
                  </View>
                )}
              </>
            )
          }
        />
        {planner.available && (
          <LoopPlan planner={planner} rating={rating} onDone={(walk) => frameLoop(walk, false)} startWalk={startWalk} />
        )}
        {selected && isParking(chosen) && (
          <ParkingSheet
            key={mapPickKey(selected)}
            row={selected}
            close={() => setSelection((current) => (current === selection ? undefined : current))}
            onPlan={
              planner.available
                ? (role, place) => {
                    setSelection(undefined)
                    waiting.current = false
                    if (role === 'start') planner.startAt(place)
                    else planner.goTo(place)
                  }
                : undefined
            }
          />
        )}
        {selected?.trail && (
          <TrailSheet
            onScrub={controller.move}
            chooser={trailChooser(selection, manifest, hidden, setSelection)}
            routeKey={mapPickKey(selected)}
            reversed={!!selection?.reversed}
            reverse={() => setSelection((current) => current && { ...current, reversed: !current.reversed })}
            estimating={!!target && estimate === undefined}
            row={{
              ...selected,
              rating,
              trail: selected.trail,
              ratingColor: miniMapRatingColour(chosen, selected.difficulty),
            }}
            close={() => setSelection((current) => (current === selection ? undefined : current))}
          />
        )}
        <Sheet
          title={manifest.title}
          visible={info}
          compactHeight={Math.round(104 + 180 * Math.max(1, fontScale))}
          expanded={credits}
          onClose={() => setInfo(false)}
        >
          <FieldGroup.Section>
            <ListItem
              leading={<RowIcon name={{ ios: home ? 'star.fill' : 'star', android: 'star' }} />}
              onPress={() => chooseDefault(home ? undefined : app.key)}
            >
              {home ? 'Use Explorer as default' : 'Make default'}
            </ListItem>
            <ListItem
              leading={<RowIcon name={ROW_ICONS.online} />}
              onPress={async () => {
                const view = await native.current?.getViewState().catch(() => undefined)
                if (view)
                  setStreetView({
                    center: [view.center[0], view.center[1]],
                    zoom: view.zoom,
                    bearing: view.bearing,
                    pitch: view.pitch,
                  })
                setBackground(local ? 'connecting' : 'local')
              }}
            >
              {local ? 'Show streets' : 'Hide streets'}
            </ListItem>
            <ListItem
              leading={<RowIcon name={{ ios: 'doc.text', android: 'description' }} />}
              trailing={
                <RowIcon
                  tone="muted"
                  name={{
                    ios: credits ? 'chevron.up' : 'chevron.down',
                    android: credits ? 'expand_less' : 'expand_more',
                  }}
                />
              }
              onPress={() => setCredits(!credits)}
            >
              Sources and credits
            </ListItem>
            <FieldGroup.SectionFooter>
              <FormText>{miniMapSummary(manifest)}</FormText>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
          {credits && (
            <FieldGroup.Section title="Map data">
              <FormText>{manifest.description}</FormText>
              <FormText>{manifest.attribution}</FormText>
            </FieldGroup.Section>
          )}
          {credits && !local && (
            <FieldGroup.Section title="Street map">
              {streetCreditLinks.map(({ title, url }) => (
                <ListItem key={url} onPress={() => void Linking.openURL(url)}>
                  {title}
                </ListItem>
              ))}
            </FieldGroup.Section>
          )}
        </Sheet>
      </MapSurface>
    </FullScreen>
  )
}
