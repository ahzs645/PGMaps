import type { StoryMove } from '@/lib/mapApps/storyNavigation'
import { DatedImageryLayers } from '../outdoors/DatedImagery'
import { ReliefHereLayer } from '../outdoors/ReliefHere'
import { RegionalLayers, type Regional } from '../outdoors/RegionalLayers'
import { regionalCamera } from '../outdoors/regional'
import { transitCamera } from '../maps/TransitLayers'
import { cityView } from '@/lib/mapApps/controls'
import { ornamentsRespectSafeArea } from './theme'
import { mapControlInset } from './MapChrome'
import { MapScale, type MapScaleHandle } from './MapScale'
import type { View } from '../offline/area'
import { frameView, type FrameRect } from '../offline/frame'
import type { MapCamera } from '@/lib/mapApps/links'
import { SelectionOverlay } from '../maps/SelectionOverlay'
import { useReduceMotion } from './useMapMotion'
import { useLiveAction } from './useLiveAction'
import { previewLimit } from '@/lib/fieldNotes/notebook'
import { photoUri } from '../storage/expoStorage'
import { MeasurementLayers } from './MeasurementLayers'
import { LibraryLayers } from '../library/LibraryLayers'
import type { LibraryMapData } from '../library/mapData'
import { surveyId, type Survey } from '../field/survey'
import { MapLayers } from '../maps/MapLayers'
import { ForecastLayer } from '../weather/ForecastLayer'
import { mapRendered } from '../weather/mapRendered'
import type { Workspace } from '../maps/useMapWorkspace'
import {
  Camera,
  GeoJSONSource,
  Marker,
  Layer,
  Map,
  RasterDEMSource,
  type InitialViewState,
  type ViewState,
  type MapRef,
  type CameraRef,
} from '@maplibre/maplibre-react-native'
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { IndoorMap, type IndoorShell } from '../indoor/IndoorMap'
import { CampusLayers, campusCamera, type CampusOverlay } from '../indoor/CampusLayers'
import { useNativeTerrain } from '../maps/useNativeTerrain'
import { fieldElevation, type FieldSurface } from '../maps/fieldSurface'
import { Alert, Image, StyleSheet, useWindowDimensions, View as MapContainer } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Coordinate } from '@/pages/dev-forestry-roads/types'
import { countStyle, ONLINE_LABEL_FONT, mapImageCredit } from '../basemap/styles'
import type { Fix } from '../location/useLocation'
import type { DeviceHeading } from '../location/useDeviceHeading'
import type { FollowMode } from '../location/compass'
import { PositionLayer } from './PositionLayer'
import { observationFeatures, packFeatures } from '../pack/mapFeatures'
import type { PhoneObservation } from '../observations/model'
import type { FieldIssue } from '../shared/roadDesigner'
import { openBounds, revealCenter } from '@/lib/mapApps/interaction'

// Native fits use asymmetric padding to clear the map controls. The map's
// reported centre refers to that padded viewport, even after panning.
export type CameraPose = { fitted: boolean; pitch: number; bearing: number }
export type TabCamera = MapCamera & Partial<CameraPose>

export interface FieldMapHandle {
  followTable(top: number): void
  showAttribution(): Promise<void>
  captureImage(): Promise<{ uri: string; attribution: string }>
  visibleBounds(): Promise<View['bounds']>
  reveal(lng: number, lat: number, current: () => boolean): Promise<void>
  view(): Promise<View>
  frameView(rect: FrameRect): Promise<View>
  beginFrame(): () => void
  move(view: TabCamera & StoryMove): void
  fit(bounds: [number, number, number, number]): void
  centre(lon: number, lat: number): void
  /** Turn the map back to north up where it stands (the locate control leaving heading mode). */
  northUp(): void
}

interface Props {
  surface: FieldSurface
  regional: Regional
  /** What the indoor map takes from the shell while it is open (`workspace.indoor`). */
  indoor: Omit<IndoorShell, 'mapDark'>
  /** Whether an indoor floor drawing, not the live map, is what shows. */
  onIndoorFloor(visible: boolean): void
  attributionPosition?: { top: number; right: number }
  footerHeight: number
  landscape: boolean
  workspace: Workspace
  mapStyle: string | object
  darkMap: boolean
  drawing: boolean
  /** Symbol (text) layers only where the style names glyphs; a local archive's style has none. */
  labels: boolean
  issues: readonly FieldIssue[]
  activeIssueId: string | null
  observations: readonly PhoneObservation[]
  fix: Fix | null
  /** The phone's compass heading, drawn as a beam on the position and followed in `follow: 'heading'`. */
  heading?: DeviceHeading
  /** Keep the phone's position (and, in `'heading'`, its heading at the top) in view as it moves. */
  follow?: FollowMode
  /** A pan, zoom or turn by hand ends following. */
  onFollowEnd?(): void
  surveys?: Survey[]
  draft?: Survey
  activeVertex?: number
  pending: Coordinate | null
  initialBounds: [number, number, number, number] | null
  onPress(coordinate: Coordinate): void
  onNote?(id: string): void
  /** A library list or item shown on the map (library/LibrarySheet.tsx); null for none. */
  library?: LibraryMapData | null
}

const BC: [number, number, number, number] = [-139, 48.2, -114, 60]

/**
 * What the screen's own chrome covers past the safe area, in points, with a margin (`App.tsx`,
 * `MapChrome.tsx`): the pack bar and position at the top, the row of actions at the foot,
 * and the round camera buttons down the right edge.
 * A fit padded by less puts the ends of the road under them: on an iPhone 17 a 400 m road fitted
 * with 80 and 160 had its first and last 30 m behind the bar and the buttons.
 */
const CHROME_TOP = 100
const CHROME_BOTTOM = 200
const CHROME_RIGHT = 72
/** Zoom a press of the locate control flies to, unless the map is already closer. */
const FOLLOW_ZOOM = 16

export const FieldMap = forwardRef<FieldMapHandle, Props>(function FieldMap(props, ref) {
  const reduced = useReduceMotion()
  const camera = useRef<CameraRef>(null)
  const native = useRef<MapRef>(null)
  const lastCamera = useRef<Pick<ViewState, 'center' | 'zoom' | 'bearing' | 'pitch'> | undefined>(undefined)
  const fitted = useRef(!props.workspace.offline && props.workspace.inField)
  const indoor = !!props.workspace.indoor
  const ski = !!props.workspace.ski
  const special = indoor || ski
  const [campus, setCampus] = useState<CampusOverlay>()
  const floorVisible = indoor && !campus?.visible
  const backgroundHidden = floorVisible || !!props.workspace.presentation.reader?.comparison
  const { onIndoorFloor } = props
  useLayoutEffect(() => onIndoorFloor(floorVisible), [onIndoorFloor, floorVisible])
  const scale = useRef<MapScaleHandle>(null)
  const [transitView] = useState(() => transitCamera(props.workspace.offline?.camera.z ?? cityView.z))
  const [regionalView] = useState(regionalCamera)
  const [campusView] = useState(campusCamera)
  const [styleRevision, setStyleRevision] = useState(0)
  const { surface, workspace } = props
  const requested = workspace.downloads.raised && surface.terrain
  const {
    container: terrainContainerRef,
    raised: terrainRaised,
    boundSource,
  } = useNativeTerrain(surface.terrain ?? '', styleRevision, requested ? 1 : 0, {
    waitForGround: surface.online,
    onUnavailable: () => {
      workspace.downloads.raiseTerrain(false)
      Alert.alert('3D terrain unavailable', 'The flat map is still available.')
    },
  })
  const wasRaised = useRef(false)
  useEffect(() => {
    if (terrainRaised === wasRaised.current) return
    wasRaised.current = terrainRaised
    const view = camera.current
    if (!special && view)
      void view
        .setStop({ pitch: terrainRaised ? 50 : 0, duration: reduced ? 0 : 350, easing: 'ease' })
        .catch((error) => {
          if (camera.current === view) console.warn('Could not tilt the map', error)
        })
  }, [terrainRaised, special, reduced])
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  // Keep the camera target above the half-height chart and below the key.
  const { frame, reader } = props.workspace.presentation
  const header = reader?.stage?.header ?? 0
  const covered = header || frame.left || frame.bottom < height
  const focusPadding = useMemo(
    () =>
      covered
        ? {
            top: insets.top + header + 36,
            left: frame.left + 30,
            right: insets.right + 30,
            bottom: height - frame.bottom + 36,
          }
        : undefined,
    [covered, header, insets.top, insets.right, frame.left, frame.bottom, height],
  )
  const safe = ornamentsRespectSafeArea ? { top: 0, right: 0 } : insets
  // The app's own labels are set light on the dark basemap and dark on the light one.
  const dark = props.darkMap
  const labelPaint = { 'text-color': dark ? '#f2f2f7' : '#1c1c1e', 'text-halo-color': dark ? '#000000' : '#ffffff' }
  const padding = useMemo(
    () => ({
      top: insets.top + (props.landscape ? 64 : CHROME_TOP),
      right: insets.right + CHROME_RIGHT,
      bottom: insets.bottom + (props.landscape ? 90 : CHROME_BOTTOM),
      left: insets.left + 40,
    }),
    [insets.top, insets.bottom, insets.left, insets.right, props.landscape],
  )
  // Campus borrows the live map. Its camera moves must never change the
  // Explorer or Field bookmark, even after a pan or a building visit.
  const returnView = useRef<typeof lastCamera.current>(undefined)
  const [resume, setResume] = useState<InitialViewState>()
  // Ski Hills owns a separate full-screen Metal view. When the underlying
  // surface detaches, keep its camera and wait for the new style on return.
  const attachSurface = useLiveAction((surface: typeof terrainContainerRef.current) => {
    terrainContainerRef.current = surface
    if (surface) return
    const view = returnView.current ?? lastCamera.current
    setResume(view && { ...view, padding: fitted.current ? padding : undefined })
    returnView.current = undefined
    setStyleRevision(0)
  })
  useLayoutEffect(() => {
    if (!indoor) {
      // Camera reinstalls its imperative handle on each render. Restore after
      // that commit, while the previous camera ref would be null in cleanup.
      if (returnView.current) {
        const inset = fitted.current ? padding : { top: 0, right: 0, bottom: 0, left: 0 }
        camera.current?.jumpTo({ ...returnView.current, padding: inset })
        returnView.current = undefined
      }
      return
    }
    // Opened from Field, the live map shows Field's view; the visit returns to Explorer's own.
    const explore = props.workspace.indoor?.returnTo
    if (explore) {
      const { lng, lat, z, pitch = 0, bearing = 0 } = explore
      returnView.current = { center: [lng, lat], zoom: z, pitch, bearing }
      return
    }
    returnView.current = lastCamera.current
    let current = true
    // A map opened directly from the catalogue may have no region event yet.
    // MapLibre can throw synchronously while its native view is reattaching.
    async function rememberCamera() {
      if (!native.current) return
      try {
        const { center, zoom, pitch, bearing } = await native.current.getViewState()
        if (current) returnView.current = { center, zoom, pitch, bearing }
      } catch {
        // Keep the last completed region change as the return view.
      }
    }
    void rememberCamera()
    return () => {
      current = false
    }
  }, [indoor])
  useImperativeHandle(
    ref,
    () => ({
      followTable(top) {
        if (props.workspace.panel === 'table') scale.current?.followTable(top)
      },
      async captureImage() {
        const renderer = native.current
        if (!renderer) throw Error('Wait for the map to open.')
        // MapLibre captures the map surface without the sheet or other Field controls.
        const uri = await renderer.createStaticMapImage({ output: 'base64' })
        if (renderer !== native.current) throw Error('The map changed. Please try again.')
        return { uri, attribution: mapImageCredit(props.mapStyle) }
      },
      async showAttribution() {
        if (!native.current) throw Error('Wait for the map to open.')
        // MapLibre's own dialog is empty for a map saved on the phone: it reads the credits from the network.
        const saved = props.workspace.offline ? mapImageCredit(props.mapStyle) : ''
        if (saved) Alert.alert('Map information', saved)
        else await native.current.showAttribution()
      },
      async view() {
        if (!native.current) throw Error('Wait for the map to open.')
        const { center, zoom, bounds } = await native.current.getViewState()
        return { camera: { lng: center[0], lat: center[1], z: zoom }, bounds }
      },
      beginFrame() {
        const original = lastCamera.current
        const inset = fitted.current ? padding : undefined
        if (original && (original.bearing || original.pitch))
          camera.current?.jumpTo({ center: original.center, bearing: 0, pitch: 0, padding: inset })
        return () => {
          if (original) camera.current?.jumpTo({ ...original, padding: inset })
        }
      },
      async frameView(rect) {
        const renderer = native.current
        if (!renderer) throw Error('Wait for the map to open.')
        return frameView(rect, await renderer.getViewState(), (point) => renderer.unproject(point))
      },
      async visibleBounds() {
        const renderer = native.current
        if (!renderer) throw Error('Wait for the map to open.')
        const { bounds } = await renderer.getViewState()
        return openBounds(frame, bounds, (point) => renderer.unproject(point))
      },
      async reveal(lng, lat, current) {
        const renderer = native.current
        if (!renderer) return
        const point = await renderer.project([lng, lat])
        const pixel = revealCenter(frame, point, insets.top)
        if (!pixel) return
        const center = await renderer.unproject(pixel)
        if (current() && renderer === native.current && center.every(Number.isFinite)) {
          fitted.current = false
          camera.current?.easeTo({ center, duration: reduced ? 0 : 280 })
        }
      },
      move: ({ lng, lat, z, fitted: restoreFit, pitch, bearing, motion }) => {
        fitted.current = !!restoreFit && !focusPadding
        const target = {
          center: [lng, lat] as [number, number],
          padding: fitted.current ? padding : focusPadding,
          zoom: z,
          pitch,
          bearing,
        }
        // Opening Ski Hills from Field also switches back to Explorer's bookmark.
        if (ski) setResume(target)
        else if (reduced || motion?.sceneTransition === 'jump') camera.current?.jumpTo(target)
        else if (motion?.sceneTransition === 'ease')
          camera.current?.easeTo({ ...target, duration: motion.sceneTransitionMs })
        else camera.current?.flyTo({ ...target, duration: motion?.sceneTransitionMs ?? 460 })
      },
      fit: (bounds) => {
        fitted.current = !focusPadding
        if (ski) return setResume({ bounds, padding: focusPadding ?? padding })
        camera.current?.fitBounds(bounds, {
          padding: focusPadding ?? padding,
          duration: reduced ? 0 : 600,
        })
      },
      centre: (lon, lat) => {
        fitted.current = false
        camera.current?.flyTo({ center: [lon, lat], zoom: 16, duration: 600 })
      },
      northUp() {
        const renderer = native.current
        if (!renderer) return
        // The centre the map shows now, not the last settled one, so turning does not pull it back.
        void renderer
          .getViewState()
          .then(({ center }) => {
            if (renderer === native.current) camera.current?.easeTo({ center, bearing: 0, duration: reduced ? 0 : 300 })
          })
          .catch(() => {})
      },
    }),
    [padding, reduced, insets.top, frame, focusPadding, props.workspace.panel, props.mapStyle, ski],
  )
  // Following: the first move flies in (and turns to the heading); later fixes and headings ease the camera after
  // it. Moves are skipped while the fly-in runs, which a fix or a heading ten times a second would cut short.
  const followed = special ? 'off' : (props.follow ?? 'off')
  const followFix = followed === 'off' ? null : props.fix
  const followHeading = followed === 'heading' ? (props.heading?.heading ?? null) : null
  const follow = useRef<{ mode: FollowMode; busyUntil: number }>({ mode: 'off', busyUntil: 0 })
  useEffect(() => {
    const was = follow.current.mode
    follow.current.mode = followed
    // Stopping moves nothing: another view taking over, a lost fix or a gesture leaves the camera where it is.
    // Only the locate control turns the map back to north up (`northUp`).
    if (followed === 'off' || !followFix) return
    const center: [number, number] = [followFix.lon, followFix.lat]
    const bearing = followHeading === null ? {} : { bearing: followHeading }
    const now = Date.now()
    fitted.current = false
    if (was !== followed) {
      const duration = reduced ? 0 : was === 'off' ? 600 : 300
      follow.current.busyUntil = now + duration
      const zoom = Math.max(FOLLOW_ZOOM, lastCamera.current?.zoom ?? 0)
      if (was === 'off') camera.current?.flyTo({ center, zoom, ...bearing, duration })
      else camera.current?.easeTo({ center, ...bearing, duration })
      return
    }
    if (now < follow.current.busyUntil) return
    camera.current?.easeTo({ center, ...bearing, duration: reduced ? 0 : 160, easing: 'linear' })
  }, [followed, followFix, followHeading, reduced])
  const pack = useMemo(() => packFeatures(props.issues, props.activeIssueId), [props.issues, props.activeIssueId])
  const counts = useMemo(() => countStyle(props.mapStyle, dark), [props.mapStyle, dark])
  if (ski) return null
  const fieldLayers = special ? null : (
    <>
      <MapLayers
        transitView={transitView}
        counts={counts}
        styleRevision={styleRevision}
        workspace={props.workspace}
        labels={props.labels}
        drawing={props.drawing}
      />
      {surface.live && <RegionalLayers camera={regionalView} regional={props.regional} drawing={props.drawing} />}
      {surface.live && (
        <DatedImageryLayers state={props.regional.imagery} camera={regionalView} basemap={props.mapStyle} />
      )}
      {surface.live && <ReliefHereLayer tool={props.regional.relief} camera={regionalView} basemap={props.mapStyle} />}
      {surface.live && <ForecastLayer basemap={props.mapStyle} />}
      {props.workspace.framing?.polygon ? (
        <GeoJSONSource
          id="download-preview"
          data={{ type: 'Feature', properties: {}, geometry: props.workspace.framing.polygon }}
        >
          <Layer type="fill" id="download-shape" paint={{ 'fill-color': '#007aff', 'fill-opacity': 0.15 }} />
          <Layer type="line" id="download-halo" paint={{ 'line-color': '#ffffff', 'line-width': 5 }} />
          <Layer type="line" id="download-outline" paint={{ 'line-color': '#007aff', 'line-width': 2.5 }} />
        </GeoJSONSource>
      ) : null}
      <SelectionOverlay w={props.workspace} reduced={reduced} drawing={props.drawing} />

      <MeasurementLayers
        surveys={props.surveys}
        draft={props.draft}
        activeVertex={props.activeVertex}
        onNote={props.onNote}
      />
      <GeoJSONSource id="issued-lines" data={pack.lines}>
        <Layer
          type="line"
          id="issued-line-casing"
          paint={{ 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.9 }}
          layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        />
        <Layer
          type="line"
          id="issued-line"
          paint={{
            'line-color': ['case', ['get', 'active'], '#d82f1f', '#a0645e'],
            'line-width': 4,
          }}
          layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        />
      </GeoJSONSource>

      <GeoJSONSource id="check-ranges" data={pack.checkRanges}>
        <Layer
          type="line"
          id="check-range"
          paint={{ 'line-color': ['get', 'colour'], 'line-width': 9, 'line-opacity': 0.55 }}
        />
      </GeoJSONSource>

      <GeoJSONSource id="ticks" data={pack.ticks}>
        <Layer
          type="circle"
          id="tick"
          paint={{
            'circle-radius': 3,
            'circle-color': '#ffffff',
            'circle-stroke-color': '#333333',
            'circle-stroke-width': 1,
          }}
        />
        {props.labels ? (
          <Layer
            type="symbol"
            id="tick-label"
            minzoom={13}
            layout={{
              'text-field': ['get', 'label'],
              'text-font': ONLINE_LABEL_FONT,
              'text-size': 11,
              'text-offset': [0, 1.1],
              'text-anchor': 'top',
            }}
            paint={{ ...labelPaint, 'text-halo-width': 1.5 }}
          />
        ) : null}
      </GeoJSONSource>

      <GeoJSONSource id="check-points" data={pack.checkPoints}>
        <Layer
          type="circle"
          id="check"
          paint={{
            'circle-radius': 8,
            'circle-color': ['get', 'colour'],
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2,
          }}
        />
        {props.labels ? (
          <Layer
            type="symbol"
            id="check-label"
            layout={{
              'text-field': ['get', 'label'],
              'text-font': ONLINE_LABEL_FONT,
              'text-size': 13,
              'text-offset': [0, -1.4],
              'text-anchor': 'bottom',
            }}
            paint={{ ...labelPaint, 'text-halo-width': 2 }}
          />
        ) : null}
      </GeoJSONSource>

      <LibraryLayers shown={props.library ?? null} />
      <ObservationLayers
        observations={props.observations}
        surveys={props.surveys}
        pending={props.pending}
        onNote={props.onNote}
      />
    </>
  )
  const map = (
    <Map
      ref={native}
      accessibilityElementsHidden={backgroundHidden}
      importantForAccessibility={backgroundHidden ? 'no-hide-descendants' : 'auto'}
      pointerEvents={backgroundHidden ? 'none' : 'auto'}
      style={StyleSheet.absoluteFill}
      mapStyle={props.mapStyle as string}
      // The shared information control opens the native attribution dialog.
      attribution={false}
      attributionPosition={
        props.attributionPosition && {
          top: Math.max(0, props.attributionPosition.top - (ornamentsRespectSafeArea ? insets.top : 0)),
          right: Math.max(0, props.attributionPosition.right - (ornamentsRespectSafeArea ? insets.right : 0)),
        }
      }
      compassPosition={{
        top: safe.top + (props.landscape ? 12 : 126),
        right: safe.right + (props.landscape ? 78 : 16),
      }}
      logo={false}
      // A followed step turns the map to face the way ahead, under cards that cover the compass.
      compass={
        !props.workspace.framing &&
        !campus?.cards &&
        !reader?.stage?.mode.hideControls &&
        (!reader?.stage?.overlay || reader.minimized)
      }
      touchRotate={!props.workspace.framing}
      touchPitch={!props.workspace.framing}
      scaleBar={false}
      onRegionWillChange={({ nativeEvent }) => {
        if (special) return
        if (props.workspace.framing) props.workspace.setFrameMoving(true)
        if (nativeEvent.userInteraction) {
          if (follow.current.mode !== 'off') {
            // Ended by hand: the map stays as the reader turned it.
            follow.current.mode = 'off'
            props.onFollowEnd?.()
          }
          props.workspace.onMapInteraction()
        }
      }}
      onRegionIsChanging={({ nativeEvent }) => {
        if (!special && nativeEvent.userInteraction) {
          const { center, zoom, bounds } = nativeEvent
          props.workspace.onProjectPan({ lng: center[0], lat: center[1], z: zoom }, bounds, true)
        }
        scale.current?.update(nativeEvent.pitch, true)
        transitView.update(nativeEvent.zoom)
        campusView.update(nativeEvent)
        regionalView.update(nativeEvent, true)
      }}
      onDidFinishLoadingStyle={() => setStyleRevision((i) => i + 1)}
      // The forecast's hand-off waits for this before showing its next time (`weather/mapRendered.ts`).
      onDidFinishRenderingMapFully={mapRendered}
      onRegionDidChange={({ nativeEvent: v }) => {
        scale.current?.update(v.pitch)
        transitView.update(v.zoom)
        campusView.update(v, true)
        regionalView.update(v, false)
        if (special) return
        lastCamera.current = { center: v.center, zoom: v.zoom, bearing: v.bearing, pitch: v.pitch }
        props.workspace.onCamera(
          { lng: v.center[0], lat: v.center[1], z: v.zoom },
          v.userInteraction ? v.bounds : undefined,
          { fitted: fitted.current, pitch: v.pitch, bearing: v.bearing },
        )
      }}
      onPress={(event) => {
        if (indoor && campus?.mesh) {
          campus.mesh(event.nativeEvent.point)
          return
        }
        if (special) return
        props.workspace.onMapInteraction()
        const { lngLat } = event.nativeEvent
        props.onPress([lngLat[0], lngLat[1]])
      }}
    >
      <Camera
        ref={camera}
        initialViewState={
          resume ??
          (props.workspace.offline
            ? {
                center: [props.workspace.offline.camera.lng, props.workspace.offline.camera.lat],
                zoom: props.workspace.offline.camera.z,
              }
            : props.workspace.inField
              ? { bounds: props.initialBounds ?? BC, padding }
              : { center: [cityView.lng, cityView.lat], zoom: cityView.z })
        }
      />
      {requested === fieldElevation.id || boundSource === fieldElevation.id ? (
        <RasterDEMSource {...fieldElevation} />
      ) : null}
      {indoor
        ? campus && (
            <CampusLayers
              camera={camera}
              view={campusView}
              reduced={reduced}
              dark={dark}
              basemap={props.mapStyle}
              overlay={campus}
            />
          )
        : fieldLayers}
      <PositionLayer
        fix={props.fix}
        heading={props.heading?.heading}
        headingAccuracy={props.heading?.accuracy}
        styleRevision={styleRevision}
      />
    </Map>
  )
  const scaleBar =
    !props.workspace.framing && !backgroundHidden ? (
      <MapScale
        ref={scale}
        rightAlign={!!reader?.tour}
        settings={props.workspace.scale}
        onChange={props.workspace.setScale}
        reduced={reduced}
        map={native}
        styleRevision={styleRevision}
        left={Math.max(insets.left, frame.left) + mapControlInset}
        footer={indoor && campus ? campus.footer : Math.max(insets.bottom, props.footerHeight)}
        sheetTop={frame.bottom}
      />
    ) : null
  return (
    <>
      <MapContainer style={StyleSheet.absoluteFill} collapsable={false} ref={attachSurface}>
        {map}
      </MapContainer>
      {indoor ? (
        <IndoorMap
          scaleBar={scaleBar}
          map={native}
          campusView={campusView}
          {...props.indoor}
          mapDark={dark}
          publish={setCampus}
          fix={props.fix}
          centre={(lon, lat) => camera.current?.flyTo({ center: [lon, lat], zoom: 17, duration: reduced ? 0 : 600 })}
        />
      ) : (
        scaleBar
      )}
    </>
  )
})

/** The same notes, photos and pending point on the Field map and an active Mini map. */
export function ObservationLayers(props: Pick<Props, 'observations' | 'surveys' | 'pending' | 'onNote'>) {
  const previews = useMemo(() => {
    const pins: {
      id: string
      name: string
      shape?: boolean
      position: [number, number]
      label: string
      date: string
    }[] = []
    for (const o of props.observations)
      if (o.photo)
        pins.push({
          id: o.id,
          name: o.photo,
          position: [o.coordinate[0], o.coordinate[1]],
          label: o.title || o.caption || 'Point',
          date: o.recordedAt,
        })
    for (const s of props.surveys ?? [])
      if (s.photo)
        pins.push({
          id: surveyId(s),
          name: s.photo,
          position: s.points[0],
          shape: true,
          label: s.title || s.caption || 'Measurement',
          date: s.at,
        })
    return pins.sort((a, b) => b.date.localeCompare(a.date)).slice(0, previewLimit)
  }, [props.observations, props.surveys])
  const observed = useMemo(() => observationFeatures(props.observations), [props.observations])
  const pending = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: props.pending
        ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: props.pending } }]
        : [],
    }),
    [props.pending],
  )

  return (
    <>
      <GeoJSONSource
        id="observations"
        data={observed}
        onPress={
          props.onNote
            ? (event) => {
                const id = event.nativeEvent.features[0]?.properties?.id
                if (typeof id === 'string') props.onNote?.(id)
              }
            : undefined
        }
      >
        <Layer
          type="circle"
          id="observation"
          paint={{
            'circle-radius': ['case', ['get', 'hasPhoto'], 9, 6],
            'circle-color': [
              'coalesce',
              ['get', 'color'],
              ['case', ['get', 'hasPhoto'], '#007c76', ['get', 'linked'], '#ff8c2f', '#ffd23f'],
            ],
            'circle-stroke-color': '#1a1a1a',
            'circle-stroke-width': 1.5,
          }}
        />
      </GeoJSONSource>

      {props.onNote
        ? previews.map((pin) => (
            <Marker
              key={pin.id}
              id={'photo-' + pin.id}
              lngLat={pin.position}
              anchor={pin.shape ? 'left' : 'bottom'}
              offset={pin.shape ? [8, 0] : [0, -9]}
              onPress={() => props.onNote?.(pin.id)}
            >
              <Image
                accessibilityLabel={'Open photo for ' + pin.label}
                source={{ uri: photoUri(pin.name) }}
                style={{ width: 44, height: 44, borderRadius: 11, borderColor: '#ffffff', borderWidth: 2 }}
                resizeMode="cover"
              />
            </Marker>
          ))
        : null}
      <GeoJSONSource id="pending" data={pending}>
        <Layer
          type="circle"
          id="pending"
          paint={{
            'circle-radius': 10,
            'circle-color': 'rgba(0,0,0,0)',
            'circle-stroke-color': '#111111',
            'circle-stroke-width': 3,
          }}
        />
      </GeoJSONSource>
    </>
  )
}
