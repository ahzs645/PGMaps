import './scene.css'
import { useId, useMemo, useState } from 'react'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import {
  Box,
  Check,
  ChevronUp,
  Eye,
  Grid2X2,
  Layers3,
  Minus,
  Plus,
  RotateCcw,
  Ruler,
  Scan,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import { PointScene, type PointSceneHandle } from '@pgmaps/geo-toolkit/visualizations/react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { continuous, resolveRamp, valueText, type Range } from './attributes'
import { ScaleBar } from './DisplayControls'
import { SheetInspection, sheetNotice, useSheetInspection } from './overlays/SheetInspection'
import { SheetLegend } from './SceneLayers'
import { joinLines, joinPoints, joinTriangles, shiftBy } from './sceneAssembly'
import type { SceneExtras } from './extras/useSceneExtras'
import { StackLabels } from './rasters/StackLabels'
import { StackReading } from './rasters/StackReading'
import { stackOutline } from './rasters/stackOutline'
import type { RasterStack } from './rasters/useRasterStack'
import { Snowfall } from './Snowfall'
import { SelectionPanel } from './SelectionPanel'
import { SURFACES, metricDistance } from './sceneData'
import type { SceneController } from './useScene'
import { CANOPY, HOME, VIEWS, num } from './viewState'

function selectionNotice(c: SceneController) {
  const { s, picked, cloud, selectedCell, ruler, channel, grid } = c
  if (ruler) {
    if (ruler.length === 0) return 'Measure distance. Select a start point.'
    if (ruler.length === 1) return 'Start at return ' + num(cloud.ids[ruler[0]]) + '. Select an end point.'
    const span = metricDistance(c.endpoints[0], c.endpoints[1])
    return (
      'Distance ' +
      num(span.distance, 3) +
      ' metres. Horizontal ' +
      num(span.horizontal, 3) +
      ' metres. Vertical ' +
      num(span.vertical, 3) +
      ' metres.'
    )
  }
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
    <div className="mt-2 w-44 max-w-full space-y-1.5 border-t border-white/20 pt-1.5 text-[11px]">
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
  const index = points ? c.picked : c.selectedCell
  const picked = inspecting && index !== null ? (points ? channel.values[index] : c.values?.[index]) : undefined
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
        'pointer-events-none z-[1] bg-[#0b1925]/95 px-3 py-2 text-xs text-white shadow-sm ring-1 ring-white/10 ' +
        (inspecting
          ? 'flex shrink-0 items-center gap-3 [@container(min-width:640px)]:absolute [@container(min-width:640px)]:bottom-5 [@container(min-width:640px)]:left-5 [@container(min-width:640px)]:block [@container(min-width:640px)]:max-w-[280px] [@container(min-width:640px)]:rounded-md'
          : 'lidar-legend absolute bottom-3 left-3 max-w-[calc(100%-24px)] rounded-md sm:bottom-5 sm:left-5')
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
            className="gap-1.5 px-2 text-xs hover:bg-white/10 hover:text-white"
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
              className="gap-1 border-l border-white/15 px-2 text-xs text-teal-100 hover:bg-white/10 hover:text-white"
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
              <span className="text-slate-300">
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
                          ? 'inline-flex rounded-sm bg-teal-100 px-1 font-semibold text-teal-950'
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
              <p className="mt-1 text-[11px] text-slate-300">Grey · unassigned</p>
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
                className="mt-2 w-44 max-w-full border-t border-white/20 pt-1.5 text-[11px] first:mt-0 first:border-t-0 first:pt-0"
              >
                {extra.legend}
              </div>
            ),
        )}
        {!inspecting && c.backdrop && !c.shownKinds.length && (
          <p className="mt-1 text-[10px] text-teal-100">Select a cell to inspect its value</p>
        )}
        {!inspecting && s.sheet && !c.backdrop && (
          <p className="mt-1 text-[10px] text-teal-100">
            {c.camera.elevation <= 0 ? 'Sheet hidden in side and bottom views' : 'No measured cells for this sheet'}
          </p>
        )}
        {!inspecting && s.hull && (
          <p className="mt-1 text-[10px] text-teal-100">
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
  panel,
  onPanel,
  onRefine,
  needsSurvey,
  rasters,
  extras,
  layersOpen = false,
  onLayers,
}: {
  c: SceneController
  /** Layers that do not come from the returns. Absent in a close-up. */
  extras?: SceneExtras
  /** Raster sheets drawn below everything else. */
  rasters?: RasterStack
  layersOpen?: boolean
  onLayers?: () => void
  scene: ReadonlyRef<PointSceneHandle>
  panel: boolean
  onPanel: () => void
  onRefine?: (index: number) => void
  needsSurvey?: boolean
}) {
  const { s, geometry, cloud, camera, setCamera, selection, ruler } = c
  const { primary, overlay, triangles, layers } = c.layers
  const onlyPoints = s.mode === 'points' && !s.also.length
  const perspective = onlyPoints && s.projection === 'perspective'
  const orientations = perspective ? { Canopy: CANOPY } : VIEWS
  const name = Object.entries(orientations).find(
    ([, v]) => v.azimuth === camera.azimuth && v.elevation === camera.elevation,
  )?.[0]
  const preset = (view: keyof typeof VIEWS | 'Canopy') => {
    if (onlyPoints) c.patch({ projection: view === 'Canopy' ? 'perspective' : 'orthographic' })
    setCamera(view === 'Canopy' ? CANOPY : VIEWS[view])
  }
  const azimuth = (camera.azimuth * Math.PI) / 180
  // Project grid north into screen space. A horizontal camera may look directly along the north axis.
  const northX = -Math.sin(azimuth),
    northY = Math.cos(azimuth) * Math.sin((camera.elevation * Math.PI) / 180)
  const northVisible = Math.hypot(northX, northY) > 0.001
  const northAngle = (Math.atan2(northX, northY) * 180) / Math.PI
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
  const ground = extras?.ground && camera.elevation > 0 ? extras.ground : undefined
  // Scenery goes under the lowest sheet. At the height of the plot it would cover the sheets below the returns.
  const groundHeight = placed?.lower ?? (c.backdrop ? c.backdrop.lower + c.sheetLift : 0)
  if (!geometry) return null
  const filtered = selection.rows.length !== cloud.ids.length
  const isPoints = s.mode === 'points'
  const hidden = !layers.length
  const active = hidden ? false : isPoints ? c.picked !== null || !!ruler : c.selectedCell !== null
  const card = active || inspection.cell ? null : extras?.inspection
  const reading = !card && !!stacked && !!rasters?.centre && !active && !inspection.cell
  const pick = (index: number | null) => {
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
  const toolbar = 'flex items-center rounded-lg border border-white/15 bg-[#102534]/95 p-1 text-white shadow'
  const tool =
    'size-8 shrink-0 rounded-md text-slate-100 hover:bg-white/10 hover:text-white aria-pressed:bg-teal-600 aria-pressed:text-white touch:size-10'
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[#0b1821]" aria-label="Interactive scene">
      <div
        className="lidar-stage relative min-h-0 flex-1 overflow-hidden"
        data-inspecting={active || reading || !!card || !!inspection.cell || undefined}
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
          // PointScene consumes Escape to clear a pick. A running measurement also needs to exit.
          if (
            e.target instanceof HTMLCanvasElement &&
            e.key === 'Escape' &&
            ruler &&
            !e.altKey &&
            !e.metaKey &&
            !e.ctrlKey
          ) {
            e.preventDefault()
            e.stopPropagation()
            c.setPicked(null)
            c.setRuler(null)
          }
        }}
        onKeyDown={(e) => {
          if (e.target instanceof HTMLCanvasElement && !e.altKey && !e.ctrlKey && !e.metaKey) {
            if (/^[1-6]$/.test(e.key)) preset((Object.keys(VIEWS) as (keyof typeof VIEWS)[])[Number(e.key)])
            if (e.key.toLowerCase() === 'n') setCamera({ ...camera, azimuth: 0 })
            if (e.key.toLowerCase() === 'd' && isPoints && !hidden) c.setRuler(ruler ? null : [])
            if (e.key.toLowerCase() === 't') c.changeSection(s.filters.section ? null : 'y')
          }
        }}
      >
        <span role="status" aria-atomic="true" className="sr-only" aria-label="Scene selection">
          {sheet && inspection.cell ? sheetNotice(sheet, inspection.cell) : active ? selectionNotice(c) : ''}
        </span>
        <PointScene
          {...(primary ?? empty)}
          overlayPoints={points}
          {...(ground ? { ground, groundHeight } : {})}
          triangles={mesh}
          ref={scene}
          bounds={bounds}
          lines={lines}
          background={s.snow ? '#183347' : s.light ? '#edf2f5' : perspective ? '#02090e' : '#0b1821'}
          backgroundTop={perspective && !s.light && !s.snow ? '#24596a' : undefined}
          fieldOfView={perspective ? 60 : undefined}
          label={
            cloud.label + ' · ' + (c.shownKinds.join(', ') || sheet?.label || (stacked ? 'raster layers' : 'no layers'))
          }
          shape={s.shape}
          pointSize={s.size || undefined}
          eyeDomeLighting={s.edl}
          edlStrength={s.strength}
          gesturePreview
          selected={layers[0]?.kind === s.mode && c.displayIndex !== -1 ? c.displayIndex : null}
          pickRadius={hidden && (sheet || stacked) ? 0 : undefined}
          onPick={pick}
          onCameraChange={setCamera}
          camera={camera}
        />
        {placed && rasters?.frame && (
          <StackLabels scene={scene} camera={camera} rasters={rasters} shift={placed.shift} />
        )}
        {s.snow && <Snowfall />}
        <div className="lidar-commands pointer-events-none absolute inset-x-0 top-0 z-[2] flex items-start justify-between gap-2 p-2.5 sm:p-4">
          <div className="flex min-w-0 flex-col items-start gap-2">
            <div className={'pointer-events-auto ' + toolbar}>
              <Button
                size="icon"
                variant="ghost"
                aria-label={panel ? 'Hide controls' : 'Show controls'}
                aria-pressed={panel}
                title="Scene controls"
                onClick={onPanel}
                className={tool}
              >
                <SlidersHorizontal />
              </Button>
              <StyledSelect
                className="mx-1 h-8 w-[82px] cursor-pointer rounded border-0 bg-[#102534] pl-1 text-xs text-slate-50 touch:h-10"
                aria-label="Camera view"
                value={name ?? 'custom'}
                onChange={(e) => preset(e.target.value as keyof typeof VIEWS | 'Canopy')}
              >
                {!name && (
                  <option value="custom" disabled>
                    Custom
                  </option>
                )}
                {onlyPoints && <option value="Canopy">Canopy</option>}
                {Object.keys(VIEWS).map((k) => (
                  <option value={k} key={k}>
                    {k}
                  </option>
                ))}
              </StyledSelect>
              <Button
                size="icon"
                variant="ghost"
                title="Reset camera"
                aria-label="Reset camera"
                onClick={() => setCamera(perspective ? CANOPY : HOME)}
                className={tool}
              >
                <RotateCcw />
              </Button>
              {isPoints && !hidden && (
                <Button
                  variant="ghost"
                  size="icon"
                  title="Measure distance (D)"
                  aria-label="Measure distance"
                  aria-pressed={!!ruler}
                  onClick={() => c.setRuler(ruler ? null : [])}
                  className={tool}
                >
                  <Ruler />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                aria-pressed={s.grid}
                aria-label="Show grid"
                title="10 m grid"
                className={tool + ' hidden sm:flex'}
                onClick={() => c.patch({ grid: !s.grid })}
              >
                <Grid2X2 />
              </Button>
            </div>
            {filtered && (
              <div className="pointer-events-auto flex flex-wrap gap-1">
                <button
                  type="button"
                  className="lidar-chip flex items-center gap-2 rounded-md border border-teal-400/40 bg-teal-950 px-2 py-1.5 text-[11px] font-medium text-teal-50"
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
                </button>
                {selection.rows.length > 0 && !(isPoints && s.ghost) && (
                  <button
                    type="button"
                    className="lidar-chip flex items-center gap-1.5 rounded-md border border-white/20 bg-[#102534] px-2 text-[11px] text-white"
                    onClick={() => {
                      c.patch({ fit: !s.fit })
                      setCamera((old) => ({ ...old, zoom: 1, panX: 0, panY: 0 }))
                    }}
                  >
                    <Scan className="size-3.5" />
                    {s.fit ? 'Fit plot' : 'Fit selection'}
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="lidar-navigation pointer-events-auto flex flex-col items-center gap-3">
            <button
              title={cloud.crs ? 'Face north' : 'Face positive Y'}
              aria-label={cloud.crs ? 'Face north' : 'Face positive Y'}
              onClick={() => setCamera({ ...camera, azimuth: 0 })}
              className="flex size-11 items-center justify-center rounded-full border border-white/25 bg-[#102534] text-white shadow"
            >
              <svg viewBox="-22 -22 44 44" className="size-10" aria-hidden="true">
                {northVisible ? (
                  <g transform={'rotate(' + northAngle + ')'}>
                    <text textAnchor="middle" y="-10" fontSize="10" fill="white" fontWeight="600">
                      {cloud.crs ? 'N' : '+Y'}
                    </text>
                    <path d="M0 -8 L6 4 L0 2 L-6 4 Z" fill="#5eead4" />
                    <path d="M0 14 L6 4 L0 6 L-6 4 Z" fill="#cbd5e1" />
                  </g>
                ) : (
                  <text textAnchor="middle" y="4" fontSize="12" fill="#5eead4" fontWeight="600">
                    {cloud.crs ? (Math.cos(azimuth) > 0 ? 'N' : 'S') : Math.cos(azimuth) > 0 ? '+Y' : '−Y'}
                  </text>
                )}
              </svg>
            </button>
            <div className={toolbar + ' lidar-zoom flex-col'}>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Zoom in"
                title="Zoom in"
                className={tool}
                onClick={() => zoom(1.35)}
              >
                <Plus />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Zoom out"
                title="Zoom out"
                className={tool}
                onClick={() => zoom(1 / 1.35)}
              >
                <Minus />
              </Button>
            </div>
            {onLayers && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Scene layers"
                title={layersOpen ? 'Hide layers' : 'Show layers'}
                aria-expanded={layersOpen}
                className={
                  'rounded-lg border border-white/15 text-white shadow hover:bg-slate-700 hover:text-white ' +
                  (layersOpen ? 'bg-teal-700' : 'bg-[#102534]/95')
                }
                onClick={onLayers}
              >
                <Layers3 />
              </Button>
            )}
          </div>
        </div>
        {hidden && !c.backdrop && !stacked && !extras?.content && !ground && (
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
          <StackReading rasters={rasters} onClose={() => rasters.setCentre(null)} />
        ) : card ? (
          card
        ) : active ? (
          <div className="pointer-events-none absolute inset-0 z-10 flex flex-col">
            {/* In narrow scenes reserve a strip for the legend below the inspection panel. */}
            <div className="relative min-h-0 flex-1 [@container(min-width:640px)]:static [&>section]:pointer-events-auto">
              <SelectionPanel c={c} rasters={stacked ?? undefined} needsSurvey={needsSurvey} onRefine={onRefine} />
            </div>
            {!ruler && <SceneLegend c={c} inspecting />}
          </div>
        ) : (
          (layers.length > 0 || c.backdrop || s.hull || extras?.shown.some((extra) => extra.legend)) && (
            <SceneLegend c={c} extras={extras} />
          )
        )}
      </div>
      <div className="lidar-status flex shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-[#0d1d29] px-3 py-2 text-[11px] tabular-nums text-slate-300">
        <span className="flex min-w-0 items-center gap-2">
          <Box className="size-3.5 shrink-0 text-teal-300" />
          <span>
            {hidden
              ? c.backdrop || !stacked
                ? 'Points hidden'
                : sheets(stacked)
              : layers
                  .map((l) => num(l.indices.length) + ' ' + (l.kind === 'surface' ? 'cells' : l.kind))
                  .concat(stacked ? sheets(stacked) : [])
                  .concat(extras?.shown.flatMap((extra) => extra.summary ?? []) ?? [])
                  .join(' + ')}
            {cloud.local ? ' · file' : cloud.sourceCount > cloud.ids.length ? ' · sample' : ' · core'}
          </span>
        </span>
        <span className="hidden lg:inline">Drag to orbit · Shift + drag to pan · Click to inspect</span>
        <span className="shrink-0">
          {cloud.detailTile ? 20 : cloud.size} × {cloud.detailTile ? 20 : cloud.size} m · {num(camera.zoom, 2)}×
        </span>
      </div>
    </div>
  )
}
