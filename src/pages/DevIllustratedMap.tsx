import { Fragment, lazy, Suspense, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Download, Globe, Layers, Map, Package, RotateCcw, ScanEye, Shapes, Trees, Waves } from 'lucide-react'

import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { Button } from '@/components/ui/button'
import { CheckboxField, NumberField, SelectField } from '@/components/ui/form-field'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { PicturePreview, ZoomablePreview } from '@/components/ui/picture-preview'
import { TabBar } from '@/components/ui/tab-bar'
import { MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { ToggleRow } from '@/components/ui/toggle-row'
import { withBase } from '@/lib/dataUrl'
import { downloadBlob, downloadText } from '@/lib/download'
import { buildPreviewSvg } from '@/lib/illustratedMap/preview'
import {
  buildElementSheetSvg,
  buildElementSvg,
  buildHatchSwatchSvg,
  buildIllustratedMapSvg,
  buildPatchHatchSwatchSvg,
  buildRidgeHatchSwatchSvg,
  DEFAULT_COMPOSITION_OPTIONS,
  DEFAULT_HATCH_OPTIONS,
  DEFAULT_PAGE8_HATCH_OPTIONS,
  DEFAULT_RIDGE_HATCH_OPTIONS,
  ELEMENT_CATALOG,
  type CompositionOptions,
  type HatchOptions,
  type PatchHatchStyleOptions,
} from '@/lib/illustratedMap'
import { ORGANIC_HATCH_LIMITS, PATCH_HATCH_LIMITS, RIDGE_HATCH_LIMITS } from '@pgmaps/geo-toolkit/patterns'
import {
  buildGeographicLandMaskSvg,
  buildGeographicMapSvg,
  DEFAULT_CHANNEL_GAP,
  DEFAULT_GEOGRAPHIC_OPTIONS,
  PAGE8_EDITION,
  withEdition,
  VANCOUVER_ISLAND_HIGHWAY_1,
  GEOGRAPHIC_MAP_INFO,
  type GeographicMapOptions,
  type HiddenRoadStretch,
} from '@/lib/illustratedMap/geographic'
import { geographicRequest, type DrawingRequest } from '@/lib/illustratedMap/drawing'
import { geographyPathsLoaded } from '@/lib/illustratedMap/geographyPaths'
import { loadGeographyPaths } from '@/lib/illustratedMap/geographyPathsLoad'
import { hatchRecipeFromSettings, type MapThemeMap } from '@/lib/illustratedMap/mapTheme'
import { MAP_PALETTE } from '@/lib/illustratedMap/layout'
import { MapPackageControls, MapPackageView, useMapPackages } from './dev-illustrated-map/MapPackages'
import MapThemePanel from './dev-illustrated-map/MapThemePanel'
import { draw, useDrawing, type DrawingJob, type DrawingState } from './dev-illustrated-map/useDrawing'
import { DEFAULT_LIVE_DETAIL, type LiveDetail } from './dev-illustrated-map/liveDetail'
import { LIVE_DENSITY_RANGE, DEFAULT_LIVE_DENSITY, type LiveDensityKind } from '@/lib/illustratedMap/liveDensity'
import { toggleLegend } from '@/lib/illustratedMap/liveLegend'
import { LIVE_ATLAS_SOURCES } from '@/lib/illustratedMap/liveAtlas'

type View = 'map' | 'live' | 'elements' | 'hatching' | 'compare' | 'packages'
type MapGeometry = 'geographic' | 'schematic'
type HatchCoverage = NonNullable<GeographicMapOptions['coverage']>
type HatchingPreview = 'pattern' | 'land-mask'
type HatchStyle = NonNullable<GeographicMapOptions['hatchStyle']>
type HatchEdge = NonNullable<GeographicMapOptions['hatchEdge']>
// The live map first, as a map page opens on its map; the drawing and its parts follow.
const VIEW_OPTIONS = [
  { value: 'live', label: 'Live map', icon: Globe },
  { value: 'map', label: 'Drawing', icon: Map },
  { value: 'elements', label: 'Elements', icon: Shapes },
  { value: 'hatching', label: 'Hatching', icon: Waves },
  { value: 'compare', label: 'Compare with page 8', icon: ScanEye },
  { value: 'packages', label: 'Map packages', icon: Package },
] satisfies { value: View; label: string; icon: typeof Map }[]
const VIEWS: View[] = VIEW_OPTIONS.map((option) => option.value)
const DEFAULT_VIEW: View = 'live'
/** A preview that fills the pane edge to edge, zoomed by a plain wheel as a map is. */
const FILL_CLASS = 'h-full min-h-0 rounded-none border-0'
// The map engine loads with its tab only.
const LiveHatchMap = lazy(() => import('./dev-illustrated-map/LiveHatchMap'))
/** The live map's own layers (`LiveDetail`), each a switch under *Map layers*. */
const LIVE_DETAILS: {
  id: Exclude<keyof LiveDetail, 'hatch' | 'density' | 'highways' | 'connections'>
  label: string
  description: string
  /** What its dial does, where it has one (`liveDensity.ts`). */
  dial?: { id: LiveDensityKind; description: string }
}[] = [
  {
    id: 'trees',
    label: 'Woods',
    description: 'Trees by the kind of forest that grows there, more at every zoom.',
    dial: { id: 'trees', description: 'How thick the woods stand.' },
  },
  {
    id: 'mountains',
    label: 'Mountains',
    description: 'Real summits, the tall and the named first, more as there is room.',
    dial: { id: 'mountains', description: 'How close together they stand. They keep to the ranges at any setting.' },
  },
  {
    id: 'rivers',
    label: 'Rivers',
    description: 'Freshwater Atlas streams of order 6 and up.',
    dial: { id: 'rivers', description: 'How soon the smaller rivers come in as you zoom.' },
  },
  { id: 'coast', label: 'Coast lines', description: 'Lines offshore that follow the shore.' },
  {
    id: 'names',
    label: 'More names',
    description: 'Seas, ranges, lakes, islands, towns and summits.',
    dial: { id: 'names', description: 'How many are named at a zoom, where there is room.' },
  },
  { id: 'shade', label: 'Relief in the hatch', description: 'Heavier strokes on slopes turned from the light.' },
]

const LAYERS = [
  { id: 'hatching', label: 'Forest hatching' },
  { id: 'roads', label: 'Highways and connections' },
  { id: 'symbols', label: 'Illustrations and markers' },
  { id: 'labels', label: 'Place names and title' },
] as const
const CATEGORY_LABELS = {
  illustration: 'Landscape and activities',
  navigation: 'Navigation and destinations',
  tree: 'Trees',
  drafting: 'Lines and drafting',
}
const REFERENCE = withBase('/illustrated-map/page8-reference.jpg')
const SVG_TYPE = 'image/svg+xml;charset=utf-8'

const EMPTY_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'
const EMPTY_SVG_URL = `data:${SVG_TYPE},${encodeURIComponent(EMPTY_SVG)}`

function useSvgUrl(svg: string) {
  const [url, setUrl] = useState(EMPTY_SVG_URL)
  useEffect(() => {
    const next = URL.createObjectURL(new Blob([buildPreviewSvg(svg || EMPTY_SVG)], { type: SVG_TYPE }))
    // Blob URLs are external resources: allocate only after commit and release
    // each previous preview, including React's development remount cycle.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [svg])
  return url
}

const PREVIEW_CLASS = 'min-h-[300px] sm:min-h-[460px] lg:h-[min(70vh,800px)]'

function SvgPreview({
  svg,
  title,
  resetKey,
  className = PREVIEW_CLASS,
}: {
  svg: string
  title: string
  resetKey: string
  className?: string
}) {
  const src = useSvgUrl(svg)
  return (
    <PicturePreview
      title={title}
      src={src}
      open={() => new Blob([svg], { type: SVG_TYPE })}
      resetKey={resetKey}
      className={className}
      wheel="zoom"
      stageClassName="bg-muted/40"
      toolbarStart={<span className="text-xs text-muted-foreground">Editable SVG</span>}
    />
  )
}

/** A drawing built in the worker: the last one stays up, faded, while the next is built. */
function DrawingPreview({
  state,
  title,
  resetKey,
  className = PREVIEW_CLASS,
}: {
  state: DrawingState
  title: string
  resetKey: string
  className?: string
}) {
  const { drawn, previewUrl, pending, error } = state
  return (
    <PicturePreview
      title={title}
      src={previewUrl ?? EMPTY_SVG_URL}
      open={drawn ? () => drawn.file : undefined}
      resetKey={resetKey}
      className={className}
      wheel="zoom"
      stageClassName={`bg-muted/40 transition-opacity duration-200 ${pending && drawn ? 'opacity-70' : ''}`}
      toolbarStart={
        <span className="text-xs text-muted-foreground" role="status">
          {error ? `Could not draw: ${error}` : !drawn ? 'Drawing…' : pending ? 'Updating…' : 'Editable SVG'}
        </span>
      }
    />
  )
}

/**
 * Whether the geography's large paths are here (`geographyPaths.ts`), loading them when `wanted`.
 * The drawing worker loads its own from the same cached asset; the page needs them only for the
 * live map and the land mask.
 */
function useGeographyPaths(wanted: boolean): { ready: boolean; error: string | null; retry: () => void } {
  const [answer, setAnswer] = useState<{ attempt: number; error: string | null } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const ready = geographyPathsLoaded()
  useEffect(() => {
    if (!wanted || geographyPathsLoaded()) return
    let live = true
    loadGeographyPaths().then(
      () => live && setAnswer({ attempt, error: null }),
      (error) => live && setAnswer({ attempt, error: error instanceof Error ? error.message : String(error) }),
    )
    return () => {
      live = false
    }
  }, [wanted, attempt])
  return {
    ready: ready || (answer?.attempt === attempt && answer.error === null),
    error: answer?.attempt === attempt ? answer.error : null,
    retry: () => setAttempt((n) => n + 1),
  }
}

export default function DevIllustratedMap() {
  // `?view=live` (or any tab) opens on that tab.
  const [view, setView] = useState<View>(() => {
    const asked = new URLSearchParams(window.location.search).get('view')
    return VIEWS.includes(asked as View) ? (asked as View) : DEFAULT_VIEW
  })
  // The tab is kept in the address, as other maps keep their view: a reload or a shared link
  // opens on it. Built on the address bar's own query, so nothing else in it is lost.
  const chooseView = (next: View) => {
    setView(next)
    const params = new URLSearchParams(window.location.search)
    if (next === DEFAULT_VIEW) params.delete('view')
    else params.set('view', next)
    const query = params.toString()
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
    )
  }
  const packages = useMapPackages(view === 'packages')
  const [geometry, setGeometry] = useState<MapGeometry>('geographic')
  const [coverage, setCoverage] = useState<HatchCoverage>(DEFAULT_GEOGRAPHIC_OPTIONS.coverage ?? 'coastal')
  const [page8Labels, setPage8Labels] = useState(false)
  const [lakes, setLakes] = useState(true)
  const [minIslandKm2, setMinIslandKm2] = useState(0)
  const [minLakeKm2, setMinLakeKm2] = useState(0)
  const deferredMinIslandKm2 = useDeferredValue(minIslandKm2)
  const deferredMinLakeKm2 = useDeferredValue(minLakeKm2)
  const landFilter = useMemo(
    () => ({ lakes, minIslandKm2: deferredMinIslandKm2, minLakeKm2: deferredMinLakeKm2 }),
    [lakes, deferredMinIslandKm2, deferredMinLakeKm2],
  )
  const [hiddenRoads, setHiddenRoads] = useState<readonly HiddenRoadStretch[]>([])
  const islandHighway = !hiddenRoads.some(
    (stretch) =>
      stretch.road === VANCOUVER_ISLAND_HIGHWAY_1.road && stretch.landmassOf === VANCOUVER_ISLAND_HIGHWAY_1.landmassOf,
  )
  const setIslandHighway = (shown: boolean) =>
    setHiddenRoads((previous) =>
      shown
        ? previous.filter(
            (stretch) =>
              stretch.road !== VANCOUVER_ISLAND_HIGHWAY_1.road ||
              stretch.landmassOf !== VANCOUVER_ISLAND_HIGHWAY_1.landmassOf,
          )
        : [...previous, VANCOUVER_ISLAND_HIGHWAY_1],
    )
  const [smallCapsCompass, setSmallCapsCompass] = useState(false)
  const compassLettering = smallCapsCompass ? ('smallcaps' as const) : undefined
  // A theme's fonts: place and region lettering outlined from them, the footer set in its body font.
  const [lettering, setLettering] = useState<GeographicMapOptions['lettering']>(undefined)
  // Clip paths instead of masks, as a theme may ask: the same look, and vectors in a printed PDF.
  const [vectorMasks, setVectorMasks] = useState(false)
  const labelSet = page8Labels ? ('page8' as const) : ('all' as const)
  const [hatchingPreview, setHatchingPreview] = useState<HatchingPreview>('pattern')
  const [hatch, setHatch] = useState<HatchOptions>({ ...DEFAULT_HATCH_OPTIONS })
  const deferredHatch = useDeferredValue(hatch)
  const [hatchStyle, setHatchStyle] = useState<HatchStyle>('ridge')
  const [hatchEdge, setHatchEdge] = useState<HatchEdge>('cut')
  const [channelGap, setChannelGap] = useState(DEFAULT_CHANNEL_GAP)
  const deferredChannelGap = useDeferredValue(channelGap)
  const [patchHatch, setPatchHatch] = useState<PatchHatchStyleOptions>({ ...DEFAULT_PAGE8_HATCH_OPTIONS })
  const deferredPatchHatch = useDeferredValue(patchHatch)
  const [ridgeHatch, setRidgeHatch] = useState<HatchOptions>({ ...DEFAULT_RIDGE_HATCH_OPTIONS })
  const deferredRidgeHatch = useDeferredValue(ridgeHatch)
  const [composition, setComposition] = useState<CompositionOptions>({ ...DEFAULT_COMPOSITION_OPTIONS })
  const [layers, setLayers] = useState({ hatching: true, roads: true, symbols: true, labels: true })
  // The live map's ground under the hatch; both off by default, the drawing has none.
  const [ground, setGround] = useState({ relief: false, grain: false })
  // What the live map brings in as it zooms; the drawing and its exports have none of it.
  const [detail, setDetail] = useState<LiveDetail>(DEFAULT_LIVE_DETAIL)
  const deferredDetail = useDeferredValue(detail)
  const [elementId, setElementId] = useState('all')
  const [overlay, setOverlay] = useState(50)
  const [comparisonMode, setComparisonMode] = useState('overlay')
  const [referenceFailed, setReferenceFailed] = useState(false)
  const isGeographic = geometry === 'geographic'
  const mapTitle = isGeographic ? 'Real geography with illustrated styling' : 'Schematic reference reconstruction'
  // The drawing is built only for the tabs that show it, in a worker (`useDrawing`): with the
  // patch style it takes about two seconds, which used to freeze the page on every change. A
  // download from another tab asks the worker for it then.
  // Hatching shows the drawing too, small, beside page 8 ("Compare at map scale").
  const drawsMap = view === 'map' || view === 'hatching' || view === 'compare'
  // The workshop's geographic settings as options: what the drawing is built from, and what the
  // Page 8 edition and a theme are applied over, so the three cannot drift apart.
  const geographicOptions = useMemo<GeographicMapOptions>(
    () => ({
      hatch,
      composition,
      layers,
      coverage,
      hatchStyle,
      patchHatch,
      ridgeHatch,
      // As the live map: the hatch runs on over alpine tops and valley floors.
      hatchGaps: 'filled',
      ...(hatchEdge === 'whole' ? { hatchEdge } : {}),
      channelGap,
      labelSet,
      lakes,
      minIslandKm2,
      minLakeKm2,
      hiddenRoads,
      compassLettering,
      lettering,
      vectorMasks,
    }),
    [
      hatch,
      composition,
      layers,
      coverage,
      hatchStyle,
      patchHatch,
      ridgeHatch,
      hatchEdge,
      channelGap,
      labelSet,
      lakes,
      minIslandKm2,
      minLakeKm2,
      hiddenRoads,
      compassLettering,
      lettering,
      vectorMasks,
    ],
  )
  const mapJob = useMemo<DrawingJob>(() => {
    if (geometry === 'schematic') {
      const options = { hatch, composition, layers }
      return { request: { kind: 'schematic', options }, build: () => buildIllustratedMapSvg(options) }
    }
    const options = geographicOptions
    return { request: geographicRequest(options), build: () => buildGeographicMapSvg(options) }
  }, [hatch, composition, layers, geometry, geographicOptions])
  const mapDrawing = useDrawing(drawsMap ? mapJob : null)
  const overlayJob = useMemo<DrawingJob | null>(() => {
    if (geometry !== 'schematic' || view !== 'compare' || comparisonMode !== 'overlay') return null
    const options = { hatch, composition, layers, transparentBackground: true }
    const request: DrawingRequest = { kind: 'schematic', options }
    return { request, build: () => buildIllustratedMapSvg(options) }
  }, [hatch, composition, layers, view, comparisonMode, geometry])
  const overlayDrawing = useDrawing(overlayJob)
  const [downloading, setDownloading] = useState(false)
  const patchStyle = isGeographic && hatchStyle === 'patch'
  const ridgeStyle = isGeographic && hatchStyle === 'ridge'
  const showsSwatch = view === 'hatching'
  const swatchSvg = useMemo(
    () =>
      !showsSwatch
        ? ''
        : patchStyle
          ? buildPatchHatchSwatchSvg(deferredPatchHatch)
          : ridgeStyle
            ? buildRidgeHatchSwatchSvg(deferredRidgeHatch)
            : buildHatchSwatchSvg(deferredHatch),
    [showsSwatch, patchStyle, ridgeStyle, deferredHatch, deferredPatchHatch, deferredRidgeHatch],
  )
  const showLandMask = isGeographic && view === 'hatching' && hatchingPreview === 'land-mask'
  const paths = useGeographyPaths(view === 'live' || showLandMask)
  const landMaskSvg = useMemo(
    () => (showLandMask && paths.ready ? buildGeographicLandMaskSvg() : ''),
    [showLandMask, paths.ready],
  )
  // The element sheet is built only while Elements is open (it is its preview and its download).
  const showsElements = view === 'elements'
  const element = ELEMENT_CATALOG.find((entry) => entry.id === elementId)
  const elementSvg = useMemo(
    () => (!showsElements ? '' : elementId === 'all' ? buildElementSheetSvg() : buildElementSvg(elementId)),
    [showsElements, elementId],
  )
  const currentSvg =
    view === 'elements' ? elementSvg : view === 'hatching' ? (showLandMask ? landMaskSvg : swatchSvg) : null
  const filename =
    view === 'elements'
      ? element
        ? `rainforest-${element.id}.svg`
        : 'rainforest-elements.svg'
      : view === 'hatching'
        ? showLandMask
          ? 'rainforest-geographic-land-mask.svg'
          : 'rainforest-hatching.svg'
        : isGeographic
          ? `rainforest-to-rockies-geographic${coverage === 'northern' ? '-northern' : coverage === 'page8' ? '-page8-coverage' : ''}${patchStyle ? '-page8' : ridgeStyle ? '-ridges' : ''}.svg`
          : 'rainforest-to-rockies-schematic.svg'
  // The live map's hatch reports its own tiles: kept as a yes/no and the last failure, so a page this
  // size re-renders when they change, not on every tile.
  const [hatchDrawing, setHatchDrawing] = useState(false)
  const [hatchError, setHatchError] = useState<string | null>(null)
  // The drawing's tabs follow the worker; the live map its hatch tiles; the swatch the deferred settings.
  const updating = drawsMap
    ? mapDrawing.pending || !mapDrawing.drawn
    : deferredHatch !== hatch ||
      deferredPatchHatch !== patchHatch ||
      deferredRidgeHatch !== ridgeHatch ||
      (view === 'live' && hatchDrawing)
  const download = async () => {
    if (currentSvg !== null) return downloadText(currentSvg, filename, SVG_TYPE)
    setDownloading(true)
    try {
      // The same settings as the preview share its build; otherwise the worker builds them now.
      downloadBlob((await draw(mapJob.request, mapJob.build)).file, filename)
    } finally {
      setDownloading(false)
    }
  }
  const activeHatch: HatchOptions = patchStyle ? patchHatch : ridgeStyle ? ridgeHatch : hatch
  const limits = patchStyle ? PATCH_HATCH_LIMITS : ridgeStyle ? RIDGE_HATCH_LIMITS : ORGANIC_HATCH_LIMITS
  const updateHatch = (key: keyof HatchOptions, value: number) =>
    patchStyle
      ? setPatchHatch((previous) => ({ ...previous, [key]: value }))
      : (ridgeStyle ? setRidgeHatch : setHatch)((previous) => ({ ...previous, [key]: value }))

  // The workshop's settings as a theme's hatch and map settings, and a theme applied to them.
  const currentTheme = () => ({
    hatch: hatchRecipeFromSettings(hatchStyle, hatch, patchHatch, MAP_PALETTE.hatch.toLowerCase(), ridgeHatch),
    map: {
      coverage,
      labelSet,
      channelGap,
      lakes,
      minIslandKm2,
      minLakeKm2,
      hiddenRoads: [...hiddenRoads],
      compassLettering: smallCapsCompass ? 'smallcaps' : 'badge',
      vectorMasks,
      ...(hatchEdge === 'whole' ? { hatchEdge } : {}),
    } satisfies MapThemeMap,
  })
  const applyTheme = (options: GeographicMapOptions) => {
    setGeometry('geographic')
    setCoverage(options.coverage ?? DEFAULT_GEOGRAPHIC_OPTIONS.coverage ?? 'coastal')
    setPage8Labels(options.labelSet === 'page8')
    setChannelGap(options.channelGap ?? 0)
    setLakes(options.lakes ?? true)
    setMinIslandKm2(options.minIslandKm2 ?? 0)
    setMinLakeKm2(options.minLakeKm2 ?? 0)
    setHiddenRoads(options.hiddenRoads ?? [])
    setSmallCapsCompass(options.compassLettering === 'smallcaps')
    setVectorMasks(options.vectorMasks ?? false)
    setHatchStyle(options.hatchStyle ?? 'contour')
    setHatchEdge(options.hatchEdge ?? 'cut')
    if (options.hatch) setHatch({ ...DEFAULT_HATCH_OPTIONS, ...options.hatch })
    if (options.patchHatch) setPatchHatch({ ...DEFAULT_PAGE8_HATCH_OPTIONS, ...options.patchHatch })
    if (options.ridgeHatch) setRidgeHatch({ ...DEFAULT_RIDGE_HATCH_OPTIONS, ...options.ridgeHatch })
    setLettering(options.lettering)
  }

  const viewLabel = VIEW_OPTIONS.find((option) => option.value === view)?.label ?? ''
  const downloadLabel = `Download ${view === 'elements' ? 'element' : view === 'hatching' ? (showLandMask ? 'land mask' : 'hatch') : 'map'} SVG`

  // What the open view adds to the controls: its own choices and notes.
  const viewControls =
    view === 'live' ? (
      <p className="text-xs leading-5 text-muted-foreground">
        The illustrated map on a live map of the whole province. The hatch grows as you zoom: each stroke parts in two
        and new ones come in between, so it keeps its texture at every scale. Woods, mountains, rivers and names come in
        round the drawing&rsquo;s own places and illustrations, which grow and shrink with the map. The Map layers
        switches apply here too. Real geography only.
      </p>
    ) : view === 'map' ? (
      <p className="text-xs leading-5 text-muted-foreground">
        The drawing as the SVG download writes it. Pinch, scroll or use the zoom buttons to look closer.
      </p>
    ) : view === 'elements' ? (
      <div className="space-y-3">
        <SelectField
          label="Inspect an element"
          value={elementId}
          onChange={(event) => setElementId(event.target.value)}
        >
          <option value="all">All elements — contact sheet</option>
          {Object.entries(CATEGORY_LABELS).map(([category, title]) => (
            <optgroup key={category} label={title}>
              {ELEMENT_CATALOG.filter((entry) => entry.category === category).map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.title}
                </option>
              ))}
            </optgroup>
          ))}
        </SelectField>
        {element && (
          <div>
            <h3 className="text-sm font-semibold">{element.title}</h3>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">{element.construction}</p>
          </div>
        )}
      </div>
    ) : view === 'hatching' ? (
      <div className="space-y-3">
        {isGeographic && (
          <SelectField
            label="Hatching preview"
            value={hatchingPreview}
            onChange={(event) => setHatchingPreview(event.target.value as HatchingPreview)}
          >
            <option value="pattern">Pattern swatch</option>
            <option value="land-mask">Geographic land mask</option>
          </SelectField>
        )}
        <p className="text-xs leading-5 text-muted-foreground">
          {showLandMask
            ? 'These geographic land shapes clip the hatching in all three coverage modes. Download the land mask SVG to inspect the boundary independently of the drawing.'
            : 'Change spacing to control density, band height to change stroke length, and curvature to change the flow. The map clips this pattern to the land; it does not turn the bands to follow the boundary.'}
        </p>
        <h3 className="text-sm font-semibold">Compare at map scale</h3>
        <p className="text-xs leading-5 text-muted-foreground">
          Fine strokes merge as the map gets smaller. Compare the overall density and flow in these small previews
          before judging the enlarged swatch.
        </p>
        <div className="grid min-w-0 grid-cols-2 gap-2">
          <PicturePreview
            title="Page 8 at map scale"
            src={REFERENCE}
            alt="Original page 8 map reduced to show the forest texture at map scale"
            className="h-44 min-h-0"
            toolbarStart={<span className="text-xs text-muted-foreground">Original</span>}
          />
          <PicturePreview
            title={isGeographic ? 'Geographic drawing at map scale' : 'Schematic drawing at map scale'}
            src={mapDrawing.previewUrl ?? EMPTY_SVG_URL}
            alt="Current reconstructed map reduced to show the forest texture at map scale"
            open={mapDrawing.drawn ? () => mapDrawing.drawn!.file : undefined}
            className="h-44 min-h-0"
            toolbarStart={<span className="text-xs text-muted-foreground">Drawing</span>}
          />
        </div>
      </div>
    ) : (
      <div className="space-y-3">
        {isGeographic ? (
          <p className="text-xs leading-5 text-muted-foreground">
            Page 8 is shown beside the geographic map as a style reference. Its schematic positions differ from the real
            coastline and roads, so the two views are compared side by side.
          </p>
        ) : (
          <SelectField
            label="Comparison mode"
            value={comparisonMode}
            onChange={(event) => setComparisonMode(event.target.value)}
          >
            <option value="overlay">Overlay reconstructed ink on page 8</option>
            <option value="side-by-side">Original and reconstruction side by side</option>
          </SelectField>
        )}
        {!isGeographic && comparisonMode === 'overlay' && (
          <NumericRangeField
            label="Reconstructed ink opacity"
            min={0}
            max={100}
            step={1}
            value={overlay}
            unit="%"
            description="0% shows page 8 alone. Increase the opacity to compare the reconstructed lines, symbols, and labels over the original."
            onChange={setOverlay}
          />
        )}
        {referenceFailed && (
          <p role="alert" className="text-sm text-danger">
            The page 8 reference image could not be loaded. The vector reconstruction is still available in the Map
            view.
          </p>
        )}
        <p className="text-xs leading-5 text-muted-foreground">
          The reference is the original raster extracted from the supplied guidelines. The download contains the
          reconstructed vector map only. Use the viewer&rsquo;s zoom to inspect individual details.
        </p>
      </div>
    )

  // A package is a map of its own: the drawing's settings have nothing to do with it.
  const sidebar =
    view === 'packages' ? (
      <MapSidebarShell
        title="Rainforest to Rockies"
        subtitle="Illustrated map workshop"
        icon={Trees}
        iconClassName="bg-emerald-800 text-white"
      >
        <SidebarSection title={viewLabel} icon={Package}>
          <MapPackageControls packages={packages} />
        </SidebarSection>
      </MapSidebarShell>
    ) : (
      <MapSidebarShell
        title="Rainforest to Rockies"
        subtitle="Illustrated map workshop"
        icon={Trees}
        iconClassName="bg-emerald-800 text-white"
      >
        <SidebarSection className="space-y-3">
          <p className="text-xs leading-5 text-muted-foreground">
            {isGeographic
              ? 'The page 8 illustration style on real coastlines and roads. Hatching is clipped to the land boundary, while trees and activity motifs remain decorative.'
              : 'A schematic reconstruction of Destination BC’s page 8 reference. Its positions are illustration coordinates. Curved-band hatching and constructed symbols keep the drawing editable.'}
          </p>
          <SelectField
            label="Map geometry"
            value={geometry}
            onChange={(event) => setGeometry(event.target.value as MapGeometry)}
          >
            <option value="geographic">Real geography</option>
            <option value="schematic">Schematic reference</option>
          </SelectField>
          <Button type="button" className="w-full" onClick={() => void download()} disabled={downloading}>
            <Download className="h-4 w-4" aria-hidden />
            {downloadLabel}
            {downloading ? '…' : ''}
          </Button>
        </SidebarSection>
        <SidebarSection title={viewLabel} icon={VIEW_OPTIONS.find((option) => option.value === view)?.icon}>
          {viewControls}
        </SidebarSection>
        {isGeographic && <MapThemePanel current={currentTheme} onApply={applyTheme} />}
        <SidebarSection title="Forest hatching" icon={Waves} className="space-y-4">
          <p className="text-xs leading-5 text-muted-foreground">
            Short strokes follow flowing bands, clipped to the land. The pattern keeps its own flow. Compare the texture
            at the full-map scale as well as enlarged.
          </p>
          {isGeographic && (
            <SelectField
              label="Hatch coverage"
              value={coverage}
              onChange={(event) => setCoverage(event.target.value as HatchCoverage)}
              description="Northern BC adds the reference's broad northwestern field. Page 8 hatches all of BC west and north of its journey region and leaves that region white, as the reference does. Every choice uses the same land mask; the hatch remains decorative."
            >
              <option value="coastal">Coastal style</option>
              <option value="northern">Northern BC · reference style</option>
              <option value="page8">Northern BC · page 8 (journey left white)</option>
              <option value="province">All BC land</option>
            </SelectField>
          )}
          {isGeographic && (
            <div className="flex flex-wrap items-center gap-3">
              <CheckboxField
                label="Page 8 labels only"
                checked={page8Labels}
                onCheckedChange={(checked) => setPage8Labels(checked === true)}
              />
              <CheckboxField label="Lakes" checked={lakes} onCheckedChange={(checked) => setLakes(checked === true)} />
              <CheckboxField
                label="Highway 1 on Vancouver Island"
                checked={islandHighway}
                onCheckedChange={(checked) => setIslandHighway(checked === true)}
              />
              <CheckboxField
                label="Compass BC in Small Caps"
                checked={smallCapsCompass}
                onCheckedChange={(checked) => setSmallCapsCompass(checked === true)}
              />
              <Button
                type="button"
                size="xs"
                variant="outline"
                // The whole preset, through the path a theme takes (vector clips for print included).
                onClick={() => applyTheme(withEdition(geographicOptions, { ...PAGE8_EDITION, hatchStyle: 'ridge' }))}
              >
                Page 8 edition
              </Button>
            </div>
          )}
          {isGeographic && (
            <SelectField
              label="Hatch style"
              value={hatchStyle}
              onChange={(event) => setHatchStyle(event.target.value as HatchStyle)}
              description="Ridges is the nearest to page 8 of the brand guidelines: rolling white lines that swell, pinch and stop, with every stroke running from one to the next. Patches draws the same page patch by patch, each leaning its own way. Continuous bands is the first version."
            >
              <option value="ridge">Page 8 · ridges</option>
              <option value="contour">Continuous bands</option>
              <option value="patch">Page 8 · patches</option>
            </SelectField>
          )}
          {view === 'live' && (
            <SelectField
              label="Hatch as the map zooms"
              value={detail.hatch}
              onChange={(event) =>
                setDetail((previous) => ({ ...previous, hatch: event.target.value as LiveDetail['hatch'] }))
              }
              description="Growing with the map, each stroke parts in two as you zoom in and new ones come in between, so nothing is ever redrawn. Redrawn at each zoom shows the drawing's own hatch, made again at every whole zoom level. The live map only."
            >
              <option value="grow">Grows with the map</option>
              <option value="tiles">Redrawn at each zoom</option>
            </SelectField>
          )}
          {isGeographic && coverage !== 'province' && (
            <SelectField
              label="Hatch edge"
              value={hatchEdge}
              onChange={(event) => setHatchEdge(event.target.value as HatchEdge)}
              description="Whole strokes keeps or leaves out each stroke by its middle, so the edge of the hatched region is made of whole strokes, as page 8 draws it. Cut at the line clips every stroke at the region's edge. The coastline cuts strokes either way."
            >
              <option value="cut">Cut at the line</option>
              <option value="whole">Whole strokes</option>
            </SelectField>
          )}
          {isGeographic && (
            <NumericRangeField
              label="Channel gap"
              value={channelGap}
              min={0}
              max={3}
              step={0.1}
              unit="px"
              description="Water kept along every shore, so channels narrower than a pixel at this scale still read: Vancouver Island stays apart from the mainland. 0 draws the coastline as it is."
              onChange={setChannelGap}
            />
          )}
          {isGeographic && (
            <NumericRangeField
              label="Smallest island"
              value={minIslandKm2}
              min={0}
              max={25}
              step={0.5}
              unit="km²"
              description="Islands smaller than this are left out of the land, its hatch and the channel gap. Most of the coast's 6,000 islets are under 1 km²: leaving them out clears the specks offshore."
              onChange={setMinIslandKm2}
            />
          )}
          {isGeographic && (
            <NumericRangeField
              label="Smallest lake"
              value={minLakeKm2}
              min={0}
              max={25}
              step={0.5}
              unit="km²"
              description="Lakes smaller than this are filled as land: no pin-holes in the hatch. 2 km² closes about 500 of BC's 1,150 lakes."
              onChange={setMinLakeKm2}
            />
          )}
          <NumericRangeField
            label="Stroke spacing"
            value={activeHatch.spacing}
            min={limits.spacing.min}
            max={limits.spacing.max}
            step={0.1}
            unit="px"
            onChange={(value) => updateHatch('spacing', value)}
          />
          <NumericRangeField
            label="Band height"
            value={activeHatch.bandHeight}
            min={limits.bandHeight.min}
            max={limits.bandHeight.max}
            step={0.5}
            unit="px"
            onChange={(value) => updateHatch('bandHeight', value)}
          />
          <NumericRangeField
            label="Stroke width"
            value={activeHatch.strokeWidth}
            min={0.3}
            max={2.4}
            step={0.05}
            unit="px"
            onChange={(value) => updateHatch('strokeWidth', value)}
          />
          <NumericRangeField
            label="Band curvature"
            value={activeHatch.curvature}
            min={0}
            max={24}
            step={0.5}
            onChange={(value) => updateHatch('curvature', value)}
          />
          {patchStyle && (
            <>
              <NumericRangeField
                label="Patch width"
                value={patchHatch.patchSize}
                min={PATCH_HATCH_LIMITS.patchSize.min}
                max={PATCH_HATCH_LIMITS.patchSize.max}
                step={5}
                unit="px"
                onChange={(patchSize) => setPatchHatch((previous) => ({ ...previous, patchSize }))}
              />
              <NumericRangeField
                label="Patch lean"
                value={patchHatch.lean}
                min={PATCH_HATCH_LIMITS.lean.min}
                max={PATCH_HATCH_LIMITS.lean.max}
                step={1}
                unit="°"
                onChange={(lean) => setPatchHatch((previous) => ({ ...previous, lean }))}
              />
              <SelectField
                label="Where patches meet"
                value={patchHatch.join === 0 ? 'cut' : 'join'}
                onChange={(event) =>
                  setPatchHatch((previous) => ({
                    ...previous,
                    join: event.target.value === 'join' ? undefined : 0,
                  }))
                }
                description="Joined (the default): a stroke the edge of a patch cuts joins the nearest cut stroke across the edge into one line, when the two run on nearly in line, so the patches meet with no stubs or gaps. Some joined lines are longer than one stroke. Cut: each patch keeps its own side of the stroke. Either way, two strokes whose ends touch are drawn as one curve."
              >
                <option value="cut">Strokes cut at the edge</option>
                <option value="join">Strokes joined across</option>
              </SelectField>
            </>
          )}
          <NumberField
            label="Pattern seed"
            value={activeHatch.seed}
            min={0}
            max={999999}
            step={1}
            precision={0}
            updateOn="commit"
            clampOn="commit"
            onValueChange={(value) => updateHatch('seed', value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => {
                if (patchStyle) setPatchHatch({ ...DEFAULT_PAGE8_HATCH_OPTIONS })
                else if (ridgeStyle) setRidgeHatch({ ...DEFAULT_RIDGE_HATCH_OPTIONS })
                else setHatch({ ...DEFAULT_HATCH_OPTIONS })
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              Reset hatching
            </Button>
            <span className="text-xs text-muted-foreground" role="status">
              {view === 'live'
                ? hatchError && !hatchDrawing
                  ? `Hatch: ${hatchError}`
                  : updating
                    ? 'Drawing hatch tiles…'
                    : 'Map current'
                : updating
                  ? 'Updating drawing…'
                  : 'Drawing current'}
            </span>
          </div>
        </SidebarSection>
        <SidebarSection title="Labels and overlaps" className="space-y-4">
          <NumericRangeField
            label="White label outline width"
            value={composition.labelHalo}
            min={0}
            max={5}
            step={0.2}
            unit="px"
            description="A white edge follows each letter where labels meet roads or hatching. Values are in drawing pixels."
            onChange={(labelHalo) => setComposition((previous) => ({ ...previous, labelHalo }))}
          />
          <CheckboxField
            label="Allow illustration overlap"
            checked={composition.allowIllustrationOverlap}
            onCheckedChange={(allowIllustrationOverlap) =>
              setComposition((previous) => ({ ...previous, allowIllustrationOverlap }))
            }
            description="Let drawings such as the bear cross the forest edge independently of the land-clipped hatching."
          />
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() =>
              setComposition((previous) => ({
                ...previous,
                labelHalo: DEFAULT_COMPOSITION_OPTIONS.labelHalo,
                allowIllustrationOverlap: DEFAULT_COMPOSITION_OPTIONS.allowIllustrationOverlap,
              }))
            }
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            Reset labels and overlaps
          </Button>
        </SidebarSection>
        <SidebarSection title="Map layers" icon={Layers} className="space-y-3">
          {LAYERS.map((layer) => (
            <ToggleRow
              key={layer.id}
              label={layer.label}
              active={layers[layer.id]}
              tone="primary"
              onClick={() => setLayers((previous) => ({ ...previous, [layer.id]: !previous[layer.id] }))}
            />
          ))}
          <p className="text-xs leading-5 text-muted-foreground">
            These choices apply to the map preview and its SVG export.
          </p>
          {view === 'live' && (
            <>
              <p className="pt-1 text-xs font-medium text-muted-foreground">Come in as you zoom, live map only</p>
              {LIVE_DETAILS.map((item) => (
                <Fragment key={item.id}>
                  <ToggleRow
                    label={item.label}
                    description={item.description}
                    active={detail[item.id]}
                    tone="primary"
                    onClick={() => setDetail((previous) => ({ ...previous, [item.id]: !previous[item.id] }))}
                  />
                  {item.dial && detail[item.id] && (
                    <NumericRangeField
                      label={`${item.label} density`}
                      className="px-1 pb-1"
                      headerClassName="text-xs font-medium"
                      value={detail.density[item.dial.id] * 100}
                      min={LIVE_DENSITY_RANGE.min * 100}
                      max={LIVE_DENSITY_RANGE.max * 100}
                      step={LIVE_DENSITY_RANGE.step * 100}
                      unit="%"
                      description={item.dial.description}
                      onChange={(value) =>
                        setDetail((previous) => ({
                          ...previous,
                          density: { ...previous.density, [item.dial!.id]: value / 100 },
                        }))
                      }
                    />
                  )}
                </Fragment>
              ))}
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => setDetail((previous) => ({ ...previous, density: DEFAULT_LIVE_DENSITY }))}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                Reset densities
              </Button>
              <p className="pt-1 text-xs font-medium text-muted-foreground">Under the hatch, live map only</p>
              <ToggleRow
                label="Relief"
                description="Faint hill shading from the open Terrarium elevation tiles, on the province only."
                active={ground.relief}
                tone="primary"
                onClick={() => setGround((previous) => ({ ...previous, relief: !previous.relief }))}
              />
              <ToggleRow
                label="Paper grain"
                description="Fine specks in the hatch's green, sharp at any zoom."
                active={ground.grain}
                tone="primary"
                onClick={() => setGround((previous) => ({ ...previous, grain: !previous.grain }))}
              />
            </>
          )}
        </SidebarSection>
        <SidebarSection title="How the drawing is made" className="space-y-2">
          <p className="text-xs leading-5 text-muted-foreground">
            {isGeographic
              ? 'Geographic land and highway data define the base map. Trees share a branch construction, and activity motifs are assembled from shapes and strokes. The Elements view explains each construction.'
              : 'Authored curves describe the schematic coastline and roads. Trees share a branch construction, and activity symbols are assembled from shapes and strokes. The Elements view explains each construction.'}
          </p>
          <p className="text-xs leading-5 text-muted-foreground">
            {isGeographic
              ? 'Page 8 is the style reference. Hatch coverage, trees and the decorative motifs are illustration choices, not mapped forest or activity locations; the live map stands its trees by forest zone.'
              : 'Page 8 is the visual reference. Compare proportions and placement there; the reconstructed drawing is an editable interpretation.'}
          </p>
          {isGeographic && (
            <>
              <p className="text-xs leading-5 text-muted-foreground">{GEOGRAPHIC_MAP_INFO.projection}</p>
              <p className="text-xs leading-5 text-muted-foreground">
                {(view === 'live'
                  ? [...GEOGRAPHIC_MAP_INFO.sources, ...LIVE_ATLAS_SOURCES]
                  : GEOGRAPHIC_MAP_INFO.sources
                ).map((source, index) => (
                  <span key={source.url}>
                    {index > 0 && ' · '}
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary underline-offset-2 hover:underline"
                    >
                      {source.title}
                    </a>
                  </span>
                ))}
              </p>
            </>
          )}
        </SidebarSection>
      </MapSidebarShell>
    )

  // The open view fills the map's pane, as a map page's map does.
  const pane =
    view === 'packages' ? (
      <MapPackageView packages={packages} />
    ) : view === 'live' ? (
      !paths.ready ? (
        <div className="p-4 text-sm text-muted-foreground" role="status">
          {paths.error ? (
            <>
              {paths.error}{' '}
              <button type="button" className="underline" onClick={paths.retry}>
                Retry
              </button>
            </>
          ) : (
            'Loading the map’s geography…'
          )}
        </div>
      ) : (
        <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Loading the map…</p>}>
          <LiveHatchMap
            className="h-full"
            onShowDrawing={() => chooseView('map')}
            onHatchStatus={(status) => {
              setHatchDrawing(status.drawing > 0)
              setHatchError(status.error)
            }}
            coverage={coverage}
            hatchStyle={hatchStyle}
            hatch={deferredHatch}
            patchHatch={deferredPatchHatch}
            ridgeHatch={deferredRidgeHatch}
            hatchEdge={hatchEdge}
            channelGap={deferredChannelGap}
            land={landFilter}
            layers={layers}
            ground={ground}
            detail={deferredDetail}
            legend={{
              switches: { layers, detail },
              onToggle: (id) => {
                const next = toggleLegend({ layers, detail }, id)
                setLayers(next.layers)
                setDetail(next.detail)
              },
              onShowSymbols: () => setLayers((previous) => ({ ...previous, symbols: true })),
            }}
            hiddenRoads={hiddenRoads}
            labelSet={labelSet}
            composition={composition}
            lettering={lettering}
          />
        </Suspense>
      )
    ) : view === 'map' ? (
      <DrawingPreview state={mapDrawing} title={mapTitle} resetKey={`map-${geometry}`} className={FILL_CLASS} />
    ) : view === 'elements' ? (
      <SvgPreview
        svg={elementSvg}
        title={element?.title ?? 'All reconstructed elements'}
        resetKey={elementId}
        className={FILL_CLASS}
      />
    ) : view === 'hatching' ? (
      <SvgPreview
        svg={showLandMask ? landMaskSvg : swatchSvg}
        title={showLandMask ? 'Geographic land mask' : 'Generated forest hatching'}
        resetKey={showLandMask ? 'land-mask' : 'hatching'}
        className={FILL_CLASS}
      />
    ) : !isGeographic && comparisonMode === 'overlay' ? (
      <ZoomablePreview
        title="Reference and reconstruction comparison"
        className={FILL_CLASS}
        wheel="zoom"
        toolbarStart={<span className="text-xs text-muted-foreground">Page 8 reference + reconstructed vectors</span>}
        stageClassName="bg-muted/40"
        resetKey="comparison"
      >
        <div className="grid h-full min-h-0 w-full grid-cols-1 grid-rows-1 place-items-center">
          <img
            src={REFERENCE}
            alt="Original raster map on page 8 of the Rainforest to Rockies guidelines"
            draggable={false}
            className="col-start-1 row-start-1 h-full min-h-0 w-full object-contain"
            onError={() => setReferenceFailed(true)}
          />
          <img
            src={overlayDrawing.previewUrl ?? EMPTY_SVG_URL}
            alt="Reconstructed vector map overlaid on the reference"
            draggable={false}
            className="col-start-1 row-start-1 h-full min-h-0 w-full object-contain"
            style={{ opacity: overlay / 100 }}
          />
        </div>
      </ZoomablePreview>
    ) : (
      <div className="grid h-full min-h-0 grid-cols-1 grid-rows-2 md:grid-cols-2 md:grid-rows-1">
        <PicturePreview
          title={isGeographic ? 'Page 8 style reference' : 'Original page 8 map'}
          src={REFERENCE}
          alt="Original raster map extracted from the supplied guidelines"
          className={`${FILL_CLASS} border-b md:border-b-0 md:border-r`}
          wheel="zoom"
          toolbarStart={<span className="text-xs text-muted-foreground">Original raster</span>}
        />
        <DrawingPreview
          state={mapDrawing}
          title={mapTitle}
          resetKey={`side-by-side-${geometry}`}
          className={FILL_CLASS}
        />
      </div>
    )

  return (
    <MapSectionLayout
      sidebar={sidebar}
      desktopSidebarWidth={340}
      mobileInitialSheetState="collapsed"
      mobilePeekTitle="Rainforest to Rockies"
      mobilePeekSubtitle={
        view === 'packages'
          ? viewLabel
          : `${viewLabel} · ${isGeographic ? (patchStyle ? 'Page 8 patches' : ridgeStyle ? 'Page 8 ridges' : 'Continuous bands') : 'Schematic'}${updating && drawsMap ? ' · updating' : ''}`
      }
    >
      <div className="absolute inset-0 flex flex-col bg-background">
        {/* On phones the navbar's floating title and search sit over the top of the pane. */}
        <div className="shrink-0 border-b bg-background px-2 pb-1.5 pt-[4.25rem] md:pt-1.5">
          <TabBar<View>
            value={view}
            onChange={chooseView}
            idPrefix="illustrated-map"
            label="Illustrated map views"
            options={VIEW_OPTIONS}
          />
        </div>
        <section
          role="tabpanel"
          id={`illustrated-map-panel-${view}`}
          aria-labelledby={`illustrated-map-tab-${view}`}
          className="relative min-h-0 flex-1"
        >
          {pane}
        </section>
      </div>
    </MapSectionLayout>
  )
}
