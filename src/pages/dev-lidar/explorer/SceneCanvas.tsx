import { isSquare } from './usePlot'
import './scene.css'
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import { Box, Check, ChevronUp, Eye, Scan, X } from 'lucide-react'
import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import { PointScene, type PointSceneHandle, type SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { MAP_CHROME_SURFACE } from '@/components/ui/map-overlay'
import { PictureScaleBar, type PictureScale } from '@/components/ui/map-scale-bar'
import { MeasurePanel } from '@/components/ui/map-measure'
import { useElementSize } from '@/hooks/useElementSize'
import { cn } from '@/lib/utils'
import { CLOSE_SNAP_PX } from '@/lib/geo/mapSketch'
import { continuous, resolveRamp, valueText, type Range } from './attributes'
import { ScaleBar } from './DisplayControls'
import { SheetInspection, sheetNotice, useSheetInspection } from './overlays/SheetInspection'
import { SheetLegend } from './SceneLayers'
import { joinLines, joinPoints, joinTriangles, shiftBy } from './sceneAssembly'
import type { SceneExtras } from './extras/useSceneExtras'
import { StackLabels } from './rasters/StackLabels'
import { StackReading } from './rasters/StackReading'
import type { TileActions } from './rasters/TileDetails'
import { stackOutline } from './rasters/stackOutline'
import type { RasterStack } from './rasters/useRasterStack'
import { SceneControls } from './SceneControls'
import { Snowfall } from './Snowfall'
import { SelectionPanel } from './SelectionPanel'
import { useDetail } from './detail/useDetail'
import { FindTreesPanel } from './split/FindTreesPanel'
import { SURFACES } from './sceneData'
import { pointAt } from './cloud'
import { ClipHandles } from './tools/ClipHandles'
import { ClipPanel } from './tools/ClipPanel'
import { sceneMarks } from './tools/marks'
import { measureNotice, sceneMeasure } from './tools/measure'
import { NotesPanel } from './tools/NotesPanel'
import { Followers } from './tools/placement'
import { SceneMarks } from './tools/SceneMarks'
import type { Notes } from './tools/useNotes'
import type { SceneController } from './useScene'
import { CANOPY, HOME, MAP_VIEWS, VIEWS, num } from './viewState'

// MapLibre is fetched once the basemap is switched on. The scene itself does not need it.
const SceneMap = lazy(() => import('./basemap/SceneMap'))
/** CSS pixels. Under this a whole card would leave little of the scene to click on. */
const SHORT_STAGE = 460

const MapNotice = ({ children }: { children: string }) => (
  <p
    role="status"
    className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-md bg-background px-3 py-2 text-xs"
  >
    {children}
  </p>
)

/** The map's scale bar for a level view, where one scale holds for the whole picture. */
function FlatScale({
  camera,
  scene,
  bounds,
}: {
  camera: SceneCamera
  scene: ReadonlyRef<PointSceneHandle>
  bounds: readonly number[]
}) {
  const scale = useRef<PictureScale>(null)
  useEffect(() => {
    const [x, y, z] = [0, 1, 2].map((i) => (bounds[i] + bounds[i + 3]) / 2)
    const measure = () => {
      const a = scene.current?.project([x, y, z]),
        b = scene.current?.project([x + 0.5, y, z])
      // The middle can be panned out of view. The last scale stays until it is back or the zoom changes.
      if (a && b) scale.current?.(0.5 / Math.hypot(a[0] - b[0], a[1] - b[1]))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [camera, scene, bounds])
  return <PictureScaleBar ref={scale} position="bottom-right" />
}

function selectionNotice(c: SceneController) {
  const { s, near, selectedCell, grid } = c
  const picked = near?.row ?? c.picked,
    cloud = near?.cloud ?? c.cloud,
    channel = near?.channel ?? c.channel
  if (s.mode === 'points' && picked !== null) {
    return 'Return ' + num(cloud.ids[picked]) + '. ' + channel.label + ' ' + valueText(channel, picked, cloud) + '.'
  }
  if (selectedCell !== null && grid) {
    return (
      (s.mode === 'voxels' ? 'Voxel' : 'Surface cell') +
      ' with ' +
      num(grid.counts[selectedCell]) +
      ' returns. Mean height ' +
      num(grid.meanZ[selectedCell], 3) +
      ' metres.'
    )
  }
  return ''
}

/** A compact scale for each layer drawn beside the styled one. */
function OtherLegends({ c }: { c: SceneController }) {
  const { s, channel } = c
  const others = c.shownKinds.filter((kind) => kind !== s.mode)
  if (!others.length) return null
  return (
    <div className="mt-2 w-44 max-w-full space-y-1.5 border-t border-border pt-1.5 text-[11px]">
      {others.map((kind) => {
        const points = kind === 'points'
        const domain = points ? (s.filters.field ?? channel.domain) : c.grids[kind].domain
        const unit = points ? channel.unit : kind === 'surface' && s.surface !== 'count' ? 'm' : ''
        const numeric = domain && (!points || continuous(channel))
        return (
          <div key={kind}>
            <span className="block font-medium">
              {points ? channel.label : kind === 'voxels' ? 'Returns per voxel' : SURFACES[s.surface]}
            </span>
            {numeric && (
              <ScaleBar
                domain={domain}
                gradient={resolveRamp(domain, s.ramp, s.reverse).gradient}
                format={(v) => num(v, 3) + (unit ? ' ' + unit : '')}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

const sheets = ({ sheets: list }: RasterStack) => {
  const n = list.filter((sheet) => sheet.visible).length
  return n + (n === 1 ? ' raster' : ' rasters')
}

const empty = { positions: new Float32Array(), colors: new Uint8Array() }
function SceneLegend({
  c,
  extras,
  inspecting = false,
}: {
  c: SceneController
  extras?: SceneExtras
  inspecting?: boolean
}) {
  const { s, channel, gridDomain, model } = c
  const [expanded, setExpanded] = useState(false)
  const summaryId = useId()
  const points = s.mode === 'points',
    voxels = s.mode === 'voxels'
  const domain: Range | null = s.scale ?? (points ? channel.domain : gridDomain)
  // Score and probability use fixed display limits even when the sample is constant.
  const dataDomain = useMemo(() => {
    if (!points) return gridDomain
    if (inspecting && (channel.key === 'score' || channel.key === 'probability')) return numericDomain(channel.values)
    return channel.domain
  }, [channel, gridDomain, inspecting, points])
  // Picks are already mapped from the render buffer to a source row or occupied grid cell.
  const index = points ? (c.near?.row ?? c.picked) : c.selectedCell
  const values = points ? (c.near?.channel ?? channel).values : c.values
  const picked = inspecting && index !== null ? values?.[index] : undefined
  const numeric = !points || continuous(channel)
  const categories = points ? channel.categories : undefined
  const visible = categories?.filter((cat) => !s.filters.hidden.includes(cat.id)) ?? []
  const selected = categories?.find((cat) => cat.id === picked)
  const ordered = selected ? [selected, ...visible.filter((cat) => cat.id !== selected.id)] : visible
  const swatches = ordered.slice(0, 8)
  const more = ordered.length - swatches.length
  const ramp = useMemo(() => (domain ? resolveRamp(domain, s.ramp, s.reverse) : null), [domain, s.ramp, s.reverse])
  const units = points ? channel.unit : voxels || s.surface === 'count' ? '' : 'm'
  const label = points ? channel.label : voxels ? 'Returns per voxel' : SURFACES[s.surface]
  const hasValue =
    numeric && Number.isFinite(picked) && domain && domain[0] < domain[1] && dataDomain && dataDomain[0] < dataDomain[1]
  if (inspecting && !selected && !hasValue) return null
  return (
    <div
      aria-label="Colour legend"
      role="group"
      data-expanded={expanded}
      data-sheet={!!c.backdrop}
      className={
        'pointer-events-none z-[1] px-3 py-2 text-xs text-foreground ' +
        MAP_CHROME_SURFACE.panel +
        ' ' +
        (inspecting
          ? 'flex shrink-0 items-center gap-3 [@container(min-width:640px)]:absolute [@container(min-width:640px)]:bottom-5 [@container(min-width:640px)]:left-5 [@container(min-width:640px)]:block [@container(min-width:640px)]:max-w-[280px]'
          : 'lidar-legend absolute bottom-2 mb-[var(--scene-credits,0px)] left-2 max-w-[calc(100%-24px)]')
      }
    >
      {!inspecting && (
        <div className="lidar-legend-toggle pointer-events-auto hidden items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            aria-label="Colour legend details"
            aria-expanded={expanded}
            aria-controls={summaryId}
            className="gap-1.5 px-2 text-xs"
            onClick={() => setExpanded(!expanded)}
          >
            {!c.backdrop && ramp && numeric && (
              <span aria-hidden className="h-2 w-8 rounded-sm" style={{ background: ramp.gradient }} />
            )}
            Legend
            <ChevronUp className={expanded ? 'rotate-180' : ''} aria-hidden />
          </Button>
          {c.backdrop && points && !expanded && (
            <Button
              variant="ghost"
              size="sm"
              className="gap-1 border-l px-2 text-xs"
              onClick={() => c.toggleLayer('points')}
            >
              <Eye aria-hidden />
              {c.pointsShown ? 'Hide points' : 'Show points'}
            </Button>
          )}
        </div>
      )}
      <div id={summaryId} className={inspecting ? 'contents' : 'lidar-legend-content'}>
        {(points ? c.pointsShown : true) && (
          <>
            <div
              className={
                'flex min-w-0 flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere] ' +
                (inspecting ? 'max-w-[38%] [@container(min-width:640px)]:max-w-full' : '')
              }
            >
              <span className="font-medium">{label}</span>
              <span className="text-muted-foreground">
                {points
                  ? units ||
                    (['instance', 'colorId', 'semantic', 'probability', 'species', 'score'].includes(channel.key)
                      ? model.label
                      : '')
                  : s.cell + ' m'}
              </span>
            </div>
            {ramp && domain && numeric ? (
              <div
                className={
                  inspecting
                    ? 'min-w-0 flex-1 [@container(min-width:640px)]:mt-2 [@container(min-width:640px)]:w-52'
                    : 'mt-2 w-44 max-w-full'
                }
              >
                <ScaleBar
                  gradient={ramp.gradient}
                  domain={domain}
                  picked={picked}
                  format={(v) => num(v, 3) + (units ? ' ' + units : '')}
                />
              </div>
            ) : categories ? (
              <div className="mt-1 flex min-w-0 max-w-[260px] flex-wrap gap-x-2.5 gap-y-0.5 text-[11px]">
                {swatches.map((cat) => {
                  const match = cat === selected
                  return (
                    <span
                      key={cat.id}
                      aria-current={match || undefined}
                      role={match ? 'status' : undefined}
                      className={
                        'items-center gap-1 ' +
                        (match
                          ? 'inline-flex rounded-sm bg-accent px-1 font-semibold text-accent-foreground'
                          : inspecting
                            ? 'hidden [@container(min-width:640px)]:inline-flex'
                            : 'inline-flex')
                      }
                    >
                      <span className="size-2 shrink-0 rounded-full" style={{ background: cat.color }} />
                      {match && (
                        <>
                          <Check aria-hidden="true" className="size-3 shrink-0" />
                          <span className="sr-only">Selected category </span>
                        </>
                      )}
                      {cat.name}
                      {match && s.filters.hidden.includes(cat.id) && ' (hidden)'}
                    </span>
                  )
                })}
                {more > 0 && (
                  <span className={inspecting ? 'hidden [@container(min-width:640px)]:inline' : ''}>+{more} more</span>
                )}
              </div>
            ) : channel.key === 'instance' ? (
              <p className="mt-1 text-[11px] text-muted-foreground">Grey · unassigned</p>
            ) : null}
          </>
        )}
        {!inspecting && <OtherLegends c={c} />}
        {!inspecting && <SheetLegend c={c} />}
        {extras?.shown.map(
          (extra) =>
            extra.legend && (
              <div
                key={extra.key}
                className="mt-2 w-44 max-w-full border-t border-border pt-1.5 text-[11px] first:mt-0 first:border-t-0 first:pt-0"
              >
                {extra.legend}
              </div>
            ),
        )}
        {!inspecting && c.backdrop && !c.shownKinds.length && (
          <p className="mt-1 text-[10px] text-muted-foreground">Select a cell to inspect its value</p>
        )}
        {!inspecting && s.sheet && !c.backdrop && (
          <p className="mt-1 text-[10px] text-muted-foreground">
            {c.camera.elevation <= 0 ? 'Sheet hidden in side and bottom views' : 'No measured cells for this sheet'}
          </p>
        )}
        {!inspecting && s.hull && (
          <p className="mt-1 text-[10px] text-muted-foreground">
            {c.hull ? 'Outline · loaded sample' : 'No polygonal outline for these points'}
          </p>
        )}
      </div>
    </div>
  )
}

export function SceneCanvas({
  c,
  scene,
  onSection,
  onRefine,
  needsSurvey,
  rasters,
  tileActions,
  extras,
  notes,
  layersOpen = false,
  onLayers,
}: {
  c: SceneController
  /** Notes belong to a whole plot. Absent in a close-up. */
  notes?: Notes
  /** Layers that do not come from the returns. Absent in a close-up. */
  extras?: SceneExtras
  /** Raster sheets drawn below everything else. */
  rasters?: RasterStack
  /** What can be done with a picked tile. */
  tileActions?: TileActions
  layersOpen?: boolean
  onLayers?: () => void
  scene: ReadonlyRef<PointSceneHandle>
  /** T opens the cross-section panel. Without one it only sets the band. */
  onSection?: () => void
  onRefine?: (index: number) => void
  needsSurvey?: boolean
}) {
  const { s, geometry, cloud, camera, selection, measure, card, trees } = c
  const setCamera = notes?.steer ?? c.setCamera
  const [followers] = useState(() => new Set<() => void>())
  const ownStage = useRef<HTMLDivElement>(null)
  const stage = notes?.stage ?? ownStage
  const { height: stageHeight } = useElementSize(stage)
  /** A phone. Cards take less of the scene, and scroll when they still do not fit. */
  const short = stageHeight > 0 && stageHeight < SHORT_STAGE
  const detail = useDetail(c, scene, extras?.basemap.place)
  const kind = useMemo(() => sceneMeasure(cloud), [cloud])
  const { primary, overlay, triangles, layers } = c.layers
  const onlyPoints = s.mode === 'points' && !s.also.length
  // A map has its own perspective, and is never seen from below.
  const live = extras?.basemap.place ? extras.basemap : null
  const perspective = !live && onlyPoints && s.projection === 'perspective'
  const views = live ? MAP_VIEWS : VIEWS
  const orientations = perspective ? { Canopy: CANOPY } : views
  const name = Object.entries(orientations).find(
    ([, v]) => v.azimuth === camera.azimuth && v.elevation === camera.elevation,
  )?.[0]
  const preset = (view: keyof typeof VIEWS | 'Canopy') => {
    if (onlyPoints && !live) c.patch({ projection: view === 'Canopy' ? 'perspective' : 'orthographic' })
    setCamera(view === 'Canopy' ? CANOPY : VIEWS[view])
  }
  const zoom = (factor: number) =>
    setCamera((old) => {
      const zoom = Math.max(0.5, Math.min(30, old.zoom * factor))
      return { ...old, zoom, panX: (old.panX * zoom) / old.zoom, panY: (old.panY * zoom) / old.zoom }
    })
  // A reference sheet can be inspected only with nothing above it. The pointer would reach the returns first.
  const sheet = layers.length ? null : c.backdrop
  const inspection = useSheetInspection(sheet)
  const sheetMesh = inspection.triangles ?? c.backdrop?.triangles
  const lifted = useMemo(
    () => (sheetMesh && c.sheetLift ? shiftBy(sheetMesh, [0, 0, c.sheetLift]) : sheetMesh),
    [sheetMesh, c.sheetLift],
  )
  const others = extras?.drawn
  // Opaque sheets below the returns would cover them from underneath.
  const stacked = rasters?.stack && (camera.elevation > 0 || !layers.length) ? rasters : null
  const stackTop = c.bounds[2] - (layers.length || c.backdrop ? (rasters?.settings?.gap ?? 0) : 0)
  const place = stacked?.place
  const placed = useMemo(() => place?.(stackTop), [place, stackTop])
  const mesh = useMemo(
    () => joinTriangles(lifted, triangles, placed?.triangles, others?.triangles),
    [lifted, triangles, placed?.triangles, others?.triangles],
  )
  const points = useMemo(() => joinPoints(overlay, others?.points), [overlay, others?.points])
  const cellMark = placed && rasters?.centre ? stackOutline(rasters, placed.shift) : undefined
  // With only raster sheets in the scene, the grid and hull belong under them.
  const floor = placed && !layers.length && !c.backdrop ? placed.lower : 0
  const guides = useMemo(() => (floor ? shiftBy(c.lines, [0, 0, floor]) : c.lines), [c.lines, floor])
  const lines = useMemo(
    () => joinLines(guides, c.highlight, placed?.lines, cellMark, others?.lines),
    [guides, c.highlight, placed?.lines, cellMark, others?.lines],
  )
  const plotBounds = useMemo<typeof c.bounds>(() => {
    if (!placed) return c.bounds
    const [x0, y0, , x1, y1, high] = c.bounds
    return [x0, y0, placed.lower, x1, y1, layers.length ? high : stackTop]
  }, [placed, c.bounds, layers.length, stackTop])
  const bounds = extras ? extras.fit(plotBounds) : plotBounds
  const ring = card === 'trees' ? trees.ring : null
  const marks = useMemo(
    () => sceneMarks({ state: measure.state }, notes?.stops, ring),
    [measure.state, notes?.stops, ring],
  )
  const names = useMemo(() => new Map(notes?.stops.map((stop) => [stop.id, stop.title])), [notes?.stops])
  const openNote = (id: string) => {
    c.openCard('notes')
    notes?.show(id)
  }
  // On a map the lowest sheet lies on the ground, which would hide the sheets below the returns.
  const lowest = placed?.lower ?? (c.backdrop?.lower ?? 0) + c.sheetLift
  if (!geometry) return null
  const filtered = selection.rows.length !== cloud.ids.length
  const isPoints = s.mode === 'points'
  const hidden = !layers.length
  const active = hidden ? false : isPoints ? c.picked !== null || !!c.near : c.selectedCell !== null
  const layerCard = active || inspection.cell ? null : extras?.inspection
  const reading = !layerCard && !!stacked && !!rasters?.centre && !active && !inspection.cell
  const drawing = card === 'measure' && measure.state.mode === 'drawing'
  const noting = card === 'notes' && !!notes?.adding
  /** A tool is waiting for a place in the scene. Nothing else answers a click meanwhile. */
  const searching = card === 'trees' && !!trees.search.spot
  const waiting = drawing || noting || searching
  const place3D = (index: number) => {
    const piece = detail.at(index)
    const at = piece ? pointAt(piece.cloud, piece.row) : c.returnAt(index)
    if (!at) return
    if (noting) return notes?.insert(at)
    if (searching) return trees.around(at)
    const [first] = measure.state.points
    if (measure.state.shape === 'polygon' && measure.canFinish) {
      const a = scene.current?.project(first, true),
        b = scene.current?.project(at, true)
      if (a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) <= CLOSE_SNAP_PX) return measure.finish()
    }
    measure.add(at)
  }
  const closeCard = () => {
    notes?.close()
    c.openCard(null)
  }
  const pick = (index: number | null) => {
    if (waiting) {
      if (index !== null) place3D(index)
      return
    }
    const piece = detail.at(index)
    if (piece) {
      extras?.pick(null)
      rasters?.setCentre(null)
      inspection.pick(null)
      c.pickNear(piece)
      return
    }
    if (extras?.pick(index)) {
      c.clearPick()
      rasters?.setCentre(null)
      inspection.pick(null)
      return
    }
    if (index !== null && rasters?.pick(index)) {
      c.clearPick()
      inspection.pick(null)
      return
    }
    rasters?.setCentre(null)
    if (hidden) inspection.pick(index)
    else c.pick(index)
  }
  const picture = {
    ...(primary ?? empty),
    overlayPoints: points,
    triangles: mesh,
    bounds,
    lines,
    label: cloud.label + ' · ' + (c.shownKinds.join(', ') || sheet?.label || (stacked ? 'raster layers' : 'no layers')),
    shape: s.shape,
    fillGaps: s.fill === 'round' || s.fill,
    fillScale: s.growth,
    tiles: detail.tiles,
    pointSize: s.size || undefined,
    eyeDomeLighting: s.edl,
    edlStrength: s.strength,
    edlStyle: s.outline ? ('outline' as const) : undefined,
    gesturePreview: true,
    selected: layers[0]?.kind === s.mode && c.displayIndex !== -1 ? c.displayIndex : null,
    pickRadius: hidden && (sheet || stacked) ? 0 : undefined,
    onPick: pick,
    onCameraChange: setCamera,
    camera,
  }
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Interactive scene">
      <div
        className="lidar-stage relative min-h-0 flex-1 overflow-hidden bg-[#0b1821]"
        // A map names its sources along the bottom edge. What lies on it stays above them.
        style={live ? ({ '--scene-credits': '2rem' } as CSSProperties) : undefined}
        ref={stage}
        data-inspecting={active || reading || !!card || !!layerCard || !!inspection.cell || undefined}
        onKeyDownCapture={(e) => {
          if (
            perspective &&
            e.target instanceof HTMLCanvasElement &&
            e.key === 'Home' &&
            !e.altKey &&
            !e.metaKey &&
            !e.ctrlKey
          ) {
            e.preventDefault()
            e.stopPropagation()
            setCamera(CANOPY)
            return
          }
          if (!card || e.altKey || e.metaKey || e.ctrlKey) return
          const onCanvas = e.target instanceof HTMLCanvasElement
          // The scene takes Escape to clear a pick and Enter to pick what is in the middle. A tool in hand comes first.
          if (e.key === 'Escape' && (onCanvas || (e.target as Element).closest('[data-scene-card]'))) {
            if (noting) notes?.setAdding(false)
            else closeCard()
          } else if (onCanvas && drawing && e.key === 'Backspace') measure.undo()
          else if (onCanvas && drawing && e.key === 'Enter' && e.shiftKey) measure.finish()
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
        onDoubleClick={(e) => {
          if (drawing && measure.canFinish && e.target instanceof HTMLCanvasElement) measure.finish()
        }}
        onKeyDown={(e) => {
          if (e.target instanceof HTMLCanvasElement && !e.altKey && !e.ctrlKey && !e.metaKey) {
            const view = /^[1-6]$/.test(e.key) && (Object.keys(VIEWS) as (keyof typeof VIEWS)[])[Number(e.key)]
            if (view && view in views) preset(view)
            if (e.key.toLowerCase() === 'n') setCamera({ ...camera, azimuth: 0 })
            if (e.key.toLowerCase() === 'd') c.openCard(card === 'measure' ? null : 'measure')
            if (e.key.toLowerCase() === 'b') c.openCard(card === 'clip' ? null : 'clip')
            if (e.key.toLowerCase() === 't') {
              if (onSection) onSection()
              else c.changeSection(s.filters.section ? null : 'y')
            }
          }
        }}
      >
        <span role="status" aria-atomic="true" className="sr-only" aria-label="Scene selection">
          {card === 'measure'
            ? measureNotice(cloud, measure)
            : sheet && inspection.cell
              ? sheetNotice(sheet, inspection.cell)
              : active
                ? selectionNotice(c)
                : ''}
        </span>
        {live ? (
          <Suspense fallback={<MapNotice>Opening the map…</MapNotice>}>
            <Followers value={followers}>
              <SceneMap {...picture} basemap={live} drawing={waiting} lift={-lowest} ref={scene} />
            </Followers>
          </Suspense>
        ) : (
          <PointScene
            {...picture}
            ref={scene}
            background={s.snow ? '#183347' : s.light ? '#edf2f5' : perspective ? '#02090e' : '#0b1821'}
            backgroundTop={perspective && !s.light && !s.snow ? '#24596a' : undefined}
            fieldOfView={perspective ? 60 : undefined}
          />
        )}
        {!live && camera.elevation === 90 && <FlatScale camera={camera} scene={scene} bounds={bounds} />}
        {placed && rasters?.frame && (
          <StackLabels scene={scene} camera={camera} rasters={rasters} shift={placed.shift} />
        )}
        {s.snow && <Snowfall />}
        <Followers value={followers}>
          {(measure.state.points.length > 0 || !!notes?.stops.length || !!ring) && (
            <SceneMarks
              scene={scene}
              marks={marks}
              active={notes?.active}
              names={names}
              onNote={waiting || !notes ? undefined : openNote}
            />
          )}
          {card === 'clip' && s.filters.box && <ClipHandles c={c} box={s.filters.box} scene={scene} />}
        </Followers>
        <div className="lidar-commands pointer-events-none absolute bottom-0 left-0 right-14 top-0 z-[2] flex items-start gap-2 p-2">
          <div className="flex max-h-full min-w-0 flex-col items-start gap-2 [&>*]:shrink-0">
            <div className={'pointer-events-auto flex items-center ' + MAP_CHROME_SURFACE.control}>
              <StyledSelect
                className="h-8 w-[92px] cursor-pointer border-0 bg-transparent pl-2.5 text-xs touch:h-10"
                aria-label="Camera view"
                value={name ?? 'custom'}
                onChange={(e) => preset(e.target.value as keyof typeof VIEWS | 'Canopy')}
              >
                {!name && (
                  <option value="custom" disabled>
                    Custom
                  </option>
                )}
                {onlyPoints && !live && <option value="Canopy">Canopy</option>}
                {Object.keys(views).map((k) => (
                  <option value={k} key={k}>
                    {k}
                  </option>
                ))}
              </StyledSelect>
            </div>
            {filtered && (
              <div className="pointer-events-auto flex flex-wrap gap-1">
                <Button
                  variant="outline"
                  size="xs"
                  touchSize="default"
                  className="lidar-chip text-[11px]"
                  aria-label={c.canReturn ? 'Leave segment isolation' : 'Clear return filters'}
                  title={c.canReturn ? 'Return to previous view' : 'Clear return filters'}
                  onClick={c.canReturn ? c.leaveIsolation : c.resetFilters}
                >
                  {s.filters.tile !== null
                    ? 'Tile ' + s.filters.tile + ' · '
                    : s.filters.segment !== null
                      ? 'Segment ' + s.filters.segment + ' · '
                      : ''}
                  {num(selection.rows.length)} matched <X className="size-3.5" />
                </Button>
                {selection.rows.length > 0 && !(isPoints && s.ghost) && (
                  <Button
                    variant="outline"
                    size="xs"
                    touchSize="default"
                    className="lidar-chip text-[11px]"
                    onClick={() => {
                      c.patch({ fit: !s.fit })
                      setCamera((old) => ({ ...old, zoom: 1, panX: 0, panY: 0 }))
                    }}
                  >
                    <Scan className="size-3.5" />
                    {s.fit ? 'Fit plot' : 'Fit selection'}
                  </Button>
                )}
              </div>
            )}
            {card && (
              <div
                data-scene-card
                className={cn(
                  'lidar-card pointer-events-auto w-72 max-w-full',
                  short && 'min-h-0 !shrink overflow-y-auto overscroll-contain rounded-lg',
                )}
              >
                {card === 'measure' ? (
                  <MeasurePanel sketch={measure} kind={kind} onClose={closeCard} compact={short} />
                ) : card === 'clip' ? (
                  <ClipPanel c={c} at={c.pickedAt} onClose={closeCard} compact={short} />
                ) : card === 'trees' ? (
                  <FindTreesPanel trees={trees} onClose={closeCard} compact={short} />
                ) : (
                  notes && <NotesPanel notes={notes} plot={cloud.id} onClose={closeCard} />
                )}
              </div>
            )}
          </div>
        </div>
        <SceneControls
          camera={camera}
          north={!!cloud.crs}
          onNorth={() => setCamera({ ...camera, azimuth: 0 })}
          onZoom={zoom}
          onReset={() => setCamera(perspective ? CANOPY : HOME)}
          measuring={card === 'measure'}
          onMeasure={() => c.openCard(card === 'measure' ? null : 'measure')}
          layersOpen={layersOpen}
          onLayers={onLayers}
        />
        {hidden && !c.backdrop && !stacked && !extras?.content && !live && (
          <p
            role="status"
            className="pointer-events-none absolute left-1/2 top-1/2 z-[3] -translate-x-1/2 -translate-y-1/2 rounded-lg bg-background px-4 py-3 text-center text-sm shadow"
          >
            {s.sheet || rasters?.visible
              ? 'Sheets are hidden in this view. Choose a view from above.'
              : 'All layers are hidden.'}
          </p>
        )}
        {!geometry.indices.length && !hidden && (
          <div
            role="status"
            className="absolute left-1/2 top-1/2 z-[3] w-[min(78%,300px)] -translate-x-1/2 -translate-y-1/2 rounded-lg bg-background p-4 text-center text-sm shadow"
          >
            <p className="mb-3">Nothing matches these filters.</p>
            <Button size="sm" onClick={c.resetFilters}>
              Clear filters
            </Button>
          </div>
        )}
        {sheet && inspection.cell ? (
          <SheetInspection
            key={s.projection}
            scene={scene}
            camera={camera}
            layer={sheet}
            cell={inspection.cell}
            cloud={cloud}
            dismiss={() => inspection.pick(null)}
            showPoints={() => c.patch({ hidePoints: false })}
          />
        ) : reading ? (
          <StackReading rasters={rasters} tileActions={tileActions} onClose={() => rasters.setCentre(null)} />
        ) : layerCard ? (
          layerCard
        ) : active ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-[var(--scene-credits,0px)] top-0 z-10 flex flex-col">
            {/* In narrow scenes reserve a strip for the legend below the inspection panel. */}
            <div className="relative min-h-0 flex-1 [@container(min-width:640px)]:static [&>section]:pointer-events-auto">
              <SelectionPanel c={c} rasters={stacked ?? undefined} needsSurvey={needsSurvey} onRefine={onRefine} />
            </div>
            <SceneLegend c={c} inspecting />
          </div>
        ) : (
          (layers.length > 0 || c.backdrop || s.hull || extras?.shown.some((extra) => extra.legend)) && (
            <SceneLegend c={c} extras={extras} />
          )
        )}
      </div>
      <div className="lidar-status flex shrink-0 items-center justify-between gap-3 border-t bg-background px-3 py-1.5 text-[11px] tabular-nums text-muted-foreground">
        <span className="flex min-w-0 items-center gap-2">
          <Box className="size-3.5 shrink-0" />
          {/* One line, or the scene would change height while returns are read. */}
          <span className="truncate">
            {hidden
              ? [
                  ...(c.backdrop || !stacked ? ['Points hidden'] : [sheets(stacked)]),
                  ...(extras?.shown.flatMap((extra) => extra.summary ?? []) ?? []),
                ].join(' + ')
              : layers
                  .map((l) => num(l.indices.length) + ' ' + (l.kind === 'surface' ? 'cells' : l.kind))
                  .concat(stacked ? sheets(stacked) : [])
                  .concat(extras?.shown.flatMap((extra) => extra.summary ?? []) ?? [])
                  .join(' + ')}
            {detail.count > 0 && ' + ' + num(detail.count) + ' for this view'}
            {detail.loading && ' · reading more…'}
            {detail.failed > 0 && ' · ' + num(detail.failed) + ' pieces could not be read'}
            {cloud.local
              ? ' · file'
              : cloud.sourceCount > cloud.ids.length
                ? ' · sample'
                : isSquare(cloud.id)
                  ? ' · square'
                  : ' · core'}
          </span>
        </span>
        <span className="hidden min-w-0 shrink-[3] truncate lg:inline">
          {live
            ? 'Drag to pan · Right-drag to turn and tilt · Click to inspect'
            : 'Drag to orbit · Shift + drag to pan · Click to inspect'}
        </span>
        <span className="shrink-0">
          {cloud.detailTile ? 20 : cloud.size} × {cloud.detailTile ? 20 : cloud.size} m · {num(camera.zoom, 2)}×
        </span>
      </div>
    </div>
  )
}
