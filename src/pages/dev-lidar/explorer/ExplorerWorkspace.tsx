import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Camera, ChartNoAxesCombined, Download, Info, Share2, LoaderCircle, Trees } from 'lucide-react'
import type { PointSceneHandle } from '@pgmaps/geo-toolkit/visualizations/react'
import { Button } from '@/components/ui/button'
import { ActionMenu } from '@/components/ui/action-menu'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { StyledSelect } from '@/components/ui/form-field'
import { FullscreenButton, useElementFullscreen } from '@/components/ui/fullscreen-panel'
import { DatasetFrame, type DatasetMode } from './overview/frame/DatasetFrame'
import { DatasetOverview } from './overview/DatasetOverview'
import { QuickToolbar } from './overview/toolbar/QuickToolbar'
import { isRevelstoke, REVELSTOKE, SOURCE, LICENSE } from './overview/related/surveys'
import {
  ExtraView,
  isSeparate,
  isTool,
  readPanel,
  SceneToolPanel,
  supportsPanel,
  ViewSwitcher,
  type ExplorerView,
  type Panel,
  type SceneTool,
  type SeparateView,
} from './ExplorerViews'
import { LayersPanel } from './LayersPanel'
import { useRasterStack, type RasterKind } from './rasters/useRasterStack'
import { ExplorerBarSlot } from '../explorerBar'
import type { LocalSurvey } from './surveyFile'
import { useSurveyAttachment } from './useSurveyAttachment'
import { downloadBlob } from '@/lib/download'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useIsMobile } from '@/hooks/useIsMobile'
import { NAZKO, type Cloud } from './cloud'
import { SELECT } from './DisplayControls'
import { SceneCanvas } from './SceneCanvas'
import { ClosePanel, SceneStage } from './SceneStage'
import { sceneCsv } from './sceneExport'
import { OrthophotoDialog } from './overlays/OrthophotoDialog'
import { ViewFinder } from './ViewFinder'
import { comparisonProduct, type ViewChoice } from './viewChoices'
import { aboveHorizon } from './layerActions'
import type { LayerFocus } from './extras/rowFocus'
import type { BackdropKey } from './overlays/backdrop'
import { metricPatch } from './rasters/OverlayControls'
import type { TileActions } from './rasters/TileDetails'
import type { TileMetric } from './tileMetrics'
import { SEARCH, searchCode } from './split/found'
import { DEFAULT_PLOT, isSquare, PLOTS, usePlot } from './usePlot'
import { CANOPY, CANOPY_STYLE, num, plotId, tileStyle } from './viewState'
import { useSceneExtras } from './extras/useSceneExtras'
import { drawMarks, sceneMarks } from './tools/marks'
import { useNotes } from './tools/useNotes'
import { detailSource, releaseDetail } from './local/detail/source'
import { useScene } from './useScene'

import { plotSessions, type SavedPanel } from './panelSession'
import { focusSource } from './local/focus/source'

const SharePanel = lazy(() => import('./overview/share/SharePanel').then((m) => ({ default: m.SharePanel })))
const DownloadPanel = lazy(() =>
  import('./overview/download/DownloadPanel').then((m) => ({ default: m.DownloadPanel })),
)
const PlotFinder = lazy(() => import('./catalog/PlotFinder').then((m) => ({ default: m.PlotFinder })))
const FocusDialog = lazy(() => import('./local/focus/FocusDialog').then((m) => ({ default: m.FocusDialog })))
const OpenLocalPlot = lazy(() => import('./local/OpenLocalPlot').then((m) => ({ default: m.OpenLocalPlot })))

interface PlotChooser {
  plots: readonly string[]
  select: (id: string) => void
  attach: () => void
  detach?: () => void
  plotRef?: (node: HTMLButtonElement | null) => void
}
function PlotSelect({ id, select, plots, plotRef }: Omit<PlotChooser, 'attach' | 'detach'> & { id: string }) {
  return (
    <StyledSelect
      triggerRef={plotRef}
      aria-label="Forest plot"
      className={SELECT + ' w-full max-w-[186px] font-semibold sm:min-w-[165px]'}
      value={id}
      onValueChange={select}
    >
      {plots.map((plot) => (
        <option key={plot} value={plot}>
          {isRevelstoke(plot)
            ? 'Revelstoke · ' + (plot === '3792' ? 'Pre' : 'Post')
            : plot === NAZKO
              ? 'Nazko forest'
              : plot === 'local'
                ? 'Local point cloud'
                : (isSquare(plot) ? 'BC square ' : 'BC core ') + plot}
        </option>
      ))}
    </StyledSelect>
  )
}

function AboutPlot({ cloud, onClose }: { cloud: Cloud; onClose: () => void }) {
  const notices = typeof document !== 'undefined' && document.getElementById('lidar-software-notices')?.textContent
  return (
    <PanelDialog
      title={cloud.label}
      subtitle="LiDAR explorer · Data and controls"
      size="md"
      onOpenEffect={() => undefined}
      onClose={onClose}
      bodyClassName="space-y-4 text-sm leading-relaxed"
    >
      {cloud.local ? (
        <>
          <p>
            <strong>{num(cloud.ids.length)} displayed returns</strong> of {num(cloud.sourceCount)} in this local file.{' '}
            {cloud.local.potree
              ? cloud.local.potreeDepth
                ? 'Potree 2 · Levels 0–' + cloud.local.potreeDepth
                : 'Potree 2 · Root sample'
              : num(cloud.local.withheld) + ' were marked withheld. LAS format ' + cloud.local.format}{' '}
            · {cloud.crs ? 'EPSG:' + cloud.crs : 'Local metric frame'}.
          </p>
          <p>
            {cloud.local.normalized
              ? 'You identified Z as normalized height in metres.'
              : 'Source elevation is retained. The vertical coordinate for bins and sections starts at the lowest non-withheld Z of ' +
                num(cloud.local.originZ, 4) +
                ' m. This includes ground slope.'}
          </p>
          <p>
            {cloud.local.segments
              ? 'Segment IDs come from fields of the file.'
              : 'The file has no tree IDs. Tools → Find trees splits it in the browser.'}{' '}
            {cloud.local.rgbBits ? 'The recorded colour range was interpreted as ' + cloud.local.rgbBits + ' bit.' : ''}{' '}
            {cloud.local.potree
              ? cloud.local.potreeDepth
                ? 'Complete octree levels through ' +
                  cloud.local.potreeDepth +
                  ' are shown, excluding withheld returns.'
                : 'Only the root level is shown.'
              : cloud.local.copc
                ? 'The coarsest levels of the file are shown.'
                : 'A repeatable sample is used above 250,000 eligible returns.'}
            {detailSource(cloud) &&
              ' The other returns are read as you zoom in and drawn with these. Counts, filters, voxels, surfaces and exports use only the displayed returns above.'}
          </p>
          <p className="break-all text-xs text-muted-foreground">
            {cloud.local.potree ? 'Loaded data and coordinate interpretation fingerprint' : 'Source SHA-256'} ·{' '}
            {cloud.source}
          </p>
        </>
      ) : isRevelstoke(cloud.id) ? (
        <>
          <p>
            <strong>
              {REVELSTOKE[cloud.id].stage} · {REVELSTOKE[cloud.id].date}
            </strong>{' '}
            · Revelstoke Community Forest, BC. Showing {num(cloud.ids.length)} returns from the public viewer’s coarsest
            level of {num(cloud.sourceCount)}. XY uses NAD83 / UTM zone 11N. Z is normalized height in metres.
          </p>
          <p>
            These flights use different sampling fractions and intensity scales. The matching frames are for visual
            comparison. The samples alone cannot establish tree loss or the effect of thinning. Tree IDs are specific to
            each model and survey.
          </p>
          <p>
            The acquisition dates use UTC point times. The catalogue lists 8 May for the later flight, while the points
            place it on 10 May 2025.
          </p>
          <p>
            <a className="underline" href={SOURCE} target="_blank" rel="noreferrer">
              Liam Irwin · Original survey
            </a>{' '}
            ·{' '}
            <a className="underline" href={LICENSE} target="_blank" rel="noreferrer">
              CC BY 4.0
            </a>{' '}
            ·{' '}
            <a className="underline" href={REVELSTOKE[cloud.id].url} target="_blank" rel="noreferrer">
              3Dtrees dataset {cloud.id}
            </a>
            . Preview converted to local XY and 8-bit RGB, retaining numeric model predictions.
          </p>
        </>
      ) : cloud.tiles ? (
        <>
          <p>
            {cloud.detailTile ? (
              <>
                <strong>
                  Tile {cloud.detailTile} · {num(cloud.ids.length)} sampled returns.
                </strong>{' '}
                The detailed view retains four complete resolution levels in a single 20 × 20 m square. The whole-plot
                overview uses{' '}
              </>
            ) : null}
            <strong>199,717 unique returns</strong> from the two coarsest complete levels of a 20,327,256-point UAV scan
            of a beetle-disturbed forest near Nazko, British Columbia. The sample spans the full 100 × 100 m plot.
            Coarse levels favour spatial coverage and change point densities.
          </p>
          <p>
            The source Z is already normalized. Distance uses this height and BC Albers XY in metres. Ground slope is
            removed and small negative heights are retained. The source reports horizontal accuracy under 10 m.
          </p>
          <p>
            The 27 tile metrics come from the full processing run. Forestry volume here means occupied voxel space. The
            points and model groups represent a display sample. Numeric species IDs are experimental predictions with no
            verified local interpretation.
          </p>
          <p>
            Source — Liam A.K. Irwin,{' '}
            <a href="https://doi.org/10.5281/zenodo.16413742" className="underline" rel="noreferrer" target="_blank">
              Nazko beetle-disturbed natural forest, 5 October 2024
            </a>{' '}
            ·{' '}
            <a
              className="underline"
              rel="noreferrer"
              target="_blank"
              href="https://creativecommons.org/licenses/by/4.0/"
            >
              CC BY 4.0
            </a>
            .{' '}
            <a href="https://3dtrees.earth/map?dataset=3794" target="_blank" rel="noreferrer" className="underline">
              3Dtrees dataset 3794
            </a>{' '}
            supplied processed attributes and tile metrics. This local preview uses local XY, 8-bit RGB and a reduced
            point set.
          </p>
        </>
      ) : isSquare(cloud.id) ? (
        <>
          <p>
            <strong>{num(cloud.ids.length)} returns</strong> in a 50 × 50 m square of LiDAR BC tile 093G086, read from
            the point cloud that PGMaps publishes of it. Every return of the square is here. Local XY uses NAD83(CSRS) /
            UTM 10N. Source elevation remains in CGVD2013 metres.
          </p>
          <p>
            Heights are above ground that this browser fits to the returns marked as ground in the survey. No tree model
            was run here. Trees under “Found here” are an estimate made in this browser from the returns alone. Trees on
            the edge are cut off.
          </p>
        </>
      ) : (
        <>
          <p>
            <strong>{num(cloud.ids.length)} original returns</strong> from a 50 × 50 m analysis core in the PGMaps BC
            093G086 inventory. Local XY uses NAD83(CSRS) / UTM 10N. Height is normalized to terrain. Source elevation
            remains in CGVD2013 metres. Small negative residuals are retained.
          </p>
          <p>
            Each model has its own candidate labels. The same number across two models or plots can identify different
            groups. A return can have a class but no segment. Crown membership and predicted class require verification.
          </p>
          <p className="break-all text-xs text-muted-foreground">Source SHA-256 · {cloud.source}</p>
        </>
      )}
      <p>
        <strong>Surface and voxels</strong> use matching returns before the draw limit. Voxel heights use half-open
        bands from 0 m and exclude negative heights. Surface cells use all filtered heights. Empty cells stay blank. Use
        Tile metrics in the Raster menu, where available, for independently computed plot metrics.
      </p>
      <p>
        <strong>Camera</strong> · Canopy uses a 60° perspective at 1×. The six axis views, voxels and surface grids use
        orthographic projection. Measurements always use the 3D coordinates of the returns you click.
      </p>
      <p>
        <strong>Navigation</strong> · Drag to orbit, Shift + drag to pan and scroll to zoom. On a phone, pinch or pan
        with two fingers. Focus the scene and use arrow keys, Shift + arrows, + or −, Home or 1–6. N faces north. T
        opens the cross-section. D measures and B opens the clip box. Click to inspect a return or press Enter to
        inspect the centre. Escape closes a tool, then clears the pick.
      </p>
      <p>
        <strong>Tools</strong> · Measure a distance along several returns, an area, a height or an angle. The clip box
        keeps the returns inside or outside it, in every count and export. Find trees splits the returns round a click,
        or of the whole plot, into separate trees. It is an estimate made in this browser. Notes are pinned to returns,
        and the tour plays through them. They stay in this browser unless you save them to a file.
      </p>
      {notices && (
        <details className="border-t pt-3">
          <summary className="cursor-pointer font-medium">Software licenses</summary>
          <pre
            className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-xs"
            tabIndex={0}
            aria-label="Software licenses"
          >
            {notices}
          </pre>
        </details>
      )}
    </PanelDialog>
  )
}

interface ExploreProps extends PlotChooser {
  standalone: boolean
  cloud: Cloud
  initialHash: string
  survey?: LocalSurvey
  navigate: (hash: string) => void
  attachDetail: (ready: () => void) => void
}
/** Where the Layers panel has what older links and other panels call a view. */
const PANEL_ROWS = {
  rasters: 'rasters',
  tiles: 'tiles',
  counts: 'source',
  structure: 'branches',
  acquisition: 'scanner',
} as const

function linkedRow(panel: Panel | null, hash: string): LayerFocus | null {
  if (panel && panel in PANEL_ROWS) return PANEL_ROWS[panel as keyof typeof PANEL_ROWS]
  const p = new URLSearchParams(hash.slice(1, 2001))
  if (p.get('view') === 'tiles') return 'tiles'
  // These layers wait for a file, so a link to one has nothing to show until its row is open.
  return (['branches', 'scanner', 'occlusion'] as const).find((key) => p.get('with')?.split(',').includes(key)) ?? null
}

/** Layers of its own that the sample of one tile can have. Every other view covers the whole plot. */
const DETAIL_LAYERS: readonly ExplorerView[] = ['structure', 'acquisition', 'catalog']

/** The stacked sheet that shows what an older flat sheet did. */
const RASTER_KINDS: Partial<Record<BackdropKey, RasterKind>> = {
  dtm: 'terrain',
  dsm: 'surface',
  chm: 'canopy',
  tiles: 'tiles',
}

const hiddenPoints = { visible: false, colour: 'height', size: 2 } as const

function Explore({
  cloud,
  initialHash,
  select,
  plots,
  survey,
  navigate,
  attach,
  attachDetail,
  detach,
  plotRef,
  standalone,
}: ExploreProps) {
  const [start] = useState(() => {
    const candidate = readPanel(initialHash)
    return candidate && supportsPanel(candidate, cloud, plots) ? candidate : null
  })
  const [extra, setExtra] = useState<SeparateView | null>(isSeparate(start) ? start : null)
  const [tool, setTool] = useState<SceneTool | null>(isTool(start) ? start : null)
  const [findingPlots, setFindingPlots] = useState(start === 'catalog')
  const mobile = useIsMobile()
  const shortLandscape = useMediaQuery('(min-width: 540px) and (max-height: 500px)')
  // A side-by-side viewer needs 268 px of controls, a 12 px divider, 320 px of scene and 8 px of padding.
  const hasSplitWidth = useMediaQuery('(min-width: 608px)')
  const narrowLandscape = shortLandscape && !hasSplitWidth
  const [phonePanel, setPhonePanel] = useState<DatasetMode>(null)
  const [desktopPanel, setDesktopPanel] = useState<DatasetMode>('details')
  // Beside the dataset panel a docked list needs a wide window. On smaller ones it opens on request.
  const roomForLayers = useMediaQuery('(min-width: 1180px) and (min-height: 501px)')
  const [layers, setLayers] = useState(() => {
    const row = linkedRow(start, initialHash)
    return { open: row ? true : null, focus: { row, request: row ? 1 : 0 } }
  })
  const layersOpen = layers.open ?? roomForLayers
  const closeLayers = () => setLayers((now) => ({ ...now, open: false }))
  const panel = mobile ? phonePanel : desktopPanel
  const changePanel = mobile ? setPhonePanel : setDesktopPanel
  const [downloads, setDownloads] = useState(false)
  const [sessions] = useState(() => plotSessions(initialHash))
  const [sharing, setSharing] = useState<{ panel?: SavedPanel; code?: string } | null>(null)
  const [refining, setRefining] = useState<number | null>(null)
  const focus = useMemo(() => focusSource(cloud, survey), [cloud, survey])
  const [finding, setFinding] = useState<string | null>(() => {
    const params = new URLSearchParams(initialHash.slice(1, 2001))
    return params.get('find') === '1' ? (params.get('q') ?? '').slice(0, 120) : null
  })
  const [comparison, setComparison] = useState(() => ({ product: comparisonProduct(initialHash), request: 0 }))
  const c = useScene(cloud, initialHash, () => {
    if (mobile) setPhonePanel(null)
  })
  const notes = useNotes(c)
  const extras = useSceneExtras(cloud, initialHash)
  const [rastersWanted, setRastersWanted] = useState(false)
  const rasters = useRasterStack(
    cloud,
    initialHash,
    (layersOpen || rastersWanted) && !extra,
    cloud.id === NAZKO ? survey?.terrain : undefined,
  )
  // A metric chosen by name waits for the sheet that shows it.
  const [metricAsked, setMetricAsked] = useState<TileMetric | null>(null)
  if (metricAsked && rasters.ready) {
    setMetricAsked(null)
    rasters.update('tiles', metricPatch(cloud, metricAsked, 'fm'))
  }
  const closeTool = () => setTool(null)
  // A narrow window has room for one of these beside the scene. The other keeps its drafts until it returns.
  const toolShown = !!tool && (roomForLayers || !layersOpen)
  const openLayers = (row: LayerFocus | null) =>
    setLayers((now) => ({ open: true, focus: { row, request: now.focus.request + 1 } }))
  const canExport = extra === null
  const savedPanel: SavedPanel | null = extra === 'dates' ? extra : !extra && rasters.visible ? 'rasters' : null
  const startShare = () => {
    if (!savedPanel) return setSharing({})
    if (savedPanel === 'rasters') {
      const size = Math.max(1, Math.min(6, Math.round((c.s.size || 2) * 2) / 2))
      const colour = c.s.attribute === 'rgb' ? 'rgb' : 'height'
      const points = c.pointsShown || c.s.mode !== 'points' ? ({ visible: true, colour, size } as const) : hiddenPoints
      return setSharing({ panel: savedPanel, code: rasters.code(points) })
    }
    // Snapshot after the focused panel commits its most recent controls.
    const fallback = savedPanel === 'dates' ? '&product=' + comparison.product : ''
    setSharing({ panel: savedPanel, code: sessions[savedPanel].code ?? fallback })
  }
  const open = (view: ExplorerView | 'scene') => {
    setNotice('')
    if (mobile) setPhonePanel(null)
    setDownloads(false)
    if (view === 'scene') {
      setExtra(null)
      return
    }
    const primary = view === 'points' || view === 'surface' || view === 'voxels'
    if (cloud.detailTile && !primary && !isTool(view) && !DETAIL_LAYERS.includes(view)) {
      const retained = new URLSearchParams(c.share().slice(1))
      for (const key of [
        'detail',
        'return',
        'fit',
        'clip',
        'axis',
        'box',
        'width',
        'center',
        'segment',
        'mask',
        'h',
        'hidden',
        'assigned',
        'scale',
        'zoom',
        'dx',
        'dy',
      ])
        retained.delete(key)
      retained.set('tile', String(cloud.detailTile))
      if (view === 'tiles') retained.set('view', view)
      else retained.set('panel', view)
      navigate('#' + retained.toString())
      return
    }
    if (primary) {
      setExtra(null)
      c.updateMode(view)
      return
    }
    if (view === 'tiles') {
      setExtra(null)
      aboveHorizon(c)
      rasters.toggle('tiles', true)
      return openLayers('tiles')
    }
    if (!supportsPanel(view, cloud, plots)) return
    if (view === 'catalog') return setFindingPlots(true)
    if (isSeparate(view)) {
      notes.close()
      c.openCard(null)
      setExtra(view)
      return
    }
    setExtra(null)
    if (isTool(view)) {
      if (toolShown && tool === view) return closeTool()
      if (!roomForLayers) closeLayers()
      c.showPoints()
      if (view === 'section' && !c.s.filters.section) c.changeSection('y')
      setTool(view)
      return
    }
    if (view === 'rasters') {
      if (!rasters.visible) rasters.showDefaults()
      aboveHorizon(c)
    }
    if (view === 'counts') extras.source.show(true)
    openLayers(PANEL_ROWS[view])
  }
  const choose = (entry: ViewChoice) => {
    setFinding(null)
    const product = entry.product
    if (product) setComparison((prev) => ({ product, request: prev.request + 1 }))
    if (cloud.detailTile && entry.metric) {
      navigate(
        '#plot=nazko&view=tiles&tile=' + cloud.detailTile + '&metric=' + entry.metric + '&compare=' + c.s.compare,
      )
      return
    }
    open(entry.view)
    if (entry.preset === 'canopy') {
      c.goToAttribute('height')
      c.patch({
        ...CANOPY_STYLE,
        hidePoints: false,
        light: false,
        snow: false,
        reverse: false,
        size: 0,
        fill: false,
        outline: false,
        scale: null,
      })
      c.setCamera(CANOPY)
      return
    }
    if (entry.photo) {
      c.setPhotoOpen(true)
      return
    }
    if (entry.attribute) c.goToAttribute(entry.attribute, entry.model)
    if (entry.field) c.patch({ surface: entry.field, minimum: 1, scale: null, flat: false })
    if (entry.metric) setMetricAsked(entry.metric)
    const kind = entry.sheet && RASTER_KINDS[entry.sheet]
    if (kind && rasters.kinds.includes(kind)) {
      aboveHorizon(c)
      rasters.toggle(kind, true)
      openLayers('rasters')
    } else if (entry.sheet) {
      aboveHorizon(c)
      c.patch({ sheet: entry.sheet, hidePoints: false })
    }
    if (entry.view === 'points' && !entry.attribute && !entry.sheet) c.patch({ hidePoints: false })
  }
  const [info, setInfo] = useState(false)
  const [notice, setNotice] = useState('')
  const scene = useRef<PointSceneHandle>(null)
  const { ref, fullscreen, toggle } = useElementFullscreen<HTMLElement>()
  const { s } = c
  const needsSurvey = cloud.id === NAZKO && !cloud.detailTile && !focus
  const openTile = (tile: number) =>
    navigate(
      '#' +
        new URLSearchParams({
          plot: 'nazko',
          detail: String(tile),
          tile: String(tile),
          fit: '1',
          model: tileStyle(s).model,
          color: tileStyle(s).attribute,
          metric: s.metric,
          compare: s.compare,
          ...(s.tileRange ? { tileRange: s.tileRange.join(',') } : {}),
        }).toString(),
    )
  const tileActions: TileActions = {
    showReturns: c.showTile,
    detail: cloud.id === NAZKO && survey?.tiles ? openTile : undefined,
    attach: cloud.id === NAZKO && !survey?.tiles ? () => attachDetail(() => undefined) : undefined,
  }
  const canCapture = !extra && (!panel || !(mobile || narrowLandscape))
  const download = async (type: 'image' | 'csv') => {
    setNotice('')
    try {
      if (type === 'image') {
        if (!scene.current) throw Error('No 3D scene is available')
        const picture = await scene.current.capture()
        const marked = await drawMarks(
          picture,
          sceneMarks(c.measure, notes.stops, c.card === 'trees' ? c.trees.ring : null),
          (at) => scene.current?.project(at, true) ?? null,
          notes.stage.current?.clientWidth ?? 1,
        )
        const { source } = extras
        downloadBlob(source.visible ? await source.annotate(marked) : marked, cloud.id + '-' + s.mode + '.png')
      } else downloadBlob(sceneCsv(c), cloud.id + '-' + s.mode + '.csv')
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Download failed')
    }
  }
  const link = () => {
    const url = new URL(window.location.href)
    // One panel fits in a link. Visible rasters need their settings, and a section keeps its band either way.
    const named = extra ?? (rasters.visible ? 'rasters' : tool)
    url.hash = c.share() + (extra ? '' : extras.code) + (named ? '&panel=' + named : '')
    return url.href
  }
  return (
    <main
      ref={ref}
      data-fullscreen={fullscreen || undefined}
      aria-label="LiDAR scene explorer"
      className={
        'lidar-explorer flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background text-foreground accent-teal-600 ' +
        (fullscreen ? 'fixed inset-0 z-[100] h-dvh' : 'relative')
      }
    >
      <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-2 py-1.5 sm:px-3">
        <ExplorerBarSlot plot={cloud.id} />
        <div className="lidar-plot flex min-w-0 flex-[1_1_170px] items-center gap-2 lg:flex-none">
          <Trees className="hidden size-5 shrink-0 text-teal-700 dark:text-teal-300 sm:block" />
          <h1 className="sr-only">LiDAR explorer</h1>
          <PlotSelect id={cloud.id} select={select} plots={plots} plotRef={plotRef} />
          <span className="hidden whitespace-nowrap border-l pl-3 text-[11px] leading-4 text-muted-foreground xl:block">
            <strong className="block text-xs font-medium text-foreground">{num(cloud.ids.length)} returns</strong>
            {cloud.local
              ? 'Local file · ' + num(cloud.sourceCount) + ' source'
              : cloud.detailTile
                ? 'Tile ' + cloud.detailTile + ' · Detail sample'
                : cloud.tiles || isRevelstoke(cloud.id)
                  ? 'Sample of ' + num(cloud.sourceCount)
                  : (isSquare(cloud.id) ? 'Every return' : 'Full core') + ' · 0.25 ha'}
          </span>
        </div>
        <ViewSwitcher
          c={c}
          panel={extra}
          plots={plots}
          open={open}
          attach={attach}
          detach={detach}
          onFind={() => setFinding('')}
          openFile={() => select('file')}
          openPotree={() => select('potree')}
          closeFile={() => select('clear-file')}
        />
        <div className="order-1 ml-auto flex shrink-0 items-center gap-0.5 md:order-none lg:ml-0">
          <Button
            size="icon-field"
            variant="ghost"
            title="Data and controls"
            aria-label="Data and controls"
            onClick={() => setInfo(true)}
          >
            <Info />
          </Button>
          {(canExport || savedPanel) && (
            <Button variant="ghost" size="icon-field" aria-label="Share view" title="Share view" onClick={startShare}>
              <Share2 />
            </Button>
          )}
          {canExport && (
            <ActionMenu
              label="Export scene"
              trigger={<Download className="size-4" />}
              triggerClassName="flex size-8 items-center justify-center rounded-md hover:bg-muted"
              items={[
                canCapture && {
                  id: 'png',
                  label: 'Scene image · PNG',
                  icon: <Camera className="size-4" />,
                  onSelect: () => void download('image'),
                },
                {
                  id: 'csv',
                  label: s.mode === 'points' ? 'Filtered returns · CSV' : 'Displayed cells · CSV',
                  icon: <Download className="size-4" />,
                  onSelect: () => void download('csv'),
                },
              ]}
            />
          )}
          <FullscreenButton title="LiDAR explorer" compact fullscreen={fullscreen} onClick={toggle} />
        </div>
      </header>
      {notice && (
        <div role="status" className="flex items-center gap-2 border-b bg-teal-50 px-3 py-1 text-xs text-teal-900">
          <span className="min-w-0 flex-1 truncate select-all">{notice}</span>
          <button className="px-2 py-1 font-semibold" onClick={() => setNotice('')}>
            Dismiss
          </button>
        </div>
      )}
      {cloud.detailTile && (
        <div className="flex items-center justify-between gap-2 border-b bg-teal-50 px-3 py-1.5 text-xs text-teal-900">
          <span>
            Tile {cloud.detailTile} · {num(cloud.ids.length)} returns · 20 × 20 m sample
          </span>
          <button className="shrink-0 font-semibold underline underline-offset-2" onClick={() => open('tiles')}>
            All tiles
          </button>
        </div>
      )}
      {c.boundary && canExport && tool !== 'boundaries' && (
        <div className="flex items-center justify-between gap-2 border-b bg-teal-50 px-3 py-1.5 text-xs text-teal-900">
          <span>Local boundary applied · {num(c.selection.rows.length)} matching returns</span>
          <button className="shrink-0 font-semibold underline underline-offset-2" onClick={() => open('boundaries')}>
            Edit boundary
          </button>
        </div>
      )}
      {extra ? (
        <ExtraView
          sessions={sessions}
          request={comparison.request}
          c={c}
          panel={extra}
          open={open}
          survey={survey}
          product={comparison.product}
        />
      ) : (
        <DatasetFrame
          mobile={mobile && !shortLandscape}
          narrowLandscape={narrowLandscape}
          mode={panel}
          onMode={changePanel}
          details={
            <DatasetOverview c={c} select={select} plots={plots} open={open} onDownload={() => setDownloads(true)} />
          }
          toolbar={
            <QuickToolbar
              c={c}
              grids={{ rasters, extras, onRow: openLayers, onOpen: () => setRastersWanted(true) }}
              tool={toolShown ? tool : null}
              onTool={open}
            />
          }
        >
          <SceneStage
            tool={
              tool && (
                <SceneToolPanel
                  c={c}
                  tool={tool}
                  close={
                    <ClosePanel
                      label={tool === 'section' ? 'Close cross-section' : 'Close plot boundaries'}
                      onClick={closeTool}
                    />
                  }
                />
              )
            }
            toolHidden={!toolShown}
            side={tool === 'boundaries' ? 'right' : 'bottom'}
            layers={
              layersOpen && (
                <LayersPanel
                  c={c}
                  rasters={rasters}
                  extras={extras}
                  tileActions={tileActions}
                  focus={layers.focus}
                  onSection={() => {
                    if (!toolShown || tool !== 'section') open('section')
                  }}
                  onClose={closeLayers}
                  closeButton={<ClosePanel label="Close layers" onClick={closeLayers} />}
                />
              )
            }
          >
            <SceneCanvas
              c={c}
              scene={scene}
              notes={notes}
              rasters={rasters}
              extras={extras}
              tileActions={tileActions}
              layersOpen={layersOpen}
              onLayers={() => (layersOpen ? closeLayers() : openLayers(null))}
              onSection={() => open('section')}
              needsSurvey={needsSurvey}
              onRefine={
                focus ? setRefining : needsSurvey ? (index) => attachDetail(() => setRefining(index)) : undefined
              }
            />
          </SceneStage>
        </DatasetFrame>
      )}
      <footer className="flex shrink-0 items-center justify-between gap-2 border-t bg-muted/40 px-3 py-1 text-[10px] text-muted-foreground">
        <span className="min-w-0 truncate">
          {cloud.local ? (
            <>
              {cloud.label} · Local file · {num(cloud.ids.length)} of {num(cloud.sourceCount)} returns
            </>
          ) : isRevelstoke(cloud.id) ? (
            <>
              <a className="underline underline-offset-2" href={SOURCE} rel="noreferrer" target="_blank">
                Liam Irwin · CC BY 4.0
              </a>{' '}
              · 3Dtrees {extra === 'dates' ? '3792 / 3793' : cloud.id} ·{' '}
              {extra === 'dates' ? 'Survey comparison' : !extra && rasters.visible ? 'Raster layers' : 'Root sample'}
            </>
          ) : cloud.tiles ? (
            <>
              <a
                className="underline underline-offset-2"
                href="https://doi.org/10.5281/zenodo.16413742"
                rel="noreferrer"
                target="_blank"
              >
                Liam A.K. Irwin · CC BY 4.0
              </a>{' '}
              · 3Dtrees 3794 · {!extra && rasters.visible ? 'Raster layers' : 'Display sample'}
            </>
          ) : (
            'LiDAR BC 093G086 · ' + (isSquare(cloud.id) ? 'Published survey' : 'Original inventory core')
          )}
        </span>
        <span className="hidden shrink-0 sm:inline">
          {cloud.crs ? 'EPSG:' + cloud.crs : 'Local XY'} ·{' '}
          {cloud.local && !cloud.local.normalized
            ? 'Z above minimum · ' + num(cloud.local.originZ, 3) + ' m'
            : !extra && rasters.visible
              ? cloud.rasters?.dsm || cloud.rasters?.chm
                ? '0.5 m and 1 m grids'
                : '1 m grids · Separate vertical references'
              : 'Normalized height'}
        </span>
      </footer>
      {refining !== null && focus && (
        <Suspense
          fallback={
            <div role="status" className="p-2 text-xs">
              Loading detail controls…
            </div>
          }
        >
          <FocusDialog index={refining} source={focus} parent={c} close={() => setRefining(null)} />
        </Suspense>
      )}
      {c.photoOpen && <OrthophotoDialog c={c} />}
      {finding !== null && (
        <ViewFinder initial={finding} cloud={cloud} plots={plots} choose={choose} onClose={() => setFinding(null)} />
      )}
      {sharing && (
        <Suspense
          fallback={
            <div role="status" className="p-2 text-xs">
              Preparing view code…
            </div>
          }
        >
          <SharePanel
            saved={sharing.panel ? { name: sharing.panel, code: sharing.code ?? '' } : undefined}
            c={c}
            layers={extra ? undefined : extras}
            link={link}
            onClose={() => setSharing(null)}
            onNavigate={navigate}
            canEmbed={!standalone && (PLOTS.includes(cloud.id) || isSquare(cloud.id))}
          />
        </Suspense>
      )}
      {downloads && (
        <Suspense
          fallback={
            <div role="status" className="p-2 text-xs">
              Opening downloads…
            </div>
          }
        >
          <DownloadPanel
            c={c}
            open={open}
            download={(type) => void download(type)}
            onClose={() => setDownloads(false)}
            canCapture={canCapture}
          />
        </Suspense>
      )}
      {findingPlots && (
        <Suspense
          fallback={
            <div role="status" className="p-2 text-xs">
              Opening the map…
            </div>
          }
        >
          <PlotFinder
            cloud={cloud}
            survey={survey}
            plots={plots.filter((id) => id !== 'local')}
            select={select}
            onClose={() => setFindingPlots(false)}
            attach={attach}
          />
        </Suspense>
      )}
      {info && <AboutPlot cloud={cloud} onClose={() => setInfo(false)} />}
    </main>
  )
}

export function ExplorerWorkspace({
  example,
  standalone = false,
}: { example?: LocalSurvey; standalone?: boolean } = {}) {
  const [revision, setRevision] = useState(0)
  const [fileCloud, setFileCloud] = useState<Cloud>()
  const [openFile, setOpenFile] = useState<{ format: 'las' | 'potree'; deferPlot?: boolean } | null>(() => {
    const value = new URLSearchParams(window.location.hash.slice(1, 2001)).get('file')
    return value === '1' || value === 'potree' ? { format: value === '1' ? 'las' : 'potree', deferPlot: true } : null
  })
  const { attached, survey, input, checking, message, setMessage, attach, attachDetail, load, cancel, close } =
    useSurveyAttachment(example)
  const [hash, setHash] = useState(() => window.location.hash)
  const asked = plotId(hash)
  const plots = [
    ...(asked && isSquare(asked) ? [asked] : []),
    ...(fileCloud ? ['local'] : []),
    ...(survey?.pair ? ['3792', '3793'] : []),
    ...(survey ? [NAZKO] : []),
    ...PLOTS,
  ]
  // The worker that reads the rest of an opened file holds all of it. Stop it with its plot.
  useEffect(() => () => void (fileCloud && releaseDetail(fileCloud)), [fileCloud])
  const fallback = survey?.pair ? '3792' : survey ? NAZKO : DEFAULT_PLOT
  // A direct file link has no trigger. Opening a new cloud replaces the old
  // trigger too. Wait for the new plot or recovery action and respect any
  // focus the user has already moved elsewhere while the worker was reading.
  const needsFileFocus = useRef(false)
  const focusAfterFile = useCallback((node: HTMLElement | null) => {
    if (!node || !needsFileFocus.current) return
    needsFileFocus.current = false
    requestAnimationFrame(() => {
      if (node.isConnected && document.activeElement === document.body) node.focus({ preventScroll: true })
    })
  }, [])
  const closeFilePicker = () => {
    if (openFile?.deferPlot) {
      needsFileFocus.current = true
      // Consume the one-time picker action while keeping any shared plot and view.
      const url = new URL(window.location.href)
      const params = new URLSearchParams(url.hash.slice(1, 2001))
      params.delete('file')
      url.hash = params.toString()
      if (url.protocol.startsWith('http')) window.history.replaceState(window.history.state, '', url)
      setHash(url.hash)
    }
    setOpenFile(null)
  }
  useEffect(() => {
    const onHash = () => {
      cancel()
      setHash(window.location.hash)
      setMessage('')
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [cancel, setMessage])
  const navigate = (value: string) => {
    // A local view change must not leave an old selection in the address bar.
    if (window.location.hash && window.location.protocol.startsWith('http')) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    }
    setHash(value)
    setRevision((v) => v + 1)
    setMessage('')
  }
  const id = asked ?? fallback
  const select = (next: string) => {
    if (next === 'file') return setOpenFile({ format: 'las' })
    if (next === 'potree') return setOpenFile({ format: 'potree' })
    if (next === 'clear-file') {
      setFileCloud(undefined)
      navigate('#plot=' + fallback)
      return
    }
    // No model was run on a square, so its trees are looked for here.
    navigate('#plot=' + encodeURIComponent(next) + (isSquare(next) ? searchCode(SEARCH) : ''))
  }
  const tile = Number(new URLSearchParams(hash.slice(1, 2001)).get('detail'))
  const detail = id === NAZKO && Number.isInteger(tile) && tile > 0 && tile <= 25 ? tile : undefined
  const missing = !plots.includes(id) || (!!detail && !survey?.tiles)
  const requiresSurvey = id === NAZKO || isRevelstoke(id)
  const { cloud: plot, error, retry, progress } = usePlot(missing || openFile?.deferPlot ? '' : id, survey, detail)
  const cloud = id === 'local' ? fileCloud : plot
  const detach = attached
    ? () => {
        close()
        select(DEFAULT_PLOT)
      }
    : undefined
  const loadFile = (file: File) =>
    load(file, (next) => {
      if (!missing || (id !== NAZKO && (!isRevelstoke(id) || !next.pair))) select(next.pair ? '3792' : NAZKO)
    })
  return (
    <>
      <input
        type="file"
        accept=".pgmaps"
        ref={input}
        hidden
        aria-label="Local PGMaps survey"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (file) void loadFile(file)
        }}
      />
      {openFile && (
        <Suspense
          fallback={
            <div role="status" className="p-1 text-center text-xs">
              Loading file controls…
            </div>
          }
        >
          <OpenLocalPlot
            initialFormat={openFile.format}
            onClose={closeFilePicker}
            onOpen={(value) => {
              needsFileFocus.current = true
              setFileCloud(value)
              setOpenFile(null)
              select('local')
            }}
          />
        </Suspense>
      )}
      {message && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-2 text-xs text-destructive"
        >
          {message}
          <button onClick={() => setMessage('')}>Dismiss</button>
        </div>
      )}
      {checking && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) cancel()
          }}
        >
          <DialogContent elevated showClose={false} className="max-w-sm">
            <DialogTitle>Checking the local survey…</DialogTitle>
            <DialogDescription role="status" className="flex items-center gap-2">
              <LoaderCircle aria-hidden className="size-4 animate-spin text-teal-700" />
              {checking}
            </DialogDescription>
            <Button variant="outline" size="sm" className="justify-self-end" onClick={cancel}>
              Cancel
            </Button>
          </DialogContent>
        </Dialog>
      )}
      {(openFile?.deferPlot || missing || !cloud) && (
        <header className="flex shrink-0 border-b px-2 py-1.5 empty:hidden sm:px-3">
          <ExplorerBarSlot />
        </header>
      )}
      {openFile?.deferPlot ? null : missing ? (
        <div role="alert" className="m-auto max-w-md space-y-4 p-6 text-sm">
          <p>
            {requiresSurvey
              ? 'This view needs the local survey file (.pgmaps). Its data stays in this browser.'
              : 'This plot is unavailable in this build.'}
          </p>
          <div className="flex flex-wrap gap-2">
            {requiresSurvey && (
              <Button ref={focusAfterFile} onClick={attach}>
                Open survey file…
              </Button>
            )}
            <Button
              ref={requiresSurvey ? undefined : focusAfterFile}
              variant="outline"
              onClick={() => select(fallback)}
            >
              Open an available plot
            </Button>
          </div>
        </div>
      ) : !cloud ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-5 text-sm" role="status">
          {error ? (
            <ChartNoAxesCombined className="size-7" />
          ) : (
            <LoaderCircle className="size-7 animate-spin text-teal-700" />
          )}
          <p>
            {error ||
              'Reading ' +
                (detail
                  ? 'Nazko tile ' + detail
                  : id === NAZKO
                    ? 'the Nazko sample'
                    : isRevelstoke(id)
                      ? 'Revelstoke ' + id
                      : isSquare(id)
                        ? 'square ' + id + ' from the published survey'
                        : 'core ' + id) +
                (progress === undefined ? '…' : ' · ' + Math.round(100 * progress) + '%')}
          </p>
          {error && (
            <>
              <Button ref={focusAfterFile} onClick={retry}>
                Retry
              </Button>
              {detail && (
                <Button variant="outline" onClick={() => select(NAZKO)}>
                  Return to plot
                </Button>
              )}
              <PlotSelect id={id} select={select} plots={plots} />
            </>
          )}
        </div>
      ) : (
        <Explore
          key={id + hash + cloud.source + revision}
          standalone={standalone}
          cloud={cloud}
          initialHash={hash}
          select={select}
          plots={plots}
          navigate={navigate}
          attachDetail={attachDetail}
          survey={survey}
          attach={attach}
          detach={detach}
          plotRef={focusAfterFile}
        />
      )}
    </>
  )
}
