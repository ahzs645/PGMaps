import type { StoryMove } from '@/lib/mapApps/storyNavigation'
import { openingOrder, type ResultOrder } from '@/lib/mapApps/resultOrder'
import { evAreaLink } from './evAreas'
import { waterAreaLink } from './useWater'
import { DEFAULT_YEAR, writeDroughtRange } from '@/maps/drought/constants'
import {
  CENSUS_LINK_METRICS,
  readAirLink,
  readAssessmentLink,
  readCensusLink,
  readDroughtLink,
  readExplorerLink,
  readFoodLink,
  readWaterLink,
  writeAssessmentLink,
} from '@/lib/mapApps/mapLinks'
import { applyLitterWeights } from './litter'
import type { OnlinePage } from '../outdoors/SpecialistWorkspace'
import { fieldTransit } from './transitDiagram'
import { applyNetworkBands, matchingSiteCounts } from './networkSites'
import { applyWellWeights } from './wells'
import { foodRating } from '@/lib/mapApps/foodView'
import { reader } from './source'
import { readWalkabilityLink } from '@/maps/pgdata/walkabilityLink'
import { canueParams, linkedCanue, type GridChoice } from './canue'
import { linkedCensus } from './censusLink'
import { hiddenParkLayers, linkedExplorerLayers, openingHidden } from './mapExtras'
import type { MapLink } from './mapLink'
import { categoryRings } from './categoryRings'
import { CANUE_GRID_MIN_ZOOM } from '@/maps/pgdata/canue/grid'
import { useRasterFrames } from './RasterFrames'
import { useLabEditor, type LabLink } from './useLabEditor'
import { useParcelLayers } from './ParcelLayers'
import { applyCollisionWeights } from './collisions'
import { applyWaterWeights } from './water'
import { useMapDates } from './useMapDates'
import { useMapExtras } from './useMapExtras'
import { useTimelineControl, type TimelineModel } from './useTimeline'
import { getHazardBandIndex } from '@/lib/mapApps/foodBands'
import { defaultScale, type ScaleSettings } from '@/lib/mapApps/scale'
import { cityView, type LegendMode, type TimelineStyle } from '@/lib/mapApps/controls'
import type { WheelSound } from '@/lib/mapApps/wheel'
import { useTheme } from '../components/theme'
import { exampleLayer, orderProjects } from './projects'
import { storedMap } from '../projects/archive'
import type { Frame } from '../projects/sources'
import { mapColours, defaultChoice, type ColourChoice, type MapColours } from '@/lib/mapApps/colours'
import { matches, type MapFilter } from '@/lib/mapApps/insights'
import { useBoundaries } from './useBoundaries'
import { areaLevels, regions, referenceLevels, type AreaLevel } from '@/lib/mapApps/boundaries'
import { useCallback, useEffectEvent, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Alert } from 'react-native'
import { mapApp, type MapAppId } from '@/lib/mapApps/catalogue'
import { timelineParams } from '@/lib/mapApps/mapTimelines'
import { resultTarget, clusterZoom, type CameraTarget } from '@/lib/mapApps/resultCamera'
import { useMapPresentation } from './useMapPresentation'
import { fieldSite, hitPlaces, samePosition } from '@/lib/mapApps/interaction'
import { readStoryLocation, type StoryLocation, type Destination, type MapCamera } from '@/lib/mapApps/links'
import { cameraFor, featuresFor, filteredPlaces, type Place, type SavedPlace } from '@/lib/mapApps/places'
import { haptic } from '../components/haptics'
import type { CameraPose, FieldMapHandle, TabCamera } from '../components/FieldMap'
import { createTabActivity, type Tab } from '../components/native/MapNavigation.types'
import { withTableLayout, type AppState } from '../storage/state'
import type { TableLayout } from '@/lib/mapApps/resultTable'
import { readDataset, type Dataset } from './datasets'
import type { CatalogueRequest } from '../offline/catalogue'
import type { FrameRect } from '../offline/frame'
import { useDownloads } from '../offline/useDownloads'
import { selectTool, type ToolSnapshot } from '../offline/toolSnapshots'
import { readArea } from '../offline/files'
import {
  firstZoom,
  canDownloadArea,
  selectArea,
  supportsAreaData,
  type Area,
  type AreaMapId,
  type Selection,
  type View,
} from '../offline/area'
import { nativeTools, type MapTool } from '../tools/registry'
import { favourites } from '../features/explore/favourites'

import type { SavedMiniApp } from '../miniapps/files'
import type { MiniMapView } from '@/lib/mapApps/miniApp'
import type { MiniMapRow } from '@/lib/mapApps/miniMapIndex'
import type { SharedSkiRoute } from '@/lib/share/skiRoute'
import { skiEntry, type SkiMapId } from '../ski/catalogue'
import { useSkiCopies } from '../ski/useSkiCopies'
import { indoorMap } from '@/pages/dev-indoor-maps/presentation'
import { shownRecents, withRecent } from '../indoor/catalogue'
import type { IndoorLink } from '../indoor/model'
import type { PanelNavigation } from '../navigation/useNavigation'
import { pageHistory, pageContext, returnLabel, selectedTab } from '../navigation/routes'

type ProjectStart = { datasets?: string; reading?: StoryLocation; readingRequest?: number }
type Bookmark = SavedPlace | ({ mode: 'projects'; project: string } & ProjectStart)
const city: MapCamera = cityView
const empty: Place[] = []
const featureColor: ['get', 'color'] = ['get', 'color']
type Options = {
  specialist: boolean
  openOnline: (page: OnlinePage) => void
  drawingArea: boolean
  /** Draws an outline (or, for a corridor, a line) for a download. */
  drawArea: (done: (survey: import('../field/survey').Survey) => void, kind?: 'polygon' | 'line') => void
  map: RefObject<FieldMapHandle | null>
  state: AppState | null
  update: (edit: (s: AppState) => AppState) => Promise<void>
  position?: { lng: number; lat: number }
  navigation: PanelNavigation
  fieldBounds: View['bounds'] | null
  fieldSource?: string | import('@/lib/fieldNotes/projectMaps').ProjectMap
}
type Loaded = { level?: AreaLevel; colours?: MapColours; area?: string; id: MapAppId; data: Dataset }

/** The basemap and camera belong to the shell. A mode contributes just its records and controls. */
export function useMapWorkspace({
  specialist,
  openOnline,
  map,
  state,
  update,
  navigation,
  fieldBounds,
  fieldSource,
  position,
  drawingArea,
  drawArea,
}: Options) {
  const downloads = useDownloads(state, update)
  const { offline } = downloads
  const [levels, setLevels] = useState<Partial<Record<MapAppId, AreaLevel>>>({})
  const [online, setActive] = useState<MapAppId>('explorer')
  const active = offline?.mode ?? online
  const [miniMap, setMiniMap] = useState<
    SavedMiniApp & { switchedFrom?: MiniMapView; streetsHidden?: boolean; focus?: MiniMapRow }
  >()
  // The indoor map opens like a mini map: over Explorer, with the tab bar, never as a panel.
  // Opened from Field, the live map still shows Field's view, so it returns to Explorer's own.
  const [special, setSpecial] = useState<
    | { kind: 'indoor'; returnTo?: TabCamera; link?: IndoorLink }
    | { kind: 'ski'; id: SkiMapId; downloads: boolean; shared?: SharedSkiRoute }
  >()
  const indoor = special?.kind === 'indoor' ? special : undefined
  const ski = special?.kind === 'ski' ? special : undefined
  const skiFiles = useSkiCopies()
  function openSki(id: SkiMapId, downloads = false, shared?: SharedSkiRoute) {
    setMiniMap(undefined)
    setSpecial({ kind: 'ski', id, downloads, shared })
    navigate('explore')
    recordSpecial(skiEntry.id)
  }
  /** `focus` selects one feature, for a search result; the row is a new object each time, so the same one can be shown again. */
  function openMiniMap(item: SavedMiniApp, focus?: MiniMapRow) {
    setSpecial(undefined)
    setMiniMap(focus ? { ...item, focus } : item)
    navigate('explore')
  }
  function openIndoor(link?: IndoorLink) {
    setMiniMap(undefined)
    setSpecial({ kind: 'indoor', returnTo: inField ? exploreCamera.current : undefined, link })
    navigate('explore', true)
    recordSpecial(indoorMap.id)
  }
  function recordSpecial(id: typeof indoorMap.id | typeof skiEntry.id) {
    if (state?.recentMaps?.[0] === id) return
    void update((s) => ({ ...s, recentMaps: withRecent(s.recentMaps, id) })).catch(() => {
      /* Recents must not interrupt a working map. */
    })
  }
  const levelsForMap = areaLevels(active)
  const level = offline ? undefined : (levels[active] ?? levelsForMap?.[0])
  const { dark } = useTheme()
  const [selection, setSelection] = useState<Selection>()
  const [areaRecords, setAreaRecords] = useState<Place[]>()
  const { panel, setPanel } = navigation
  const [frameTarget, setFrameTarget] = useState<Selection>()
  const framing = panel === 'download' ? frameTarget : undefined
  const [frameMoving, setFrameMoving] = useState(false)
  const [frameRevision, updateFrame] = useState(0)
  const readFrame = useCallback((rect: FrameRect) => map.current?.frameView(rect), [map])
  useEffect(() => {
    if (!framing) return
    const restore = map.current?.beginFrame()
    if (framing.polygon) map.current?.fit(framing.bounds)
    return restore
  }, [framing, map])
  const previewFrame = useCallback((target?: Selection) => {
    setFrameMoving(false)
    setFrameTarget(target)
  }, [])
  const [catalogueRequest, setCatalogueRequest] = useState<CatalogueRequest>()
  const [field, setField] = useState<boolean>()
  const inField =
    field ?? (!offline && !!(state?.packs.length || state?.observations.length || state?.basemap.kind === 'pdf'))
  // An explicit Field source takes precedence. Otherwise the same Mini map
  // stays mounted under both sets of controls, including its native camera.
  const fieldMiniMap = fieldSource || offline || state?.basemap.kind === 'pmtiles' ? undefined : miniMap
  const visibleMiniMap = inField ? fieldMiniMap : miniMap
  const miniView = useRef<{ uri: string; camera: MapCamera } | undefined>(undefined)
  const [projectFrame, showProject] = useState<Frame>()
  const projectPan = useRef<((view: View, moving: boolean) => void) | undefined>(undefined)
  const observeProjectPan = useCallback((receive: (view: View, moving: boolean) => void) => {
    projectPan.current = receive
    return () => {
      if (projectPan.current === receive) projectPan.current = undefined
    }
  }, [])
  const [matchesAtPoint, setMatchesAtPoint] = useState<Place[]>([])
  const [query, setQuery] = useState('')
  const [projectFolder, setProjectFolder] = useState('')
  /** The layers someone has turned off. Until they choose, a live map opens as on the web and a download shows all of its own. */
  const [chosenHidden, setHidden] = useState<string[]>()
  const opening = useMemo(() => (offline ? [] : openingHidden(active)), [offline, active])
  const hidden = chosenHidden ?? opening
  const [choice, setChoice] = useState(0)
  const [density, setDensity] = useState(false)
  const [mapChoice, setMapChoice] = useState<ColourChoice>()
  const [labLink, setLabLink] = useState<LabLink>()
  const [walkLink, setWalkLink] = useState<URLSearchParams>()
  const [canueLink, setCanueLink] = useState<URLSearchParams>()
  // The settings of the link that opened a map. `linked` waits for that map's own records.
  const [mapLink, setMapLink] = useState<MapLink>()
  const timelineControl = useTimelineControl(active, mapLink)
  const [linked, setLinked] = useState<MapLink>()
  const [selected, setSelected] = useState<Place & ProjectStart>()
  const [bookmark, setBookmark] = useState<Bookmark>()
  const initialProjectLayer = useRef<string | undefined>(undefined)
  const [requestedGuide, setRequestedGuide] = useState<string>()
  const [requestedRecord, setRequestedRecord] = useState<{ area: string; place: Place }>()
  const [selectionId, bumpSelection] = useState(0)
  const [ordering, setOrdering] = useState<ResultOrder>()
  const [contrast, setContrast] = useState(false)
  const [highlight, setHighlight] = useState<Place>()
  const [tool, setTool] = useState<MapTool>()
  const projectPreview = panel === 'download' && tool?.id === 'stories' && selection?.mode === 'projects'
  const presentation = useMapPresentation(
    map,
    panel,
    active + '-' + (offline?.id ?? ''),
    !!tool?.preview,
    panel === 'tool' && tool?.id === 'stories',
    !!selected?.facts?.story,
  )
  const [toolCenter, setToolCenter] = useState(city)
  const [filter, setFilter] = useState<MapFilter>()
  function apply(next?: MapFilter, list = false) {
    setMapChoice(undefined)
    setFilter(next)
    setHighlight(undefined)
    setSelected(undefined)
    setPanel(list ? 'results' : null)
  }
  function openTool(next: MapTool, place?: Place) {
    if (panel === 'table') presentation.rememberTable()
    setSelected(place)
    setTool(next)
    setToolCenter(ordering === 'gps' && position ? { ...camera.current, ...position } : camera.current)
    setPanel('tool')
  }
  const [last, setLoaded] = useState<Loaded>()
  // Hold the exact last filtered layer while a different online mode loads.
  const [held, setHeld] = useState<Loaded>()
  const loaded = last?.area !== offline?.id ? undefined : !offline && last?.id !== active ? held : last
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [jump, setJump] = useState<CameraTarget & StoryMove>()
  const firstVisit = useRef<MapAppId | undefined>(undefined)
  const [tabActivity] = useState(createTabActivity)
  function onMapInteraction() {
    tabActivity.compact()
    cancelAutoFocus()
  }
  const gesture = useRef(0)
  function cancelAutoFocus() {
    firstVisit.current = undefined
    gesture.current++
  }
  const camera = useRef<MapCamera>(city)
  const pose = useRef<CameraPose | undefined>(undefined)
  const exploreCamera = useRef<TabCamera>(city)
  // A chosen Field view is local to its active pack, sheet or offline area.
  // Programmatic fits and in-flight camera transitions must never replace it.
  const fieldCamera = useRef<TabCamera | undefined>(undefined)
  const localFile = state?.basemap.kind === 'pmtiles' ? state.basemap.file : undefined
  useEffect(() => {
    fieldCamera.current = undefined
  }, [fieldSource, localFile, offline?.id, state?.basemap.kind])
  const [outside, setOutside] = useState(false)
  function onProjectPan(camera: MapCamera, bounds: View['bounds'], moving: boolean) {
    if (active === 'projects' && panel === 'tool' && !inField) projectPan.current?.({ camera, bounds }, moving)
  }
  function onCamera(view: MapCamera, gestureBounds: View['bounds'] | undefined, orientation: CameraPose) {
    pose.current = orientation
    if (framing) {
      setFrameMoving(false)
      updateFrame((n) => n + 1)
    }
    if (gestureBounds) {
      presentation.onGesture()
      onProjectPan(view, gestureBounds, false)
      if (inField && !framing) fieldCamera.current = { ...view, ...orientation }
    }
    camera.current = view
    extras.wars?.move({ ...view, ...orientation })
    extras.moveHexes(view)
    const box = offline?.bounds
    setOutside(
      !!box &&
        (view.lng < box[0] ||
          view.lng > box[2] ||
          view.lat < box[1] ||
          view.lat > box[3] ||
          (!!offline?.tiles && view.z < firstZoom(offline.detail))),
    )
  }
  function recenter() {
    if (offline) map.current?.move(offline.camera)
  }
  useEffect(() => {
    setOutside(false)
  }, [offline?.id])
  useEffect(() => {
    if (panel !== 'download') {
      setAreaRecords(undefined)
      setFrameTarget(undefined)
      setSelection(undefined)
      setCatalogueRequest(undefined)
    }
    if (panel !== 'tool' && !projectPreview) setTool(undefined)
  }, [panel, projectPreview])
  function resetFilters() {
    setMatchesAtPoint([])
    setOrdering(undefined)
    setQuery('')
    setProjectFolder('')
    setHighlight(undefined)
    setChoice(0)
    setMapChoice(undefined)
    setFilter(undefined)
    setHidden(undefined)
    setSelected(undefined)
  }
  /** Puts a record's layer on the map when it is one that opens hidden. */
  const reveal = useEffectEvent((place: Place) => {
    if (opening.includes(place.layer)) setHidden(opening.filter((layer) => layer !== place.layer))
  })
  const acceptDataset = useEffectEvent((data: Dataset) => {
    if (level && last?.id === active && last.level && last.level !== level) {
      resetFilters()
      if (regions[last.level].province !== regions[level].province) {
        firstVisit.current = active
      }
    }
    const requested = initialProjectLayer.current
    initialProjectLayer.current = undefined
    if (active === 'projects' && !offline && requested) {
      const labels = new Set(data.places.map((place) => place.layer))
      if (labels.delete(requested)) setHidden([...labels])
    }
    setLoaded({ id: active, data, area: offline?.id, level })
    setHeld(undefined)
  })
  const ready = !!state
  const app = mapApp(active)
  const availableTools = useMemo(() => nativeTools(app), [app])

  // Leaving a loaded Explore map for Field doesn't change its data source.
  // Starting in Field still defers the first read until Explore is opened.
  const readExplore =
    ready && !ski && (!inField || (last?.id === active && last.area === offline?.id && last.level === level))
  useEffect(() => {
    if (!readExplore) return
    const c = new AbortController()
    setPending(true)
    setError('')
    void (offline ? readArea(offline) : readDataset(active, c.signal, level))
      .then((data) => {
        if (!c.signal.aborted) acceptDataset(data)
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e instanceof Error ? e.message : 'Map could not be read.')
      })
      .finally(() => {
        if (!c.signal.aborted) setPending(false)
      })
    return () => c.abort()
  }, [readExplore, active, attempt, offline, level])

  async function returnOnline() {
    if (!inField) return open(active)
    try {
      await update((s) => ({ ...s, activeArea: undefined }))
      resetFilters()
      setPanel(null)
    } catch (e) {
      Alert.alert('Could not switch maps', String(e))
    }
  }
  /** Opens a download on one of its records, for a search result. */
  async function showRecord(area: Area, place: Place) {
    setRequestedRecord({ area: area.id, place })
    await useArea(area)
  }
  async function useArea(area: Area, asField = false, target?: CameraTarget) {
    try {
      await update((s) => ({ ...s, activeArea: area.id }))
      resetFilters()
      setMiniMap(undefined)
      setSpecial(undefined)
      setActive(area.mode)
      setField(asField)
      setRequestedGuide(!asField && area.mode === 'projects' && area.records === 1 ? area.id : undefined)
      setPanel(area.records && !asField ? 'results' : null)
      // A library drawing and its saved basemap need one camera move, after the sheet closes.
      setJump(target ?? area.camera)
      exploreCamera.current = area.camera
    } catch (e) {
      Alert.alert('Could not open download', String(e))
    }
  }
  function prepareMap(mode: AreaMapId, basemapOnly = !supportsAreaData(mode)) {
    const live = !basemapOnly && !inField && !offline && mode === active
    if (live && supportsAreaData(mode) && (pending || !current || error)) {
      Alert.alert('Map data unavailable', error || 'Wait for this map to finish loading, then try again.')
      return
    }
    setMiniMap(undefined)
    setSpecial(undefined)
    setCatalogueRequest({
      mode,
      basemapOnly,
      unfiltered: live && kept.length !== places.length ? extras.downloadable(places) : undefined,
      current: live
        ? {
            places: extras.downloadable(kept),
            note: areaNote,
            versions: extras.icbc?.versions ?? loaded?.data.versions,
          }
        : undefined,
    })
    setPanel('download')
  }
  async function prepare(snapshot?: ToolSnapshot) {
    try {
      if (!map.current || (!snapshot && !inField && !canDownloadArea(active))) return
      const reason = inField
        ? 'Field packs and notes are already kept on this phone.'
        : pending || error || !current
          ? 'Wait for the data to load to include records.'
          : undefined
      const view = await map.current.view()
      const records = extras.downloadable(kept)
      const draft = snapshot
        ? selectTool(view, active, snapshot)
        : selectArea(view, inField ? 'explorer' : active, records, areaNote, reason)
      setAreaRecords(snapshot || reason ? undefined : records)
      setSelection({
        ...draft,
        versions:
          snapshot?.kind === 'projects' || snapshot?.kind === 'air'
            ? undefined
            : (extras.icbc?.versions ?? loaded?.data.versions),
      })
      setPanel('download')
    } catch (e) {
      Alert.alert('Cannot select area', (e as Error).message)
    }
  }
  // Remember each online map independently. Explicit links and offline snapshots always win.
  const views = useRef(
    new Map<
      MapAppId,
      {
        camera: MapCamera
        query: string
        hidden?: string[]
        choice: number
        filter?: MapFilter
        mapChoice?: typeof mapChoice
      }
    >(),
  )
  async function open(
    id: MapAppId,
    view?: MapCamera,
    item?: Bookmark,
    external = false,
    projectLayer?: string,
    selectionQuery?: string,
  ) {
    initialProjectLayer.current = projectLayer
    if (offline) {
      try {
        await update((s) => ({ ...s, activeArea: undefined }))
      } catch (e) {
        Alert.alert('Could not switch maps', String(e))
        return
      }
    }
    if (!offline && id !== active)
      views.current.set(active, {
        camera: inField ? exploreCamera.current : camera.current,
        query,
        hidden: chosenHidden,
        choice,
        filter,
        mapChoice,
      })
    cancelAutoFocus()
    setMiniMap(undefined)
    setSpecial(undefined)
    setBookmark(item)
    setCanueLink(undefined)
    setLinked(undefined)
    if (external) {
      // An explicit URL starts a new view even when reopening the current project list.
      resetFilters()
      setLevels((s) => ({ ...s, [id]: undefined }))
      reference.clear(id)
    } else if (item) resetFilters()
    if (inField || view) setJump(view ?? exploreCamera.current)
    setField(false)
    if (active !== id || offline) {
      if (current && !offline) setHeld({ id: active, colours, data: { places: results } })
      setActive(id)
      setError('')
      setPending(true)
      resetFilters()
      const prior = !projectLayer && !external && !offline && !view && !item && views.current.get(id)
      if (!prior && !view && !item && !offline && !inField) firstVisit.current = id
      if (prior) {
        setJump(prior.camera)
        setQuery(prior.query)
        setHidden(prior.hidden)
        setChoice(prior.choice)
        setFilter(prior.filter)
        setMapChoice(prior.mapChoice)
      }
    }
    if (external && (id === 'index' || id === 'density' || id === 'correlate')) {
      const params = new URLSearchParams(selectionQuery)
      const supported = areaLevels(id)
      const requested = supported?.find((name) => name === params.get('level')) ?? supported?.[0]
      if (requested) {
        setLabLink({ kind: id, level: requested, params })
        setLevels((s) => ({ ...s, [id]: requested }))
      }
    }
    if (external && id === 'ev' && selectionQuery) {
      const params = new URLSearchParams(selectionQuery)
      reference.select(
        referenceLevels.find((level) => level === params.get('evLevel')),
        'ev',
      )
    }
    if (external && id === 'water' && selectionQuery) {
      const { areas } = readWaterLink(new URLSearchParams(selectionQuery))
      reference.select(
        referenceLevels.find((level) => level === areas),
        'water',
      )
    }
    if (external) {
      const params = new URLSearchParams(selectionQuery)
      const link: MapLink = { id, params }
      setMapLink(link)
      if (id === 'explorer') setHidden(linkedExplorerLayers(readExplorerLink(params).datasets).hidden)
      if (id === 'parks') setHidden(hiddenParkLayers(params.get('layers')))
      if (id === 'food' && readFoodLink(params).hazard) setMapChoice({ kind: 'hazard' })
      if (id === 'air') {
        const { heat, model } = readAirLink(params)
        setDensity(heat)
        setMapChoice({ kind: 'correction', model })
      }
      if (id === 'drought') {
        const { range, year } = readDroughtLink(params)
        if (range) setMapChoice({ kind: 'drought', date: range.to || range.from || DEFAULT_YEAR + '-01-01', range })
        else if (year) setMapChoice({ kind: 'drought', date: year + '-01-01', annual: true })
      }
      if (id === 'assessment') {
        const { metric, property } = readAssessmentLink(params)
        if (metric !== 'totalAssessed') setMapChoice({ kind: 'assessment', metric })
        if (property) setLinked(link)
      }
      if (id === 'census') {
        const { level: asked, metric, variable } = readCensusLink(params)
        const next = areaLevels(id)?.find((name) => name === asked)
        if (next) setLevels((s) => ({ ...s, census: next }))
        if (metric >= 0 || variable) setLinked(link)
      }
    }
    if (external && id === 'walkability') {
      const params = new URLSearchParams(selectionQuery)
      setWalkLink(params)
      setChoice(readWalkabilityLink(params).choice)
    }
    if (external && id === 'canue' && selectionQuery) {
      const params = new URLSearchParams(selectionQuery)
      const boundary = areaLevels(id)?.find((name) => name === params.get('boundary'))
      if (boundary) setLevels((s) => ({ ...s, canue: boundary }))
      if (params.has('property')) setCanueLink(params)
    }
    setSelected(undefined)
    if (external && 'openResults' in mapApp(id)) navigation.openLinkedCatalogue()
    else setPanel('openResults' in mapApp(id) ? 'results' : null)
  }

  useEffect(() => {
    if (!jump || !ready) return
    if (!('bounds' in jump)) {
      // A story transition is a one-time instruction, never part of a bookmark.
      const { motion: _motion, ...view } = jump
      camera.current = view
    }
    // Let native sheet insets settle first. Changing the inset cancels a camera move on iOS.
    const frame = requestAnimationFrame(() => {
      if ('bounds' in jump) map.current?.fit(jump.bounds)
      else map.current?.move(jump)
      setJump(undefined)
    })
    return () => cancelAnimationFrame(frame)
  }, [jump, ready, map])

  function navigate(tab: Tab, keepCamera = false) {
    if (panel === 'downloads' && downloads.progress) downloads.pause()
    tabActivity.expand()
    cancelAutoFocus()
    if (tab === 'maps' || tab === 'saved') return setPanel(tab)
    setPanel(null)
    if (tab === 'field') {
      // Field draws its own layers on the live map; the indoor map is an Explorer map.
      setSpecial(undefined)
      if (!inField) {
        exploreCamera.current = { ...camera.current, ...pose.current }
        setField(true)
        if (!fieldMiniMap) setJump(fieldCamera.current ?? (fieldBounds ? { bounds: fieldBounds } : undefined))
      }
    } else if (inField) {
      setField(false)
      if (!visibleMiniMap && !keepCamera) setJump(exploreCamera.current)
    }
  }
  const catalogue = 'openResults' in app
  const history = pageHistory(navigation.mapRoute, catalogue && !offline)
  const tabPage = !!history
  const openStory = !offline && selected?.facts?.story && presentation.reader ? selected.project : undefined
  const tab = selectedTab(history, inField)
  const current = loaded?.id === active
  // Record a visit once the destination is available. Never store searches, locations or offline filenames.
  const recentMaps = useMemo(
    () => shownRecents(state?.recentMaps, { inField, indoor: !!indoor, ski: !!ski, active }),
    [state?.recentMaps, inField, indoor, ski, active],
  )
  const recorded = useRef<MapAppId | undefined>(undefined)
  useEffect(() => {
    if (special || !current || pending || error || inField || offline || recorded.current === active) return
    recorded.current = active
    if (state?.recentMaps?.[0] === active) return
    void update((s) => ({
      ...s,
      recentMaps: withRecent(s.recentMaps, active),
    })).catch(() => {
      /* Recents must not interrupt a working map. */
    })
  }, [active, current, pending, error, inField, offline, special, state?.recentMaps, update])
  const data = useMemo(
    () => (current && choice && loaded.data.select ? loaded.data.select(choice) : loaded?.data),
    [current, loaded, choice],
  )
  const lab = useLabEditor(current ? data?.lab : undefined, state?.models, labLink)
  const extras = useMapExtras(
    current &&
      (!offline ||
        active === 'wars' ||
        active === 'transit' ||
        active === 'food' ||
        active === 'monitoring' ||
        active === 'bcer') &&
      !localFile &&
      !inField &&
      !special &&
      !visibleMiniMap &&
      !error
      ? active
      : undefined,
    lab?.result.places ?? data?.places ?? empty,
    !tabPage && !specialist,
    data?.icbc,
    !offline,
    walkLink,
    mapLink,
    timelineControl,
  )
  const canueReady =
    active === 'canue' &&
    current &&
    level === loaded?.level &&
    !inField &&
    !offline &&
    !pending &&
    !error &&
    !tabPage &&
    !specialist
  useEffect(() => {
    if (!canueReady || !canueLink || !level) return
    const controller = new AbortController()
    void linkedCanue(reader(controller.signal), canueLink, level)
      .catch(() => undefined)
      .then((next) => {
        if (controller.signal.aborted) return
        setCanueLink(undefined)
        if (!next) Alert.alert('CANUE period unavailable', 'Choose another period from All datasets and years.')
        else setMapChoice((old) => old ?? next)
      })
    return () => controller.abort()
  }, [canueReady, canueLink, level])
  const areaNote = canueLink
    ? 'Loading shared CANUE period…'
    : (lab?.result.note ??
      extras.icbc?.note ??
      extras.flood?.note ??
      extras.water?.note ??
      [data?.choices?.[choice], data?.note].filter(Boolean).join(' · '))
  const places = extras.places
  const offlineFrame = useMemo(
    () => (offline && active === 'projects' ? storedMap(places[0])?.frame : undefined),
    [places, active, offline],
  )
  // A saved project contains a single guide. Wait for its own local record before
  // opening the reader, without hijacking later visits to the list or app startup.
  useEffect(() => {
    if (!requestedGuide) return
    if (panel !== 'results' || offline?.id !== requestedGuide || error) {
      setRequestedGuide(undefined)
      return
    }
    if (!current || pending) return
    setRequestedGuide(undefined)
    const project = places[0]
    const guide = project?.project && availableTools?.find((t) => t.accepts?.(project))
    if (guide) {
      setSelected(project)
      setTool(guide)
      setPanel('tool')
    }
  }, [requestedGuide, panel, offline?.id, error, current, pending, places, availableTools, setPanel])
  const showRequested = useEffectEvent((wanted: Place) => {
    const shape = JSON.stringify(wanted.geometry)
    const place = places.find((p) => p.title === wanted.title && JSON.stringify(p.geometry) === shape)
    if (place) selectResult(place)
  })
  useEffect(() => {
    if (!requestedRecord || offline?.id !== requestedRecord.area) return
    if (!error && (!current || pending)) return
    setRequestedRecord(undefined)
    if (!error) showRequested(requestedRecord.place)
  }, [requestedRecord, offline?.id, error, current, pending])
  useEffect(() => {
    if (!bookmark || !current || pending) return
    setBookmark(undefined)
    if (active !== bookmark.mode || offline || inField || error) return
    if (bookmark.project && active === 'projects') {
      const project = places.find((p) => p.project === bookmark.project)
      const guide = project && nativeTools(mapApp('projects'))?.find((t) => t.accepts?.(project))
      if (project && guide) {
        setSelected(
          'reading' in bookmark ? { ...project, datasets: bookmark.datasets, reading: bookmark.reading } : project,
        )
        setTool(guide)
        setPanel('tool')
      } else if (!project) Alert.alert('Project unavailable', 'This project is no longer listed in the catalogue.')
      return
    }
    if (panel || !('camera' in bookmark)) return
    const place = places.find((p) => {
      if (!p.geometry || p.title.slice(0, 300) !== bookmark.title) return false
      const c = cameraFor(p.geometry)
      return c && c.lat === bookmark.camera.lat && c.lng === bookmark.camera.lng && c.z === bookmark.camera.z
    })
    if (place) {
      reveal(place)
      setHighlight(place)
      setSelected(place)
      setPanel('detail')
    }
  }, [bookmark, current, pending, active, places, offline, inField, error, panel, setPanel])
  // A linked property or census variable needs the records it names. Read each link once.
  const applyLinked = useEffectEvent((link: MapLink, signal: AbortSignal) => {
    if (link.id === 'assessment') {
      setLinked(undefined)
      const id = readAssessmentLink(link.params).property
      const place = places.find((p) => p.facts?.assessmentId === id)
      if (place) inspect(place)
      else Alert.alert('Property unavailable', 'This property is not in the current assessment records.')
      return
    }
    const { metric } = readCensusLink(link.params)
    if (metric >= 0) setMapChoice({ kind: 'census', ages: false, index: metric })
    void linkedCensus(reader(signal), link.params, level)
      .catch(() => null)
      .then((next) => {
        if (signal.aborted) return
        setLinked(undefined)
        if (next) setMapChoice(next)
        else if (next === null)
          Alert.alert('Census variable unavailable', 'Choose another variable from Browse all variables.')
      })
  })
  const linkReady =
    !!linked && linked.id === active && current && !pending && !error && !offline && !inField && loaded?.level === level
  useEffect(() => {
    if (!linkReady || !linked) return
    const controller = new AbortController()
    applyLinked(linked, controller.signal)
    return () => controller.abort()
  }, [linkReady, linked])
  const layers = useMemo(() => [...new Set(places.map((p) => p.layer))], [places])
  const searched = useMemo(() => {
    if (!current) return places
    const found = query.trim() ? filteredPlaces(extras.filtered, query, []) : extras.filtered
    return active === 'projects' && !offline ? orderProjects(found, query, projectFolder) : found
  }, [places, extras.filtered, query, current, active, offline, projectFolder])
  const available = useMemo(
    () => (current && hidden.length ? filteredPlaces(searched, '', hidden) : searched),
    [searched, hidden, current],
  )
  const matching = useMemo(
    () => (current && filter ? available.filter((p) => matches(p, filter)) : available),
    [current, filter, available],
  )
  const reference = useBoundaries(active, !offline && readExplore, matching, extras.water?.shown)
  const results = reference.ev?.results ?? matching
  // A layer that only opens hidden is still kept in a download; one someone turned off is not.
  const kept = useMemo(
    () => (current && !chosenHidden && hidden.length ? searched.filter((p) => !filter || matches(p, filter)) : results),
    [current, chosenHidden, hidden, searched, filter, results],
  )
  const siteCounts = useMemo(
    () => (active === 'network' && current && !offline ? matchingSiteCounts(results) : undefined),
    [active, current, offline, results],
  )
  const assessment = useParcelLayers(
    current && active === 'assessment' && !offline && !inField,
    results,
    selected,
    mapLink,
  )
  const ownChoice = useMemo(
    () => (current ? (mapChoice ?? defaultChoice(active, places)) : undefined),
    [current, mapChoice, active, places],
  )
  const onMap = current && !inField && !special && !visibleMiniMap && !error && !localFile
  const mapDates = useMapDates(
    onMap && (active !== 'canue' || !offline) ? active : undefined,
    timelineControl,
    places,
    results,
    ownChoice,
    level,
  )
  const colourChoice = mapDates?.choice ?? ownChoice
  // The timeline sets these maps' colours while it is open, so another choice closes it.
  const closeDates = mapDates?.choice ? timelineControl?.close : undefined
  const chooseColours = useCallback(
    (next?: ColourChoice) => {
      closeDates?.()
      setMapChoice(next)
    },
    [closeDates],
  )
  const recordDates = onMap ? extras.timeline : undefined
  const dates: TimelineModel | undefined =
    mapDates?.model ??
    (recordDates?.rating && colourChoice?.kind === 'hazard' ? { ...recordDates, ...recordDates.rating } : recordDates)
  const timeline =
    timelineControl && dates && (dates.view ? dates.view.buckets.length > 1 : !!dates.loading)
      ? {
          ...timelineControl,
          ...dates,
          close: () => {
            // CANUE keeps the period on the map, as the web does.
            if (colourChoice?.kind === 'canueData' && mapDates?.choice) setMapChoice(colourChoice)
            timelineControl.close()
          },
          setDate: (date: string) => {
            // A colour made for one month does not survive the next.
            if (mapChoice?.kind === 'food') setMapChoice(undefined)
            timelineControl.setDate(date)
          },
        }
      : undefined
  // Months in one archive only repaint. For a new archive, retain the previous year and
  // its tap details and legend until the replacement tiles have rendered.
  const grid =
    current &&
    !offline &&
    !inField &&
    !special &&
    !visibleMiniMap &&
    active === 'canue' &&
    colourChoice?.kind === 'canueData' &&
    colourChoice.grid
      ? (colourChoice as GridChoice)
      : undefined
  const gridRequest = useMemo(() => (grid ? { key: grid.grid.selection.pmtilesUrl, value: grid } : null), [grid])
  const gridFrames = useRasterFrames(!!grid, gridRequest)
  const canueGrid = grid ? gridFrames : undefined
  const showingGrid = !!grid
  useEffect(() => {
    if (showingGrid && camera.current.z < CANUE_GRID_MIN_ZOOM) setJump({ ...camera.current, z: CANUE_GRID_MIN_ZOOM })
  }, [showingGrid])
  const baseColours = useMemo(
    () =>
      current && results.some((p) => p.geometry)
        ? mapColours(active, results, undefined, places, dark)
        : loaded?.colours,
    [current, active, results, loaded, places, dark],
  )
  const colours = useMemo(
    () => (colourChoice && baseColours ? mapColours(active, results, colourChoice, places, dark) : baseColours),
    [active, results, colourChoice, baseColours, places, dark],
  )
  // The legend is also the way back to a hidden layer, even after hiding the last one.
  // Keep the search and tool filters, and never put hidden rows in the map, table or tools.
  const legend = useMemo(() => {
    if (!current || !hidden.length || (colours && !colours.bins.some((bin) => bin.layer))) return colours
    const rows = filter ? searched.filter((p) => matches(p, filter)) : searched
    if (!rows.some((p) => p.geometry)) return colours
    const all = mapColours(active, rows, colourChoice, places, dark)
    return all.bins.some((bin) => bin.layer) ? all : colours
  }, [current, hidden, colours, filter, searched, active, colourChoice, places, dark])
  function toggleLayer(layer: string) {
    setHidden((chosen = opening) =>
      chosen.includes(layer) ? chosen.filter((name) => name !== layer) : [...chosen, layer],
    )
  }
  const transit = useMemo(
    () => (loaded?.id === 'transit' ? fieldTransit(results, places) : undefined),
    [loaded?.id, results, places],
  )
  // Lab edits keep the original polygon order. Repaint by row without
  // serializing the boundaries again. A search can change membership.
  const stableLab = lab && results === places ? data?.places : undefined
  const sourceRows = stableLab ?? results
  const sourceColours = stableLab ? undefined : baseColours
  const explorerHeat = loaded?.id === 'explorer' && !!extras.heat
  const features = useMemo(() => {
    const all = featuresFor(sourceRows, sourceColours?.keys)
    if (loaded?.id === 'icbc' || loaded?.id === 'wars') applyCollisionWeights(all, sourceRows)
    if (loaded?.id === 'network') applyNetworkBands(all, sourceRows)
    if (loaded?.id === 'bcer') applyWellWeights(all, sourceRows)
    if (loaded?.id === 'openLitterMap') applyLitterWeights(all, sourceRows)
    const bands = sourceColours?.bands
    // Both tallies belong to the same source. Changing the ring only changes its icon.
    if (loaded?.id === 'food')
      for (const f of all.features)
        if (f.properties) {
          const row = f.properties.row
          f.properties.bandIndex = bands?.[row] ?? -1
          f.properties.hazardIndex = getHazardBandIndex(foodRating(sourceRows[row]))
        }
    if (loaded?.id === 'water') applyWaterWeights(all, sourceRows)
    const explorer = loaded?.id === 'explorer'
    // Food and the cell sites have rings of their own. Explorer's heatmaps are drawn layer by layer.
    const layered = explorer && explorerHeat
    const palette =
      layered || transit || loaded?.id === 'food' || loaded?.id === 'network'
        ? []
        : categoryRings(all.features, sourceRows, sourceColours?.keys)
    const points: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
    const shapes: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
    for (const f of all.features) {
      if (f.geometry.type === 'Point') points.features.push(f)
      else if (!transit) shapes.features.push(f)
    }
    const groups = new Map<string, GeoJSON.FeatureCollection>()
    if (layered) {
      for (const feature of points.features) {
        const name = sourceRows[feature.properties!.row].layer
        const group = groups.get(name) ?? { type: 'FeatureCollection' as const, features: [] as GeoJSON.Feature[] }
        group.features.push(feature)
        groups.set(name, group)
      }
    } else groups.set('results', points)
    return {
      transit,
      palette,
      points,
      shapes,
      areas: shapes.features.some((f) => f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'),
      explorer,
      drought: loaded?.id === 'drought',
      groups: Array.from(groups, ([id, data]) => ({
        id,
        data,
      })),
    }
  }, [sourceRows, sourceColours, loaded?.id, transit, explorerHeat])
  // First visit only. Never fight a gesture, a restored view, a link, an
  // offline camera or an in-progress search while a source is loading.
  useEffect(() => {
    if (!current || pending || firstVisit.current !== active || inField || offline || error || panel || query) return
    let cancelled = false
    void map.current
      ?.view()
      .then(({ camera, bounds }) => {
        if (cancelled || firstVisit.current !== active) return
        firstVisit.current = undefined
        const target = resultTarget(results, camera.z, bounds)
        if (target) setJump(target)
      })
      .catch(() => {
        // The map can disappear between a source loading and the native read.
      })
    return () => {
      cancelled = true
    }
  }, [current, active, pending, inField, offline, error, panel, query, map, results])
  function fitResults(places: readonly Place[]) {
    cancelAutoFocus()
    const target = resultTarget(places, camera.current.z)
    if (!target) return
    setPanel(null)
    setJump(target)
  }
  function chooseHits(hits: readonly { properties?: GeoJSON.GeoJsonProperties }[]) {
    if (!current || inField) return
    const found = hitPlaces(results, hits)
    if (found.length === 1) return inspect(found[0], true)
    if (found.length > 1) {
      cancelAutoFocus()
      if (panel === 'table') presentation.rememberTable()
      setMatchesAtPoint(found)
      setPanel('matches')
    }
  }
  async function expandCluster(
    lng: number,
    lat: number,
    expansion?: Promise<number>,
    leaves?: Promise<GeoJSON.Feature[]>,
  ) {
    onMapInteraction()
    const request = gesture.current
    const [zoom, collection] = await Promise.all([expansion?.catch(() => undefined), leaves?.catch(() => undefined)])
    if (request !== gesture.current) return
    if (collection?.length && samePosition(hitPlaces(results, collection))) return chooseHits(collection)
    setJump({ lng, lat, z: clusterZoom(camera.current.z, zoom) })
  }
  const previous =
    !current && loaded
      ? mapApp(loaded.id).title
      : loaded?.level && loaded.level !== level
        ? regions[loaded.level].label
        : undefined
  const count = results.length.toLocaleString()
  const visibleLayers = layers.filter((layer) => !hidden.includes(layer)).length
  const status = error
    ? 'Tap to retry'
    : pending
      ? 'Loading…'
      : offline
        ? 'Offline · ' +
          (offline.records ? count + (results.length === 1 ? ' record' : ' records') : 'Basemap only') +
          ' · ' +
          new Date(offline.savedAt).toLocaleDateString()
        : active === 'parcelmap'
          ? 'Tap a parcel for details'
          : count +
            (active === 'projects'
              ? results.length === 1
                ? ' project'
                : ' projects'
              : results.length === 1
                ? ' result'
                : ' results') +
            (layers.length > 1 ? ' · ' + visibleLayers + (visibleLayers === 1 ? ' layer' : ' layers') : '')
  function focus(place: Place, tapped: boolean) {
    const view = resultTarget([place], camera.current.z)
    if (!view) return
    if (colourChoice?.kind === 'trail') setMapChoice(undefined)
    setHighlight(place)
    bumpSelection((n) => n + 1)
    if (tapped && !('bounds' in view)) {
      const id = gesture.current
      requestAnimationFrame(() => {
        if (id === gesture.current)
          void map.current?.reveal(view.lng, view.lat, () => id === gesture.current).catch(() => {})
      })
    } else setJump(view)
    haptic.select()
  }
  function inspect(place: Place, tapped = false) {
    if (!current || inField) return
    cancelAutoFocus()
    if (panel === 'table') presentation.rememberTable()
    focus(place, tapped)
    setSelected(place)
    setPanel('detail')
  }
  function locate(place: Place) {
    cancelAutoFocus()
    if (place.geometry && !results.includes(place)) {
      resetFilters()
      reveal(place)
    }
    focus(place, false)
    setPanel(null)
  }
  function selectResult(place: Place) {
    const guide = place.project && availableTools?.find((t) => t.accepts?.(place))
    if (guide && (!offline || offline.records > 0)) openTool(guide, place)
    else inspect(place)
  }
  const site = selected && panel === 'detail' ? fieldSite(active, selected) : undefined
  const siteNotes = site ? (state?.observations.filter((note) => note.siteKey === site.key) ?? []) : []
  const saved = state?.saved ?? []
  function resultCenter() {
    return visibleMiniMap && miniView.current?.uri === visibleMiniMap.uri ? miniView.current.camera : camera.current
  }
  const { href: baseHref, isSaved, save, remove } = favourites(app, camera, saved, update, () => setPanel('saved'))
  const writeDates = (params: URLSearchParams) => {
    if (!timeline?.open || !timeline.view) return
    const link = timelineParams(timeline.id, { date: timeline.view.date, window: timeline.window })
    for (const [name, value] of Object.entries(link)) if (value) params.set(name, value)
  }
  const href = (place?: Place) => {
    const link = extras.webLink(baseHref(place), hidden, colourChoice)
    if (lab) return lab.link(link)
    if (active === 'ev' && reference.displayed) return evAreaLink(link, reference.displayed)
    if (active === 'water' && reference.displayed) return waterAreaLink(link, reference.displayed)
    if (extras.walkability) return extras.walkability.webLink(link, choice)
    if (active === 'canue' && colourChoice?.kind === 'canueData') {
      const page = new URL(link)
      canueParams(colourChoice).forEach((value, key) => page.searchParams.set(key, value))
      writeDates(page.searchParams)
      return page.toString()
    }
    if (!['census', 'air', 'drought', 'assessment'].includes(active)) return link
    const page = new URL(link)
    assessment?.link(page.searchParams, place)
    if (active === 'assessment' && colourChoice?.kind === 'assessment')
      writeAssessmentLink(page.searchParams, {
        metric: colourChoice.metric ?? 'totalAssessed',
        year: colourChoice.year,
      })
    if (active === 'assessment' && place?.facts?.assessmentId)
      page.searchParams.set('property', place.facts.assessmentId)
    if (active === 'air') {
      if (density) page.searchParams.set('heatmap', '1')
      if (colourChoice?.kind === 'correction') page.searchParams.set('model', colourChoice.model)
    }
    if (active === 'census' && level) {
      page.searchParams.set('level', level)
      if (colourChoice?.kind === 'variable') {
        page.searchParams.set('category', colourChoice.category)
        page.searchParams.set('variable', colourChoice.vector)
      } else if (colourChoice?.kind === 'census' && !colourChoice.ages && CENSUS_LINK_METRICS[colourChoice.index])
        page.searchParams.set('metric', CENSUS_LINK_METRICS[colourChoice.index])
    }
    if (active === 'drought' && mapDates?.choice) {
      writeDates(page.searchParams)
      page.searchParams.set('droughtYear', mapDates.model.parts!.value)
    } else if (active === 'drought' && colourChoice?.kind === 'drought') {
      writeDroughtRange(
        page.searchParams,
        colourChoice.range ?? (colourChoice.annual ? undefined : { from: colourChoice.date, to: colourChoice.date }),
      )
      if (!colourChoice.range) page.searchParams.set('droughtYear', colourChoice.date.slice(0, 4))
    }
    return page.toString()
  }
  const currentView = useCallback(() => map.current?.view(), [map])
  function visit(item: SavedPlace) {
    void open(item.mode, item.camera, item)
  }
  return {
    extras,
    siteCounts,
    openOnline: (page: OnlinePage) => {
      setPanel(null)
      openOnline(page)
    },
    airDensity: active === 'air' && density,
    setDensity,
    boundary: {
      options: levelsForMap,
      level,
      displayed: current ? (loaded.level ?? places[0]?.facts?.boundary) : undefined,
      select: (next: AreaLevel) => {
        if (levelsForMap?.includes(next)) setLevels((s) => ({ ...s, [active]: next }))
      },
      reference,
    },
    history,
    tabPage,
    back: navigation.back,
    returnLabel: returnLabel(navigation.mapRoute),
    pageContext: pageContext(navigation.mapRoute),
    downloadId: navigation.mapRoute?.downloadId,
    showFavourite: navigation.showFavourite,
    showDownload: navigation.showDownload,
    popPage: (depth: number) => {
      if (panel === 'downloads' && downloads.progress) downloads.pause()
      navigation.popPage(depth)
    },
    drawingArea,
    drawArea,
    surveys: state?.surveys,
    canOpenTable: !catalogue && current && !pending && !error && results.length > 0,
    tableBounds: presentation.bounds,
    presentation,
    matchesAtPoint,
    selectResult,
    site,
    siteNotes,
    chooseHits,
    previewSheet: presentation.preview,
    contrast,
    setContrast,
    scale: state?.scale ?? defaultScale,
    setScale: (scale: ScaleSettings) => {
      void update((s) => ({ ...s, scale })).catch((error) => Alert.alert('Could not save map scale', String(error)))
    },
    legendMode: state?.legendMode ?? 'compact',
    setLegendMode: (legendMode: LegendMode) => {
      if (legendMode === state?.legendMode) return
      void update((s) => ({ ...s, legendMode })).catch((error) =>
        Alert.alert('Could not save legend display', String(error)),
      )
    },
    timelineStyle: state?.timelineStyle,
    setTimelineStyle: (timelineStyle: TimelineStyle) => {
      void update((s) => ({ ...s, timelineStyle })).catch((error) =>
        Alert.alert('Could not save timeline style', String(error)),
      )
    },
    app,
    recentMaps,
    miniMap,
    visibleMiniMap,
    onMiniCamera: (uri: string, view: MapCamera) => {
      miniView.current = { uri, camera: view }
    },
    openMiniMap,
    switchMiniMap: (item: SavedMiniApp, view: MiniMapView, streetsHidden: boolean) =>
      setMiniMap({ ...item, switchedFrom: view, streetsHidden }),
    closeMiniMap: () => setMiniMap(undefined),
    indoor,
    ski,
    skiCopies: skiFiles.copies,
    skiFiles,
    openSki,
    closeSki: () => setSpecial(undefined),
    openIndoor,
    closeIndoor: () => setSpecial(undefined),
    currentView,
    tableLayout: (layer: string) =>
      state?.tableLayouts?.find((layout) => layout.map === app.id && layout.layer === layer),
    saveTableLayout: (layer: string, layout: TableLayout) => update((s) => withTableLayout(s, app.id, layer, layout)),
    tools: current && (!offline || offline.records > 0) && !pending && !error ? availableTools : undefined,
    openTool,
    tool,
    ordering: ordering ?? openingOrder(active),
    setOrdering,
    openShared: (view: MapCamera) => {
      setMiniMap(undefined)
      setSpecial(undefined)
      navigate('field')
      setJump(view)
    },
    resultCenter,
    selectionId,
    highlight:
      colourChoice?.kind === 'trail'
        ? ({
            title: colourChoice.name,
            detail: [Math.round(colourChoice.meters) + ' m along trail', colourChoice.elevation + ' m elevation'],
            layer: 'Elevation',
            geometry: { type: 'Point', coordinates: [colourChoice.lng, colourChoice.lat] },
          } satisfies Place)
        : current &&
            highlight &&
            (results.includes(highlight) ||
              active === 'parcelmap' ||
              reference.counted?.areas.includes(highlight) ||
              (canueGrid && highlight.layer.startsWith('CANUE · ')))
          ? highlight
          : undefined,
    filter,
    setFilter,
    foodRings:
      loaded?.id === 'food' && (!colourChoice || colourChoice.kind === 'hazard')
        ? colours?.bands
          ? ('violations' as const)
          : ('hazard' as const)
        : undefined,
    individualPoints: colourChoice?.kind === 'air' || colourChoice?.kind === 'food' || colourChoice?.kind === 'crime',
    paint: (lab || colourChoice) && colours ? colours.paint : featureColor,
    colours: current ? colours : undefined,
    assessment,
    legend: current ? legend : undefined,
    toggleLayer,
    colourChoice,
    canueGrid,
    canReset: !!mapChoice,
    setMapChoice: chooseColours,
    timeline,
    projectFrame: !inField && active === 'projects' ? (panel === 'tool' ? projectFrame : offlineFrame) : undefined,
    toolInputs: {
      crime: active === 'crime' ? data?.crime : undefined,
      returnToResults: () => setPanel(presentation.returning ? 'table' : 'results'),
      reader: presentation.reader,
      datasets: selected?.datasets,
      reading: selected?.reading,
      wheelSound: state?.wheelSound,
      saveWheelSound: (wheelSound: WheelSound) => update((s) => ({ ...s, wheelSound })),
      models: state?.models,
      saveModel: (slug: string, edit?: import('../projects/model').Edits) =>
        update((s) => {
          const models = { ...s.models }
          if (edit) models[slug] = edit
          else delete models[slug]
          return { ...s, models }
        }),
      showProject,
      observeProjectPan,
      currentView,
      async captureMap() {
        if (!map.current) throw Error('Wait for the map to open.')
        const image = await map.current.captureImage()
        return { ...image, project: active === 'projects' ? projectFrame : undefined }
      },
      colourChoice,
      setMapChoice: chooseColours,
      places,
      available,
      selected,
      filter,
      apply,
      isSaved,
      href,
      preview: setJump,
      results,
      center: toolCenter,
      position,
      keep: prepare,
      hasBasemap: !offline || !!downloads.basemap,
      downloaded: offline?.savedAt,
      save,
      locate,
      inspect,
    },
    offline,
    downloads,
    selection,
    areaRecords,
    readFrame,
    framing,
    previewFrame,
    frameRevision,
    frameMoving,
    setFrameMoving,
    projectPreview,
    catalogueRequest: panel === 'download' ? catalogueRequest : undefined,
    prepareMap,
    prepare: () => prepare(),
    useArea,
    showRecord,
    inField,
    pinMode: () => setField(inField),
    tab,
    navigate,
    open,
    browseExamples:
      active === 'index' && !offline
        ? () => void open('projects', undefined, undefined, false, exampleLayer)
        : undefined,
    openStory,
    openLink: async ({ id, camera, project, selection }: Destination) => {
      const reading = readStoryLocation(selection)
      if (id === 'projects' && project && project === openStory && selected && presentation.reader) {
        // Keep the existing route, back stack and map. A new target, even
        // in this same chapter, must remount the reader's local controls.
        presentation.reader.go()
        presentation.reader.choose(undefined)
        // Open in browser lives in Map tools, which may still be in front
        // when the site's Open in Field link hands the reader back.
        presentation.reader.showTools(false)
        setSelected({ ...selected, reading, readingRequest: (selected.readingRequest ?? 0) + 1 })
        return
      }
      return open(
        id,
        camera,
        id === 'projects' && project
          ? {
              mode: id,
              project,
              datasets: new URLSearchParams(selection).get('datasets') ?? undefined,
              reading,
            }
          : undefined,
        true,
        undefined,
        selection,
      )
    },
    panel,
    setPanel,
    selected,
    inspect,
    locate,
    hidden,
    setHidden,
    query,
    setQuery,
    projectFolder,
    setProjectFolder,
    choice,
    setChoice,
    choices: current ? loaded.data.choices : undefined,
    lab,
    note: current ? (lab?.result.note ?? data?.note) : undefined,
    status,
    previous,
    error,
    pending,
    expandCluster,
    fitResults,
    onMapInteraction,
    tabActivity,
    onPageScroll: tabActivity.compact,
    features,
    results: current ? results : empty,
    layers: current ? layers : [],
    shown: offline ? undefined : loaded?.id,
    save,
    saved,
    remove,
    visit,
    href,
    onCamera,
    onProjectPan,
    outside: !!offline && outside,
    recenter,
    returnOnline,
    retry: () => setAttempt((n) => n + 1),
  }
}
export type Workspace = ReturnType<typeof useMapWorkspace>
