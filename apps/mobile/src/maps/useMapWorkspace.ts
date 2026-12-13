import { getHazardBandIndex } from '@/lib/mapApps/foodBands'
import { cityView } from '@/lib/mapApps/controls'
import type { WheelSound } from '@/lib/mapApps/wheel'
import { useTheme } from '../components/theme'
import { storedMap } from '../projects/archive'
import type { Frame } from '../projects/sources'
import { mapColours, defaultChoice, type ColourChoice, type MapColours } from '@/lib/mapApps/colours'
import { matches, type MapFilter } from '@/lib/mapApps/insights'
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Alert } from 'react-native'
import { mapApp, type MapAppId } from '@/lib/mapApps/catalogue'
import type { MapCamera } from '@/lib/mapApps/links'
import { cameraFor, featuresFor, filteredPlaces, type Place, type SavedPlace } from '@/lib/mapApps/places'
import { haptic } from '../components/haptics'
import type { FieldMapHandle } from '../components/FieldMap'
import type { Tab } from '../components/native/MapNavigation.types'
import { withTableLayout, type AppState } from '../storage/state'
import type { TableLayout } from '@/lib/mapApps/resultTable'
import { readDataset, type Dataset } from './datasets'
import { useDownloads } from '../offline/useDownloads'
import { selectTool, type ToolSnapshot } from '../offline/toolSnapshots'
import { readArea } from '../offline/files'
import { MIN_ZOOM, selectArea, type Area, type Selection } from '../offline/area'
import { nativeTools, type MapTool } from '../tools/registry'
import { favourites } from '../features/explore/favourites'

import type { PanelNavigation } from '../navigation/useNavigation'
import { selectedTab } from '../navigation/routes'

const city: MapCamera = cityView
const empty: Place[] = []
type Options = {
  map: RefObject<FieldMapHandle | null>
  state: AppState | null
  update: (edit: (s: AppState) => AppState) => Promise<void>
  position?: { lng: number; lat: number }
  navigation: PanelNavigation
  onField: () => void
}
type Loaded = { colours?: MapColours; area?: string; id: MapAppId; data: Dataset }

/** The basemap and camera belong to the shell. A mode contributes just its records and controls. */
export function useMapWorkspace({ map, state, update, navigation, onField, position }: Options) {
  const downloads = useDownloads(state, update)
  const { offline } = downloads
  const [online, setActive] = useState<MapAppId>('explorer')
  const active = offline?.mode ?? online
  const { dark } = useTheme()
  const [selection, setSelection] = useState<Selection>()
  const [field, setField] = useState<boolean>()
  const inField =
    field ?? (!offline && !!(state?.packs.length || state?.observations.length || state?.basemap.kind === 'pdf'))
  const [projectFrame, showProject] = useState<Frame>()
  const { panel, setPanel } = navigation
  const [query, setQuery] = useState('')
  const [hidden, setHidden] = useState<string[]>([])
  const [choice, setChoice] = useState(0)
  const [mapChoice, setMapChoice] = useState<ColourChoice>()
  const [selected, setSelected] = useState<Place>()
  const [bookmark, setBookmark] = useState<SavedPlace>()
  const [selectionId, bumpSelection] = useState(0)
  const [ordering, setOrdering] = useState<'original' | 'gps' | 'center'>('original')
  const [highlight, setHighlight] = useState<Place>()
  const [tool, setTool] = useState<MapTool>()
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
  const [jump, setJump] = useState<MapCamera>()
  const camera = useRef<MapCamera>(city)
  const exploreCamera = useRef<MapCamera>(city)
  const [outside, setOutside] = useState(false)
  function onCamera(view: MapCamera) {
    camera.current = view
    const box = offline?.bounds
    setOutside(
      !!box &&
        (view.lng < box[0] ||
          view.lng > box[2] ||
          view.lat < box[1] ||
          view.lat > box[3] ||
          (!!offline?.tiles && view.z < MIN_ZOOM)),
    )
  }
  function recenter() {
    if (offline) map.current?.move(offline.camera)
  }
  useEffect(() => {
    setOutside(false)
  }, [offline?.id])
  useEffect(() => {
    if (panel !== 'download') setSelection(undefined)
    if (panel !== 'tool') setTool(undefined)
  }, [panel])
  const ready = !!state
  const app = mapApp(active)
  const availableTools = useMemo(() => nativeTools(app), [app])

  useEffect(() => {
    if (!ready || inField) return
    const c = new AbortController()
    setPending(true)
    setError('')
    void (offline ? readArea(offline) : readDataset(active, c.signal))
      .then((data) => {
        if (!c.signal.aborted) {
          setLoaded({ id: active, data, area: offline?.id })
          setHeld(undefined)
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e instanceof Error ? e.message : 'Map could not be read.')
      })
      .finally(() => {
        if (!c.signal.aborted) setPending(false)
      })
    return () => c.abort()
  }, [ready, inField, active, attempt, offline])

  function resetFilters() {
    setOrdering('original')
    setQuery('')
    setHighlight(undefined)
    setChoice(0)
    setMapChoice(undefined)
    setFilter(undefined)
    setHidden([])
    setSelected(undefined)
  }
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
  async function useArea(area: Area, asField = false) {
    try {
      await update((s) => ({ ...s, activeArea: area.id }))
      resetFilters()
      setActive(area.mode)
      setField(asField)
      setPanel(area.records && !asField ? 'results' : null)
      setJump(area.camera)
      exploreCamera.current = area.camera
    } catch (e) {
      Alert.alert('Could not open download', String(e))
    }
  }
  async function prepare(snapshot?: ToolSnapshot) {
    try {
      if (!map.current) return
      const reason = inField
        ? 'Field packs and notes are already kept on this phone.'
        : pending || error || !current
          ? 'Wait for the data to load to include records.'
          : undefined
      const note = [data?.choices?.[choice], data?.note].filter(Boolean).join(' · ')
      const view = await map.current.view()
      const draft = snapshot
        ? selectTool(view, active, snapshot)
        : selectArea(view, inField ? 'explorer' : active, results, note, reason)
      setSelection({
        ...draft,
        versions: snapshot?.kind === 'projects' || snapshot?.kind === 'air' ? undefined : loaded?.data.versions,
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
        hidden: string[]
        choice: number
        filter?: MapFilter
        mapChoice?: typeof mapChoice
      }
    >(),
  )
  async function open(id: MapAppId, view?: MapCamera, item?: SavedPlace) {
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
        hidden,
        choice,
        filter,
        mapChoice,
      })
    setBookmark(item)
    if (item) resetFilters()
    if (inField || view) setJump(view ?? exploreCamera.current)
    setField(false)
    if (active !== id || offline) {
      if (current && !offline) setHeld({ id: active, colours, data: { places: results } })
      setActive(id)
      setError('')
      setPending(true)
      resetFilters()
      const prior = !offline && !view && !item && views.current.get(id)
      if (prior) {
        setJump(prior.camera)
        setQuery(prior.query)
        setHidden(prior.hidden)
        setChoice(prior.choice)
        setFilter(prior.filter)
        setMapChoice(prior.mapChoice)
      }
    }
    setSelected(undefined)
    setPanel('openResults' in mapApp(id) ? 'results' : null)
  }

  useEffect(() => {
    if (!jump || !ready) return
    camera.current = jump
    // Let native sheet insets settle first. Changing the inset cancels a camera move on iOS.
    const frame = requestAnimationFrame(() => {
      map.current?.move(jump)
      setJump(undefined)
    })
    return () => cancelAnimationFrame(frame)
  }, [jump, ready, map])

  function navigate(tab: Tab) {
    if (tab === 'maps' || tab === 'saved') return setPanel(tab)
    setPanel(null)
    if (tab === 'field') {
      if (!inField) {
        exploreCamera.current = camera.current
        setField(true)
        onField()
      }
    } else if (inField) {
      setField(false)
      setJump(exploreCamera.current)
    }
  }
  const tab = selectedTab(panel, inField)
  const current = loaded?.id === active
  const data = useMemo(
    () => (current && choice && loaded.data.select ? loaded.data.select(choice) : loaded?.data),
    [current, loaded, choice],
  )
  const places = data?.places ?? empty
  const offlineFrame = useMemo(
    () => (offline && active === 'projects' ? storedMap(places[0])?.frame : undefined),
    [places, active, offline],
  )
  useEffect(() => {
    if (!bookmark || !current || pending) return
    setBookmark(undefined)
    if (active !== bookmark.mode || offline || inField || error) return
    if (bookmark.project && active === 'projects') {
      const project = places.find((p) => p.project === bookmark.project)
      const guide = project && nativeTools(mapApp('projects'))?.find((t) => t.accepts?.(project))
      if (project && guide) {
        setSelected(project)
        setTool(guide)
        setPanel('tool')
      } else if (!project) Alert.alert('Project unavailable', 'This project is no longer listed in the catalogue.')
      return
    }
    if (panel) return
    const place = places.find((p) => {
      if (!p.geometry || p.title.slice(0, 300) !== bookmark.title) return false
      const c = cameraFor(p.geometry)
      return c && c.lat === bookmark.camera.lat && c.lng === bookmark.camera.lng && c.z === bookmark.camera.z
    })
    if (place) {
      setHighlight(place)
      setSelected(place)
      setPanel('detail')
    }
  }, [bookmark, current, pending, active, places, offline, inField, error, panel])
  const layers = useMemo(() => [...new Set(places.map((p) => p.layer))], [places])
  const available = useMemo(
    () => (current ? filteredPlaces(places, query, hidden) : places),
    [places, query, hidden, current],
  )
  const results = useMemo(
    () => (current && filter ? available.filter((p) => matches(p, filter)) : available),
    [current, filter, available],
  )
  const colourChoice = useMemo(
    () => (current ? (mapChoice ?? defaultChoice(active, places)) : undefined),
    [current, mapChoice, active, places],
  )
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
  const features = useMemo(() => {
    const all = featuresFor(results, baseColours?.keys)
    const bands = baseColours?.bands
    // Both tallies belong to the same source. Changing the ring only changes its icon.
    if (loaded?.id === 'food')
      for (const f of all.features)
        if (f.properties) {
          const row = f.properties.row
          f.properties.bandIndex = bands?.[row] ?? -1
          f.properties.hazardIndex = getHazardBandIndex(results[row].dining?.rating ?? 'Unknown')
        }
    const points: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
    const shapes: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
    for (const f of all.features) (f.geometry.type === 'Point' ? points : shapes).features.push(f)
    const explorer = loaded?.id === 'explorer'
    const groups = new Map<string, GeoJSON.FeatureCollection>()
    if (explorer) {
      for (const feature of points.features) {
        const name = results[feature.properties!.row].layer
        const group = groups.get(name) ?? { type: 'FeatureCollection' as const, features: [] as GeoJSON.Feature[] }
        group.features.push(feature)
        groups.set(name, group)
      }
    } else groups.set('results', points)
    return {
      points,
      shapes,
      explorer,
      drought: loaded?.id === 'drought',
      groups: Array.from(groups, ([id, data]) => ({
        id,
        data,
        color: data.features[0]?.properties?.color as string | undefined,
      })),
    }
  }, [results, baseColours, loaded?.id])
  function expandCluster(lng: number, lat: number) {
    setJump({ lng, lat, z: Math.min(18, camera.current.z + 2) })
  }
  const previous = !current && loaded ? mapApp(loaded.id).title : undefined
  const count = results.length.toLocaleString()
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
            ' · Search and filter'
  function inspect(place: Place) {
    if (!current || inField) return
    const view = place.geometry && cameraFor(place.geometry)
    if (view) {
      if (colourChoice?.kind === 'trail') setMapChoice(undefined)
      setHighlight(place)
      bumpSelection((n) => n + 1)
      setJump({ ...view, z: place.geometry?.type === 'Point' ? Math.max(15, camera.current.z) : view.z })
      haptic.select()
    }
    setSelected(place)
    setPanel('detail')
  }
  function locate(place: Place) {
    const view = place.geometry && cameraFor(place.geometry)
    if (view) {
      if (!results.includes(place)) resetFilters()
      if (colourChoice?.kind === 'trail') setMapChoice(undefined)
      setHighlight(place)
      bumpSelection((n) => n + 1)
      haptic.select()
      setJump(view)
    }
    setPanel(null)
  }
  const saved = state?.saved ?? []
  const { href, isSaved, save, remove } = favourites(app, camera, saved, update, () => setPanel('saved'))
  const currentView = useCallback(() => map.current?.view(), [map])
  function visit(item: SavedPlace) {
    void open(item.mode, item.camera, item)
  }
  return {
    previewSheet: panel === 'legend' || panel === 'detail' || (panel === 'tool' && !!tool?.preview),
    app,
    currentView,
    tableLayout: (layer: string) =>
      state?.tableLayouts?.find((layout) => layout.map === app.id && layout.layer === layer),
    saveTableLayout: (layer: string, layout: TableLayout) => update((s) => withTableLayout(s, app.id, layer, layout)),
    tools: current && (!offline || offline.records > 0) && !pending && !error ? availableTools : undefined,
    openTool,
    tool,
    ordering,
    setOrdering,
    openShared: (view: MapCamera) => {
      navigate('field')
      setJump(view)
    },
    resultCenter: () => camera.current,
    selectionId,
    highlight:
      colourChoice?.kind === 'trail'
        ? ({
            title: colourChoice.name,
            detail: [Math.round(colourChoice.meters) + ' m along trail', colourChoice.elevation + ' m elevation'],
            layer: 'Elevation',
            geometry: { type: 'Point', coordinates: [colourChoice.lng, colourChoice.lat] },
          } satisfies Place)
        : current && highlight && (results.includes(highlight) || active === 'parcelmap')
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
    paint: colourChoice && colours ? colours.paint : (['get', 'color'] as ['get', 'color']),
    colours: current ? colours : undefined,
    colourChoice,
    canReset: !!mapChoice,
    setMapChoice,
    projectFrame: !inField && active === 'projects' ? (panel === 'tool' ? projectFrame : offlineFrame) : undefined,
    toolInputs: {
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
      currentView,
      colourChoice,
      setMapChoice,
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
      hasBasemap: !offline || !!offline.tiles,
      downloaded: offline?.savedAt,
      save,
      locate,
      inspect,
    },
    offline,
    downloads,
    selection,
    prepare: () => prepare(),
    useArea,
    inField,
    pinMode: () => setField(inField),
    tab,
    navigate,
    open,
    panel,
    setPanel,
    selected,
    inspect,
    locate,
    hidden,
    setHidden,
    query,
    setQuery,
    choice,
    setChoice,
    choices: current ? loaded.data.choices : undefined,
    note: current ? data?.note : undefined,
    status,
    previous,
    error,
    pending,
    expandCluster,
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
    outside: !!offline && outside,
    recenter,
    returnOnline,
    retry: () => setAttempt((n) => n + 1),
  }
}
export type Workspace = ReturnType<typeof useMapWorkspace>
