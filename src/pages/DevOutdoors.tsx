import { LegendList } from '@/components/ui/legend-list'
import { StyledSelect } from '@/components/ui/form-field'
import { useClipboardText } from '@/hooks/useClipboardText'
import type * as MapLibreGL from 'maplibre-gl'
import {
  BookmarkPlus,
  CalendarClock,
  Check,
  Copy,
  Crosshair,
  Download,
  Eye,
  FileJson,
  FileUp,
  Hexagon,
  Anchor,
  Layers,
  Link2,
  Magnet,
  MapPin,
  Mountain,
  Plus,
  RotateCcw,
  Satellite,
  Route as RouteIcon,
  Sparkles,
  Target,
  Tent,
  TrainTrack,
  Trash2,
  Trees,
  Truck,
  Waves,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'

import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { RouteEditLayers } from '@/components/route-tools/RouteEditLayers'
import { RouteEditBar, RouteToolsPanel } from '@/components/route-tools/RouteToolsPanel'
import { useRouteEditor, type SnapSource } from '@/components/route-tools/useRouteEditor'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { MapTableBridge, defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import { Map, MapControls, useMap, type MapRef } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapLineLayer, MapPmtilesFillLayer } from '@/components/ui/map-layers'
import {
  InlineAlert,
  LegendItem,
  MapLegendPanel,
  MapLegendSection,
  MapSidebarShell,
  MapSwatch,
  SidebarSection,
} from '@/components/ui/map-panels'
import { BC_CENTER } from '@/components/ui/map-styles'
import { TabBar } from '@/components/ui/tab-bar'
import { ToggleRow } from '@/components/ui/toggle-row'
import { LibraryPanel } from '@/components/ui/library-panel'
import { MapLibraryLayer, type MapLibraryItem } from '@/components/ui/map-library-layer'
import { OfflinePacksMapLayer, OfflinePacksPanel, useOfflinePacks } from '@/components/ui/offline-packs'
import { webLibrary } from '@/lib/library/web/indexedDbBackend'
import { geometryBounds, unionBounds } from '@/lib/library/geometry'
import { SharePrivacyControl } from '@/components/ui/share-privacy'
import { useSharePrivacy } from '@/hooks/useSharePrivacy'
import { describeLeftOut, isPrivate } from '@/lib/share/privacy'
import { downloadText } from '@/lib/download'
import { escapeHtml } from '@/lib/escapeHtml'
import { fetchJson } from '@/lib/fetchJson'
import {
  ALL_ROADS_MIN_ZOOM,
  BASE_LAYER_KEYS,
  DEFAULT_BASE_LAYERS,
  LAYER_MIN_ZOOM,
  OutdoorsBaseLayers,
  PLAN_LAYER_ORDER,
  type BaseLayerChoices,
  type BaseLayerKey,
  type DataLayerKey,
  type ForestRoadCollection,
  type LayerStatus,
  type LayerStatuses,
  type PickedCampSite,
} from '@/maps/outdoors/BaseLayers'
import { CampCheckPanel } from '@/maps/outdoors/CampCheckPanel'
import { CAMP_STATUS_LABELS, SITE_STATUSES, SITE_STATUS_COLORS } from '@/maps/outdoors/camping'
import {
  CUTBLOCK_CLASSES,
  DEPTH_BANDS,
  HUNT_ZONE_SPECIES,
  OPENNESS_COLORS,
  OPENNESS_LABELS,
  titleCase,
  type HuntZoneSpecies,
  type Openness,
} from '@/maps/outdoors/bcLayers'
import { IMAGERY_FEEDS, imageryFeedById, DEFAULT_DATED_FEED } from '@/lib/imageryFeeds'
import { simplifyToBudget } from '@/lib/routeTools/edit'
import type { LngLat } from '@/lib/routeTools/geometry'
import type { NetworkLine } from '@/lib/routeTools/snapping'
import { privatePlan } from '@/maps/outdoors/planPrivacy'
import { UnitInfo } from '@/maps/outdoors/UnitInfo'
import {
  PLAN_STAGES,
  PLAN_STAGE_TABS,
  planStage,
  stageFeatures,
  stageFor,
  newWaypointKind,
  type PlanStage,
} from '@/maps/outdoors/planStages'
import { addItemsToPlan, planFeatureItem, planItems, type PlanFeature } from '@/maps/outdoors/planLibrary'
import {
  AREA_KINDS,
  AREA_KIND_LABELS,
  ROUTE_KINDS,
  ROUTE_KIND_LABELS,
  WAYPOINT_KINDS,
  ACTIVITY_LABELS,
  AREA_COLORS,
  ROUTE_COLORS,
  WAYPOINT_COLORS,
  WAYPOINT_KIND_LABELS,
  createEmptyPlan,
  createWaypointId,
  decodeOutdoorsPlanToken,
  encodeOutdoorsPlanToken,
  MAX_PLAN_WAYPOINTS,
  MAX_VERTICES_PER_LINE,
  normalizeOutdoorsPlan,
  parseOutdoorsPlanFile,
  planFileName,
  planToGeoJson,
  roundCoordinate,
  serializeOutdoorsPlan,
  type AreaKind,
  type OutdoorsPlan,
  type PlanActivity,
  type PlanArea,
  type PlanRoute,
  type PlanWaypoint,
  type RouteKind,
  type WaypointKind,
} from '@/maps/outdoors/plan'

const OUTDOORS_CATALOG_URL = '/data/bc/outdoors/r2/pmtiles-catalog.json'
const WMU_SOURCE_LAYER = 'wildlife_management_units'
const WMU_ID_PROPERTY = 'managementUnitId'
const LOCAL_STORAGE_KEY = 'pgmaps.bc-outdoors-plan.v1'
/** Which base layers are on is a viewer's preference, not part of the plan they share. */
const BASE_LAYERS_STORAGE_KEY = 'pgmaps.bc-outdoors-layers.v1'

/** The source the dated imagery shows: also a viewer's preference. */
const DATED_FEED_STORAGE_KEY = 'pgmaps.bc-outdoors-imagery-feed.v1'

function readDatedFeedId(): string {
  try {
    return window.localStorage.getItem(DATED_FEED_STORAGE_KEY) ?? DEFAULT_DATED_FEED.id
  } catch {
    return DEFAULT_DATED_FEED.id
  }
}

function readBaseLayerChoices(): BaseLayerChoices {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(BASE_LAYERS_STORAGE_KEY) ?? 'null')
    if (typeof stored !== 'object' || stored == null) return DEFAULT_BASE_LAYERS
    const record = stored as Record<string, unknown>
    const choices = { ...DEFAULT_BASE_LAYERS }
    for (const key of BASE_LAYER_KEYS) choices[key] = record[key] === true
    return choices
  } catch {
    return DEFAULT_BASE_LAYERS
  }
}

/** What each data layer counts, for its status line. */
const LAYER_NOUNS: Record<DataLayerKey, [singular: string, plural: string]> = {
  huntZones: ['zone', 'zones'],
  forestRoads: ['road section', 'road sections'],
  rail: ['rail segment', 'rail segments'],
  cutblocks: ['cutblock', 'cutblocks'],
  openness: ['forest stand', 'forest stands'],
  campsites: ['recreation site', 'recreation sites'],
  launches: ['launch', 'launches'],
  lakeDepth: ['depth chart', 'depth charts'],
}

function layerStatusText(layer: DataLayerKey, status: LayerStatus | undefined, idle: string): string {
  if (!status) return idle
  const [singular, plural] = LAYER_NOUNS[layer]
  switch (status.state) {
    case 'zoom-in': {
      const zoom = LAYER_MIN_ZOOM[layer]
      return zoom != null ? `Zoom in to load (from zoom ${zoom})` : 'Zoom in to load'
    }
    case 'loading':
      return 'Loading…'
    case 'error':
      return `Could not load: ${status.message}`
    case 'ready': {
      if (status.count === 0) return `No ${plural} here`
      const counted = `${status.count.toLocaleString()} ${status.count === 1 ? singular : plural}`
      // Whole-province layers are not "in this view"; only say so for the ones that follow the map.
      // The view-bound layers read a little more than the view, so they count what is around it too.
      const where = layer === 'launches' || layer === 'campsites' ? 'in BC' : 'around this view'
      return status.truncated ? `${counted} shown; zoom in for all` : `${counted} ${where}`
    }
    default:
      return idle
  }
}

const CAMPSITE_LEGEND = SITE_STATUSES.map((status) => ({
  label: CAMP_STATUS_LABELS[status],
  color: SITE_STATUS_COLORS[status],
}))
const OPENNESS_LEGEND = (Object.keys(OPENNESS_LABELS) as Openness[]).map((openness) => ({
  label: OPENNESS_LABELS[openness],
  color: OPENNESS_COLORS[openness],
}))
const UNIT_COLOR = '#3b82f6'
const SELECTED_UNIT_COLOR = '#16a34a'

/** A row of legend swatches under a layer's switch. */
function LayerLegend({ items }: { items: ReadonlyArray<{ label: string; color: string }> }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 px-1 text-2xs text-muted-foreground">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1">
          <MapSwatch color={item.color} aria-hidden="true" />
          {item.label}
        </li>
      ))}
    </ul>
  )
}

function kindColorExpression(colors: Record<string, string>, fallback: string) {
  return ['match', ['get', 'kind'], ...Object.entries(colors).flat(), fallback]
}

const WAYPOINT_COLOR_EXPRESSION = kindColorExpression(WAYPOINT_COLORS, WAYPOINT_COLORS.note)
const AREA_COLOR_EXPRESSION = kindColorExpression(AREA_COLORS, AREA_COLORS.area)
const ROUTE_COLOR_EXPRESSION = kindColorExpression(ROUTE_COLORS, ROUTE_COLORS.route)

/** A vertex as the plan stores it: 5 decimals (~1 m). */
const roundVertex = ([lng, lat]: LngLat): LngLat => [roundCoordinate(lng), roundCoordinate(lat)]

/** A drawn route as the plan stores it: rounded, without repeats, within the per-line cap. */
function planLine(points: readonly LngLat[]): LngLat[] {
  const line: LngLat[] = []
  for (const point of points) {
    const next = roundVertex(point)
    const last = line[line.length - 1]
    if (!last || last[0] !== next[0] || last[1] !== next[1]) line.push(next)
  }
  return simplifyToBudget(line, MAX_VERTICES_PER_LINE)
}

/** Forest road sections as lines a route can snap to; junctions only where sections share a vertex or end. */
function forestRoadLines(collection: ForestRoadCollection | null): NetworkLine[] {
  if (!collection) return []
  const lines: NetworkLine[] = []
  for (const feature of collection.features) {
    const geometry = feature.geometry
    const parts =
      geometry?.type === 'LineString'
        ? [geometry.coordinates]
        : geometry?.type === 'MultiLineString'
          ? geometry.coordinates
          : []
    const name = feature.properties?.name || (feature.properties?.fsr ? 'Forest Service Road' : 'Forest road')
    for (const path of parts)
      if (path.length >= 2) lines.push({ path: path as LngLat[], name, direction: 0, tag: 'forest-road' })
  }
  return lines
}

type OutdoorsPmtilesCatalog = {
  storage?: { version?: string }
  sourceManifest?: { layers?: Array<{ id?: string; sourceLastModifiedAt?: string }> }
  archives?: Array<{ id?: string; publicUrl?: string }>
}

type WmuLayerInfo = {
  pmtilesUrl: string
  version: string | null
  sourceUpdated: string | null
}

type DrawMode = 'waypoint' | 'route' | 'area'
type SelectedFeature = { type: 'waypoint' | 'route' | 'area'; id: string } | null

const INPUT_CLASS =
  'h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'

const KIND_SELECT_CLASS =
  'h-7 rounded-md border border-border bg-background px-1.5 text-2xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'

const ICON_BUTTON_CLASS =
  'rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'

function loadStoredPlan(): OutdoorsPlan | null {
  try {
    const stored = window.localStorage.getItem(LOCAL_STORAGE_KEY)
    return stored ? normalizeOutdoorsPlan(JSON.parse(stored)) : null
  } catch {
    return null
  }
}

function planBounds(plan: OutdoorsPlan): [[number, number], [number, number]] | null {
  const lngs: number[] = []
  const lats: number[] = []
  const collect = ([lng, lat]: [number, number]) => {
    lngs.push(lng)
    lats.push(lat)
  }
  plan.waypoints.forEach((waypoint) => collect([waypoint.lng, waypoint.lat]))
  plan.routes.forEach((route) => route.coordinates.forEach(collect))
  plan.areas.forEach((area) => area.rings.forEach((ring) => ring.forEach(collect)))
  if (lngs.length === 0) return null
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ]
}

function coordinateBounds(coordinates: Array<[number, number]>): [[number, number], [number, number]] {
  const lngs = coordinates.map(([lng]) => lng)
  const lats = coordinates.map(([, lat]) => lat)
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ]
}

function boundsCenter([[west, south], [east, north]]: [[number, number], [number, number]]): [number, number] {
  return [(west + east) / 2, (south + north) / 2]
}

const coordinatesBox = (coordinates: Array<[number, number]>): [number, number, number, number] => {
  const [[west, south], [east, north]] = coordinateBounds(coordinates)
  return [west, south, east, north]
}

const NOTES_WIDTH = { width: 320 }
const coordinate = (value: number) => value.toFixed(5)

const WAYPOINT_COLUMNS = [
  textColumn<PlanWaypoint>('name', 'Name', (waypoint) => waypoint.name, { width: 220 }),
  textColumn<PlanWaypoint>('kind', 'Kind', (waypoint) => WAYPOINT_KIND_LABELS[waypoint.kind]),
  numberColumn<PlanWaypoint>('lat', 'Latitude', (waypoint) => waypoint.lat, { format: coordinate }),
  numberColumn<PlanWaypoint>('lng', 'Longitude', (waypoint) => waypoint.lng, { format: coordinate }),
  textColumn<PlanWaypoint>('notes', 'Notes', (waypoint) => waypoint.notes, NOTES_WIDTH),
]

const ROUTE_COLUMNS = [
  textColumn<PlanRoute>('name', 'Name', (route) => route.name, { width: 220 }),
  textColumn<PlanRoute>('kind', 'Kind', (route) => ROUTE_KIND_LABELS[route.kind]),
  numberColumn<PlanRoute>('vertices', 'Vertices', (route) => route.coordinates.length, { format: String }),
  textColumn<PlanRoute>('notes', 'Notes', (route) => route.notes, NOTES_WIDTH),
]

const AREA_COLUMNS = [
  textColumn<PlanArea>('name', 'Name', (area) => area.name, { width: 220 }),
  textColumn<PlanArea>('kind', 'Kind', (area) => AREA_KIND_LABELS[area.kind]),
  numberColumn<PlanArea>('vertices', 'Vertices', (area) => area.rings.flat().length, { format: String }),
  textColumn<PlanArea>('notes', 'Notes', (area) => area.notes, NOTES_WIDTH),
]

function importSummary(fileName: string, plan: OutdoorsPlan, skippedCount: number): string {
  const parts = [
    plan.waypoints.length && `${plan.waypoints.length} waypoints`,
    plan.routes.length && `${plan.routes.length} routes`,
    plan.areas.length && `${plan.areas.length} areas`,
  ].filter(Boolean)
  const skipped = skippedCount > 0 ? ` (${skippedCount} unsupported features skipped)` : ''
  return `Imported ${parts.join(', ')} from ${fileName}${skipped}`
}

/** Forwards map clicks to the active draw mode. */
function MapClickCapture({
  active,
  onMapClick,
}: {
  active: boolean
  onMapClick: (lngLat: { lng: number; lat: number }) => void
}) {
  const { map, isLoaded } = useMap()
  const activeRef = useRef(active)
  const onMapClickRef = useRef(onMapClick)

  useEffect(() => {
    activeRef.current = active
    if (map) map.getCanvas().style.cursor = active ? 'crosshair' : ''
  }, [active, map])

  useEffect(() => {
    onMapClickRef.current = onMapClick
  }, [onMapClick])

  useEffect(() => {
    if (!isLoaded || !map) return
    const handleClick = (event: MapLibreGL.MapMouseEvent) => {
      if (!activeRef.current) return
      onMapClickRef.current({ lng: event.lngLat.lng, lat: event.lngLat.lat })
    }
    map.on('click', handleClick)
    return () => {
      map.off('click', handleClick)
      map.getCanvas().style.cursor = ''
    }
  }, [isLoaded, map])

  return null
}

function FeatureRow({
  color,
  name,
  namePlaceholder,
  kind,
  kinds,
  kindLabels,
  detail,
  notes,
  selected,
  onNameChange,
  onKindChange,
  onNotesChange,
  onSelect,
  onZoom,
  onDelete,
  onSave,
  children,
}: {
  color: string
  name: string
  namePlaceholder: string
  kind: string
  kinds: readonly string[]
  kindLabels: Record<string, string>
  detail: string
  notes?: string
  selected: boolean
  onNameChange: (name: string) => void
  onKindChange: (kind: string) => void
  onNotesChange: (notes: string) => void
  onSelect: () => void
  onZoom: () => void
  onDelete: () => void
  /** Keep a copy in the personal library (docs/library-and-sharing.md). */
  onSave?: () => void
  /** More about this feature, while it is selected. */
  children?: ReactNode
}) {
  return (
    <li className={`rounded-md border p-2 ${selected ? 'border-primary/60 bg-accent/40' : 'border-border'}`}>
      <div className="flex items-center gap-1.5">
        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
        <input
          className={INPUT_CLASS}
          placeholder={namePlaceholder}
          value={name}
          onFocus={onSelect}
          onChange={(event) => onNameChange(event.target.value)}
        />
        <button type="button" onClick={onZoom} className={ICON_BUTTON_CLASS} title="Zoom to feature">
          <MapPin className="size-3.5" />
        </button>
        {onSave && (
          <button type="button" onClick={onSave} className={ICON_BUTTON_CLASS} title="Save to library">
            <BookmarkPlus className="size-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onDelete}
          className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-destructive"
          title="Delete feature"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <StyledSelect
          className={KIND_SELECT_CLASS}
          value={kind}
          aria-label="Feature kind"
          onChange={(event) => onKindChange(event.target.value)}
        >
          {kinds.map((option) => (
            <option key={option} value={option}>
              {kindLabels[option]}
            </option>
          ))}
        </StyledSelect>
        <span className="text-2xs tabular-nums text-muted-foreground">{detail}</span>
      </div>
      {selected && (
        <textarea
          className="mt-2 min-h-14 w-full rounded-md border border-border bg-background px-2 py-1.5 text-2xs leading-4 text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          placeholder="Verification, access, or field notes…"
          value={notes ?? ''}
          onChange={(event) => onNotesChange(event.target.value)}
        />
      )}
      {selected && children}
    </li>
  )
}

/** A view of everything a plan holds, for one that arrived without a view of its own. */
function viewportOf(plan: OutdoorsPlan): OutdoorsPlan['viewport'] {
  const bounds = planBounds(plan)
  if (!bounds) return undefined
  const [[west, south], [east, north]] = bounds
  const span = Math.max(east - west, (north - south) * 2, 0.02)
  return {
    center: [roundCoordinate((west + east) / 2), roundCoordinate((south + north) / 2)],
    zoom: Math.min(12, Math.round(Math.log2(360 / span) * 100) / 100),
  }
}

function DevOutdoors() {
  const [searchParams] = useSearchParams()
  const initialShareTokenValue = searchParams.get('s')
  const initialShareToken = useRef(initialShareTokenValue)
  const lastEncodedShareToken = useRef<string | null>(initialShareTokenValue)

  const [plan, setPlan] = useState<OutdoorsPlan>(() =>
    initialShareTokenValue ? createEmptyPlan() : (loadStoredPlan() ?? createEmptyPlan()),
  )
  const [planReady, setPlanReady] = useState(() => !initialShareTokenValue)
  const [activeStage, setActiveStage] = useState<PlanStage>(
    () => planStage(searchParams.get('stage'))?.id ?? PLAN_STAGES[0].id,
  )
  const [baseLayers, setBaseLayers] = useState<BaseLayerChoices>(readBaseLayerChoices)
  const [layerStatuses, setLayerStatuses] = useState<LayerStatuses>({})
  /** Forest road lines read for the view, which a route snaps to. */
  const [forestRoads, setForestRoads] = useState<ForestRoadCollection | null>(null)
  // The day is read once per visit, so the date limits cannot move while the page is open.
  const [datedFeedId, setDatedFeedId] = useState(readDatedFeedId)
  const datedFeed = imageryFeedById(datedFeedId) ?? DEFAULT_DATED_FEED
  const chooseDatedFeed = useCallback((id: string) => {
    setDatedFeedId(id)
    try {
      window.localStorage.setItem(DATED_FEED_STORAGE_KEY, id)
    } catch {
      // Private browsing or a full quota: the choice still holds for this visit.
    }
  }, [])
  const [zoneSpecies, setZoneSpecies] = useState<HuntZoneSpecies>('MOOSE')
  const handleLayerStatus = useCallback((layer: DataLayerKey, status: LayerStatus) => {
    setLayerStatuses((current) => ({ ...current, [layer]: status }))
  }, [])
  const setBaseLayer = useCallback((layer: BaseLayerKey, on?: boolean) => {
    setBaseLayers((current) => {
      const next = { ...current, [layer]: on ?? !current[layer] }
      try {
        window.localStorage.setItem(BASE_LAYERS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Private browsing or a full quota: the choice still holds for this visit.
      }
      return next
    })
  }, [])
  const toggleBaseLayer = useCallback((layer: BaseLayerKey) => setBaseLayer(layer), [setBaseLayer])
  const closeDated = useCallback(() => setBaseLayer('dated', false), [setBaseLayer])
  const [wmuLayer, setWmuLayer] = useState<WmuLayerInfo | null>(null)
  const [wmuLayerError, setWmuLayerError] = useState<string | null>(null)
  const [drawMode, setDrawMode] = useState<DrawMode | null>(null)
  const [draftVertices, setDraftVertices] = useState<Array<[number, number]>>([])
  const [selectedFeature, setSelectedFeature] = useState<SelectedFeature>(null)
  const clipboard = useClipboardText({ resetAfterMs: 2000, failureResetAfterMs: 2000 })
  const { copy, status: copyState } = clipboard
  const [shareFallback, setShareFallback] = useState('')
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [privacy] = useSharePrivacy()
  // What leaves this browser: the plan itself unless the person asked for a private copy.
  const outgoing = useMemo(() => privatePlan(plan, privacy), [plan, privacy])
  const [libraryShown, setLibraryShown] = useState<MapLibraryItem[]>([])
  // Download area for offline (docs/offline-packs.md, The web): the plan's routes are offered as corridors.
  const offlinePacks = useOfflinePacks()
  const offlineRoutes = useMemo(
    () => plan.routes.map((route) => ({ id: route.id, name: route.name, line: route.coordinates })),
    [plan.routes],
  )

  const mapRef = useRef<MapRef>(null)
  const drawModeRef = useRef(drawMode)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const viewportRef = useRef<{ center: [number, number]; zoom: number } | null>(null)
  const viewportCommitTimer = useRef<number | null>(null)

  useEffect(() => {
    drawModeRef.current = drawMode
  }, [drawMode])

  // Restore from a shared link; without one the state initializers above have
  // already loaded the local autosave.
  useEffect(() => {
    const token = initialShareToken.current
    if (!token) return
    let cancelled = false
    decodeOutdoorsPlanToken(token)
      .then((decoded) => {
        if (cancelled) return
        if (decoded) {
          // A private copy carries no view; open on what it does hold.
          setPlan(decoded.viewport ? decoded : { ...decoded, viewport: viewportOf(decoded) })
        } else {
          const stored = loadStoredPlan()
          if (stored) setPlan(stored)
          setStatusMessage('The shared link could not be read; starting from your last saved plan.')
        }
        setPlanReady(true)
      })
      .catch(() => {
        if (cancelled) return
        setPlanReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetchJson<OutdoorsPmtilesCatalog>(OUTDOORS_CATALOG_URL, controller.signal)
      .then((catalog) => {
        const regulatory = catalog.archives?.find((archive) => archive.id === 'regulatory')
        if (!regulatory?.publicUrl) throw new Error('No regulatory archive in the outdoors catalog')
        const wmuSource = catalog.sourceManifest?.layers?.find((layer) => layer.id === WMU_SOURCE_LAYER)
        setWmuLayer({
          pmtilesUrl: regulatory.publicUrl,
          version: catalog.storage?.version ?? null,
          sourceUpdated: wmuSource?.sourceLastModifiedAt?.slice(0, 10) ?? null,
        })
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setWmuLayerError(
          'Wildlife Management Unit tiles are unavailable. Run `npm run data:sync-from-bcdatamapper` to restore the outdoors catalog.',
        )
      })
    return () => controller.abort()
  }, [])

  // Keep the share URL and the local autosave in step with the plan.
  useEffect(() => {
    if (!planReady) return
    let cancelled = false
    try {
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(plan))
    } catch {
      // Autosave is best-effort; private browsing can reject writes.
    }
    const dropToken = () => {
      const url = new URL(window.location.href)
      if (url.searchParams.has('s')) {
        url.searchParams.delete('s')
        window.history.replaceState(null, '', url)
      }
      lastEncodedShareToken.current = null
    }
    if (isPrivate(privacy)) {
      // The address is a share too: copying it would hand over the whole plan. The autosave restores it here.
      dropToken()
      return
    }
    encodeOutdoorsPlanToken(plan)
      .then((token) => {
        if (cancelled || token === lastEncodedShareToken.current) return
        const url = new URL(window.location.href)
        url.searchParams.set('s', token)
        window.history.replaceState(null, '', url)
        lastEncodedShareToken.current = token
      })
      .catch(() => {
        if (cancelled) return
        // The plan has outgrown a link. Drop the stale token so the address
        // bar never shares an older version of the plan.
        dropToken()
      })
    return () => {
      cancelled = true
    }
  }, [plan, planReady, privacy])

  const commitViewportToPlan = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    setPlan((current) => {
      const previous = current.viewport
      if (
        previous &&
        previous.center[0] === viewport.center[0] &&
        previous.center[1] === viewport.center[1] &&
        previous.zoom === viewport.zoom
      ) {
        return current
      }
      return { ...current, viewport }
    })
  }, [])

  const handleViewportChange = useCallback(
    (next: { center: [number, number]; zoom: number }) => {
      viewportRef.current = {
        center: [roundCoordinate(next.center[0]), roundCoordinate(next.center[1])],
        zoom: Math.round(next.zoom * 100) / 100,
      }
      if (viewportCommitTimer.current != null) window.clearTimeout(viewportCommitTimer.current)
      viewportCommitTimer.current = window.setTimeout(commitViewportToPlan, 600)
    },
    [commitViewportToPlan],
  )

  useEffect(
    () => () => {
      if (viewportCommitTimer.current != null) window.clearTimeout(viewportCommitTimer.current)
    },
    [],
  )

  const handleWmuClick = useCallback((id: string, _event: unknown, properties: Record<string, unknown>) => {
    // A click that draws or edits a route never also adds or removes the unit under it.
    if (drawModeRef.current || routeEditingRef.current) return
    // A lake chart outranks the unit (its `pickPriority`), so clicking a lake for its chart never
    // reaches here and never adds or removes the unit beneath.
    setPlan((current) => {
      if (current.wmus.some((wmu) => wmu.id === id)) {
        return { ...current, wmus: current.wmus.filter((wmu) => wmu.id !== id) }
      }
      const name = typeof properties.boundaryName === 'string' ? properties.boundaryName : undefined
      return { ...current, wmus: [...current.wmus, { id, ...(name ? { name } : {}) }] }
    })
  }, [])

  // --- route tools (src/lib/routeTools, docs/route-tools.md) ---------------------------------

  const selectedRoute =
    selectedFeature?.type === 'route' ? (plan.routes.find((route) => route.id === selectedFeature.id) ?? null) : null
  const forestRoadNetworkLines = useMemo(() => forestRoadLines(forestRoads), [forestRoads])
  // A route snaps to the forest roads the map has read and to the plan's other routes, never to itself.
  const otherRouteLines = useMemo(
    () =>
      plan.routes
        .filter((route) => route.id !== selectedRoute?.id || drawMode === 'route')
        .map<NetworkLine>((route) => ({
          path: route.coordinates,
          name: route.name || ROUTE_KIND_LABELS[route.kind],
          direction: 0,
          tag: 'plan-route',
        })),
    [drawMode, plan.routes, selectedRoute?.id],
  )
  const snapSources = useMemo<SnapSource[]>(
    () => [
      { noun: 'forest road sections in view', lines: forestRoadNetworkLines },
      { noun: 'other plan routes', lines: otherRouteLines },
    ],
    [forestRoadNetworkLines, otherRouteLines],
  )
  const setRouteCoordinates = useCallback((id: string, coordinates: LngLat[]) => {
    setPlan((current) => ({
      ...current,
      routes: current.routes.map((route) => (route.id === id ? { ...route, coordinates } : route)),
    }))
  }, [])
  const routeEditor = useRouteEditor({
    route: selectedRoute,
    onChange: setRouteCoordinates,
    mapRef,
    snapSources,
    round: roundVertex,
    budget: MAX_VERTICES_PER_LINE,
    color: selectedRoute ? ROUTE_COLORS[selectedRoute.kind] : ROUTE_COLORS.route,
    layerOrder: PLAN_LAYER_ORDER + 5,
  })
  const routeEditingRef = useRef(false)
  const routeEditClickRef = useRef(routeEditor.onMapClick)
  const routeDraftPointRef = useRef(routeEditor.draftPoint)
  useEffect(() => {
    routeEditingRef.current = routeEditor.capturing
    routeEditClickRef.current = routeEditor.onMapClick
    routeDraftPointRef.current = routeEditor.draftPoint
  })

  // --- drawing ---------------------------------------------------------------

  const handleDrawClick = useCallback(
    (lngLat: { lng: number; lat: number }) => {
      const point: [number, number] = [roundCoordinate(lngLat.lng), roundCoordinate(lngLat.lat)]
      if (drawModeRef.current === 'waypoint') {
        const waypoint: PlanWaypoint = {
          id: createWaypointId(),
          name: '',
          kind: newWaypointKind(activeStage),
          lng: point[0],
          lat: point[1],
        }
        setPlan((current) => ({ ...current, waypoints: [...current.waypoints, waypoint] }))
        setSelectedFeature({ type: 'waypoint', id: waypoint.id })
        return
      }
      if (drawModeRef.current === 'route') {
        // Along mapped lines from the last point when snapping is on; otherwise where clicked.
        setDraftVertices((current) => routeDraftPointRef.current(current, [lngLat.lng, lngLat.lat]))
        return
      }
      if (drawModeRef.current) {
        setDraftVertices((current) => [...current, point])
        return
      }
      routeEditClickRef.current([lngLat.lng, lngLat.lat])
    },
    [activeStage],
  )

  const startDraw = useCallback((mode: DrawMode) => {
    setDrawMode((current) => (current === mode ? null : mode))
    setDraftVertices([])
  }, [])

  const cancelDraw = useCallback(() => {
    setDrawMode(null)
    setDraftVertices([])
  }, [])

  const finishDraft = useCallback(() => {
    const mode = drawModeRef.current
    if (mode === 'route' && draftVertices.length >= 2) {
      const route: PlanRoute = {
        id: createWaypointId(),
        name: '',
        kind: activeStage === 'access' ? 'access-route' : 'route',
        coordinates: planLine(draftVertices),
      }
      setPlan((current) => ({ ...current, routes: [...current.routes, route] }))
      setSelectedFeature({ type: 'route', id: route.id })
    } else if (mode === 'area' && draftVertices.length >= 3) {
      const area: PlanArea = {
        id: createWaypointId(),
        name: '',
        kind: activeStage === 'eligibility' ? 'hunt-area' : activeStage === 'access' ? 'closure' : 'area',
        rings: [[...draftVertices, draftVertices[0]]],
      }
      setPlan((current) => ({ ...current, areas: [...current.areas, area] }))
      setSelectedFeature({ type: 'area', id: area.id })
    }
    setDrawMode(null)
    setDraftVertices([])
  }, [activeStage, draftVertices])

  // Layer clicks pass through to the map while drawing; ignore them so a draw
  // click never also changes the selection.
  const selectFeature = useCallback((type: 'waypoint' | 'route' | 'area', id: string) => {
    if (drawModeRef.current || routeEditingRef.current) return
    setSelectedFeature({ type, id })
  }, [])

  // --- feature edits ---------------------------------------------------------

  const updateWaypoint = useCallback((id: string, patch: Partial<PlanWaypoint>) => {
    setPlan((current) => ({
      ...current,
      waypoints: current.waypoints.map((waypoint) => (waypoint.id === id ? { ...waypoint, ...patch } : waypoint)),
    }))
  }, [])

  const updateRoute = useCallback((id: string, patch: Partial<PlanRoute>) => {
    setPlan((current) => ({
      ...current,
      routes: current.routes.map((route) => (route.id === id ? { ...route, ...patch } : route)),
    }))
  }, [])

  const updateArea = useCallback((id: string, patch: Partial<PlanArea>) => {
    setPlan((current) => ({
      ...current,
      areas: current.areas.map((area) => (area.id === id ? { ...area, ...patch } : area)),
    }))
  }, [])

  const removeFeature = useCallback((type: 'waypoint' | 'route' | 'area', id: string) => {
    setPlan((current) => ({
      ...current,
      waypoints: type === 'waypoint' ? current.waypoints.filter((f) => f.id !== id) : current.waypoints,
      routes: type === 'route' ? current.routes.filter((f) => f.id !== id) : current.routes,
      areas: type === 'area' ? current.areas.filter((f) => f.id !== id) : current.areas,
    }))
    setSelectedFeature((current) => (current?.id === id ? null : current))
  }, [])

  const [pickedCampSite, setPickedCampSite] = useState<PickedCampSite | null>(null)
  const pickCampSite = useCallback((site: PickedCampSite) => {
    if (!drawModeRef.current && !routeEditingRef.current) setPickedCampSite(site)
  }, [])
  const addPickedCampSite = () => {
    if (!pickedCampSite) return
    if (plan.waypoints.length >= MAX_PLAN_WAYPOINTS) {
      setStatusMessage('The plan has reached the waypoint limit.')
      return
    }
    const waypoint: PlanWaypoint = {
      id: createWaypointId(),
      name: pickedCampSite.name,
      kind: pickedCampSite.sites > 0 ? 'camp' : 'site',
      lng: roundCoordinate(pickedCampSite.point[0]),
      lat: roundCoordinate(pickedCampSite.point[1]),
    }
    setPlan((current) => ({ ...current, waypoints: [...current.waypoints, waypoint] }))
    setActiveStage(stageFor[waypoint.kind])
    setSelectedFeature({ type: 'waypoint', id: waypoint.id })
    setPickedCampSite(null)
  }

  const zoomToWaypoint = useCallback((waypoint: PlanWaypoint) => {
    setSelectedFeature({ type: 'waypoint', id: waypoint.id })
    const map = mapRef.current
    if (!map) return
    map.flyTo({ center: [waypoint.lng, waypoint.lat], zoom: Math.max(map.getZoom(), 11) })
  }, [])

  const zoomToBounds = useCallback((bounds: [[number, number], [number, number]]) => {
    mapRef.current?.fitBounds(bounds, { padding: 80, maxZoom: 13 })
  }, [])

  // --- save & share ----------------------------------------------------------

  const handleCopyLink = useCallback(async () => {
    let generatedUrl = ''
    setShareFallback('')
    const copied = await copy(async () => {
      const token = await encodeOutdoorsPlanToken(outgoing.plan)
      const url = new URL(window.location.href)
      url.searchParams.set('s', token)
      if (!isPrivate(privacy)) {
        window.history.replaceState(null, '', url)
        lastEncodedShareToken.current = token
      }
      generatedUrl = url.toString()
      return generatedUrl
    })
    setStatusMessage(
      copied
        ? describeLeftOut(outgoing.left) || null
        : generatedUrl
          ? 'Clipboard access was unavailable. Copy the plan link below.'
          : 'This plan is too large for a link (drawn geometry adds up) — use Export plan instead.',
    )
    if (!copied && generatedUrl) setShareFallback(generatedUrl)
  }, [outgoing, privacy, copy])

  const handleExportPlan = useCallback(() => {
    downloadText(serializeOutdoorsPlan(outgoing.plan), planFileName(outgoing.plan, 'plan.json'), 'application/json')
    setStatusMessage(describeLeftOut(outgoing.left) || null)
  }, [outgoing])

  const handleExportGeoJson = useCallback(() => {
    downloadText(
      `${JSON.stringify(planToGeoJson(outgoing.plan), null, 2)}\n`,
      planFileName(outgoing.plan, 'geojson'),
      'application/geo+json',
    )
    setStatusMessage(describeLeftOut(outgoing.left) || null)
  }, [outgoing])

  const applyLoadedPlan = useCallback(
    (loaded: OutdoorsPlan) => {
      setPlan(loaded)
      setSelectedFeature(null)
      cancelDraw()
      const map = mapRef.current
      if (!map) return
      if (loaded.viewport) {
        map.jumpTo({ center: loaded.viewport.center, zoom: loaded.viewport.zoom })
      } else {
        const bounds = planBounds(loaded)
        if (bounds) map.fitBounds(bounds, { padding: 80, maxZoom: 12 })
      }
    },
    [cancelDraw],
  )

  const handleImportFile = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) return
      const result = parseOutdoorsPlanFile(await file.text())
      if (!result) {
        setStatusMessage(`Could not read ${file.name}: expected an exported plan or plan GeoJSON.`)
        return
      }
      applyLoadedPlan(result.plan)
      setStatusMessage(
        result.source === 'geojson'
          ? importSummary(file.name, result.plan, result.skippedCount)
          : `Loaded plan from ${file.name}`,
      )
    },
    [applyLoadedPlan],
  )

  const handleLoadSample = useCallback(async () => {
    try {
      const module = await import('@/maps/outdoors/sample-plan-mu-7-42.json')
      const sample = normalizeOutdoorsPlan(module.default)
      if (!sample) throw new Error('Invalid sample plan')
      applyLoadedPlan(sample)
      setStatusMessage(
        `Loaded the MU 7-42 sample: ${sample.waypoints.length} waypoints, ` +
          `${sample.routes.length} routes, and ${sample.areas.length} areas converted from a real planning KML.`,
      )
    } catch {
      setStatusMessage('The sample plan could not be loaded.')
    }
  }, [applyLoadedPlan])

  // --- personal library (docs/library-and-sharing.md) --------------------------

  const saveToLibrary = useCallback(async (feature: PlanFeature) => {
    try {
      const [result] = await webLibrary().save([planFeatureItem(feature)], { dedupe: true })
      setStatusMessage(result.existing ? 'Already in your library.' : 'Saved to your library.')
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'Could not save to the library.')
    }
  }, [])

  const saveWholePlan = useCallback(async () => {
    try {
      const library = webLibrary()
      const saved = await library.save(planItems(plan), { dedupe: true })
      const list = await library.createList(plan.name || 'Outdoors plan', { itemIds: saved.map((s) => s.item.id) })
      setStatusMessage(
        `Saved the plan to your library as the list “${list.name}” (${saved.length} ${saved.length === 1 ? 'item' : 'items'}).`,
      )
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'Could not save to the library.')
    }
  }, [plan])

  const showLibraryItems = useCallback((items: MapLibraryItem[]) => {
    setLibraryShown(items)
    const b = unionBounds(items.map((item) => geometryBounds(item.geometry)))
    if (b)
      mapRef.current?.fitBounds(
        [
          [b[0], b[1]],
          [b[2], b[3]],
        ],
        { padding: 80, maxZoom: 13 },
      )
  }, [])

  const handleNewPlan = useCallback(() => {
    setPlan(createEmptyPlan())
    setSelectedFeature(null)
    cancelDraw()
    setStatusMessage(null)
  }, [cancelDraw])

  // --- derived map data --------------------------------------------------------

  const wmuIds = useMemo(() => plan.wmus.map((wmu) => wmu.id), [plan.wmus])
  const activeStageInfo = planStage(activeStage) ?? PLAN_STAGES[0]
  const visibleWaypoints = useMemo(() => stageFeatures(plan.waypoints, activeStage), [activeStage, plan.waypoints])
  const visibleRoutes = useMemo(() => stageFeatures(plan.routes, activeStage), [activeStage, plan.routes])
  const visibleAreas = useMemo(() => stageFeatures(plan.areas, activeStage), [activeStage, plan.areas])

  // Only what this stage draws. A plan with nothing in it has no table to offer.
  const tableSources = useMemo(
    () =>
      visibleWaypoints.length + visibleRoutes.length + visibleAreas.length === 0
        ? []
        : [
            defineTableSource<PlanWaypoint>({
              id: 'waypoints',
              label: 'Waypoints',
              color: WAYPOINT_COLORS.site,
              shape: 'point',
              rows: visibleWaypoints,
              columns: WAYPOINT_COLUMNS,
              getRowId: (waypoint) => waypoint.id,
              getRowCenter: (waypoint) => [waypoint.lng, waypoint.lat],
            }),
            defineTableSource<PlanRoute>({
              id: 'routes',
              label: 'Routes',
              color: ROUTE_COLORS.corridor,
              shape: 'line',
              rows: visibleRoutes,
              columns: ROUTE_COLUMNS,
              getRowId: (route) => route.id,
              getRowCenter: (route) => boundsCenter(coordinateBounds(route.coordinates)),
              getRowBounds: (route) => coordinatesBox(route.coordinates),
            }),
            defineTableSource<PlanArea>({
              id: 'areas',
              label: 'Areas',
              color: AREA_COLORS['hunt-area'],
              shape: 'fill',
              rows: visibleAreas,
              columns: AREA_COLUMNS,
              getRowId: (area) => area.id,
              getRowCenter: (area) => boundsCenter(coordinateBounds(area.rings.flat())),
              getRowBounds: (area) => coordinatesBox(area.rings.flat()),
            }),
          ],
    [visibleAreas, visibleRoutes, visibleWaypoints],
  )
  // Rows select and zoom the way the sidebar's rows do. This page writes its share
  // token past the router, so a table write here would put an older token back.
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: selectedFeature?.id ?? null,
    onSelectRow: (row: PlanWaypoint | PlanRoute | PlanArea, source) => {
      if (source.id === 'waypoints') {
        zoomToWaypoint(row as PlanWaypoint)
      } else if (source.id === 'routes') {
        setSelectedFeature({ type: 'route', id: row.id })
        zoomToBounds(coordinateBounds((row as PlanRoute).coordinates))
      } else {
        setSelectedFeature({ type: 'area', id: row.id })
        zoomToBounds(coordinateBounds((row as PlanArea).rings.flat()))
      }
    },
    url: false,
    flyOnSelect: false,
  })

  const wmuFillColor = useMemo(
    () =>
      wmuIds.length > 0
        ? ['case', ['in', ['get', WMU_ID_PROPERTY], ['literal', wmuIds]], '#22c55e', '#3b82f6']
        : '#3b82f6',
    [wmuIds],
  )

  const wmuFillOpacity = useMemo(
    () => (wmuIds.length > 0 ? ['case', ['in', ['get', WMU_ID_PROPERTY], ['literal', wmuIds]], 0.28, 0.05] : 0.08),
    [wmuIds],
  )

  const waypointCollection = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: visibleWaypoints.map((waypoint) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [waypoint.lng, waypoint.lat] },
        properties: { id: waypoint.id, name: waypoint.name, kind: waypoint.kind },
      })),
    }),
    [visibleWaypoints],
  )

  const routeCollection = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: visibleRoutes.map((route) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: route.coordinates },
        properties: { id: route.id, name: route.name, kind: route.kind },
      })),
    }),
    [visibleRoutes],
  )

  const areaCollection = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: visibleAreas.map((area) => ({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: area.rings },
        properties: { id: area.id, name: area.name, kind: area.kind },
      })),
    }),
    [visibleAreas],
  )

  const draftCollection = useMemo<GeoJSON.FeatureCollection>(() => {
    const line = drawMode === 'area' && draftVertices.length >= 3 ? [...draftVertices, draftVertices[0]] : draftVertices
    return {
      type: 'FeatureCollection',
      features:
        line.length >= 2
          ? [
              {
                type: 'Feature',
                geometry: { type: 'LineString', coordinates: line },
                properties: { id: 'draft' },
              },
            ]
          : [],
    }
  }, [draftVertices, drawMode])

  const draftVertexCollection = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: draftVertices.map((point, index) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: point },
        properties: { id: `draft-${index}` },
      })),
    }),
    [draftVertices],
  )

  const wmuHoverHtml = useCallback(
    (properties: Record<string, unknown>) => {
      const id = typeof properties[WMU_ID_PROPERTY] === 'string' ? (properties[WMU_ID_PROPERTY] as string) : ''
      const inPlan = wmuIds.includes(id)
      return `<div class="rounded-md border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
        <div class="font-semibold">${escapeHtml(String(properties.boundaryName ?? id))}</div>
        <div class="mt-1 text-muted-foreground">${escapeHtml(String(properties.regionName ?? ''))} · GMZ ${escapeHtml(String(properties.gameManagementZoneId ?? '—'))}</div>
        <div class="mt-1 ${inPlan ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}">${inPlan ? 'In plan — click to remove' : 'Click to add to plan'}</div>
      </div>`
    },
    [wmuIds],
  )

  const waypointHoverHtml = useCallback((properties: Record<string, unknown>) => {
    const kind = properties.kind as WaypointKind
    return `<div class="rounded-md border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
      <div class="font-semibold">${escapeHtml(String(properties.name || 'Unnamed waypoint'))}</div>
      <div class="mt-1 text-muted-foreground">${escapeHtml(WAYPOINT_KIND_LABELS[kind] ?? 'Note')}</div>
    </div>`
  }, [])

  const areaHoverHtml = useCallback((properties: Record<string, unknown>) => {
    const kind = properties.kind as AreaKind
    return `<div class="rounded-md border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
      <div class="font-semibold">${escapeHtml(String(properties.name || 'Unnamed area'))}</div>
      <div class="mt-1 text-muted-foreground">${escapeHtml(AREA_KIND_LABELS[kind] ?? 'Area')}</div>
    </div>`
  }, [])

  const drawBanner = drawMode && (
    <div
      className="absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-md border border-border bg-background/95 px-3 py-1.5 text-xs font-medium text-foreground shadow-lg backdrop-blur"
      // Above the phone's sheet, which a tap on the map lowers to its peek.
      style={{ bottom: 'calc(var(--map-mobile-sheet-visible-height, 0px) + 1rem)' }}
    >
      {drawMode === 'waypoint' ? (
        <span>Click the map to drop a waypoint</span>
      ) : (
        <>
          <span>
            {drawMode === 'route' ? 'Route' : 'Area'}: {draftVertices.length}{' '}
            {draftVertices.length === 1 ? 'point' : 'points'} — click the map to add more
          </span>
          {drawMode === 'route' && (
            <Button
              type="button"
              variant={routeEditor.snap ? 'default' : 'outline'}
              size="xs"
              aria-pressed={routeEditor.snap}
              title={`Snaps to ${routeEditor.snapReach}`}
              onClick={routeEditor.toggleSnap}
            >
              <Magnet className="size-3" />
              Snap
            </Button>
          )}
          <Button
            type="button"
            size="2xs"
            disabled={drawMode === 'route' ? draftVertices.length < 2 : draftVertices.length < 3}
            onClick={finishDraft}
          >
            <Check className="size-3" />
            Finish
          </Button>
        </>
      )}
      <Button type="button" variant="ghost" size="2xs" onClick={cancelDraw}>
        <X className="size-3" />
        Cancel
      </Button>
    </div>
  )

  const legendGroups = [
    { title: 'Harvest age', items: baseLayers.cutblocks ? CUTBLOCK_CLASSES : [] },
    { title: 'Forest openness', items: baseLayers.openness ? OPENNESS_LEGEND : [] },
    { title: 'Lake depth', items: baseLayers.lakeDepth ? DEPTH_BANDS : [] },
  ].filter((group) => group.items.length)
  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      title="Outdoors planner"
      subtitle="Plan a hunt, share it as a link, or export it"
      titleClassName="text-base"
    >
      <div className="border-b border-border px-3 py-3">
        <TabBar
          label="Planning steps"
          value={activeStage}
          options={PLAN_STAGE_TABS}
          onChange={(stage) => {
            cancelDraw()
            setSelectedFeature(null)
            setActiveStage(stage)
            // Retain the latest encoded plan even when autosave has just changed the address bar.
            const url = new URL(window.location.href)
            url.searchParams.set('stage', stage)
            window.history.replaceState(window.history.state, '', url)
          }}
        />
        <p className="mt-2 text-xs font-semibold text-foreground">{activeStageInfo.title}</p>
        <p className="mt-0.5 text-2xs leading-4 text-muted-foreground">{activeStageInfo.description}</p>
        {activeStage !== 'field-plan' && (
          <InlineAlert tone="warning" className="mt-2 text-2xs leading-4">
            The blue WMU layer is authoritative. Imported and hand-drawn hunt areas, closures, routes, and access points
            remain planning references until checked against their official source.
          </InlineAlert>
        )}
      </div>

      {activeStage === 'eligibility' && (
        <>
          <SidebarSection title="Trip">
            <div className="space-y-2">
              <input
                className={INPUT_CLASS}
                placeholder="Trip name, e.g. Elk in MU 7-42"
                value={plan.name}
                onChange={(event) => setPlan((current) => ({ ...current, name: event.target.value }))}
              />
              <div className="grid grid-cols-2 gap-2">
                <StyledSelect
                  className={INPUT_CLASS}
                  value={plan.activity}
                  aria-label="Activity"
                  onChange={(event) =>
                    setPlan((current) => ({ ...current, activity: event.target.value as PlanActivity }))
                  }
                >
                  {Object.entries(ACTIVITY_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </StyledSelect>
                <input
                  className={INPUT_CLASS}
                  placeholder="Species, e.g. Elk"
                  value={plan.species}
                  onChange={(event) => setPlan((current) => ({ ...current, species: event.target.value }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  className={INPUT_CLASS}
                  type="date"
                  aria-label="Start date"
                  value={plan.startDate}
                  onChange={(event) => setPlan((current) => ({ ...current, startDate: event.target.value }))}
                />
                <input
                  className={INPUT_CLASS}
                  type="date"
                  aria-label="End date"
                  value={plan.endDate}
                  onChange={(event) => setPlan((current) => ({ ...current, endDate: event.target.value }))}
                />
              </div>
              <textarea
                className="min-h-16 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                placeholder="Notes — closures to verify, gear, access reminders…"
                value={plan.notes}
                onChange={(event) => setPlan((current) => ({ ...current, notes: event.target.value }))}
              />
            </div>
          </SidebarSection>

          <SidebarSection title="Management units">
            {wmuLayerError && <InlineAlert tone="warning">{wmuLayerError}</InlineAlert>}
            {plan.wmus.length === 0 ? (
              <p className="text-xs leading-5 text-muted-foreground">
                Click a Wildlife Management Unit on the map to add it to the plan.
              </p>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {plan.wmus.map((wmu) => (
                  <li key={wmu.id}>
                    <button
                      type="button"
                      onClick={() =>
                        setPlan((current) => ({
                          ...current,
                          wmus: current.wmus.filter((entry) => entry.id !== wmu.id),
                        }))
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-600/40 bg-emerald-500/10 px-2 py-1 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-300"
                      title="Remove from plan"
                    >
                      {wmu.name ?? `MU ${wmu.id}`}
                      <X className="size-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <UnitInfo units={plan.wmus} />
            {wmuLayer && (
              <p className="mt-3 text-2xs leading-4 text-muted-foreground">
                WMU boundaries: BC Data Catalogue snapshot
                {wmuLayer.sourceUpdated ? ` updated ${wmuLayer.sourceUpdated}` : ''}
                {wmuLayer.version ? ` (${wmuLayer.version})` : ''}. Always confirm season dates in the official BC
                hunting regulations before a trip.
              </p>
            )}
          </SidebarSection>
        </>
      )}

      {activeStage !== 'eligibility' && (
        <SidebarSection
          title={`${activeStage === 'access' ? 'Access points' : 'Field waypoints'}${visibleWaypoints.length > 0 ? ` (${visibleWaypoints.length})` : ''}`}
          actions={
            <Button
              type="button"
              variant={drawMode === 'waypoint' ? 'default' : 'outline'}
              size="xs"
              onClick={() => startDraw('waypoint')}
            >
              {drawMode === 'waypoint' ? <Crosshair className="size-3.5" /> : <Plus className="size-3.5" />}
              {drawMode === 'waypoint' ? 'Click map…' : 'Add'}
            </Button>
          }
        >
          {visibleWaypoints.length === 0 ? (
            <p className="text-xs leading-5 text-muted-foreground">
              Use <span className="font-medium text-foreground">Add</span>, then click the map to add
              {activeStage === 'access'
                ? ' launches, access points, recreation sites, and hazards.'
                : ' camps and personal notes.'}
            </p>
          ) : (
            <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {visibleWaypoints.map((waypoint) => (
                <FeatureRow
                  key={waypoint.id}
                  color={WAYPOINT_COLORS[waypoint.kind]}
                  name={waypoint.name}
                  namePlaceholder="Waypoint name"
                  kind={waypoint.kind}
                  kinds={WAYPOINT_KINDS}
                  kindLabels={WAYPOINT_KIND_LABELS}
                  detail={`${waypoint.lat.toFixed(5)}, ${waypoint.lng.toFixed(5)}`}
                  notes={waypoint.notes}
                  selected={selectedFeature?.type === 'waypoint' && selectedFeature.id === waypoint.id}
                  onNameChange={(name) => updateWaypoint(waypoint.id, { name })}
                  onKindChange={(kind) => updateWaypoint(waypoint.id, { kind: kind as WaypointKind })}
                  onNotesChange={(notes) => updateWaypoint(waypoint.id, { notes })}
                  onSelect={() => setSelectedFeature({ type: 'waypoint', id: waypoint.id })}
                  onZoom={() => zoomToWaypoint(waypoint)}
                  onDelete={() => removeFeature('waypoint', waypoint.id)}
                  onSave={() => saveToLibrary({ type: 'waypoint', feature: waypoint })}
                >
                  {waypoint.kind === 'camp' && <CampCheckPanel lng={waypoint.lng} lat={waypoint.lat} />}
                </FeatureRow>
              ))}
            </ul>
          )}
        </SidebarSection>
      )}

      {activeStage !== 'eligibility' && (
        <SidebarSection
          title={`${activeStage === 'access' ? 'Access routes' : 'Field routes'}${visibleRoutes.length > 0 ? ` (${visibleRoutes.length})` : ''}`}
          actions={
            <Button
              type="button"
              variant={drawMode === 'route' ? 'default' : 'outline'}
              size="xs"
              onClick={() => startDraw('route')}
            >
              <RouteIcon className="size-3.5" />
              {drawMode === 'route' ? 'Drawing…' : 'Draw'}
            </Button>
          }
        >
          {visibleRoutes.length === 0 ? (
            <p className="text-xs leading-5 text-muted-foreground">
              {activeStage === 'access'
                ? 'Draw candidate access routes, corridors, and river runs as lines on the map.'
                : 'Draw personal travel routes and range estimates as lines on the map.'}
            </p>
          ) : (
            <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {visibleRoutes.map((route) => (
                <FeatureRow
                  key={route.id}
                  color={ROUTE_COLORS[route.kind]}
                  name={route.name}
                  namePlaceholder="Route name"
                  kind={route.kind}
                  kinds={ROUTE_KINDS}
                  kindLabels={ROUTE_KIND_LABELS}
                  detail={`${route.coordinates.length} points`}
                  notes={route.notes}
                  selected={selectedFeature?.type === 'route' && selectedFeature.id === route.id}
                  onNameChange={(name) => updateRoute(route.id, { name })}
                  onKindChange={(kind) => updateRoute(route.id, { kind: kind as RouteKind })}
                  onNotesChange={(notes) => updateRoute(route.id, { notes })}
                  onSelect={() => setSelectedFeature({ type: 'route', id: route.id })}
                  onZoom={() => {
                    setSelectedFeature({ type: 'route', id: route.id })
                    zoomToBounds(coordinateBounds(route.coordinates))
                  }}
                  onDelete={() => removeFeature('route', route.id)}
                  onSave={() => saveToLibrary({ type: 'route', feature: route })}
                />
              ))}
            </ul>
          )}
        </SidebarSection>
      )}

      {activeStage !== 'eligibility' && routeEditor.panel && <RouteToolsPanel {...routeEditor.panel} />}

      <SidebarSection
        title={`${activeStage === 'eligibility' ? 'Hunt areas' : activeStage === 'access' ? 'Closures & water' : 'Field areas'}${visibleAreas.length > 0 ? ` (${visibleAreas.length})` : ''}`}
        actions={
          <Button
            type="button"
            variant={drawMode === 'area' ? 'default' : 'outline'}
            size="xs"
            onClick={() => startDraw('area')}
          >
            <Hexagon className="size-3.5" />
            {drawMode === 'area' ? 'Drawing…' : 'Draw'}
          </Button>
        }
      >
        {visibleAreas.length === 0 ? (
          <p className="text-xs leading-5 text-muted-foreground">
            Draw{' '}
            {activeStage === 'eligibility'
              ? 'a hunt area'
              : activeStage === 'access'
                ? 'a closure or water area'
                : 'a field area'}{' '}
            as a polygon — click at least three points, then Finish.
          </p>
        ) : (
          <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {visibleAreas.map((area) => (
              <FeatureRow
                key={area.id}
                color={AREA_COLORS[area.kind]}
                name={area.name}
                namePlaceholder="Area name"
                kind={area.kind}
                kinds={AREA_KINDS}
                kindLabels={AREA_KIND_LABELS}
                detail={`${area.rings[0].length - 1} points`}
                notes={area.notes}
                selected={selectedFeature?.type === 'area' && selectedFeature.id === area.id}
                onNameChange={(name) => updateArea(area.id, { name })}
                onKindChange={(kind) => updateArea(area.id, { kind: kind as AreaKind })}
                onNotesChange={(notes) => updateArea(area.id, { notes })}
                onSelect={() => setSelectedFeature({ type: 'area', id: area.id })}
                onZoom={() => {
                  setSelectedFeature({ type: 'area', id: area.id })
                  zoomToBounds(coordinateBounds(area.rings[0]))
                }}
                onDelete={() => removeFeature('area', area.id)}
                onSave={() => saveToLibrary({ type: 'area', feature: area })}
              />
            ))}
          </ul>
        )}
      </SidebarSection>

      <SidebarSection title="Map layers">
        <div className="space-y-1.5">
          <ToggleRow
            active={baseLayers.satellite}
            onClick={() => toggleBaseLayer('satellite')}
            icon={Satellite}
            label="Satellite imagery"
            description="Esri World Imagery; photo dates vary by place"
            tone="emerald"
          />
          <ToggleRow
            active={baseLayers.dated}
            onClick={() => toggleBaseLayer('dated')}
            icon={CalendarClock}
            label="Dated imagery"
            description={
              baseLayers.dated
                ? `${datedFeed.label}; step through its dates on the map`
                : 'Imagery by date, on a timeline'
            }
            tone="cyan"
          />
          {baseLayers.dated && (
            <div className="space-y-1 px-1">
              <StyledSelect
                className={INPUT_CLASS}
                value={datedFeed.id}
                aria-label="Dated imagery source"
                onChange={(event) => chooseDatedFeed(event.target.value)}
              >
                {IMAGERY_FEEDS.map((feed) => (
                  <option key={feed.id} value={feed.id}>
                    {feed.label}
                  </option>
                ))}
              </StyledSelect>
              <p className="text-2xs leading-4 text-muted-foreground">{datedFeed.description}</p>
            </div>
          )}
          <ToggleRow
            active={baseLayers.relief}
            onClick={() => toggleBaseLayer('relief')}
            icon={Mountain}
            label="Terrain relief"
            description="Hill shading from open elevation tiles"
            tone="amber"
          />
          <ToggleRow
            active={baseLayers.huntZones}
            onClick={() => toggleBaseLayer('huntZones')}
            icon={Target}
            label="Limited entry zones"
            description={
              baseLayers.huntZones
                ? layerStatusText('huntZones', layerStatuses.huntZones, 'Loading…')
                : 'Zones inside each unit, such as 7-25 A, B and C'
            }
            tone="rose"
          />
          {baseLayers.huntZones && (
            <div className="px-1">
              <StyledSelect
                className={INPUT_CLASS}
                value={zoneSpecies}
                aria-label="Species for limited entry zones"
                onChange={(event) => setZoneSpecies(event.target.value as HuntZoneSpecies)}
              >
                {HUNT_ZONE_SPECIES.map((species) => (
                  <option key={species} value={species}>
                    {titleCase(species)} zones
                  </option>
                ))}
              </StyledSelect>
            </div>
          )}
          <ToggleRow
            active={baseLayers.forestRoads}
            onClick={() => toggleBaseLayer('forestRoads')}
            icon={Truck}
            label="Forest roads"
            description={
              baseLayers.forestRoads
                ? layerStatusText('forestRoads', layerStatuses.forestRoads, 'Loading…')
                : `Forest Service Roads; permit roads from zoom ${ALL_ROADS_MIN_ZOOM}`
            }
            tone="orange"
          />
          <ToggleRow
            active={baseLayers.rail}
            onClick={() => toggleBaseLayer('rail')}
            icon={TrainTrack}
            label="Rail lines"
            description={
              baseLayers.rail
                ? layerStatusText('rail', layerStatuses.rail, 'Loading…')
                : 'Mapped track, with its recorded status'
            }
            tone="violet"
          />
          <ToggleRow
            active={baseLayers.cutblocks}
            onClick={() => toggleBaseLayer('cutblocks')}
            icon={Trees}
            label="Cutblocks"
            description={
              baseLayers.cutblocks
                ? layerStatusText('cutblocks', layerStatuses.cutblocks, 'Loading…')
                : 'Harvested areas, coloured by years since harvest ended'
            }
            tone="lime"
          />
          {baseLayers.cutblocks && <LayerLegend items={CUTBLOCK_CLASSES} />}
          <ToggleRow
            active={baseLayers.openness}
            onClick={() => toggleBaseLayer('openness')}
            icon={Eye}
            label="Sightlines (forest openness)"
            description={
              baseLayers.openness
                ? layerStatusText('openness', layerStatuses.openness, 'Loading…')
                : 'Open ground, regrowth and timber from the forest inventory'
            }
            tone="amber"
          />
          {baseLayers.openness && (
            <div className="space-y-1 px-1">
              <LayerLegend items={OPENNESS_LEGEND} />
              <p className="text-2xs leading-4 text-muted-foreground">
                A guess at how far you can see, from recorded crown closure and tree height. Yellow and pale green are
                the likeliest ground for long sightlines; orange is regrowth at eye height. Turn on Cutblocks to see how
                long ago each opening was logged.
              </p>
            </div>
          )}
          <ToggleRow
            active={baseLayers.campsites}
            onClick={() => toggleBaseLayer('campsites')}
            icon={Tent}
            label="Campsites and recreation sites"
            description={
              baseLayers.campsites
                ? layerStatusText('campsites', layerStatuses.campsites, 'Loading…')
                : 'Campsite counts, closure notices, access and facilities'
            }
            tone="green"
          />
          {baseLayers.campsites && (
            <div className="space-y-1.5 px-1">
              <LayerLegend items={CAMPSITE_LEGEND} />
              {pickedCampSite ? (
                <Button type="button" variant="outline" size="xs" onClick={addPickedCampSite}>
                  <Plus className="size-3.5" />
                  Add {pickedCampSite.name} to the plan
                </Button>
              ) : (
                <p className="text-2xs leading-4 text-muted-foreground">
                  Click a site for its record, and to add it to the plan. Provincial parks and private campgrounds are
                  not in it.
                </p>
              )}
            </div>
          )}
          <ToggleRow
            active={baseLayers.launches}
            onClick={() => toggleBaseLayer('launches')}
            icon={Anchor}
            label="Boat launches"
            description={
              baseLayers.launches
                ? layerStatusText('launches', layerStatuses.launches, 'Loading…')
                : 'Recreation sites with a launch, and coastal launches'
            }
            tone="teal"
          />
          <ToggleRow
            active={baseLayers.lakeDepth}
            onClick={() => toggleBaseLayer('lakeDepth')}
            icon={Waves}
            label="Lake depth charts"
            description={
              baseLayers.lakeDepth
                ? layerStatusText('lakeDepth', layerStatuses.lakeDepth, 'Loading…')
                : 'Surveyed lakes; click a lake for its chart'
            }
            tone="sky"
          />
          {baseLayers.lakeDepth && (
            <div className="space-y-1 px-1">
              <LayerLegend items={DEPTH_BANDS} />
              <p className="text-2xs leading-4 text-muted-foreground">
                Few lakes in BC have depth contours as map data, and those are coloured. Every other surveyed lake is
                outlined in pale blue: click it for its scanned depth chart, which opens in a new tab.
              </p>
            </div>
          )}
        </div>
        <p className="mt-2 flex gap-1.5 text-2xs leading-4 text-muted-foreground">
          <Layers className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          <span>
            These layers are provincial records, some decades old. A road or rail line shown here may be washed out,
            overgrown or gone, and a boat launch may no longer exist. Judge condition from the imagery, and confirm on
            the ground.
          </span>
        </p>
      </SidebarSection>

      <SidebarSection title="Library" subtitle="Your saved items, here and on every page with a library">
        <LibraryPanel
          near={plan.viewport?.center}
          onShow={(items) => showLibraryItems(items)}
          listAction={{
            label: 'Add to plan',
            onSelect: (list, items) => {
              const result = addItemsToPlan(plan, items)
              setPlan(result.plan)
              setLibraryShown([])
              setStatusMessage(
                `Added ${result.added} of “${list.name}” to the plan` +
                  (result.skipped ? `; ${result.skipped} were already in it or past the plan's limits.` : '.'),
              )
            },
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-3 w-full"
          disabled={plan.waypoints.length + plan.routes.length + plan.areas.length === 0}
          onClick={() => void saveWholePlan()}
        >
          <BookmarkPlus className="size-3.5" />
          Save this plan to the library as a list
        </Button>
      </SidebarSection>

      <SidebarSection title="Offline area" subtitle="Download an area’s terrain for use with no network">
        <OfflinePacksPanel packs={offlinePacks} routes={offlineRoutes} snapshots={['weather']} />
      </SidebarSection>

      <SidebarSection title="Save & share">
        <div className="mb-2">
          <SharePrivacyControl lines="routes" />
        </div>
        {shareFallback && (
          <input
            aria-label="Plan link for manual copying"
            readOnly
            value={shareFallback}
            onFocus={(event) => event.currentTarget.select()}
            className="mb-2 w-full rounded border border-input bg-background p-2 text-base md:text-xs"
          />
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" size="sm" disabled={copyState === 'pending'} onClick={handleCopyLink}>
            {copyState === 'copied' ? (
              <Check className="size-3.5" />
            ) : copyState === 'failed' ? (
              <Link2 className="size-3.5" />
            ) : (
              <Copy className="size-3.5" />
            )}
            {copyState === 'copied' ? 'Link copied' : 'Copy link'}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleExportPlan}>
            <Download className="size-3.5" />
            Export plan
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleExportGeoJson}>
            <FileJson className="size-3.5" />
            Export GeoJSON
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
            <FileUp className="size-3.5" />
            Import
          </Button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.geojson,application/json,application/geo+json"
          className="hidden"
          onChange={handleImportFile}
        />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={handleLoadSample}>
            <Sparkles className="size-3.5" />
            Load sample
          </Button>
          <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={handleNewPlan}>
            <RotateCcw className="size-3.5" />
            New plan
          </Button>
        </div>
        {statusMessage && (
          <p className="mt-2 rounded-md border border-border bg-muted/40 p-2 text-2xs leading-4 text-muted-foreground">
            {statusMessage}
          </p>
        )}
        <p className="mt-3 text-2xs leading-4 text-muted-foreground">
          {isPrivate(privacy)
            ? 'While Private copy is on, the address bar holds no plan: use Copy link. Your own plan stays saved here in full, and only Copy link and the exports leave things out.'
            : 'The link in the address bar carries waypoint-scale plans; geometry-heavy plans share via Export instead.'}{' '}
          Exported plan files reopen here via Import, and GeoJSON drops into QGIS, Caltopo, or Avenza. The sample is a
          real MU 7-42 planning map converted from KML.
        </p>
      </SidebarSection>
    </MapSidebarShell>
  )

  if (!planReady) {
    return <div className="h-full bg-background" />
  }

  return (
    <MapSectionLayout
      sidebar={sidebar}
      desktopSidebarWidth={380}
      mobileInitialSheetState="half"
      selectedFeatureMobilePeek={{
        title: 'Outdoors planner',
        subtitle: plan.name || 'Untitled trip',
      }}
      table={table}
    >
      <Map
        ref={mapRef}
        center={plan.viewport?.center ?? BC_CENTER}
        zoom={plan.viewport?.zoom ?? 5}
        onViewportChange={handleViewportChange}
        deferResize={table.deferResize}
        controls={<MapControls position="top-right" />}
      >
        <MapTableBridge table={table} />
        <MapLibraryLayer items={libraryShown} />
        <OfflinePacksMapLayer packs={offlinePacks} />
        {(wmuLayer || tableSources.length > 0 || legendGroups.length > 0) && (
          <MapLegendPanel
            title="Active layers"
            width="md"
            collapsible
            defaultCollapsed="mobile"
            contentClassName="space-y-2"
          >
            <LegendList>
              {wmuLayer && <LegendItem swatchShape="line" label="Management unit" color={UNIT_COLOR} />}
              {wmuLayer && wmuIds.length > 0 && (
                <LegendItem swatchShape="line" label="Selected unit" color={SELECTED_UNIT_COLOR} />
              )}
              {[...new Set(visibleWaypoints.map((row) => row.kind))].map((kind) => (
                <LegendItem key={`point-${kind}`} color={WAYPOINT_COLORS[kind]} label={WAYPOINT_KIND_LABELS[kind]} />
              ))}
              {[...new Set(visibleRoutes.map((row) => row.kind))].map((kind) => (
                <LegendItem
                  key={`route-${kind}`}
                  swatchShape="line"
                  color={ROUTE_COLORS[kind]}
                  label={ROUTE_KIND_LABELS[kind]}
                />
              ))}
              {[...new Set(visibleAreas.map((row) => row.kind))].map((kind) => (
                <LegendItem
                  key={`area-${kind}`}
                  swatchShape="square"
                  color={AREA_COLORS[kind]}
                  label={AREA_KIND_LABELS[kind]}
                />
              ))}
            </LegendList>
            {legendGroups.map((group) => (
              <MapLegendSection key={group.title} title={group.title}>
                {group.items.map((item) => (
                  <LegendItem key={item.label} color={item.color} swatchShape="square" label={item.label} />
                ))}
              </MapLegendSection>
            ))}
          </MapLegendPanel>
        )}
        <MapClickCapture active={drawMode != null || routeEditor.capturing} onMapClick={handleDrawClick} />
        <OutdoorsBaseLayers
          choices={baseLayers}
          datedFeed={datedFeed}
          onCloseDated={closeDated}
          zoneSpecies={zoneSpecies}
          onStatus={handleLayerStatus}
          onForestRoads={setForestRoads}
          onCampSite={pickCampSite}
        />
        {wmuLayer && (
          <MapPmtilesFillLayer
            url={wmuLayer.pmtilesUrl}
            sourceLayer={WMU_SOURCE_LAYER}
            idProperty={WMU_ID_PROPERTY}
            fillColor={wmuFillColor}
            fillOpacity={wmuFillOpacity}
            lineColor={UNIT_COLOR}
            lineWidth={0.8}
            lineOpacity={0.5}
            selectedIds={wmuIds}
            selectionColor={SELECTED_UNIT_COLOR}
            selectionWidth={2.5}
            onFeatureClick={handleWmuClick}
            hoverHtml={wmuHoverHtml}
          />
        )}
        <MapFillLayer
          data={areaCollection}
          layerOrder={PLAN_LAYER_ORDER + 0}
          fillColor={AREA_COLOR_EXPRESSION}
          fillOpacity={0.18}
          lineColor={AREA_COLOR_EXPRESSION}
          lineWidth={1.4}
          lineOpacity={0.85}
          idProperty="id"
          selectedId={selectedFeature?.type === 'area' ? selectedFeature.id : null}
          selectionColor="#111827"
          onFeatureClick={(id) => selectFeature('area', id)}
          hoverHtml={areaHoverHtml}
        />
        <MapLineLayer
          data={routeCollection}
          layerOrder={PLAN_LAYER_ORDER + 1}
          color={ROUTE_COLOR_EXPRESSION}
          width={2.2}
          opacity={0.85}
          idProperty="id"
          selectedId={selectedFeature?.type === 'route' ? selectedFeature.id : null}
          selectionColor="#111827"
          onFeatureClick={(id) => selectFeature('route', id)}
        />
        <MapLineLayer
          data={draftCollection}
          layerOrder={PLAN_LAYER_ORDER + 2}
          color="#111827"
          width={2}
          dashArray={[2, 1.5]}
          opacity={0.9}
        />
        <MapCircleLayer
          data={draftVertexCollection}
          layerOrder={PLAN_LAYER_ORDER + 3}
          color="#111827"
          radius={4}
          strokeColor="#ffffff"
          strokeWidth={1.2}
        />
        <MapCircleLayer
          data={waypointCollection}
          layerOrder={PLAN_LAYER_ORDER + 4}
          color={WAYPOINT_COLOR_EXPRESSION}
          radius={6}
          strokeColor="#ffffff"
          strokeWidth={1.5}
          idProperty="id"
          selectedId={selectedFeature?.type === 'waypoint' ? selectedFeature.id : null}
          selectionColor="#111827"
          onFeatureClick={(id) => selectFeature('waypoint', id)}
          hoverHtml={waypointHoverHtml}
        />
        {routeEditor.layers && <RouteEditLayers {...routeEditor.layers} />}
      </Map>
      {drawBanner}
      {activeStage !== 'eligibility' && routeEditor.panel?.editing && !drawMode && (
        <RouteEditBar {...routeEditor.panel} />
      )}
    </MapSectionLayout>
  )
}

export default DevOutdoors
