import { LegendSections } from '@/components/ui/legend-sections'
import type { LegendEntry } from '@/lib/mapApps/legend'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ComponentProps } from 'react'
import { readShareLink, SHARE_FRAGMENT } from '@/lib/share/envelope'
import { readSkiRoute, type SharedSkiRoute } from '@/lib/share/skiRoute'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom'
import type { StyleSpecification } from 'maplibre-gl'
import {
  ArrowLeft,
  ChevronDown,
  CloudSun,
  Download,
  Mountain,
  Signpost,
  Snowflake,
  Sun,
  TentTree,
  TreePine,
} from 'lucide-react'
import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { useTerrainFraming, type FramingSubject } from '@/components/map/useTerrainFraming'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import { MapLayersControl, Map as MapView } from '@/components/ui/map'
import { MapControlButton } from '@/components/ui/map-control-button'
import { MapControls } from '@/components/ui/map-controls'
import {
  FilterChipGroup,
  InlineAlert,
  MapLegendPanel,
  MapSidebarShell,
  SearchInput,
  SidebarSection,
} from '@/components/ui/map-panels'
import { MapOptionsPanel, type MapOptionsSection } from '@/components/ui/map-options-panel'
import { IMAGERY_BASEMAPS, SatelliteImagery, useStoredImageryBasemap } from '@/components/ui/map-satellite-imagery'
import { MapLibraryLayer, type MapLibraryItem } from '@/components/ui/map-library-layer'
import { MAP_STYLES } from '@/components/ui/map-styles'
import { MobileFeatureCard, ResponsiveFeatureDetail } from '@/components/ui/mobile-feature-card'
import { OfflinePacksMapLayer, OfflinePacksPanel, useOfflinePacks } from '@/components/ui/offline-packs'
import { ListHeader, ListState, ResultRow } from '@/components/ui/result-list'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { ConditionsFields, useStoredConditions } from '@/components/ui/light-conditions'
import { RendererChoiceField, useStoredEnginePreference } from '@/components/ui/renderer-choice'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StyledSelect } from '@/components/ui/styled-select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useFetchData } from '@/hooks/useFetchData'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useSetUrlParams } from '@/hooks/useUrlState'
import { useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'
import { inertProps } from '@/lib/inertProps'
import { cn } from '@/lib/utils'
import { useMapOptions } from '@/lib/mapOptions/useMapOptions'
import { chooseEngine, type EnginePlan, type EnginePreference } from '@/lib/engines/chooseEngine'
import { warmEngineWorker } from '@/lib/engines/engineChannel'
import { MESH_OPTIONS } from '@/lib/engines/meshPlayback'
import { uphillView } from '@/lib/geo/terrainFraming'
import { hillById, SKI_MAPS } from './dev-ski-hills/hills'
import { fieldMapHost, postToField } from './dev-ski-hills/fieldMap'
import { RideLoading } from './dev-ski-hills/RideLoading'
import { RatingBadge } from './dev-ski-hills/RatingBadge'
import {
  RIDE_CONDITIONS_KEY,
  RIDE_DEFAULT_CONDITIONS,
  RIDE_ENGINES,
  RIDE_OWN_LIGHT,
  RIDE_OWN_PICTURE,
  RIDE_RENDERER_KEY,
} from './dev-ski-hills/rideEngines'
import { readDress, RIDE_DRESS_KEY } from './dev-ski-hills/rideDress'
import { RideDressFields } from './dev-ski-hills/RideDressFields'
import { rideWarmScene } from './dev-ski-hills/rideForest'
import { hasRide } from './dev-ski-hills/skiDestinations'
import { useRoutePlan } from './dev-ski-hills/routePlan'
import { reportDate, runClosed, type RunReport } from './dev-ski-hills/runReport'
import { NordicColours, NordicPanel, NordicSource, TrailStatus, trailKm } from './dev-ski-hills/NordicPanel'
import { nordicTrails } from './dev-ski-hills/nordicTrails'
import type { NordicReport } from './dev-ski-hills/nordicPulse'
import {
  groomingTime,
  larchExample,
  NORDIC_COLOURS,
  snapshotDate,
  STATUS,
  type NordicColour,
} from './dev-ski-hills/nordicReport'
import { SkiItemDetail, StepButtons } from './dev-ski-hills/SkiItemDetail'
import {
  AREA_COLORS,
  BOUNDARY_COLOR,
  byRange,
  hardestRating,
  hillItems,
  hillView,
  skiHillPlace,
  LIFT_COLOR,
  liftLabel,
  lineNoun,
  metres,
  movingLifts as movingLiftsOf,
  floodlightsSource,
  panLimits,
  pointAlong,
  RATINGS,
  ratingLabel,
  rise,
  skiLegend,
  runMatches,
  trailKind,
  type Rating,
  type SkiHill,
  type SkiItem,
  type SkiLift,
  type SkiRun,
} from './dev-ski-hills/skiHill'
import { SKI_LAYER_ANCHOR, SKI_TREES_BELOW, SkiMapLayers } from './dev-ski-hills/SkiMapLayers'
import {
  AvalancheHillSummary,
  AvalancheRegionDetail,
  SkiAvalancheLayer,
  SkiAvalancheLegend,
  useAvalancheRegions,
} from './dev-ski-hills/SkiAvalanche'
import { MapSharpness, sharpPixelRatio } from '@/components/map/MapSharpness'
import { diveSubject, placeFromAddress, placeInAddress } from './dev-ski-hills/dive'
import { SkiDive } from './dev-ski-hills/SkiDive'
import {
  lookStyle,
  reliefShading,
  skiLook,
  skiRelief,
  type LookId,
  type ReliefId,
  type SkiLook,
} from './dev-ski-hills/looks'
import { SkiLookOptions } from './dev-ski-hills/SkiLookOptions'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { SkiConditions, SnowSummary, useSkiWeather } from './dev-ski-hills/SkiConditions'
import { TREE_CREDIT_PLAIN } from './dev-ski-hills/SkiForest'
import { PICTURE_STYLES, pictureLight, pictureStyle, type PictureLight } from './dev-ski-hills/trailMap'
import { BARE_MAP } from './dev-ski-hills/bareMap'
import { BareMapExit } from './dev-ski-hills/BareMapExit'
import type { SkiDay } from './dev-ski-hills/skiDay'
import { SkiDaySection } from './dev-ski-hills/SkiDaySection'
import { SkiMapMenu } from './dev-ski-hills/SkiMapMenu'
import { SkiFloodlights } from './dev-ski-hills/SkiFloodlights'
import { SkiPlaces } from './dev-ski-hills/SkiPlaces'
import { SkiSnowfall } from './dev-ski-hills/SkiSnowfall'
import { SkiTourBar, type TourPlace } from './dev-ski-hills/SkiTourBar'
import { hillTours } from './dev-ski-hills/tours'
import { SunTimeBar } from './dev-ski-hills/SunTimeBar'
import { SkiRelief } from './dev-ski-hills/SkiRelief'
import { SkiTerrainAnalysis, SkiTerrainLegend } from './dev-ski-hills/SkiTerrain'
import { SKI_DEFAULTS } from './dev-ski-hills/skiDefaults'
import { summerHill, type SummerFile } from './dev-ski-hills/summer'
import { SKI_TERRAIN_KINDS, skiMapDefaults, skiTerrainLabels } from './dev-ski-hills/terrainOptions'
import { useWinterHill } from './dev-ski-hills/useWinterHill'
import { sunPosition } from '@/lib/geo/solarPosition'

const RoutePlanner = lazy(() => import('./dev-ski-hills/RoutePlanner').then((m) => ({ default: m.RoutePlanner })))
const TrailMapView = lazy(() => import('./dev-ski-hills/TrailMapView').then((m) => ({ default: m.TrailMapView })))
const SkiMapSkiers = lazy(() => import('./dev-ski-hills/SkiMapSkiers').then((m) => ({ default: m.SkiMapSkiers })))
const SkiMovingLifts = lazy(() => import('./dev-ski-hills/SkiMovingLifts').then((m) => ({ default: m.SkiMovingLifts })))
const SkiDayReplay = lazy(() => import('./dev-ski-hills/SkiDayReplay').then((m) => ({ default: m.SkiDayReplay })))
const LibraryPanel = lazy(() => import('@/components/ui/library-panel').then((m) => ({ default: m.LibraryPanel })))
const loadRide = () => import('./dev-ski-hills/SkiRide').then((m) => ({ default: m.SkiRide }))
const SkiRide = lazy(loadRide)

/** The ways to see a hill: its map, its painted trail map, or riding it. The address holds which, in `show`. */
type Show = 'map' | 'trail' | 'ride'
const SHOWS = [
  { value: 'map', label: 'Map', icon: Mountain },
  { value: 'trail', label: 'Trail map', icon: Signpost },
  { value: 'ride', label: 'Ride', icon: Snowflake },
] as const satisfies ReadonlyArray<{ value: Show; label: string; icon: unknown }>

const SEASONS = [
  { value: 'winter', label: 'Winter', icon: Snowflake },
  { value: 'summer', label: 'Summer', icon: TentTree },
] as const

type HillEntry = (typeof SKI_MAPS)[number]

const WINTER_SNAPSHOTS = ['weather', 'avalanche'] as const
const SUMMER_SNAPSHOTS = ['weather'] as const
const NO_RATINGS: ReadonlySet<Rating> = new Set()
/** Clear of the map's buttons on the right and, on a phone, the page's name above and the credits below. */
const DESKTOP_MARGIN = { top: 48, right: 64, bottom: 48, left: 48 }
const PHONE_MARGIN = { top: 72, right: 64, bottom: 52, left: 24 }
/** The trail map has the choice of picture under the page's name too. */
const PHONE_PICTURE_MARGIN = { ...PHONE_MARGIN, top: 116 }
/** A tour's bar, or a replay's, lies along the foot of the map. */
const BAR_HEIGHT = 160
/** Whatever is open over the page and closes on Escape itself. */
const OPEN_LAYERS =
  '[data-floating-layer], [data-map-layers-control][data-state="open"], [role="dialog"], [role="menu"], [role="listbox"]'
const AVALANCHE_KEY = 'pgmaps-ski-hills-avalanche'
const SHARPER_KEY = 'pgmaps-ski-hills-sharper-trees'
const TREES_KEY = 'pgmaps-ski-hills-trees'
const LOOK_KEY = 'pgmaps-ski-hills-look'
const RELIEF_KEY = 'pgmaps-ski-hills-relief'
const PICTURE_KEY = 'pgmaps-ski-hills-trail-map'
const MOVING_KEY = 'pgmaps-ski-hills-moving-lifts'
const SKIERS_KEY = 'pgmaps-ski-hills-skiers'
const PLACES_KEY = 'pgmaps-ski-hills-places'
const FLOODLIGHTS_KEY = 'pgmaps-ski-hills-floodlights'
const SNOWFALL_KEY = 'pgmaps-ski-hills-snowfall'
const NORDIC_COLOUR_KEY = 'pgmaps-ski-hills-nordic-colour'
/** The trail map's light. It is the map's look seen as one of the three, so the two maps never disagree. */
const LIGHTS = [
  { value: 'auto', label: 'Auto' },
  { value: 'day', label: 'Day' },
  { value: 'sunset', label: 'Sunset' },
  { value: 'night', label: 'Night' },
] as const
const LIGHT_LOOKS = { day: 'winter', sunset: 'golden', night: 'night' } as const satisfies Record<PictureLight, LookId>
const readChoice = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const readSwitch = (key: string, unset = false) => {
  const kept = readChoice(key)
  return kept === null ? unset : kept === '1'
}
const writeSwitch = (key: string, on: boolean) => writeChoice(key, on ? '1' : '0')
const writeChoice = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* Storage is unavailable: the switch holds for this visit. */
  }
}
/**
 * The map's options in the Layers panel. Phones have no status bar, so no bearing to read; under imagery the
 * contours are always hidden, so their checkbox goes too.
 */
function optionSections(phone: boolean, satellite: boolean): readonly MapOptionsSection[] {
  return ['terrain', ...(satellite ? [] : (['contours'] as const)), ...(phone ? [] : (['bearing'] as const))]
}

const RUN_COLUMNS = [
  textColumn<SkiRun>('name', 'Run', (run) => run.name ?? 'Unnamed run', { width: 220 }),
  textColumn<SkiRun>('rating', 'Rating', (run) => ratingLabel(hardestRating(run)), {
    getSortValue: (run) => RATINGS.findIndex((r) => r.id === hardestRating(run)),
  }),
  numberColumn<SkiRun>('length', 'Length (m)', (run) => run.lengthM),
  numberColumn<SkiRun>('drop', 'Drop (m)', (run) => run.dropM),
  numberColumn<SkiRun>('average', 'Average grade (%)', (run) => run.averageGrade),
  numberColumn<SkiRun>('steepest', 'Steepest 100 m (%)', (run) => run.steepestGrade),
  numberColumn<SkiRun>('top', 'Top (m)', (run) => run.topM),
  numberColumn<SkiRun>('bottom', 'Bottom (m)', (run) => run.bottomM),
]
/** Trails, of a Nordic hill or in summer: their length and heights, with no drop or grade. */
const trailColumns = (noun: string, snapshot?: NordicReport, titles?: ReadonlyMap<string, SkiItem>) => [
  textColumn<SkiRun>(
    'name',
    noun,
    (run) => (run.name ?? titles?.get(run.id)?.title ?? 'Unnamed trail') + (run.nordicTrail?.route ? ' · Route' : ''),
    { width: 220 },
  ),
  ...(snapshot
    ? [
        textColumn<SkiRun>(
          'status',
          'Status · ' + snapshotDate(snapshot),
          (run) => STATUS[run.nordicTrail?.status ?? 'unknown'].label,
        ),
        ...(['groomed', 'trackset'] as const).map((key) =>
          textColumn<SkiRun>(
            key,
            key === 'groomed' ? 'Last groomed' : 'Last trackset',
            (run) => groomingTime(run.nordicTrail?.[key].last ?? null, snapshot),
            { getSortValue: (run) => run.nordicTrail?.[key].last ?? null },
          ),
        ),
      ]
    : []),
  ...RUN_COLUMNS.filter((column) => ['rating', 'length', 'top', 'bottom'].includes(column.id)),
]
const USE_COLUMN = textColumn<SkiRun>('use', 'Kind', (run) => trailKind(run.use))
const LIFT_COLUMNS = [
  textColumn<SkiLift>('name', 'Lift', (lift) => lift.name ?? 'Unnamed lift', { width: 260 }),
  textColumn<SkiLift>('kind', 'Type', liftLabel),
  numberColumn<SkiLift>('length', 'Length (m)', (lift) => lift.lengthM),
  numberColumn<SkiLift>('climb', 'Climb (m)', (lift) => lift.topM - lift.bottomM),
  numberColumn<SkiLift>('top', 'Top (m)', (lift) => lift.topM),
  numberColumn<SkiLift>('bottom', 'Bottom (m)', (lift) => lift.bottomM),
]

/** The terrain and the camera go together: the camera says when the ground may rise or lie flat. */
function SkiScene({
  home,
  subject,
  flat,
  satellite,
  contours,
  trees,
  look,
  relief,
  style,
  margin,
  entry,
}: {
  home: FramingSubject
  subject: FramingSubject | null
  flat: boolean
  satellite: boolean
  contours: boolean
  trees: boolean
  look: SkiLook
  relief: ReliefId
  style: { base: StyleSpecification; look: SkiLook } | null
  margin: ComponentProps<typeof TrailMapView>['margin']
  entry: HillEntry
}) {
  const terrain = useTerrainFraming({
    home,
    subject,
    flat,
    exaggeration: entry.exaggeration,
    margin,
  })
  return (
    <SkiRelief
      terrain={terrain}
      contours={contours}
      exaggeration={entry.exaggeration}
      shading={reliefShading(entry.shading, relief)}
      winter={!satellite}
      trees={trees}
      look={look}
      style={style}
      treeSource={entry.treeSource}
      coverUrl={entry.coverUrl}
      treesUrl={entry.treesUrl}
      treesBeforeId={SKI_TREES_BELOW}
    />
  )
}

function itemLeading(item: SkiItem, report: RunReport | null) {
  if (item.type === 'run')
    return (
      <RatingBadge
        rating={hardestRating(item.run)}
        closed={runClosed(item.run, report)}
        className="mt-0.5 size-4"
        spoken
      />
    )
  const color = item.type === 'lift' ? LIFT_COLOR : item.type === 'area' ? AREA_COLORS[item.area.kind] : BOUNDARY_COLOR
  return <span className="mt-2 block h-1 w-4 rounded-full" style={{ backgroundColor: color }} />
}

export default function DevSkiHills() {
  const [params] = useSearchParams()
  const { hash } = useLocation()
  const shared = useMemo(() => {
    if (!hash.startsWith(SHARE_FRAGMENT)) return
    try {
      return readSkiRoute(readShareLink(hash))
    } catch {
      return null
    }
  }, [hash])
  const hillEntry = hillById(shared?.hill ?? params.get('hill'))
  if (shared === null || (!hillEntry?.ride && shared)) return <Navigate to={{ pathname: '/library', hash }} replace />
  if (!hillEntry)
    return (
      <div className="flex h-full items-center justify-center p-6">
        <InlineAlert tone="warning" title="This ski hill is unavailable">
          <Link className="underline" to="/dev/ski-hills">
            Browse available hills
          </Link>
        </InlineAlert>
      </div>
    )
  // Keep the hill in the address when a map interaction clears the share fragment.
  if (shared && params.get('hill') !== shared.hill)
    return <Navigate to={{ pathname: '/dev/ski-hills', search: '?hill=' + shared.hill, hash }} replace />
  return <LoadedSkiHill key={hillEntry.id} hillEntry={hillEntry} initialRoute={shared} />
}

function LoadedSkiHill({ hillEntry, initialRoute }: { hillEntry: HillEntry; initialRoute?: SharedSkiRoute }) {
  const [params] = useSearchParams()
  const setParams = useSetUrlParams()
  const riding = params.get('show') === 'ride' && !!hillEntry.ride
  // On the way from the map into the ride: its files start now, while the camera goes down.
  const [diving, setDiving] = useState(false)
  const wantsRide = riding || diving
  // What draws the ride: an engine first, then the ride's own picture (`docs/engine-live-scenes.md`, Choosing).
  const [renderer, setRenderer] = useStoredEnginePreference(RIDE_RENDERER_KEY, RIDE_ENGINES)
  const enginePlan = useMemo(
    () =>
      chooseEngine({
        engines: RIDE_ENGINES,
        preference: renderer,
        device: {
          webGpu: typeof navigator !== 'undefined' && 'gpu' in navigator,
          coarsePointer: typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches,
        },
        env: import.meta.env,
      }),
    [renderer],
  )
  // The engine starts beside the ride's code and the hill, not after them (`warmEngineWorker`).
  useEffect(() => {
    const ride = hillEntry.ride
    if (wantsRide && ride && enginePlan.engine)
      return warmEngineWorker(enginePlan.url, enginePlan.label, rideWarmScene(ride.forest))
  }, [wantsRide, hillEntry, enginePlan])
  useEffect(() => {
    const ride = hillEntry.ride
    if (!wantsRide || !ride) return
    // The lazy component and useWinterHill handle failures when mounted.
    void loadRide().catch(() => undefined)
    void import('./dev-ski-hills/winterHill')
      .then(({ readRidePackage }) => readRidePackage(ride.package))
      .catch(() => undefined)
  }, [hillEntry, wantsRide])
  const { data: hill, error, retry } = useFetchData<SkiHill>(hillEntry.url)
  // Without the report the map is whole, only unmarked.
  const report = useFetchData<RunReport>(hillEntry.reportUrl)
  const localDemo =
    import.meta.env.DEV && hillEntry.id === 'otway' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  const nordic = useFetchData<NordicReport>(localDemo ? '/__dev_otway' : null, { optional: true })
  const style = useFetchData<StyleSpecification>(MAP_STYLES.light)
  // Summer is the same map with another hill on it. Until its trails are read the winter one stays, but a page that opens
  // in summer waits for them. The ride is always in winter.
  const wantsSummer = params.get('season') === 'summer' && !riding
  const [opensInSummer] = useState(wantsSummer)
  const summer = useFetchData<SummerFile>(hillEntry.summerUrl, { enabled: wantsSummer })
  const shownHill = useMemo(
    () => (hill && wantsSummer && summer.data ? summerHill(hill, summer.data, hillEntry.summer) : hill),
    [hill, wantsSummer, summer.data, hillEntry],
  )

  if (error)
    return (
      <div className="flex h-full items-center justify-center p-6">
        <InlineAlert tone="error" title="Could not load the ski hill">
          <p className="mb-2">{error}</p>
          <Button size="sm" variant="outline" onClick={retry}>
            Try again
          </Button>
        </InlineAlert>
      </div>
    )
  // The look goes into the first style the map gets: a new style later would blank it (`lookChanges`).
  if (riding && !hill)
    return <RideLoading hill={hillEntry.name} message="Loading the hill…" onClose={() => setParams({ show: null })} />
  if (
    !hill ||
    !shownHill ||
    (!riding && (style.loading || report.loading || nordic.loading)) ||
    (opensInSummer && summer.loading)
  )
    return <div className="h-full bg-background" role="status" aria-label="Loading ski hill" />
  return (
    <SkiHillMap
      key={hill.id}
      initialRoute={initialRoute}
      hill={shownHill}
      localReport={nordic.data}
      report={shownHill.season ? null : report.data}
      entry={hillEntry}
      summerError={wantsSummer ? summer.error : null}
      onRetrySummer={summer.retry}
      style={style.data}
      renderer={renderer}
      setRenderer={setRenderer}
      enginePlan={enginePlan}
      onDiving={setDiving}
    />
  )
}

function useNordicTrails(baseHill: SkiHill, localReport: NordicReport | null, params: URLSearchParams) {
  const [fileReport, setFileReport] = useState<NordicReport | null>(localReport)
  const [colour, setColour] = useState<NordicColour>(() => {
    const saved = readChoice(NORDIC_COLOUR_KEY)
    return NORDIC_COLOURS.find(({ value }) => value === saved)?.value ?? SKI_DEFAULTS.nordicColour
  })
  const itemId = params.get('item')
  const example = useMemo(() => larchExample(baseHill), [baseHill])
  const snapshot = itemId === 'nordic-larch-example' ? example : fileReport
  // Only the ground map can place report geometry. The illustration is keyed by OSM way.
  const combine = !baseHill.season && !!baseHill.nordic && params.get('show') !== 'trail'
  const hill = useMemo(() => (combine ? nordicTrails(baseHill, snapshot) : baseHill), [baseHill, combine, snapshot])
  const { nordicReport } = hill
  const nordicColour = !nordicReport ? 'difficulty' : !nordicReport.total && colour !== 'difficulty' ? 'status' : colour
  return { hill, snapshot, example, combine, nordicColour, setFileReport, setColour }
}

function SkiHillMap({
  initialRoute,
  hill: baseHill,
  localReport,
  report,
  entry,
  summerError,
  onRetrySummer,
  style,
  renderer,
  setRenderer,
  enginePlan,
  onDiving,
}: {
  initialRoute?: SharedSkiRoute
  hill: SkiHill
  localReport: NordicReport | null
  report: RunReport | null
  entry: HillEntry
  /** Why the summer trails could not be read, with the winter hill still shown. */
  summerError: string | null
  onRetrySummer: () => void
  style: StyleSpecification | null
  renderer: EnginePreference
  setRenderer: (next: EnginePreference) => void
  enginePlan: EnginePlan
  /** The camera is on its way from the map into the ride, so the ride's files are wanted. */
  onDiving: (diving: boolean) => void
}) {
  const { name, boundarySign, exaggeration } = entry
  // In summer the page has no ride, routes, ski days, snow, weather or avalanche forecast.
  const summer = baseHill.season === 'summer'
  const ride = summer ? null : entry.ride
  const rideable = ride !== null
  const rideId = rideable && hasRide(entry.id) ? entry.id : null
  const isMobile = useIsMobile()
  const [params] = useSearchParams()
  const setParams = useSetUrlParams()
  const { hill, snapshot, example, combine, nordicColour, setFileReport, setColour } = useNordicTrails(
    baseHill,
    localReport,
    params,
  )
  const { nordicReport } = hill
  const itemId = params.get('item')
  const [ratings, setRatings] = useState<ReadonlySet<Rating>>(NO_RATINGS)
  const [search, setSearch] = useState('')
  const [cursor, setCursor] = useState<[number, number] | null>(null)
  const [basemap, setBasemap] = useStoredImageryBasemap('pgmaps-ski-hills-basemap')
  // Kept for each hill: its own elevation band (`terrainBand` in `hills.ts`) means nothing on another.
  const [mapOptions, setMapOptions] = useMapOptions(
    `pgmaps-ski-hills-map-options-${hill.id}`,
    skiMapDefaults(entry.terrainBand),
  )
  const bearingReference = mapOptions.bearingReference
  const essentials = useMemo(() => ({ bearingReference }), [bearingReference])
  // The Avalanche Canada forecast overlay, and the region whose forecast is open over the list.
  const [avalancheChosen, setAvalancheOn] = useState(() => readSwitch(AVALANCHE_KEY, SKI_DEFAULTS.avalanche))
  const avalancheOn = avalancheChosen && !summer
  // The single trees are off until asked for; the woods' colour, which the cut runs show against, is always there.
  const [trees, setTrees] = useState(() => readSwitch(TREES_KEY, SKI_DEFAULTS.trees))
  const [movingLifts, setMovingLifts] = useState(() => readSwitch(MOVING_KEY, SKI_DEFAULTS.movingLifts))
  const [skiersChosen, setSkiers] = useState(() => readSwitch(SKIERS_KEY, SKI_DEFAULTS.skiers))
  const [places, setPlaces] = useState(() => readSwitch(PLACES_KEY, SKI_DEFAULTS.places))
  const [floodlights, setFloodlights] = useState(() => readSwitch(FLOODLIGHTS_KEY, SKI_DEFAULTS.floodlights))
  const [snowfallChosen, setSnowfall] = useState(() => readSwitch(SNOWFALL_KEY, SKI_DEFAULTS.snowfall))
  const snowfall = snowfallChosen && !summer
  const [sharperTrees, setSharperTrees] = useState(() => readSwitch(SHARPER_KEY))
  // One look for every hill, never a hill's own.
  const { resolvedTheme, forcedTheme } = useTheme()
  const [chosenLook, setLook] = useState(() => readChoice(LOOK_KEY))
  const look = skiLook(
    chosenLook ?? SKI_DEFAULTS.look[(forcedTheme ?? resolvedTheme) === 'dark' ? 'dark' : 'light'],
    summer,
  )
  const [relief, setRelief] = useState(() => skiRelief(readChoice(RELIEF_KEY) ?? SKI_DEFAULTS.relief))
  const [picture, setPicture] = useState(() => pictureStyle(readChoice(PICTURE_KEY)))
  // The look the map opens in; every later one is painted over it. The style can arrive after a ride has opened.
  const [firstLook] = useState(look)
  const firstStyle = useMemo(() => style && { base: style, look: firstLook }, [style, firstLook])
  const [forecastPick, setForecastPick] = useState<string | null>(null)
  const avalanche = useAvalancheRegions(avalancheOn)
  const forecastRegion = forecastPick ? (avalanche.data?.regions.get(forecastPick) ?? null) : null
  const terrainLabels = skiTerrainLabels(mapOptions)
  const weather = useSkiWeather(baseHill, entry.id)
  const flat = params.get('view') === '2d'
  const asked = params.get('show')
  const show: Show = asked === 'trail' || (rideable && asked === 'ride') ? asked : 'map'
  // Conditions use geographic coordinates. The illustrated trail map has its own projection.
  const conditionsOpen = show === 'map' && params.get('conditions') === '1' && !summer
  const [tour, setTour] = useState<TourPlace | null>(null)
  // A day read from a file, whether its replay is open, and how far it has got, which both maps keep to.
  const [day, setDay] = useState<SkiDay | null>(null)
  const [replaying, setReplaying] = useState(false)
  const [replayedTo, setReplayedTo] = useState<number | null>(null)
  // Only the map: the buttons, the sidebar and the site's own bar put away.
  const [bare, setBare] = useState(false)
  const reducedMotion = useReducedMotion()
  const closeBars = () => {
    setTour(null)
    setReplaying(false)
  }
  const toggleWeather = () => {
    closeBars()
    setParams({ conditions: conditionsOpen ? null : '1', show: null, picture: null })
  }
  const terrainKind = conditionsOpen ? null : mapOptions.terrainAnalysis
  const [routeCursor, setRouteCursor] = useState<number | null>(null)
  const [ridesRoute, setRidesRoute] = useState(false)
  /** The rider goes by themselves: a choice of the button pressed, not kept in the address. */
  const [watches, setWatches] = useState(false)
  const [dive, setDive] = useState<{ at: GroundPoint; bearing: number | null } | null>(null)
  const [divePicture, setDivePicture] = useState<string | null>(null)
  const rideFrom = useMemo(() => placeFromAddress(params.get('from'), hill.boundary), [params, hill.boundary])
  const field = fieldMapHost(params)
  const [shared] = useState(initialRoute)
  const [planningChosen, setPlanning] = useState(
    () => rideable && (!!shared || (!!field && params.get('plan') === '1')),
  )
  const planning = planningChosen && rideable
  // The personal library (docs/library-and-sharing.md): read once opened; what it shows stays on the map.
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [libraryShown, setLibraryShown] = useState<readonly MapLibraryItem[] | null>(null)
  const [rideFellBack, setRideFellBack] = useState<string | null>(null)
  const [conditions, setConditions] = useStoredConditions(RIDE_CONDITIONS_KEY, RIDE_DEFAULT_CONDITIONS)
  const [dress, setDress] = useState(() => readDress(readChoice(RIDE_DRESS_KEY)))
  // Where the hill is, for its clock and its sun.
  const hillPlace = useMemo(() => skiHillPlace(hill), [hill])
  const posterSource = useMemo(
    () => ({
      hill,
      name: entry.name,
      credit: TREE_CREDIT_PLAIN[entry.treeSource],
      files: { land: entry.landUrl, cover: entry.coverUrl, trees: entry.treesUrl },
      ridePackage: entry.ride?.package ?? null,
    }),
    [hill, entry],
  )
  // What draws the ride and its light and weather: in the sidebar, and over the ride itself.
  const rideSettings = rideable ? (
    <>
      <RendererChoiceField
        label="Ride drawn by"
        ownLabel={RIDE_OWN_PICTURE}
        engines={MESH_OPTIONS}
        value={renderer}
        onChange={(next) => {
          setRideFellBack(null)
          setRenderer(next)
        }}
        note={rideFellBack ?? enginePlan.reason}
      />
      <ConditionsFields value={conditions} onChange={setConditions} pageLightLabel={RIDE_OWN_LIGHT} place={hillPlace} />
      <RideDressFields
        value={dress}
        onChange={(next) => {
          setDress(next)
          writeChoice(RIDE_DRESS_KEY, JSON.stringify(next))
        }}
        hill={hill}
        nightSkiing={entry.nightSkiing}
      />
    </>
  ) : null

  const items = useMemo(() => hillItems(hill, name), [hill, name])
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const resolveId = (id: string) => hill.nordicWays?.get(id) ?? id
  const selected = byId.get(resolveId(itemId ?? '')) ?? null
  const titleOf = (id: string) => byId.get(resolveId(id))?.title ?? 'Unnamed'
  const {
    winter,
    error: winterError,
    retry: retryWinter,
  } = useWinterHill(
    items,
    ride?.package ?? null,
    show === 'ride' || planning || !!dive || conditionsOpen,
    hill.floodlights,
  )
  const plan = useRoutePlan(planning ? winter : null, planning, setPlanning, shared)
  const go = (next: Show | 'sign', { alongRoute = false, watch = false } = {}) => {
    if (next === 'ride' || next === 'sign') closeBars()
    setRidesRoute(alongRoute)
    setWatches(watch)
    setCursor(null)
    setRouteCursor(null)
    setDivePicture(null)
    if (next === 'sign') {
      setForecastPick(null)
      setParams({ show: 'trail', picture: 'sign', conditions: null, item: null, from: null })
      return
    }
    setParams({
      show: next === 'map' ? null : next,
      from: null,
      picture: null,
      conditions: null,
      ...(next === 'trail' &&
        nordicReport && {
          item:
            selected?.type === 'run'
              ? ([...(hill.nordicWays ?? [])].find(([, id]) => id === selected.id)?.[0] ?? null)
              : null,
          table: null,
          row: null,
        }),
    })
  }
  /** The other season, on whichever map is open. A lift stays chosen: it is there all year. */
  const goToSeason = (next: 'winter' | 'summer') => {
    closeBars()
    plan.setPicking(null)
    setCursor(null)
    setRouteCursor(null)
    setForecastPick(null)
    setRatings(NO_RATINGS)
    setSearch('')
    setParams({
      season: next === 'summer' ? next : null,
      item: selected?.type === 'lift' || selected?.type === 'boundary' ? selected.id : null,
      picture: null,
      conditions: null,
      table: null,
      row: null,
    })
  }
  const changeTrails = (next: NordicReport | null) => {
    closeBars()
    setCursor(null)
    setRatings(NO_RATINGS)
    setSearch('')
    setFileReport(next)
    setParams({ item: next && !next.total ? next.trails[0].id : null, table: null, row: null })
  }
  const startDive = useCallback(
    (at: GroundPoint, bearing: number | null) => {
      setTour(null)
      setReplaying(false)
      setDive({ at, bearing })
      onDiving(true)
    },
    [onDiving, setTour, setReplaying, setDive],
  )
  const endDive = (picture: string | null) => {
    if (!dive) return
    setRidesRoute(false)
    setCursor(null)
    setRouteCursor(null)
    setDivePicture(picture)
    setDive(null)
    onDiving(false)
    setParams({ show: 'ride', from: placeInAddress(dive.at) })
  }

  const select = useCallback(
    (id: string | null) => {
      setCursor(null)
      setForecastPick(null)
      // Choosing something ends a tour; a press on empty ground does not.
      if (id !== null) setTour(null)
      setParams({ item: id })
    },
    [setParams, setCursor, setForecastPick, setTour],
  )
  // A click on a forecast area closes any run, lift or area that was open; the map's own click runs first.
  const selectRegion = useCallback(
    (id: string) => {
      setCursor(null)
      setForecastPick(id)
      setParams({ item: null })
    },
    [setParams, setCursor, setForecastPick],
  )
  const toggleAvalanche = useCallback(
    (on: boolean) => {
      setAvalancheOn(on)
      writeSwitch(AVALANCHE_KEY, on)
      if (!on) setForecastPick(null)
    },
    [setAvalancheOn, setForecastPick],
  )
  const toggleSharperTrees = useCallback(
    (on: boolean) => {
      setSharperTrees(on)
      writeSwitch(SHARPER_KEY, on)
    },
    [setSharperTrees],
  )
  const onTrailMap = show === 'trail' && !plan.picking
  const sheet = params.get('picture')
  const posterLayout = !summer && (sheet === 'poster' || sheet === 'sign') ? sheet : null
  const exportMap = !summer && !field && !plan.picking && !(onTrailMap && posterLayout) ? () => go('sign') : undefined
  // Only where the hill stands up in 3D: the owner wants none on a flat map.
  const skiersFit = !summer && !flat && !onTrailMap
  // On both maps' Layers panels; a Nordic hill has no lifts.
  const mapSwitches = [
    ...(movingLiftsOf(hill).length
      ? [
          {
            id: 'moving-lifts',
            label: 'Moving lifts',
            description: summer
              ? 'For show: the lifts the resort opens in summer'
              : 'For show: not which lifts are open',
            checked: movingLifts,
            onCheckedChange: (on: boolean) => {
              setMovingLifts(on)
              writeSwitch(MOVING_KEY, on)
            },
          },
        ]
      : []),
    ...(skiersFit
      ? [
          {
            id: 'skiers',
            label: 'Skiers',
            description: 'For show: made up, not who is there',
            checked: skiersChosen,
            onCheckedChange: (on: boolean) => {
              setSkiers(on)
              writeSwitch(SKIERS_KEY, on)
            },
          },
        ]
      : []),
    ...(hill.places?.length
      ? [
          {
            id: 'places',
            label: 'Peaks and places',
            checked: places,
            onCheckedChange: (on: boolean) => {
              setPlaces(on)
              writeSwitch(PLACES_KEY, on)
            },
          },
        ]
      : []),
    ...(hill.floodlights
      ? [
          {
            id: 'floodlights',
            label: 'Floodlights',
            description: floodlightsSource(hill.floodlights),
            checked: floodlights,
            onCheckedChange: (on: boolean) => {
              setFloodlights(on)
              writeSwitch(FLOODLIGHTS_KEY, on)
            },
          },
        ]
      : []),
    ...(summer
      ? []
      : [
          {
            id: 'snowfall',
            label: 'Falling snow',
            description: 'For show: not the weather',
            checked: snowfall,
            onCheckedChange: (on: boolean) => {
              setSnowfall(on)
              writeSwitch(SNOWFALL_KEY, on)
            },
          },
        ]),
  ]
  const chooseLook = (id: LookId | null) => {
    setLook(id)
    writeChoice(LOOK_KEY, id)
  }
  const toggleTrees = () => {
    setTrees(!trees)
    writeSwitch(TREES_KEY, !trees)
  }
  const sunOn = terrainKind === 'shade'
  const toggleSun = () => {
    if (conditionsOpen) toggleWeather()
    const up = sunPosition(Date.now(), hillPlace).elevationDegrees > 0
    // After dark the present is all shade, which looks broken: open on noon.
    setMapOptions(
      sunOn
        ? { terrainAnalysis: null }
        : {
            terrainAnalysis: 'shade',
            ...(mapOptions.shadeMinutes === null && !up && { shadeMinutes: 12 * 60 }),
          },
    )
  }
  const selectedId = selected?.id ?? null
  useEffect(() => {
    // Field's own map has no summer trails to open.
    const item = summer && selected?.type === 'run' ? undefined : (selectedId ?? undefined)
    if (field) postToField(field, { type: 'ski-selection', hill: entry.id, item })
  }, [field, entry.id, selectedId, summer, selected?.type])
  useEffect(() => {
    if ((!selectedId && !forecastPick && !bare) || show === 'ride') return
    // Read on the way down, before an open menu or dialog has closed itself with the same key.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if ((event.target as Element | null)?.closest?.('input, textarea') || document.querySelector(OPEN_LAYERS)) return
      if (bare) setBare(false)
      else select(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [selectedId, forecastPick, select, show, bare])

  const shown = useMemo(() => {
    const words = search.trim().toLowerCase()
    return items.filter(
      (item) =>
        item.type !== 'boundary' &&
        (!words || item.title.toLowerCase().includes(words)) &&
        (item.type === 'run'
          ? runMatches(item.run, ratings)
          : item.type === 'area'
            ? ratings.size === 0 || (item.area.rating != null && ratings.has(item.area.rating))
            : ratings.size === 0),
    )
  }, [items, search, ratings])

  const step = (by: 1 | -1) => {
    const list = shown.length ? shown : items
    const at = list.findIndex((item) => item.id === selectedId)
    select(list[at < 0 ? 0 : (at + by + list.length) % list.length].id)
  }

  const home = useMemo<FramingSubject>(
    () => ({
      key: hill.id,
      // Dogpatch, Moon Dog and Wild Dog extend past the mapped ski-area boundary.
      points: hill.nordicWays ? items.flatMap((item) => item.points) : hill.boundary,
      ...hillView(hill),
    }),
    [hill, items],
  )
  const { route, drawnRoute } = plan
  const tours = useMemo(() => hillTours(hill, items, name), [hill, items, name])
  // What a map shows as chosen: a tour's own stop while one is under way, which is not a choice of the reader's.
  const stop = tour ? tour.tour.stops[tour.stop].item : null
  const focus = tour ? (byId.get(stop ?? '') ?? null) : selected
  const reportRoute = focus?.type === 'run' && focus.run.nordicTrail?.route
  const wholeHill = tour !== null && focus === null
  const barOpen = tour !== null || replaying
  const subject = useMemo<FramingSubject | null>(() => {
    if (dive) return diveSubject(dive.at, dive.bearing)
    if (wholeHill) return { ...home, key: 'whole' }
    if (!focus && replaying && day) {
      // The lifts and runs of the day rather than its track, which has no heights of the map's own.
      const visited = new Set(day.legs.map(({ id }) => hill.nordicWays?.get(id) ?? id))
      const points = [...visited].flatMap((id) => byId.get(id)?.points ?? [])
      return { ...home, key: `day:${day.points[0].t}`, ...(points.length > 1 && { points }) }
    }
    if (!focus) {
      const line = drawnRoute?.line ?? []
      if (line.length < 2) return null
      return { key: `route:${line[0]}:${line[line.length - 1]}`, points: line, ...uphillView(line), maxZoom: 17 }
    }
    if (focus.type === 'boundary') return { ...home, key: 'boundary' }
    return { key: focus.id, points: focus.points, ...uphillView(focus.points), maxZoom: 17 }
  }, [focus, wholeHill, home, drawnRoute, dive, replaying, day, byId, hill.nordicWays])
  // A place along the route's profile, or along the chosen run's.
  const marked = routeCursor != null && drawnRoute?.line.length ? pointAlong(drawnRoute.line, routeCursor) : cursor

  const limits = useMemo(() => panLimits(hill), [hill])
  // Download area for offline (docs/offline-packs.md, The web): the planned route is offered as a corridor.
  const offlinePacks = useOfflinePacks()
  const offlineRoutes = useMemo(
    () =>
      drawnRoute && drawnRoute.line.length > 1
        ? [{ id: `ski-route:${hill.id}`, name: `Planned route, ${name}`, line: drawnRoute.line }]
        : [],
    [drawnRoute, hill.id, name],
  )
  const styles = useMemo(() => {
    if (!firstStyle) return undefined
    const painted = lookStyle(firstStyle.base, firstStyle.look)
    return { light: painted, dark: painted }
  }, [firstStyle])

  const tableSources = useMemo(
    () => [
      defineTableSource<SkiRun>({
        id: 'runs',
        label: summer || combine ? 'Trails' : hill.nordic ? 'Trail sections' : 'Runs',
        color: RATINGS[1].color,
        shape: 'line',
        rows: shown.flatMap((item) => (item.type === 'run' ? [item.run] : [])),
        columns: summer
          ? [...trailColumns('Trail'), USE_COLUMN]
          : hill.nordic
            ? trailColumns(combine ? 'Trail' : 'Trail section', nordicReport, byId)
            : RUN_COLUMNS,
        getRowId: (run) => run.id,
        exportFileName: `${hill.id}-${summer ? 'summer-trails' : 'runs'}`,
      }),
      ...(!hill.lifts.length
        ? []
        : [
            defineTableSource<SkiLift>({
              id: 'lifts',
              label: 'Lifts',
              color: LIFT_COLOR,
              shape: 'line',
              rows: shown.flatMap((item) => (item.type === 'lift' ? [item.lift] : [])),
              columns: LIFT_COLUMNS,
              getRowId: (lift) => lift.id,
              exportFileName: `${hill.id}-lifts`,
            }),
          ]),
    ],
    [shown, hill.id, hill.nordic, hill.lifts.length, summer, combine, nordicReport, byId],
  )
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: selectedId,
    onSelectRow: (row: { id: string }) => select(row.id),
    flyOnSelect: false,
  })

  const colourControl = nordicReport && (
    <NordicColours
      value={nordicColour}
      example={!nordicReport.total}
      onChange={(next) => {
        setColour(next)
        writeChoice(NORDIC_COLOUR_KEY, next)
      }}
    />
  )
  const detail = selected && (
    <SkiItemDetail
      item={selected}
      nordicColours={colourControl}
      hill={hill}
      report={report}
      horizonUrl={entry.horizonUrl}
      byId={byId}
      onSelect={select}
      onCursor={setCursor}
      onRide={rideable ? () => go('ride') : undefined}
      onWatch={rideable ? () => go('ride', { watch: true }) : undefined}
    />
  )
  const counts = (rating: Rating) =>
    items.filter((item) => item.type === 'run' && item.run.parts.some((part) => part.rating === rating)).length

  const find = summer
    ? hill.lifts.length
      ? 'Find a trail or lift'
      : 'Find a trail'
    : hill.nordic
      ? 'Find a Nordic trail'
      : 'Find a run or lift'
  const planner = rideable && (
    <Suspense fallback={null}>
      <RoutePlanner
        hill={{ name, id: hill.id }}
        winter={winter}
        error={winterError}
        onRetry={retryWinter}
        plan={plan}
        onSelect={select}
        onCursor={setRouteCursor}
        onRide={() => go('ride', { alongRoute: true })}
        onWatch={() => go('ride', { alongRoute: true, watch: true })}
        onSaveToField={
          field && rideId ? (route) => postToField(field, { type: 'ski-save-route', hill: rideId, route }) : undefined
        }
      />
    </Suspense>
  )
  const resultRow = (item: SkiItem) => {
    const trail = item.type === 'run' && item.run.nordicTrail
    if (nordicReport && trail) {
      const trackset = nordicColour === 'trackset'
      const last = trackset ? trail.trackset.last : trail.groomed.last
      return (
        <ResultRow
          title={trail.route ? item.title + ' · Route' : item.title}
          subtitle={
            trailKm(trail.distance) +
            ' · ' +
            (last
              ? (trackset ? 'Trackset ' : 'Groomed ') + groomingTime(last, nordicReport)
              : trackset
                ? 'Trackset unreported'
                : 'Grooming unreported')
          }
          leading={itemLeading(item, report)}
          trailing={<TrailStatus trail={trail} />}
          selected={item.id === selectedId}
          onClick={() => select(item.id === selectedId ? null : item.id)}
        />
      )
    }
    return (
      <ResultRow
        title={item.title}
        subtitle={
          item.type === 'run'
            ? `${item.subtitle} · ${metres(item.run.lengthM)}`
            : item.type === 'lift'
              ? `${item.subtitle} · ${metres(item.lift.lengthM)}`
              : item.subtitle
        }
        leading={itemLeading(item, report)}
        trailing={
          item.type === 'run' && nordicReport ? (
            <Badge>Unreported</Badge>
          ) : item.type === 'run' ? (
            byRange(hill) ? (
              rise(item.run.topM - item.run.bottomM)
            ) : (
              rise(item.run.dropM)
            )
          ) : item.type === 'lift' ? (
            rise(item.lift.topM - item.lift.bottomM)
          ) : undefined
        }
        selected={item.id === selectedId}
        onClick={() => select(item.id === selectedId ? null : item.id)}
      />
    )
  }
  const results = (
    <>
      <ListHeader
        count={shown.length}
        noun={
          hill.nordicRoutes?.length
            ? ['trail or route', 'trails and routes']
            : summer || combine
              ? hill.lifts.length
                ? ['trail or lift', 'trails and lifts']
                : ['trail', 'trails']
              : hill.nordic
                ? ['trail section', 'trail sections']
                : ['run, lift or area', 'runs, lifts and areas']
        }
        aside={nordicReport ? snapshotDate(nordicReport) : byRange(hill) ? 'Elevation range' : 'Drop or climb'}
      />
      <ListState
        empty={!shown.length}
        onReset={() => {
          setRatings(NO_RATINGS)
          setSearch('')
        }}
      >
        {combine ? (
          <VirtualResultList items={shown} getKey={(item) => item.id} label="Nordic trails" estimateSize={68}>
            {resultRow}
          </VirtualResultList>
        ) : (
          <ul className="divide-y divide-border">
            {shown.map((item) => (
              <li key={item.id}>{resultRow(item)}</li>
            ))}
          </ul>
        )}
      </ListState>
    </>
  )
  const sidebar = (
    <div className="relative h-full">
      {selected && !isMobile && (
        // Over the list rather than in it, so going back finds the list where it was left.
        <div className="absolute inset-0 z-20 bg-background">
          <MapSidebarShell
            key={selected.id}
            title={selected.title}
            subtitle={selected.subtitle}
            back={
              <Button size="icon" variant="ghost" aria-label="Back to the list" onClick={() => select(null)}>
                <ArrowLeft className="size-4" aria-hidden="true" />
              </Button>
            }
          >
            <div className="space-y-4 p-4">
              {detail}
              <StepButtons onStep={step} />
            </div>
          </MapSidebarShell>
        </div>
      )}
      {forecastPick && !selected && !isMobile && (
        <div className="absolute inset-0 z-20 bg-background">
          <MapSidebarShell
            key={forecastPick}
            title="Avalanche forecast"
            subtitle={forecastRegion?.owner ?? 'Avalanche Canada'}
            back={
              <Button size="icon" variant="ghost" aria-label="Back to the list" onClick={() => setForecastPick(null)}>
                <ArrowLeft className="size-4" aria-hidden="true" />
              </Button>
            }
          >
            <div className="space-y-4 p-4">
              <AvalancheRegionDetail region={forecastRegion} />
              <p className="text-2xs text-muted-foreground">
                Forecast from Avalanche Canada’s public API. Not a substitute for avalanche training.
              </p>
            </div>
          </MapSidebarShell>
        </div>
      )}
      <MapSidebarShell
        title="Ski hills"
        hideTitleOnMobile
        {...inertProps(!isMobile && (selected != null || forecastPick != null))}
      >
        {(field || shared) && planner}
        <SidebarSection>
          <div className="space-y-3">
            <StyledSelect
              aria-label="Ski hill"
              value={hill.id}
              onChange={(event) =>
                setParams({ hill: event.target.value, item: null, show: null, picture: null, table: null, row: null })
              }
            >
              {SKI_MAPS.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </StyledSelect>
            <SegmentedControl
              label="Season"
              options={SEASONS}
              value={params.get('season') === 'summer' && show !== 'ride' ? 'summer' : 'winter'}
              onChange={goToSeason}
            />
            {summer && !hill.runs.length && (
              <InlineAlert tone="info" title="No summer trails are mapped here">
                OpenStreetMap ({hill.osmDate}) has no walking or bike trail on this hill, so the summer map shows only
                its ground{hill.lifts.length ? ' and its lifts' : ''}.
              </InlineAlert>
            )}
            {summerError && (
              <InlineAlert tone="warning" title="Could not load the summer trails">
                <Button size="sm" variant="outline" onClick={onRetrySummer}>
                  Try again
                </Button>
              </InlineAlert>
            )}
            <SegmentedControl
              label="View"
              options={SHOWS.filter(({ value }) => rideable || value !== 'ride')}
              value={show}
              onChange={(next) => go(next)}
            />
            {entry.id === 'otway' && !summer && !onTrailMap && (
              <NordicPanel hill={hill} onLoad={changeTrails} onExample={() => changeTrails(example)} onSelect={select}>
                {colourControl}
              </NordicPanel>
            )}
            {exportMap && (
              <Button className="w-full justify-start" size="sm" variant="outline" onClick={exportMap}>
                <Download aria-hidden />
                Export trail map
                <span className="ml-auto text-xs font-normal text-muted-foreground">PDF · SVG · PNG</span>
              </Button>
            )}
            {!summer && <SnowSummary weather={weather} active={conditionsOpen && !plan.picking} open={toggleWeather} />}
            {rideSettings}
            <SearchInput
              icon
              placeholder={find}
              aria-label={find}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onClear={() => setSearch('')}
            />
            <FilterChipGroup
              items={RATINGS.filter((r) => counts(r.id) > 0).map((r) => ({
                value: r.id,
                label: (
                  <span className="flex items-center gap-1.5">
                    <RatingBadge rating={r.id} className="size-3.5" />
                    {r.label}
                  </span>
                ),
                count: counts(r.id),
              }))}
              showDot={false}
              selectedValues={[...ratings]}
              selectedClassName="border-primary text-foreground"
              onToggle={(rating) =>
                setRatings((now) => {
                  const next = new Set(now)
                  if (!next.delete(rating)) next.add(rating)
                  return next
                })
              }
            />
          </div>
        </SidebarSection>
        {combine && results}
        {avalancheOn && (
          <SidebarSection title="Avalanche forecast">
            {avalanche.error ? (
              <div className="space-y-1.5 text-xs">
                <p className="text-muted-foreground">Could not load Avalanche Canada’s forecast areas.</p>
                <Button size="sm" variant="outline" onClick={avalanche.retry}>
                  Try again
                </Button>
              </div>
            ) : (
              <AvalancheHillSummary lng={hillPlace.lng} lat={hillPlace.lat} regions={avalanche.data?.regions ?? null} />
            )}
          </SidebarSection>
        )}
        {!field && !shared && planner}
        {!field && !summer && (
          <SkiDaySection
            hill={baseHill}
            name={name}
            day={day}
            titleOf={titleOf}
            onDay={(next) => {
              setReplayedTo(null)
              setDay(next)
              setReplaying(false)
            }}
            onReplay={() => {
              select(null)
              setTour(null)
              setReplaying(true)
              if (conditionsOpen || show === 'ride') go('map')
            }}
            onSelect={select}
          />
        )}
        {/* Both work on the ground map. */}
        {show !== 'trail' && (
          <>
            <SidebarSection
              title="Library"
              actions={
                <Button
                  size="sm"
                  variant="ghost"
                  aria-expanded={libraryOpen}
                  aria-label={libraryOpen ? 'Close the library' : 'Open the library'}
                  onClick={() => setLibraryOpen(!libraryOpen)}
                >
                  {libraryOpen ? 'Close' : 'Open'}
                  <ChevronDown
                    className={cn('size-4 transition-transform', libraryOpen && 'rotate-180')}
                    aria-hidden="true"
                  />
                </Button>
              }
              className={libraryOpen ? undefined : 'py-2 [&>div]:mb-0'}
            >
              {libraryOpen && (
                <Suspense fallback={<p className="text-xs text-muted-foreground">Opening your library…</p>}>
                  <LibraryPanel near={[hillPlace.lng, hillPlace.lat]} onShow={(items) => setLibraryShown(items)} />
                </Suspense>
              )}
            </SidebarSection>
            <SidebarSection title="Offline area">
              <OfflinePacksPanel
                packs={offlinePacks}
                routes={offlineRoutes}
                snapshots={summer ? SUMMER_SNAPSHOTS : WINTER_SNAPSHOTS}
              />
            </SidebarSection>
          </>
        )}
        {!combine && results}
        <p className="p-4 text-xs text-muted-foreground">
          {nordicReport?.total ? (
            <>
              Trails combine the {snapshotDate(nordicReport)} Nordic Pulse snapshot with OpenStreetMap ({hill.osmDate}).
              Grey means the chosen condition is unreported. Network totals come from the club. <NordicSource />.{' '}
            </>
          ) : (
            <>
              {summer || combine ? 'Trails' : hill.nordic ? 'Cross-country trail sections' : 'Runs and lifts'} come from
              OpenStreetMap ({hill.osmDate}). Elevations come from the terrain map.{' '}
            </>
          )}
          {summer &&
            'A trail’s rating is its mountain bike sign, and one without a rating has no sign mapped. Whether a trail is open or fit to use is not known. '}
          {hill.summerLifts && (
            <>
              The lifts open in summer {hill.summerLifts.year} are from the{' '}
              <a href={hill.summerLifts.source} target="_blank" rel="noreferrer" className="underline">
                resort’s page
              </a>
              , read {hill.summerLifts.read}.{' '}
            </>
          )}
          {hill.approximateExtent && 'The dashed outline shows the approximate extent of the model. '}
          {entry.treeSource === 'chmv2'
            ? 'Tree positions and heights are estimates from Meta and WRI’s satellite canopy map'
            : 'Trees come from NRCan LiDAR'}
          {entry.treesShown && `. The map’s single trees show ${entry.treesShown}`}.{' '}
          {!summer && !hill.nordic && 'Trail widths reflect difficulty. '}This map is for simulation only. Follow posted
          signs on the mountain.
          {report && (
            <>
              {' '}
              Closed runs are from the{' '}
              <a href={report.source} target="_blank" rel="noreferrer" className="underline">
                resort’s report
              </a>{' '}
              of {reportDate(report)}, not live. Runs it does not list are not marked.
            </>
          )}
        </p>
      </MapSidebarShell>
    </div>
  )

  const card = (
    <ResponsiveFeatureDetail
      card={
        selected ? (
          <MobileFeatureCard
            cardKey={selected.id}
            title={selected.title}
            subtitle={selected.subtitle}
            onClose={() => select(null)}
          >
            <div className="space-y-3">
              {detail}
              <StepButtons onStep={step} />
            </div>
          </MobileFeatureCard>
        ) : forecastPick ? (
          <MobileFeatureCard
            cardKey={`avalanche:${forecastPick}`}
            title="Avalanche forecast"
            subtitle={forecastRegion?.owner ?? 'Avalanche Canada'}
            onClose={() => setForecastPick(null)}
          >
            <AvalancheRegionDetail region={forecastRegion} />
          </MobileFeatureCard>
        ) : undefined
      }
    />
  )
  const waiting = winterError ? (
    <div className="flex h-full items-center justify-center p-6">
      <InlineAlert tone="error" title="Could not load the ride">
        <p className="mb-2">{winterError}</p>
        <Button size="sm" variant="outline" onClick={() => go('map')}>
          Back to map
        </Button>
        <Button size="sm" variant="outline" onClick={retryWinter}>
          Try again
        </Button>
      </InlineAlert>
    </div>
  ) : (
    <RideLoading
      hill={name}
      message={winter ? 'Preparing the ride…' : 'Loading terrain and trails…'}
      picture={divePicture}
      onClose={() => go('map')}
    />
  )

  // Over the page's own header on a phone, where there is no room for both.
  if (show === 'ride')
    return (
      <div className="relative h-full max-md:fixed max-md:inset-0 max-md:z-[1200] [@media(max-height:500px)]:fixed [@media(max-height:500px)]:inset-0 [@media(max-height:500px)]:z-[1200]">
        {winter && ride ? (
          <Suspense fallback={waiting}>
            <SkiRide
              name={name}
              winter={winter}
              itemId={selectedId}
              from={rideFrom}
              picture={divePicture}
              plan={ridesRoute ? plan : null}
              watch={watches}
              engines={enginePlan}
              conditions={conditions}
              dress={dress}
              nightSkiing={entry.nightSkiing}
              settings={rideSettings}
              onRenderer={setRideFellBack}
              onClose={() => go('map')}
            />
          </Suspense>
        ) : (
          waiting
        )}
      </div>
    )

  // A point is picked on the ground, so the ground map stands in while one is.
  const trailButton = (
    <MapControlButton
      label="Trail map"
      pressed={onTrailMap}
      onClick={() => go(onTrailMap ? 'map' : 'trail')}
      testId="ski-trail-toggle"
    >
      <Signpost className="size-4" aria-hidden="true" />
    </MapControlButton>
  )
  const menu = (
    <SkiMapMenu
      name={name}
      fileName={`${hill.id}-${onTrailMap ? 'trail-map' : 'map'}`}
      pictures={!field}
      onExport={exportMap}
      onTour={
        tours.length
          ? () => {
              select(null)
              setReplaying(false)
              if (conditionsOpen) toggleWeather()
              setTour({ tour: tours[0], stop: 0, playing: !reducedMotion })
            }
          : undefined
      }
      onHide={() => setBare(true)}
    />
  )
  const phoneMargin = onTrailMap ? PHONE_PICTURE_MARGIN : PHONE_MARGIN
  const clear = isMobile ? phoneMargin : DESKTOP_MARGIN
  const margin = barOpen ? { ...clear, bottom: clear.bottom + BAR_HEIGHT } : clear
  // Along the foot of either map.
  const tourBar = tour && (
    <SkiTourBar
      tours={tours}
      place={tour}
      onChange={(patch) => setTour((now) => now && { ...now, ...patch })}
      onClose={() => setTour(null)}
    />
  )
  const replay = (place?: ComponentProps<typeof SkiDayReplay>['place']) =>
    replaying &&
    day && (
      <Suspense fallback={null}>
        <SkiDayReplay
          day={day}
          place={place}
          titleOf={titleOf}
          startAt={replayedTo}
          onLeave={setReplayedTo}
          onClose={() => setReplaying(false)}
        />
      </Suspense>
    )
  // Always the same elements round the map, so putting the buttons away does not start it again.
  const frame = bare ? 'fixed inset-0 z-[1200] bg-background' : 'h-full'
  const layout = {
    sidebar,
    disableSidebar: bare && !isMobile,
    suppressMobileSheet: bare,
    desktopSidebarWidth: 360,
    // Picking a point needs the map the sheet is over.
    mobileSnapTo:
      plan.picking || conditionsOpen || barOpen
        ? 'collapsed'
        : (shared || (field && params.get('plan') === '1')) && planning
          ? 'half'
          : undefined,
    mobileSnapKey: plan.picking ?? (conditionsOpen ? 'conditions' : barOpen ? 'bar' : undefined),
    mobilePeekTitle: name,
    mobilePeekSubtitle:
      hill.nordic && !summer
        ? nordicReport
          ? `${nordicReport.total ? 'Trail snapshot' : 'Larch Loop demo'} · ${snapshotDate(nordicReport)}`
          : `${hill.runs.length} Nordic ${lineNoun(hill)}s`
        : [
            `${hill.runs.length} ${lineNoun(hill)}s${summer ? ' in summer' : ''}`,
            ...(hill.lifts.length ? [`${hill.lifts.length} lifts`] : []),
          ].join(', '),
    table: bare ? undefined : table,
  } satisfies Partial<ComponentProps<typeof MapSectionLayout>>
  const ratingSwatch = ({ label, symbol }: LegendEntry) => {
    if (symbol === 'no-go') return <RatingBadge rating="intermediate" closed />
    const rating = RATINGS.find((r) => r.label === label)
    return rating ? <RatingBadge rating={rating.id} /> : undefined
  }
  const closedOn = report
    ? reportDate(report)
    : nordicReport?.trails.some((t) => t.status === 'closed' && t.parts.length)
      ? snapshotDate(nordicReport)
      : undefined

  if (onTrailMap)
    return (
      <div className={frame}>
        <MapSectionLayout {...layout}>
          <Suspense fallback={<div className="h-full" role="status" aria-label="Loading the trail map" />}>
            <TrailMapView
              url={summer ? entry.summerTrailMapUrl : entry.trailMapUrl}
              hill={hill}
              items={items}
              selected={focus}
              whole={wholeHill}
              report={report}
              boundarySign={boundarySign}
              ratings={ratings}
              cursor={marked}
              route={drawnRoute}
              onSelect={select}
              style={picture}
              light={pictureLight(look)}
              movingLifts={movingLifts}
              places={places}
              floodlights={floodlights}
              snowfall={snowfall}
              bare={bare}
              barOpen={barOpen}
              over={(place) => replay((at) => place(at))}
              overlays={mapSwitches}
              glyphs={style?.glyphs}
              treeSource={entry.treeSource}
              isMobile={isMobile}
              margin={margin}
              deferResize={table.deferResize}
              controls={
                <>
                  {trailButton}
                  {menu}
                </>
              }
              posterSource={posterSource}
              posterLayout={posterLayout}
              onPoster={summer ? undefined : (picture) => setParams({ picture })}
              canExport={!field}
              options={
                <div className="space-y-1.5 text-xs">
                  <p className="font-semibold uppercase tracking-wide text-foreground">Picture style</p>
                  <SegmentedControl
                    label="Picture style"
                    options={PICTURE_STYLES}
                    value={picture}
                    onChange={(next) => {
                      setPicture(next)
                      writeChoice(PICTURE_KEY, next)
                    }}
                  />
                  <p className="pt-1.5 font-semibold uppercase tracking-wide text-foreground">Light</p>
                  <SegmentedControl
                    label="Light"
                    options={LIGHTS}
                    value={chosenLook === null ? 'auto' : pictureLight(look)}
                    onChange={(next) =>
                      chooseLook(next === 'auto' ? null : next === pictureLight(look) ? look.id : LIGHT_LOOKS[next])
                    }
                  />
                  <p className="text-muted-foreground">Auto follows the site’s light or dark theme.</p>
                </div>
              }
              legend={(facing, shown) =>
                !barOpen &&
                !(isMobile && selected) && (
                  <MapLegendPanel
                    title="Legend"
                    description={`Painted from the terrain, ${facing}. Not to scale.${
                      look.dark && hill.runs.some((run) => run.parts.some((part) => part.lit))
                        ? ' Warm light: trails mapped as lit.'
                        : ''
                    }`}
                    width="fit"
                    collapsible
                    // Closed until asked for: the foot of the picture under it is the base, where the lifts start.
                    defaultCollapsed
                    className="md:max-h-[calc(100%-13rem)]"
                    contentClassName="space-y-2"
                  >
                    <LegendSections
                      sections={skiLegend(shown, !!route, floodlights, closedOn)}
                      swatch={ratingSwatch}
                      alignLabels
                    />
                  </MapLegendPanel>
                )
              }
            >
              <MapTableBridge table={table} />
              {tourBar}
              {bare ? <BareMapExit onExit={() => setBare(false)} /> : card}
            </TrailMapView>
          </Suspense>
        </MapSectionLayout>
      </div>
    )

  return (
    <div className={frame}>
      <MapSectionLayout {...layout}>
        <MapView
          className={bare ? BARE_MAP : undefined}
          styles={styles}
          center={[hill.boundary[0][0], hill.boundary[0][1]]}
          zoom={12}
          minZoom={10}
          maxZoom={18}
          maxPitch={70}
          maxBounds={limits}
          deferResize={table.deferResize}
          essentials={essentials}
          controls={
            bare ? null : (
              <MapControls position="top-right" showZoom={!isMobile} showCompass draggableCompass>
                <MapControlButton
                  label={flat ? 'Show the hill in 3D' : 'Show the hill flat, from above'}
                  onClick={() => setParams({ view: flat ? null : '2d' })}
                  testId="ski-view-toggle"
                >
                  <span className="text-xs font-semibold">{flat ? '3D' : '2D'}</span>
                </MapControlButton>
                {trailButton}
                <MapControlButton
                  label="Single trees"
                  pressed={trees && basemap !== 'satellite'}
                  disabled={basemap === 'satellite'}
                  onClick={toggleTrees}
                  testId="ski-trees-toggle"
                >
                  <TreePine className="size-4" aria-hidden="true" />
                </MapControlButton>
                {!summer && (
                  <MapControlButton
                    label="Snow and weather"
                    pressed={conditionsOpen}
                    onClick={toggleWeather}
                    testId="ski-conditions-toggle"
                  >
                    <CloudSun className="size-4" aria-hidden="true" />
                  </MapControlButton>
                )}
                <MapControlButton label="Sun and shade" pressed={sunOn} onClick={toggleSun} testId="ski-sun-toggle">
                  <Sun className="size-4" aria-hidden="true" />
                </MapControlButton>
                {menu}
                <MapLayersControl
                  basemaps={IMAGERY_BASEMAPS}
                  basemap={basemap}
                  onBasemapChange={setBasemap}
                  overlays={[
                    ...mapSwitches,
                    ...(summer
                      ? []
                      : [
                          {
                            id: 'avalanche',
                            label: 'Avalanche forecast',
                            description: 'Avalanche Canada danger by area',
                            checked: avalancheOn,
                            onCheckedChange: toggleAvalanche,
                          },
                        ]),
                    // The single trees only, and only on a screen that does not draw this finely already.
                    ...(trees &&
                    basemap !== 'satellite' &&
                    sharpPixelRatio(window.devicePixelRatio) > window.devicePixelRatio
                      ? [
                          {
                            id: 'sharper-trees',
                            label: 'Sharper trees',
                            description: 'Less glitter as the map turns; needs a faster computer',
                            checked: sharperTrees,
                            onCheckedChange: toggleSharperTrees,
                          },
                        ]
                      : []),
                  ]}
                >
                  {basemap !== 'satellite' && firstStyle && (
                    <SkiLookOptions
                      summer={summer}
                      look={chosenLook === null ? null : look.id}
                      onLook={chooseLook}
                      relief={relief}
                      onRelief={(next) => {
                        setRelief(next)
                        writeChoice(RELIEF_KEY, next)
                      }}
                    />
                  )}
                  <MapOptionsPanel
                    options={mapOptions}
                    onChange={(patch) => {
                      if (conditionsOpen && patch.terrainAnalysis) toggleWeather()
                      setMapOptions(patch)
                    }}
                    sections={optionSections(isMobile, basemap === 'satellite')}
                    terrainKinds={SKI_TERRAIN_KINDS}
                    labels={terrainLabels}
                  />
                </MapLayersControl>
              </MapControls>
            )
          }
        >
          <MapTableBridge table={table} />
          <SkiScene
            home={home}
            subject={subject}
            flat={flat}
            satellite={basemap === 'satellite'}
            contours={mapOptions.contours}
            trees={trees}
            look={look}
            relief={relief}
            style={firstStyle}
            margin={margin}
            entry={entry}
          />
          <MapSharpness active={trees && sharperTrees && basemap !== 'satellite'} />
          <SkiMapLayers
            report={report}
            nordicColour={nordicColour}
            boundarySign={boundarySign}
            hill={hill}
            items={items}
            selected={focus}
            ratings={ratings}
            winter={basemap !== 'satellite'}
            palette={look.palette}
            cursor={marked}
            route={drawnRoute}
            onSelect={select}
            onPick={plan.picking ? (at) => plan.pick(...at) : null}
          />
          {places && <SkiPlaces hill={hill} onPicture={false} dark={look.dark || basemap === 'satellite'} />}
          {floodlights && <SkiFloodlights hill={hill} dark={look.dark || basemap === 'satellite'} />}
          {snowfall && <SkiSnowfall />}
          {skiersFit && skiersChosen && (
            <Suspense fallback={null}>
              <SkiMapSkiers hill={hill} report={report} />
            </Suspense>
          )}
          {movingLifts && movingLiftsOf(hill).length > 0 && (
            <Suspense fallback={null}>
              <SkiMovingLifts hill={hill} onPicture={false} />
            </Suspense>
          )}
          <SatelliteImagery visible={basemap === 'satellite'} beforeId={SKI_LAYER_ANCHOR} />
          {/* Mounted from the first show on, so showing another list repaints rather than remounts. */}
          {libraryShown && <MapLibraryLayer items={libraryShown} />}
          {!conditionsOpen && <SkiTerrainAnalysis options={mapOptions} />}
          {conditionsOpen && !plan.picking && (
            <SkiConditions
              hill={hill}
              nordicReport={snapshot}
              id={entry.id}
              winter={winter}
              error={winterError}
              retry={retryWinter}
              weather={weather}
              dark={look.dark}
              close={toggleWeather}
              select={(id) => setParams({ hill: id, item: null, show: null, table: null, row: null, conditions: '1' })}
            />
          )}
          {rideable && !field && !plan.picking && !conditionsOpen && !bare && (
            <SkiDive boundary={hill.boundary} diving={!!dive} onDive={startDive} onArrive={endDive} />
          )}
          <OfflinePacksMapLayer packs={offlinePacks} />
          <SkiAvalancheLayer
            data={avalanche.data?.areas ?? null}
            visible={avalancheOn}
            selectedId={forecastPick}
            onSelect={selectRegion}
            picking={plan.picking != null}
          />
          {!bare && !barOpen && !(isMobile && (selected || forecastPick || conditionsOpen)) && (
            <MapLegendPanel
              title="Legend"
              description={flat ? undefined : `Heights drawn ${exaggeration} times`}
              width="fit"
              collapsible
              defaultCollapsed="mobile"
              // Clear of the map's own buttons above it, however short the window.
              className="md:max-h-[calc(100%-22.75rem)]"
              contentClassName="space-y-2"
            >
              <LegendSections
                sections={skiLegend(hill, reportRoute ? 'reported' : !!route, floodlights, closedOn, nordicColour)}
                swatch={ratingSwatch}
                alignLabels
              />
              {terrainKind && (
                <SkiTerrainLegend
                  options={mapOptions}
                  kind={terrainKind}
                  label={terrainLabels[terrainKind]}
                  band={entry.terrainBand}
                />
              )}
              {avalancheOn && <SkiAvalancheLegend />}
            </MapLegendPanel>
          )}
          {sunOn && !plan.picking && !barOpen && !bare && (
            <SunTimeBar
              minutes={mapOptions.shadeMinutes}
              onChange={(shadeMinutes) => setMapOptions({ shadeMinutes })}
              onClose={() => setMapOptions({ terrainAnalysis: null })}
            />
          )}
          {plan.picking && (
            <div
              role="status"
              className="absolute left-1/2 top-[calc(var(--map-mobile-toolbar-height,0px)_+_0.5rem)] z-10 flex w-max max-w-[calc(100%-7rem)] -translate-x-1/2 items-center gap-2 rounded-md border border-border bg-background py-1 pl-3 pr-1 text-sm shadow-sm"
            >
              Choose the {plan.picking} on the map
              <Button size="sm" variant="ghost" onClick={() => plan.setPicking(null)}>
                Cancel
              </Button>
            </div>
          )}
          {tourBar}
          {replay()}
          {bare ? <BareMapExit onExit={() => setBare(false)} /> : card}
        </MapView>
      </MapSectionLayout>
    </div>
  )
}
