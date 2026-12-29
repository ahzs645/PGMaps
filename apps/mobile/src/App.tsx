import { TripSheet } from './outdoors/TripSheet'
import type { PlanStage } from '@/maps/outdoors/planStages'
import { SpecialistWorkspace, type SpecialistTool } from './outdoors/SpecialistWorkspace'
import { useDatedImagery } from './outdoors/DatedImagery'
import { useReliefHere } from './outdoors/ReliefHere'
import { useRegionalLayers } from './outdoors/RegionalLayers'
import { Boundary } from './features/diagnostics/Boundary'
import { FieldLibrary, shareMap } from './features/forms/FieldLibrary'
import { pickIncoming, reviewField } from './features/field/incoming'
import { useInbox } from './navigation/useInbox'
import { useNavigation } from './navigation/useNavigation'
import { useLiveAction } from './components/useLiveAction'
import type { MapCamera } from '@/lib/mapApps/links'
import { useSheetLibrary } from './field/useSheetLibrary'
import { File } from 'expo-file-system'
import { MeasureMenu, SurveyTools, useSurvey, surveyHint } from './field/SurveyTools'
import { noteBounds } from '@/lib/fieldNotes/notebook'
import { OfflineProject } from './field/OfflineProject'
import { projectMapStyle } from './field/projectMapFiles'
import { itemCount, newAssets } from '@/lib/fieldNotes/project'
import { TeamFiles } from './field/TeamFiles'
import { relatedOptions, type FieldForm } from '@/lib/fieldNotes/forms'
import { useLayerChoice } from '@/components/field-notes/useLayerChoice'
import { entries } from './field/notes'
import { missingPhotos } from './field/exportReview'
import { shareNotes, openNotes, shareGpx } from './field/exchange'
import type { PhoneObservation } from './observations/model'
import { validSurvey, surveyId, type Survey } from './field/survey'
import { elevationAt } from './field/importSheets'
import { boundsOf, onSheet } from './field/sheets'
import { randomUUID } from 'expo-crypto'
import { importPack, importArchive } from './features/field/maps'
import * as Sharing from 'expo-sharing'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Appearance,
  Alert,
  ActivityIndicator,
  BackHandler,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { initialWindowMetrics, SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Coordinate } from '@/pages/dev-forestry-roads/types'
import { cableLayoutNative } from '../modules/cable-layout'
import { onlineStyle, pmtilesStyle, usesDarkMap } from './basemap/styles'
import { MapAppearanceSection } from './features/settings/MapAppearanceSection'
import { BackupSection } from './features/settings/BackupSection'
import { MapSettings } from './features/settings/MapSettings'
import { BearingSection } from './features/settings/BearingSection'
import { WeatherSection } from './features/settings/WeatherSection'
import { cableLayoutSelfCheck } from './cableLayout/selfCheck'
import { FieldMap, ObservationLayers, type FieldMapHandle } from './components/FieldMap'
import { launchBackground } from './components/launch'
import { MapSurface } from './components/Glass'
import { ObservationsSheet } from './components/ObservationsSheet'
import { PacksSheet } from './components/PacksSheet'
import { RecordSheet } from './components/RecordSheet'
import { haptic } from './components/haptics'
import {
  ActionButton,
  mapControlInset,
  mapControlSize,
  mapHeader,
  Notice,
  PackBar,
  PositionLine,
  RoundButton,
  StoryModeButton,
} from './components/MapChrome'
import { AddSheet, LayersSheet } from './features/map/MapCommands'
import { fieldSurface } from './maps/fieldSurface'
import type { MapAction } from '@/lib/mapApps/controls'
import { AccentContext, useTheme, MapDark } from './components/theme'
import { useTracking } from './location/Tracking'
import { useLocation } from './location/useLocation'
import { useDeviceHeading } from './location/useDeviceHeading'
import { BearingReferenceContext } from './location/bearingReference'
import { TemperatureDisplayContext } from './weather/temperatureDisplay'
import { usePersistedForecast } from './weather/useForecast'
import { personalRateOptions } from '@/lib/activity/munterProfiles'
import { bearingLabel, declinationLabel, nextFollowMode, type FollowMode } from './location/compass'
import { exportFileName, observationsKml } from './observations/exportKml'
import { observationsKmz } from './observations/kmz'
import { issueBounds } from './pack/mapFeatures'
import {
  basemapUri,
  deleteBasemap,
  deletePhoto,
  loadImage,
  photoBytes,
  photoUri,
  writeExport,
} from './storage/expoStorage'
import { withObservation, withoutObservation, withoutPack, type FieldPreferences } from './storage/state'
import { useMapMotion, useReduceMotion } from './components/useMapMotion'
import { MapNavigation } from './components/native/MapNavigation'
import { MapCreditSession } from './components/MapCredits'
import { MapTimeline } from './components/MapTimeline'
import { useMapWorkspace } from './maps/useMapWorkspace'
import { areaStyle } from './offline/files'
import { ProjectComparison } from './projects/ProjectComparison'
import { StoryMapKey } from './projects/StoryLegend'
import { MapKey } from './maps/Legend'
import { Cloudburst } from './cloudburst/Cloudburst'
import { MapPanels, useMapPages } from './maps/MapPanels'
import { MiniApps } from './miniapps/MiniApps'
import { MiniAppViewer, type MiniMapHandle } from './miniapps/MiniAppViewer'
import { useMapLibrary, type MiniMapRequest } from './miniapps/useMapLibrary'
import { hills as skiHills } from './ski/catalogue'
import { SkiMap } from './ski/SkiMap'
import { readSkiChoices } from './ski/choices'
import { isIndoorDefault, readCampusChoices } from './indoor/catalogue'
import { indoorMap } from '@/pages/dev-indoor-maps/presentation'
import { useAppStore } from './storage/useAppStore'
import { useAppUpdates } from './updates/useAppUpdates'
import { LibrarySheet } from './library/LibrarySheet'
import { SharePrivacyContext } from './library/SharePrivacy'
import { SHARE_ALL, type SharePrivacy } from '@/lib/share/privacy'
import { readLibraryAddress, readLibraryFile, type PendingImport } from './library/actions'
import { receiveFile } from './library/receive'
import { isMiniMapFile, type Offer } from '@/lib/transfer'
import { libraryMapData, type LibraryMapData } from './library/mapData'
import { itemLabel } from '@/lib/library/model'
import type { SavedSearch } from './search/SavedResults'
import { saveToLibrary } from './library/save'

export default function App() {
  useCableLayoutSelfCheck()
  return (
    // Expo can miss the automatic dismissal on a dev-client reload. The first layout
    // can show the loading or recovery UI even before a map or its tiles are ready.
    <SafeAreaProvider initialMetrics={initialWindowMetrics} onLayout={SplashScreen.hide}>
      <Boundary>
        <MapWorkspace />
      </Boundary>
    </SafeAreaProvider>
  )
}

/**
 * In a development build that holds the native cable-layout module, checks it against the
 * WebAssembly's reply (`cableLayout/selfCheck.ts`) once and logs pass or fail. A build without the
 * module (one that excludes it from autolinking) logs nothing. Field review is the app's job: there
 * is no cable screen, and a release build runs nothing.
 */
function useCableLayoutSelfCheck() {
  useEffect(() => {
    if (!__DEV__ || !cableLayoutNative) return
    void cableLayoutSelfCheck(cableLayoutNative).then((r) =>
      console.log(r.pass ? 'Cable layout self-check: pass' : `Cable layout self-check: FAIL. ${r.failures.join(' ')}`),
    )
  }, [])
}

function MapWorkspace() {
  const store = useAppStore()
  const mode = store.state?.appAppearance
  useEffect(() => {
    Appearance.setColorScheme(!mode || mode === 'system' ? 'auto' : mode)
  }, [mode])
  const { update, setNotice } = store
  const privacy = store.state?.sharePrivacy ?? SHARE_ALL
  const sharing = useMemo(
    () => ({
      privacy,
      choose: (sharePrivacy: SharePrivacy) =>
        void update((s) => ({ ...s, sharePrivacy })).catch((e: Error) => setNotice(e.message)),
    }),
    [privacy, update, setNotice],
  )
  return (
    <AccentContext value={store.state?.accent ?? 'blue'}>
      <BearingReferenceContext value={store.state?.bearingReference ?? 'true'}>
        <TemperatureDisplayContext value={store.state?.temperatureDisplay ?? 'air'}>
          <SharePrivacyContext value={sharing}>
            <MapScreen store={store} />
          </SharePrivacyContext>
        </TemperatureDisplayContext>
      </BearingReferenceContext>
    </AccentContext>
  )
}

function MapScreen({ store }: { store: ReturnType<typeof useAppStore> }) {
  const { state, packs, update, notice, setNotice, flush, reopen } = store
  const updates = useAppUpdates(flush)
  const phone = useLocation()
  const tracking = useTracking(update, state?.activity, state?.scale?.unit === 'imperial' ? 'imperial' : 'metric')
  const location = tracking.endpoint
    ? { status: tracking.fix ? 'watching' : 'unavailable', message: tracking.status, fix: tracking.fix }
    : phone
  const tools = useSurvey(location.fix, state, update)
  const { draft } = tools
  const [areaSketch, setAreaSketch] = useState<{
    done: (survey: Survey) => void
    cancel?: () => void
    single?: boolean
  }>()
  const map = useRef<FieldMapHandle>(null)
  const miniCamera = useRef<MiniMapHandle>(null)
  const [placing, setPlacing] = useState<'point' | 'photo' | false | { form?: FieldForm }>(false)
  // Back on Android asks about a drawing, or drops an unplaced point. Unhandled, it closed the app and lost both.
  function cancelSketch() {
    if (!areaSketch) return tools.cancel()
    areaSketch.cancel?.()
    setAreaSketch(undefined)
    tools.finish()
  }
  const stepBack = useLiveAction(() => {
    if (draft && areaSketch?.cancel) cancelSketch()
    else if (draft) tools.cancel()
    else setPlacing(false)
  })
  const marking = !!draft || !!placing
  useEffect(() => {
    if (!marking) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      stepBack()
      return true
    })
    return () => back.remove()
  }, [marking, stepBack])
  const [fieldNotes, setFieldNotes] = useState(true)
  const [exploreNotes, setExploreNotes] = useState(false)
  const [showPacks, setShowPacks] = useState(true)
  const [tabHeight, setTabHeight] = useState(0)
  const [footerHeight, setFooterHeight] = useState(0)
  const { width, height } = useWindowDimensions()
  const safe = useSafeAreaInsets()
  const infoAnchor = useRef<React.ComponentRef<typeof View>>(null)
  const [attributionPosition, setAttributionPosition] = useState<{ top: number; right: number }>()
  const usable = width - safe.left - safe.right
  const landscape = width > height && height < 540 && usable >= 560
  const navigation = useNavigation()
  const { sheet, setSheet, target, setTarget } = navigation
  const [photoPoint, markPhotoPoint] = useState<Coordinate | null>(null)
  const importLayers = useLayerChoice()
  const [project, setProject] = useState(newAssets)
  const [busy, setBusy] = useState(false)
  const [miniApps, setMiniApps] = useState<MiniMapRequest>()
  const [miniMapIdle, setMiniMapIdle] = useState(false)
  // A library list on the map, and a shared list from a link waiting for its preview.
  const [libraryShown, setLibraryShown] = useState<LibraryMapData | null>(null)
  const [libraryTrails, setLibraryTrails] = useState(false)
  const [libraryPending, setLibraryPending] = useState<PendingImport | null>(null)
  // "Save to library" from Notes and from the record sheet (library/save.ts).
  const keepInLibrary = (item: Parameters<typeof saveToLibrary>[0]) =>
    void saveToLibrary(item)
      .then((message) => {
        haptic.done()
        setNotice(message)
      })
      .catch((error: Error) => {
        haptic.refused()
        setNotice(error.message)
      })
  const theme = useTheme()
  const dark = usesDarkMap(state?.mapAppearance, theme.dark)

  const issues = useMemo(() => packs.packs.map((p) => p.issue), [packs])
  const active = issues.find((i) => i.id === state?.activeIssueId) ?? null

  const library = useSheetLibrary(state, update, map, () => {
    setProject((p) => ((p.activeMap ?? -1) >= 0 ? { ...p, activeMap: -1 } : p))
    setSheet(null)
  })
  const deviceSheet = library.active
  const fieldMap = project.maps?.[project.activeMap ?? -1]
  const fieldBounds =
    fieldMap && fieldMap.kind !== 'streets'
      ? boundsOf(fieldMap.registration.corners)
      : fieldMap
        ? null
        : deviceSheet
          ? boundsOf(deviceSheet.corners)
          : issueBounds(active)
  const [specialist, openSpecialist] = useState<SpecialistTool>()
  const [tripStage, setTripStage] = useState<PlanStage>()
  const workspace = useMapWorkspace({
    specialist: !!specialist,
    openOnline: openSpecialist,
    map,
    drawingArea: !!areaSketch,
    drawArea: (done, kind = 'polygon') => {
      if (draft || placing) return
      setAreaSketch({ done })
      tools.start(kind)
    },
    state,
    update,
    position: location.fix ? { lat: location.fix.lat, lng: location.fix.lon } : undefined,
    navigation,
    fieldBounds,
    fieldSource: fieldMap ?? deviceSheet?.id ?? active?.id,
  })
  const { inField } = workspace
  const reduced = useReduceMotion()
  // Mini maps, the indoor map and ski hills swap in their own controls. A native opacity
  // animation with no mounted target can leave Explorer invisible when its controls return.
  const ownControls = !!(workspace.miniMap || workspace.indoor || workspace.ski)
  const fieldProgress = useMapMotion(inField ? 1 : 0, reduced || ownControls)
  // Explore and Field share the live map. Only the controls that change with the mode fade in.
  const controlsOpacity = useMemo(
    () => (inField ? fieldProgress : Animated.subtract(1, fieldProgress)),
    [fieldProgress, inField],
  )
  const showNotes = inField ? fieldNotes : exploreNotes
  const setShowNotes = inField ? setFieldNotes : setExploreNotes
  const projectMap = inField ? fieldMap : undefined
  const indoor = !!workspace.indoor
  // An indoor floor drawing, not the live map, is behind the chrome; it follows the map appearance.
  const [indoorFloor, setIndoorFloor] = useState(false)
  const selectedMap = workspace.visibleMiniMap
  const fieldMini = inField ? selectedMap : undefined
  const activeCamera = selectedMap ? miniCamera : map
  const mapCentre = workspace.resultCenter()
  function locateGround([lng, lat]: Coordinate) {
    markPhotoPoint([lng, lat])
    activeCamera.current?.centre(lng, lat)
    setNotice('Ring marks the estimated ground point. Tap the map to clear it.')
  }
  function showDrawing(shown: LibraryMapData) {
    setNotice(null)
    setLibraryShown(shown)
    setSheet(null)
    const b = shown.bounds
    if (!b) return
    if (b[0] === b[2] && b[1] === b[3]) activeCamera.current?.centre(b[0], b[1])
    else activeCamera.current?.fit(b)
  }

  function showShared(camera: MapCamera) {
    markPhotoPoint(null)
    setSheet(null)
    workspace.openShared(camera)
  }
  /** A file waiting on a computer: asked first, then opened where that kind of file belongs. */
  async function receive(offer: Offer) {
    const agreed = await new Promise<boolean>((resolve) =>
      Alert.alert(
        'Receive a file from this computer?',
        'Only continue if you just scanned the code on your own screen. You can check the file before it is saved.\n\n' +
          offer.host,
        [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Receive', onPress: () => resolve(true) },
        ],
        { onDismiss: () => resolve(false) },
      ),
    )
    if (!agreed) return
    setBusy(true)
    try {
      const received = await receiveFile(offer, setNotice).finally(() => setNotice(null))
      if (isMiniMapFile(received.name)) return setMiniApps({ file: received })
      try {
        setLibraryPending(await readLibraryFile(received.file, received.name))
      } finally {
        received.discard()
      }
      setSheet('library')
    } finally {
      setBusy(false)
    }
  }
  const inbox = useInbox(
    miniApps
      ? !miniApps.url && !miniApps.file && miniMapIdle && 'mini-map'
      : !!state &&
          (!sheet || sheet === 'observations') &&
          !busy &&
          !target &&
          !draft &&
          !placing &&
          !library.importing &&
          !workspace.downloads.progress &&
          (!workspace.panel || workspace.tabPage || (workspace.openStory ? { story: workspace.openStory } : false)),
    sheet === 'observations',
    async (item) => {
      if (!state) return
      if (item.kind === 'mini-app') return setMiniApps({ url: item.url, packageId: item.packageId })
      if (item.kind === 'receive') return receive(item.offer)
      workspace.closeMiniMap()
      if (item.kind === 'map') return workspace.openLink(item.destination)
      if (item.kind === 'indoor') return workspace.openIndoor({ query: item.query })
      if (item.kind === 'library' || item.kind === 'gpx') {
        const pending =
          item.kind === 'gpx'
            ? await readLibraryFile(new File(item.url), item.name)
            : await readLibraryAddress(item.url)
        const route = pending.kind === 'share' && pending.ski
        if (route) {
          const hill = skiHills.find((h) => h.id === route.hill)
          if (hill) return workspace.openSki(hill.id, false, route)
        }
        setLibraryTrails(item.kind === 'gpx')
        setLibraryPending(pending)
        setSheet('library')
        return
      }
      if (item.kind !== 'notes') return reviewField(item, update, showShared)
      if (/\.tiff?$/i.test(item.name)) return exchange(() => library.addTiff(new File(item.url), item.name))
      const notes = await openNotes(item, state, update, importLayers.choose)
      if (!notes) return
      setSheet(null)
      const bounds = noteBounds(notes)
      if (bounds[0] === bounds[2] && bounds[1] === bounds[3]) activeCamera.current?.centre(bounds[0], bounds[1])
      else map.current?.fit(bounds)
      setNotice(`Opened ${notes.length} field ${notes.length === 1 ? 'note' : 'notes'}. Tap Notes to see all.`)
    },
  )
  const miniMaps = useMapLibrary(store, workspace, inbox, setMiniApps, !!miniApps)
  function pick(kind: 'notes' | 'form') {
    void exchange(async () => {
      const item = await pickIncoming(kind)
      if (item) inbox.add(item)
    })
  }
  const controlsHidden = !!(sheet || target || (workspace.panel && !areaSketch))
  const tabPage = workspace.tabPage
  const showTabs = !workspace.framing && !placing && !draft && (!controlsHidden || tabPage)
  const sideWidth = workspace.presentation.sideWidth

  const mapStyle = useMemo(() => {
    if (projectMap) return { ...projectMapStyle(projectMap, dark), fixed: projectMap.kind !== 'streets' }
    if (workspace.offline) {
      const base = workspace.downloads.basemap
      const terrain = { area: workspace.offline, view: workspace.downloads.terrain }
      return { style: areaStyle(base ?? workspace.offline, dark, terrain), labels: !!base }
    }
    if (inField && library.style) return { style: library.style, labels: false, fixed: true }
    if (state?.basemap.kind === 'pmtiles') {
      const chosen = state.basemap
      const entry = state.basemaps.find((b) => b.file === chosen.file)
      try {
        if (entry) return { style: pmtilesStyle(basemapUri(entry.file), entry.tileType), labels: false, fixed: true }
      } catch {
        // falls through to the online map, and the basemap row says the archive cannot be drawn
      }
    }
    const base = state?.baseLayer ?? 'streets'
    return {
      style: onlineStyle(base, dark),
      labels: true,
      imagery: base !== 'streets',
      dark: base === 'streets' ? dark : base !== 'terrain',
    }
  }, [
    projectMap,
    state?.baseLayer,
    state?.basemap,
    state?.basemaps,
    workspace.offline,
    workspace.downloads.basemap,
    workspace.downloads.terrain,
    dark,
    inField,
    library.style,
  ])

  const run = async (job: () => Promise<void>) => {
    setBusy(true)
    try {
      await job()
    } catch (error) {
      haptic.refused()
      setNotice((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const openPack = () =>
    run(async () => {
      const result = await importPack(update)
      if (!result) return
      haptic.done()
      setNotice(result.message)
      setSheet(null)
      const bounds = issueBounds(result.issue)
      if (bounds) setTimeout(() => map.current?.fit(bounds), 300)
    })
  const addArchive = () =>
    run(async () => {
      const bounds = await importArchive(update)
      if (bounds) map.current?.fit(bounds)
    })

  const share = (kind: 'kml' | 'kmz' | 'geojson', observations: readonly PhoneObservation[]) =>
    exchange(async () => {
      if (!state || !observations.length) return
      const rows = observations.map((o) => ({
        label: o.title || o.note.slice(0, 50) || o.id,
        files: [...(o.photo ? [o.photo] : []), ...(kind === 'geojson' ? (o.morePhotos ?? []).map((p) => p.photo) : [])],
      }))
      const problems = await missingPhotos(rows, loadImage)
      if (kind !== 'kml' && problems.length) throw Error(problems.join('\n'))
      const photoCount = kind === 'kml' ? 0 : rows.reduce((sum, row) => sum + row.files.length, 0)
      const approved = await new Promise<boolean>((resolve) =>
        Alert.alert(
          'Share ' + kind.toUpperCase() + '?',
          [
            observations.length + ' points · ' + photoCount + ' original photos',
            'Includes exact coordinates and notes. Photos may contain metadata.',
            ...problems,
            ...rows.slice(0, 6).map((r) => r.label),
            ...(rows.length > 6 ? ['… and ' + (rows.length - 6) + ' more'] : []),
          ].join('\n'),
          [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Share', onPress: () => resolve(true) },
          ],
          { cancelable: true, onDismiss: () => resolve(false) },
        ),
      )
      if (!approved) return
      if (kind === 'geojson') return shareNotes({ ...state, observations: [...observations], surveys: [] })
      const now = new Date()
      const kml = observationsKml({ observations, issues, exportedAt: now.toISOString() })
      const base = exportFileName(observations, issues, now)
      let uri: string
      let file: string
      if (kind === 'kmz') {
        const photos = await Promise.all(
          observations.filter((o) => o.photo).map(async (o) => ({ name: o.photo!, bytes: await photoBytes(o.photo!) })),
        )
        file = `${base}.kmz`
        uri = await writeExport(file, await observationsKmz(kml, photos))
      } else {
        file = `${base}.kml`
        uri = await writeExport(file, kml)
      }
      if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is not available on this phone.')
      await Sharing.shareAsync(uri, {
        mimeType: kind === 'kmz' ? 'application/vnd.google-earth.kmz' : 'application/vnd.google-earth.kml+xml',
        UTI: kind === 'kmz' ? 'com.google.earth.kmz' : 'com.google.earth.kml',
        dialogTitle: 'Share field observations',
      })
      await update((s) => ({ ...s, lastExport: { at: now.toISOString(), count: observations.length, file } }))
    })

  const tryEdit = async (edit: Parameters<typeof update>[0], done?: () => void) => {
    try {
      await update(edit)
      done?.()
    } catch (error) {
      haptic.refused()
      setNotice((error as Error).message)
    }
  }

  const onMapPress = (coordinate: Coordinate) => {
    if (photoPoint) {
      markPhotoPoint(null)
      setNotice(null)
    }
    if (draft && areaSketch?.single) {
      areaSketch.done({ ...draft, points: [[coordinate[0], coordinate[1]]] })
      setAreaSketch(undefined)
      tools.finish()
      return
    }
    if (draft) return tools.add([coordinate[0], coordinate[1]])
    if (!placing && inField && !fieldMini && (!workspace.offline || projectMap)) {
      const raster = projectMap
        ? projectMap.kind === 'geotiff' && projectMap.elevation
          ? projectMap
          : undefined
        : deviceSheet?.grid
          ? deviceSheet
          : undefined
      if (raster) {
        void elevationAt(raster, coordinate[0], coordinate[1])
          .then((value) => {
            if (value) setNotice(value + ' · ' + coordinate[1].toFixed(6) + ', ' + coordinate[0].toFixed(6))
          })
          .catch(() => setNotice('Elevation grid missing. Import the map again.'))
        return
      }
    }
    if (!placing) return
    setPlacing(false)
    setTarget({
      coordinate,
      source: 'map',
      photoFirst: placing === 'photo',
      form: typeof placing === 'object' ? placing.form : undefined,
    })
  }

  // Accepted personal Munter rates (Measurements), for the library's travel times.
  const libraryRate = useMemo(() => {
    const rates = personalRateOptions(state?.activity?.munter)
    return Object.keys(rates).length ? rates : undefined
  }, [state?.activity?.munter])
  const savePreferences = (patch: FieldPreferences) => void tryEdit((s) => ({ ...s, ...patch }), haptic.select)
  usePersistedForecast(!!state, state?.forecast, (forecast) => void tryEdit((s) => ({ ...s, forecast })))
  const fixedMap = !!mapStyle.fixed
  const localName =
    projectMap?.name ??
    fieldMini?.manifest.title ??
    workspace.offline?.name ??
    (fixedMap ? (inField && deviceSheet ? deviceSheet.name : 'Imported archive') : undefined)
  const surface = fieldSurface({
    covered: tabPage || !!specialist,
    special: !!(workspace.indoor || workspace.ski),
    mini: !!selectedMap,
    local: localName !== undefined,
    saved: !!workspace.offline && !projectMap,
    elevation: !!workspace.offline?.pack?.sources.includes('elevation'),
  })
  const layers = useRegionalLayers(update, state?.surveys ?? [], issues)
  const imagery = useDatedImagery(surface.live)
  const relief = useReliefHere(surface.live)
  const regional = { ...layers, imagery, relief }
  const overlayCaption = [imagery.caption, relief.caption].filter(Boolean).join('\n')
  const bearingReference = state?.bearingReference ?? 'true'
  const here = location.fix ? { lat: location.fix.lat, lon: location.fix.lon } : null
  const mapAppearance = (
    <>
      <MapAppearanceSection
        fixedMap={fixedMap || !!mapStyle.imagery}
        value={state?.mapAppearance ?? 'system'}
        onChange={(mapAppearance) => {
          if (mapAppearance === (state?.mapAppearance ?? 'system')) return
          savePreferences({ mapAppearance })
        }}
      />
      <BearingSection
        value={bearingReference}
        declination={here ? declinationLabel(here, Date.now()) : undefined}
        onChange={(reference) => {
          if (reference !== bearingReference) savePreferences({ bearingReference: reference })
        }}
      />
      <WeatherSection
        value={state?.temperatureDisplay ?? 'air'}
        onChange={(temperatureDisplay) => {
          if (temperatureDisplay !== (state?.temperatureDisplay ?? 'air')) savePreferences({ temperatureDisplay })
        }}
      />
    </>
  )
  const [cloudburst, showCloudburst] = useState(false)
  const settings = {
    list: !!state?.mapList,
    page: (
      <MapSettings prefs={state ?? {}} change={savePreferences}>
        {mapAppearance}
        {state ? <BackupSection state={state} update={update} /> : null}
      </MapSettings>
    ),
  }
  const savedSearch: SavedSearch = {
    miniMaps: miniMaps.catalogue.maps,
    plan: state?.outdoorsPlan,
    notes: () => (state ? Array.from(entries(state).values(), (v) => v.note) : []),
    origin: () => {
      if (here) return { at: [here.lon, here.lat], phone: true }
      const centre = workspace.resultCenter()
      return centre && { at: [centre.lng, centre.lat], phone: false }
    },
    showItem: (item) => {
      workspace.navigate('explore')
      showDrawing(libraryMapData([item], itemLabel(item)))
    },
    showNote: (note) => {
      workspace.navigate('explore')
      setShowNotes(true)
      if (note.points.length > 1) activeCamera.current?.fit(noteBounds([note]))
      else activeCamera.current?.centre(note.points[0][0], note.points[0][1])
    },
    openMiniMap: workspace.openMiniMap,
    showRecord: workspace.showRecord,
  }
  const pages = useMapPages(workspace, tabHeight, settings, miniMaps.catalogue, () => showCloudburst(true), savedSearch)
  // The locate control: off, then follow the position, then the position and the compass heading.
  const [follow, setFollow] = useState<FollowMode>('off')
  const followable = !selectedMap && !indoor && !workspace.ski
  if (follow !== 'off' && (!followable || !location.fix)) setFollow('off')
  // The compass runs only while the live map shows the phone's position, and the app is in front.
  const heading = useDeviceHeading({ enabled: followable && !!location.fix, place: here })

  if (!state) {
    const backgroundColor = notice ? theme.tableSurface : launchBackground[theme.dark ? 'dark' : 'light']
    return (
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor }]}>
        <StatusBar style={notice ? 'auto' : 'light'} />
        {notice ? (
          <>
            <Text style={{ padding: 24, color: theme.label }}>{notice}</Text>
            <ActionButton symbol="retry" label="Try again" onPress={reopen} />
          </>
        ) : (
          <ActivityIndicator color="#ffffff" />
        )}
      </View>
    )
  }

  function editItem(item: PhoneObservation | Survey) {
    setSheet(null)
    setTarget(
      'kind' in item
        ? { survey: item, coordinate: item.points[0], source: 'map' }
        : { observation: item, coordinate: item.coordinate, source: item.source, accuracyM: item.accuracyM },
    )
  }
  const exchange = async (job: () => Promise<void>) => {
    setBusy(true)
    try {
      await job()
    } catch (e) {
      Alert.alert('Field notes', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const visibleSurveys = showNotes
    ? draft
      ? state.surveys?.filter((s) => surveyId(s) !== surveyId(draft))
      : state.surveys
    : undefined
  const fix = location.fix
  const darkMap = mapStyle.dark ?? dark
  // What is behind the status bar, the tab bar and the glass: undefined for a map with its own colours.
  const surfaceDark = workspace.ski || selectedMap || (indoor && indoorFloor) ? dark : fixedMap ? undefined : darkMap
  function create(action: MapAction) {
    workspace.pinMode()
    setSheet(null)
    if (action === 'point' || action === 'photo') setPlacing(action)
    else tools.start(action)
  }
  const infoInHeader = landscape || sideWidth > 0
  function showAttribution() {
    if (fieldMini && !indoor) return miniCamera.current?.showInfo()
    void map.current?.showAttribution().catch((error) => Alert.alert('Map information', String(error)))
  }
  const infoButton = (onPress: () => void) => (
    <View
      ref={infoAnchor}
      collapsable={false}
      onLayout={() => {
        // MapLibre anchors its native dialog to its hidden 24-point information button.
        infoAnchor.current?.measureInWindow((x, y, w, h) => {
          if (!w || !h) return
          setAttributionPosition({ top: y + h / 2 - 12, right: width - (x + w) + mapControlSize / 2 - 12 })
        })
      }}
    >
      <RoundButton symbol="info" label="Map information" onPress={onPress} />
    </View>
  )
  const mapInfo = infoButton(showAttribution)
  const measurements = {
    surveys: tracking.session ? [...(visibleSurveys ?? []), ...tracking.session.tracks] : visibleSurveys,
    draft,
    activeVertex: tools.vertex,
    onNote:
      showNotes && !draft && !placing && !target && !sheet && !workspace.panel
        ? (id: string) => {
            const item = state.observations.find((o) => o.id === id) ?? state.surveys?.find((s) => surveyId(s) === id)
            if (item) editItem(item)
          }
        : undefined,
  }
  const measureMenu = (
    <MeasureMenu tools={tools} create={create} advanced={() => setSheet('measure')} tracking={!!tracking.session} />
  )
  const sketchActions = draft ? (
    <>
      <PositionLine
        text={
          areaSketch?.single
            ? 'Tap the map to place the viewpoint'
            : tools.vertex !== undefined
              ? 'Tap to move vertex ' + (tools.vertex + 1) + ' of ' + draft.points.length
              : (tools.error ?? surveyHint(draft, tools.recording))
        }
      />
      <View style={ui.actions}>
        {!areaSketch?.single && (
          <>
            <ActionButton
              symbol="save"
              primary
              label={areaSketch ? (draft.kind === 'line' ? 'Use line' : 'Use area') : 'Next'}
              testID="save-survey"
              disabled={!validSurvey(draft) || !!tools.error}
              onPress={() => {
                if (areaSketch) {
                  areaSketch.done(draft)
                  setAreaSketch(undefined)
                  tools.finish()
                  return
                }
                tools.pause()
                editItem(draft)
              }}
            />
            {draft.kind !== 'track' ? (
              <>
                <ActionButton
                  symbol="place"
                  label={tools.vertex !== undefined ? 'Cycle' : 'Edit'}
                  disabled={!draft.points.length}
                  onPress={tools.next}
                />
                <ActionButton
                  symbol="undo"
                  label={tools.vertex === undefined ? 'Undo' : 'Remove'}
                  disabled={!draft.points.length}
                  onPress={tools.vertex === undefined ? tools.undo : tools.removeVertex}
                />
              </>
            ) : (
              // The track's statistics card lives in Measurements, whose menu is hidden while a track records.
              <ActionButton
                symbol="measure"
                label="Stats"
                testID="track-stats-open"
                onPress={() => setSheet('measure')}
              />
            )}
          </>
        )}
        <RoundButton symbol="cancel" label="Cancel" onPress={cancelSketch} />
      </View>
    </>
  ) : null
  const notes = {
    observations: showNotes ? state.observations : [],
    pending: target?.survey ? null : (target?.coordinate ?? (!draft && !placing ? photoPoint : null)),
  }
  const reader = workspace.presentation.reader
  const stage = reader?.stage
  const mapControls = stage?.articleOnly ? null : (
    <>
      <SafeAreaView
        edges={['top', 'left', 'right']}
        style={[
          ui.top,
          stage && { top: stage.header },
          workspace.framing && { display: 'none' },
          sideWidth > 0 && { left: sideWidth },
        ]}
        pointerEvents="box-none"
      >
        {workspace.presentation.reader ? (
          <View style={[mapHeader.row, { alignItems: 'flex-start' }]} pointerEvents="box-none">
            <View style={{ flex: 1 }} pointerEvents="box-none">
              {workspace.projectFrame ? (
                <StoryMapKey
                  initiallyExpanded={stage?.mode.legend === false}
                  frame={workspace.projectFrame}
                  height={workspace.presentation.frame.bottom - (stage?.header ?? 0)}
                />
              ) : null}
            </View>
            {stage && reader ? (
              <StoryModeButton
                expanded={reader.minimized}
                toggle={() => reader.choose(reader.minimized ? 'half' : 'strip')}
              />
            ) : null}
            {mapInfo}
          </View>
        ) : (
          <>
            <View style={mapHeader.row} pointerEvents="box-none">
              <View
                style={[
                  mapHeader.row,
                  { flex: 1 },
                  landscape && { maxWidth: Math.min(360, usable - 264) },
                  sideWidth > 0 && { display: 'none' },
                ]}
                pointerEvents="box-none"
              >
                {!placing && !draft ? (
                  <RoundButton symbol="record" label="Add" onPress={() => setSheet('add')} />
                ) : null}
                <Animated.View style={{ flex: 1, opacity: controlsOpacity }}>
                  {inField ? (
                    <PackBar
                      title={
                        projectMap
                          ? projectMap.name
                          : active
                            ? `${active.label} · ${active.roadName || 'Unnamed road'}`
                            : deviceSheet
                              ? deviceSheet.name
                              : (fieldMini?.manifest.title ?? 'Field maps and packs')
                      }
                      subtitle={
                        projectMap
                          ? 'Project · ' +
                            (projectMap.kind === 'streets'
                              ? 'Offline streets'
                              : projectMap.kind === 'geotiff'
                                ? projectMap.elevation
                                  ? 'Elevation · Tap map for value'
                                  : 'GeoTIFF image'
                                : 'PDF page ' + projectMap.registration.page) +
                            ' · Tap for maps'
                          : workspace.offline
                            ? 'Offline · ' + workspace.offline.name
                            : deviceSheet
                              ? deviceSheet.grid
                                ? 'Elevation · Tap map for value'
                                : (fix && !onSheet(deviceSheet, [fix.lon, fix.lat])
                                    ? 'GPS outside sheet'
                                    : deviceSheet.format === 'geotiff'
                                      ? 'Offline GeoTIFF'
                                      : 'Offline PDF') +
                                  ' · ' +
                                  (active ? deviceSheet.name + ' · ' : '') +
                                  (deviceSheet.format === 'geotiff' ? deviceSheet.crs : 'Page ' + deviceSheet.page) +
                                  ' · Tap for maps'
                              : active
                                ? `Rev ${active.revision || '—'} · ${itemCount(active.checks.length, 'check')} · tap for packs and basemaps`
                                : fieldMini
                                  ? 'Field · Tap for maps and packs'
                                  : 'Open a GeoTIFF, PDF, field pack or basemap'
                      }
                      onPress={() => {
                        if (!draft && !placing) setSheet(projectMap ? 'observations' : 'packs')
                      }}
                    />
                  ) : (
                    <PackBar
                      title={workspace.offline?.name ?? workspace.app.title}
                      subtitle={workspace.status}
                      onPress={() => {
                        if (!placing && !draft) workspace.setPanel('results')
                      }}
                    />
                  )}
                </Animated.View>
              </View>
              {!inField && !draft && !placing && !sideWidth ? (
                <RoundButton symbol="search" label="Search this map" onPress={() => workspace.setPanel('search')} />
              ) : null}
              {infoInHeader ? (
                <>
                  <View style={{ flexGrow: 1 }} pointerEvents="none" />
                  {mapInfo}
                </>
              ) : null}
            </View>
            <View style={[mapHeader.row, { alignItems: 'flex-start' }]} pointerEvents="box-none">
              {inField && !draft && !placing ? (
                <Animated.View
                  pointerEvents="none"
                  style={[ui.positionSlot, !infoInHeader && ui.balanceInfo, { opacity: controlsOpacity }]}
                >
                  <PositionLine
                    centered
                    text={
                      tracking.session
                        ? (tracking.session.stopped
                            ? 'Review paused track'
                            : 'Recording GPS · ' + tracking.session.count + ' fixes') + ' · Measurements'
                        : fix
                          ? `${tracking.endpoint ? 'GNSS' : 'You'}: ${fix.lat.toFixed(5)}, ${fix.lon.toFixed(5)}${fix.accuracyM ? ` ±${Math.round(fix.accuracyM)} m` : ''}${heading.heading === null ? '' : ` · facing ${bearingLabel(heading.heading, bearingReference, here, Date.now())}`}`
                          : (location.message ??
                            (location.status === 'asking' ? 'Finding your position…' : 'Waiting for a position fix…'))
                    }
                  />
                </Animated.View>
              ) : (
                <View style={{ flex: 1 }} pointerEvents="box-none">
                  {!sideWidth && !draft && !placing ? <MapKey w={workspace} /> : null}
                </View>
              )}
              {!infoInHeader ? mapInfo : null}
            </View>
          </>
        )}
        {overlayCaption && !draft && !placing ? (
          <Animated.View pointerEvents="none" style={{ alignSelf: 'center', opacity: controlsOpacity }}>
            <PositionLine text={overlayCaption} />
          </Animated.View>
        ) : null}
        {reader?.chapter !== undefined &&
        workspace.projectFrame?.chapter !== undefined &&
        workspace.projectFrame.chapter !== reader.chapter ? (
          <Notice text={'Still showing the map for chapter ' + (workspace.projectFrame.chapter + 1) + '.'} />
        ) : null}
        {workspace.outside ? <Notice text="Outside the downloaded area. Tap the viewfinder to return." /> : null}
        {!inField && workspace.previous ? (
          <Notice
            text={
              'Still showing ' + workspace.previous + '. ' + (workspace.error || 'Loading ' + workspace.app.title + '…')
            }
          />
        ) : null}
        {!inField && workspace.error && !workspace.previous ? <Notice text={workspace.error} /> : null}
        {notice ? <Notice text={notice} onDismiss={() => setNotice(null)} /> : null}
        {libraryShown && !notice ? (
          <Notice
            text={'Showing ' + libraryShown.title + '. Close to clear.'}
            onDismiss={() => setLibraryShown(null)}
          />
        ) : null}
        {placing ? (
          <Notice text={placing === 'photo' ? 'Tap the map to place your photo.' : 'Tap the map to place a point.'} />
        ) : null}
      </SafeAreaView>

      {/* A sheet covers the foot of the map; its glass would show the actions through it. */}
      <SafeAreaView
        edges={['left', 'right']}
        style={[ui.bottom, controlsHidden && ui.hidden]}
        pointerEvents={controlsHidden ? 'none' : 'box-none'}
      >
        <Animated.View
          style={[
            ui.cameraButtons,
            { opacity: controlsOpacity },
            landscape && {
              flexWrap: 'wrap-reverse',
              maxHeight: Math.max(48, height - safe.top - safe.bottom - (inField || draft ? 235 : 167)),
            },
          ]}
          pointerEvents="box-none"
        >
          {!placing && !draft ? (
            <RoundButton symbol="layers" label="Map layers" onPress={() => setSheet('layers')} />
          ) : null}
          {!inField && !placing && !draft && workspace.browseExamples ? (
            <RoundButton symbol="examples" label="Browse examples" onPress={workspace.browseExamples} />
          ) : null}
          {!inField && !placing && !draft && workspace.timeline && !workspace.timeline.open ? (
            <RoundButton symbol="timeline" label="Show timeline" onPress={workspace.timeline.toggle} />
          ) : null}
          {!inField && !placing && !draft && workspace.canOpenTable ? (
            <RoundButton symbol="table" label="Map table" onPress={() => workspace.setPanel('table')} />
          ) : null}
          {!inField && !placing && !draft
            ? workspace.tools?.map((tool) =>
                tool.shortcut ? (
                  <RoundButton
                    key={tool.id}
                    symbol={tool.shortcut}
                    label={tool.title}
                    onPress={() => workspace.openTool(tool)}
                  />
                ) : null,
              )
            : null}
          {workspace.offline ? (
            <RoundButton symbol="area" label="Return to downloaded area" onPress={workspace.recenter} />
          ) : null}
          {!placing && !draft ? measureMenu : null}
          {projectMap && projectMap.kind !== 'streets' ? (
            <RoundButton
              symbol="area"
              label="Fit project map"
              onPress={() => map.current?.fit(boundsOf(projectMap.registration.corners))}
            />
          ) : inField && !projectMap && deviceSheet ? (
            <RoundButton
              symbol="area"
              label={deviceSheet.format === 'geotiff' ? 'Fit GeoTIFF map' : 'Fit PDF map'}
              onPress={() => map.current?.fit(boundsOf(deviceSheet.corners))}
            />
          ) : null}
          {inField && active ? (
            <RoundButton
              symbol="fit"
              label="Fit road"
              onPress={() => {
                const b = issueBounds(active)
                if (b) map.current?.fit(b)
              }}
            />
          ) : null}
          {fix ? (
            followable ? (
              <RoundButton
                symbol={follow === 'heading' ? 'heading' : 'centre'}
                active={follow !== 'off'}
                label={
                  follow === 'off'
                    ? 'Follow my position'
                    : follow === 'position' && heading.heading !== null
                      ? 'Follow my heading'
                      : 'Stop following'
                }
                onPress={() => {
                  const next = nextFollowMode(follow, heading.heading !== null)
                  if (follow === 'heading' && next === 'off') map.current?.northUp()
                  setFollow(next)
                }}
              />
            ) : (
              <RoundButton
                symbol="centre"
                label="Centre on me"
                onPress={() => activeCamera.current?.centre(fix.lon, fix.lat)}
              />
            )
          ) : null}
        </Animated.View>
        <SafeAreaView
          edges={placing || draft ? ['bottom'] : []}
          style={[ui.footer, landscape && (draft || placing) && { paddingBottom: 10 }]}
          pointerEvents="box-none"
          onLayout={({ nativeEvent }) => setFooterHeight(Math.ceil(nativeEvent.layout.height))}
        >
          {draft ? (
            sketchActions
          ) : placing ? (
            <View style={ui.actions}>
              {typeof placing === 'object' ? (
                <ActionButton
                  symbol="record"
                  label="Record here"
                  primary
                  disabled={!fix}
                  onPress={() => {
                    if (!fix) return
                    setPlacing(false)
                    setTarget({
                      coordinate: [fix.lon, fix.lat],
                      source: 'gps',
                      accuracyM: fix.accuracyM ?? undefined,
                      form: placing.form,
                    })
                  }}
                />
              ) : null}
              <ActionButton symbol="cancel" label="Cancel" onPress={() => setPlacing(false)} />
            </View>
          ) : inField ? (
            <Animated.View style={[ui.footer, { opacity: controlsOpacity }]} pointerEvents="box-none">
              <View style={ui.actions}>
                <ActionButton
                  primary
                  symbol="record"
                  label="Record here"
                  disabled={!fix}
                  onPress={() =>
                    fix &&
                    setTarget({
                      coordinate: [fix.lon, fix.lat],
                      source: 'gps',
                      ...(fix.accuracyM ? { accuracyM: fix.accuracyM } : {}),
                    })
                  }
                  testID="record-here"
                />
                <ActionButton symbol="place" label="Place" onPress={() => create('point')} testID="place-on-map" />
                <ActionButton
                  symbol="list"
                  label="Notes"
                  count={state.observations.length + (state.surveys?.length ?? 0)}
                  onPress={() => setSheet('observations')}
                  testID="list"
                />
              </View>
            </Animated.View>
          ) : (
            <Animated.View
              style={[
                { opacity: controlsOpacity },
                // On its side a phone has no height to stack it: beside the round buttons, clear of the legend.
                landscape && {
                  position: 'absolute',
                  right: 2 * (mapControlSize + 10),
                  bottom: tabHeight + 8,
                  width: 360,
                },
              ]}
              pointerEvents="box-none"
            >
              <MapTimeline w={workspace} active={!controlsHidden} short={landscape} />
            </Animated.View>
          )}
          {!placing && !draft ? <View style={{ height: tabHeight }} /> : null}
        </SafeAreaView>
      </SafeAreaView>
    </>
  )
  const miniViewer = workspace.ski ? (
    <SkiMap
      key={workspace.ski.shared?.list.id}
      hill={workspace.ski}
      previewOriginal={() => {
        const shared = workspace.ski?.shared
        if (!shared) return
        workspace.closeSki()
        setLibraryPending({ kind: 'share', read: { list: shared.list, skipped: 0 } })
        setSheet('library')
      }}
      dark={dark}
      skiFiles={workspace.skiFiles}
      choices={state.ski}
      choose={(edit) =>
        // The record's own reader keeps only what differs from the map as it comes.
        void update((s) => ({ ...s, ski: readSkiChoices(edit(s.ski ?? {})) })).catch((error) =>
          Alert.alert('Could not save the ski map options', String(error)),
        )
      }
      openSki={workspace.openSki}
      active={!workspace.panel && !sheet}
      sideWidth={sideWidth}
      tabHeight={tabHeight}
      close={() => {
        workspace.closeSki()
        workspace.navigate('maps')
      }}
    />
  ) : selectedMap ? (
    <MiniAppViewer
      key={selectedMap.uri}
      library={surface.library === 'mini' ? libraryShown : null}
      fitRef={miniCamera}
      onCamera={workspace.onMiniCamera}
      field={
        fieldMini
          ? {
              controls: mapControls,
              notes: <ObservationLayers {...notes} surveys={measurements.surveys} onNote={measurements.onNote} />,
              footerHeight,
            }
          : undefined
      }
      measurements={measurements}
      measureMenu={inField ? null : measureMenu}
      onMapPress={onMapPress}
      startWalk={tracking.session || tracking.endpoint || tracking.busy ? undefined : tracking.start}
      onCancel={tools.cancel}
      sketchActions={
        draft && !inField ? (
          <SafeAreaView
            edges={['left', 'right', 'bottom']}
            style={[ui.bottom, controlsHidden && ui.hidden]}
            pointerEvents="box-none"
          >
            {sketchActions}
          </SafeAreaView>
        ) : null
      }
      app={selectedMap}
      maps={miniMaps.catalogue.maps}
      onSwitch={workspace.switchMiniMap}
      defaultKey={miniMaps.defaultKey}
      chooseDefault={miniMaps.chooseDefault}
      fix={inField ? fix : phone.fix}
      dark={dark}
      scale={workspace.scale}
      setScale={workspace.setScale}
      tabHeight={tabHeight}
      close={() => {
        workspace.closeMiniMap()
        workspace.navigate('maps')
      }}
    />
  ) : null
  function closeIndoor() {
    workspace.closeIndoor()
    workspace.navigate('maps')
  }
  const covered = reader ? Math.max(0, reader.frame.height - reader.frame.bottom) : 0
  const overlap = reader?.minimized ? covered : Math.min(48, covered)
  const main = (
    <MapNavigation
      pages={pages}
      mapDark={surfaceDark}
      selected={workspace.tab}
      onSelect={workspace.navigate}
      activity={workspace.tabActivity}
      onHeight={setTabHeight}
      visible={showTabs}
    >
      <MapSurface dark={surfaceDark} overlay={miniViewer}>
        <StatusBar style={surfaceDark === undefined ? 'auto' : surfaceDark ? 'light' : 'dark'} />
        <FieldMap
          ref={map}
          surface={surface}
          regional={regional}
          indoor={{
            info: { button: infoButton, showAttribution },
            close: closeIndoor,
            link: workspace.indoor?.link,
            dark,
            tabHeight,
            sideWidth,
            active: !workspace.panel && !sheet,
            home: isIndoorDefault(miniMaps.catalogue.home),
            choices: state.campus,
            choose: (next) => {
              // The record's own reader keeps only what differs from the map as it comes.
              const campus = readCampusChoices({ ...state.campus, ...next })
              void update((s) => ({ ...s, campus })).catch((error) =>
                Alert.alert('Could not save the campus display', String(error)),
              )
            },
            makeDefault: (home) => miniMaps.catalogue.makeDefault(home ? { indoor: indoorMap.id } : 'explorer'),
          }}
          onIndoorFloor={setIndoorFloor}
          attributionPosition={attributionPosition}
          footerHeight={controlsHidden && !tabPage && workspace.panel !== 'table' ? 0 : footerHeight}
          landscape={landscape}
          workspace={workspace}
          mapStyle={mapStyle.style}
          darkMap={darkMap}
          drawing={!!placing || !!draft || !!workspace.framing}
          labels={mapStyle.labels}
          issues={inField && showPacks ? issues : []}
          activeIssueId={state.activeIssueId}
          {...notes}
          fix={fix}
          heading={heading}
          follow={follow}
          onFollowEnd={() => setFollow('off')}
          {...measurements}
          initialBounds={fieldBounds}
          onPress={onMapPress}
          library={surface.library === 'main' ? libraryShown : null}
        />
        {!miniViewer &&
          !indoor &&
          (reader?.comparison ? (
            <View
              style={{
                position: 'absolute',
                top: stage?.top ?? 0,
                left: reader.frame.left,
                right: 0,
                bottom: stage ? covered : 0,
                backgroundColor: theme.card,
                paddingBottom: stage ? 0 : covered - overlap,
              }}
            >
              {/* Its maps take the story's or the phone's appearance, not the basemap's. */}
              <MapDark value={undefined}>
                <ProjectComparison
                  display={reader.comparison}
                  palette={stage?.mode.theme}
                  offlineStyle={workspace.offline && typeof mapStyle.style === 'object' ? mapStyle.style : undefined}
                  screenHeight={reader.frame.height}
                  topInset={stage ? 0 : safe.top}
                  bottomInset={stage ? (covered ? 0 : safe.bottom) : overlap || safe.bottom}
                  expanded={reader.minimized}
                  toggle={reader.peek ? () => reader.choose(reader.minimized ? 'half' : 'strip') : undefined}
                />
              </MapDark>
            </View>
          ) : (
            mapControls
          ))}
        <AddSheet
          visible={sheet === 'add'}
          close={() => navigation.closeSheet('add')}
          create={create}
          gps={
            fix
              ? () => {
                  workspace.pinMode()
                  setTarget({ coordinate: [fix.lon, fix.lat], source: 'gps', accuracyM: fix.accuracyM ?? undefined })
                }
              : undefined
          }
          notes={() => {
            workspace.pinMode()
            setSheet('observations')
          }}
        />
        <LayersSheet
          openSpecialist={openSpecialist}
          draw={draft || placing || workspace.framing ? undefined : create}
          visible={sheet === 'layers'}
          close={() => navigation.closeSheet('layers')}
          w={workspace}
          prefs={state}
          change={savePreferences}
          dark={dark}
          appearance={mapAppearance}
          localName={localName}
          surface={surface}
          regional={regional}
          showNotes={showNotes}
          toggleNotes={() => setShowNotes(!showNotes)}
          showPacks={showPacks}
          togglePacks={() => setShowPacks(!showPacks)}
          downloads={() => {
            if ((inField || fixedMap) && !workspace.offline) setSheet(projectMap ? 'observations' : 'packs')
            else workspace.setPanel('downloads')
          }}
        />
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none" accessibilityViewIsModal={!!workspace.history}>
          <MapPanels workspace={workspace} pages={pages} onRecord={setTarget} />
        </View>
        <SurveyTools
          tools={tools}
          tracking={tracking}
          visible={sheet === 'measure'}
          close={() => navigation.closeSheet('measure')}
          items={state.surveys ?? []}
          canTrack={location.status === 'watching'}
          fit={(bounds) => activeCamera.current?.fit(bounds)}
        />
        <RecordSheet
          fix={fix}
          scene={project.scene}
          centre={mapCentre ? [mapCentre.lng, mapCentre.lat] : undefined}
          onLocate={locateGround}
          polygons={(state.surveys ?? []).filter((s) => s.kind === 'polygon').map((s) => s.points)}
          forms={state.forms ?? []}
          target={target}
          issues={issues}
          activeIssueId={inField ? state.activeIssueId : null}
          newId={randomUUID}
          onSaveShape={async (shape) => {
            await update((s) => ({
              ...s,
              surveys: [shape, ...(s.surveys ?? []).filter((i) => surveyId(i) !== surveyId(shape))],
            }))
            setShowNotes(true)
            tools.finish()
            haptic.done()
            setTarget(null)
          }}
          discardPhoto={deletePhoto}
          onSaveToLibrary={keepInLibrary}
          onCancel={() => setTarget(null)}
          records={(self) =>
            relatedOptions(
              Array.from(entries(state).values(), (v) => v.note),
              self,
            )
          }
          onSave={async (o, next) => {
            await update((s) =>
              target?.observation
                ? { ...s, observations: s.observations.map((v) => (v.id === o.id ? o : v)) }
                : withObservation(s, o),
            )
            setShowNotes(true)
            haptic.done()
            setTarget(null)
            if (next) setPlacing(next)
          }}
        />
        <ObservationsSheet
          rasterTask={library.tiff.task}
          review={importLayers.review}
          library={
            <>
              <FieldLibrary
                forms={state.forms ?? []}
                update={update}
                pick={() => pick('form')}
                preview={(url) => inbox.add({ kind: 'field', url, pasted: true })}
              />
              <OfflineProject
                tiff={library.tiff}
                issue={active}
                state={state}
                assets={project}
                set={setProject}
                camera={workspace.resultCenter}
                show={showShared}
                onLocate={(p) => {
                  setSheet(null)
                  locateGround(p)
                }}
                update={update}
                busy={busy}
                run={exchange}
              />
              <TeamFiles state={state} update={update} busy={busy} run={exchange} />
            </>
          }
          onGpx={() => void exchange(() => shareGpx(state))}
          onLink={(id) => shareMap(state, workspace.resultCenter(), id)}
          visible={sheet === 'observations'}
          observations={state.observations}
          issues={issues}
          lastExport={state.lastExport}
          busy={busy}
          photoUri={photoUri}
          surveys={state.surveys ?? []}
          onEdit={editItem}
          onGeometry={(s) => {
            setSheet(null)
            setShowNotes(true)
            activeCamera.current?.fit(boundsOf(s.points))
            tools.edit(s)
          }}
          onShowShape={(s) => {
            setShowNotes(true)
            setSheet(null)
            activeCamera.current?.fit(boundsOf(s.points))
          }}
          onRemoveShape={tools.remove}
          onOpen={() => pick('notes')}
          onExport={(id) =>
            Alert.alert(
              id ? 'Share this item?' : 'Share all field notes?',
              'The editable GeoJSON includes exact locations and original photos, which may include metadata. Drawings do not hide the original.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Share', onPress: () => void exchange(() => shareNotes(state, id)) },
              ],
            )
          }
          activeIssueId={state.activeIssueId}
          onShare={share}
          onDelete={(id) => {
            const item = state.observations.find((o) => o.id === id)
            void tryEdit(
              (s) => withoutObservation(s, id),
              () => {
                haptic.warn()
                if (item?.photo) deletePhoto(item.photo)
                for (const p of item?.morePhotos ?? []) deletePhoto(p.photo)
              },
            )
          }}
          onShow={(o) => {
            setShowNotes(true)
            setSheet(null)
            activeCamera.current?.centre(o.coordinate[0], o.coordinate[1])
          }}
          onClose={() => navigation.closeSheet('observations')}
          onLibrary={(trails = false) => {
            setLibraryTrails(trails)
            setSheet('library')
          }}
          onSaveToLibrary={keepInLibrary}
        />
        <LibrarySheet
          tracking={tracking}
          trails={libraryTrails}
          setTrails={setLibraryTrails}
          visible={sheet === 'library'}
          rate={libraryRate}
          onClose={() => navigation.closeSheet('library')}
          near={fix ? [fix.lon, fix.lat] : undefined}
          mapBounds={async () => (await map.current?.view())?.bounds}
          pending={libraryPending}
          onPendingDone={() => setLibraryPending(null)}
          downloads={workspace.downloads}
          onOpenSaved={async (area, shown) => {
            const b = shown.bounds
            const target = !b
              ? undefined
              : b[0] === b[2] && b[1] === b[3]
                ? { lng: b[0], lat: b[1], z: 15 }
                : { bounds: b }
            await workspace.useArea(area, false, target)
            setLibraryShown(shown)
            setNotice(null)
            setSheet(null)
          }}
          notify={setNotice}
          drawTrail={(points, single, done) => {
            if (draft || placing) return
            setSheet(null)
            setLibraryShown(null)
            setAreaSketch({
              single,
              done: (survey) => {
                done(survey.points)
                setSheet('library')
              },
              cancel: () => setSheet('library'),
            })
            tools.start('line', points)
            if (points.length > 1) activeCamera.current?.fit(boundsOf(points))
            else if (points.length) activeCamera.current?.centre(points[0][0], points[0][1])
          }}
          onShow={showDrawing}
        />
        <PacksSheet
          mapAppearance={mapAppearance}
          library={library}
          visible={sheet === 'packs'}
          packs={packs.packs}
          unreadable={packs.unreadable}
          state={state}
          busy={busy || library.importing}
          about={updates.about}
          onCheckForUpdate={updates.check}
          onRestartIntoUpdate={updates.restart}
          onOpenPack={openPack}
          onChoosePack={(issueId) => {
            tryEdit((s) => ({ ...s, activeIssueId: issueId }))
            const b = issueBounds(issues.find((i) => i.id === issueId))
            if (b) map.current?.fit(b)
          }}
          onRemovePack={(issueId) => tryEdit((s) => withoutPack(s, issueId))}
          onAddBasemap={addArchive}
          onChooseBasemap={(file) =>
            tryEdit((s) => {
              const entry = file ? s.basemaps.find((b) => b.file === file) : undefined
              return {
                ...s,
                activeArea: undefined,
                basemap: entry ? { kind: 'pmtiles', file: entry.file, tileType: entry.tileType } : { kind: 'online' },
              }
            })
          }
          onRemoveBasemap={(file) => {
            void tryEdit(
              (s) => ({ ...s, basemaps: s.basemaps.filter((b) => b.file !== file) }),
              () => deleteBasemap(file),
            )
          }}
          onClose={() => navigation.closeSheet('packs')}
        />
        {library.tiff.reader}
        {busy ? (
          <View style={ui.busy} pointerEvents="none">
            <ActivityIndicator color={theme.tint} />
          </View>
        ) : null}
      </MapSurface>
    </MapNavigation>
  )
  return (
    <>
      <MapCreditSession ready={phone.status !== 'asking'} reduced={reduced}>
        {main}
      </MapCreditSession>
      {cloudburst ? <Cloudburst close={() => showCloudburst(false)} fix={phone.fix} /> : null}
      {specialist === 'outdoors' ? (
        <TripSheet
          initial={state.outdoorsPlan}
          initialStage={tripStage}
          centre={mapCentre}
          areas={state.areas ?? []}
          close={() => openSpecialist(undefined)}
          save={async (plan, drawing, stage) => {
            await update((s) => ({ ...s, outdoorsPlan: plan }))
            setTripStage(stage)
            openSpecialist(undefined)
            if (drawing.bounds) showDrawing(drawing)
            else {
              setLibraryShown(null)
              setNotice(stage ? 'Trip saved. No features in this step.' : 'Trip saved on this device.')
            }
          }}
        />
      ) : specialist ? (
        <SpecialistWorkspace tool={specialist} stage={tripStage} close={() => openSpecialist(undefined)} />
      ) : null}
      {miniApps ? (
        <MiniApps
          url={miniApps.url}
          packageId={miniApps.packageId}
          file={miniApps.file}
          onIdle={setMiniMapIdle}
          onLibrary={(address) => inbox.add({ kind: 'library', url: address })}
          rows={miniMaps.rows}
          setRows={miniMaps.setRows}
          defaultKey={miniMaps.defaultKey}
          confirmRemove={miniMaps.catalogue.confirmRemove}
          close={(item) => {
            setMiniApps(undefined)
            if (item) workspace.openMiniMap(item)
          }}
        />
      ) : null}
    </>
  )
}

const ui = StyleSheet.create({
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: mapControlInset,
    paddingTop: mapHeader.top,
    gap: mapHeader.gap,
  },
  positionSlot: { flex: 1, minHeight: mapControlSize, justifyContent: 'center' },
  // Match the footprint of the information button on the right.
  balanceInfo: { marginLeft: mapControlSize + mapHeader.row.gap },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: mapControlInset, gap: 8 },
  footer: { gap: 8 },
  // The camera controls stand at the right edge, above the actions.
  cameraButtons: { alignSelf: 'flex-end', gap: 10, marginBottom: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  hidden: { opacity: 0 },
  busy: { position: 'absolute', top: '50%', alignSelf: 'center' },
})
