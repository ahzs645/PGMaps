import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import { Camera, Layers, Mountain, RotateCcw, X } from 'lucide-react'
import { PointScene, type PointSceneHandle, type SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadBlob } from '@/lib/download'
import { ACTION, SELECT } from '../DisplayControls'
import { HOME, VIEWS, num } from '../viewState'
import type { Cloud } from '../cloud'
import type { ReturnStyle } from './OverlayControls'
import { indexAt, pointRenderer, tileNumber } from './overlays'
import { cellCentre, gridBounds, type Frame } from './products'
import { stackRenderer, masked, type Sheet, type StackSettings } from './stack'

export interface RasterInspection {
  camera: SceneCamera
  centre: [number, number] | null
  point: number | null
}

interface Props {
  frame: Frame
  sheets: Sheet[]
  cloud: Cloud
  points: ReturnStyle
  counts: Uint32Array
  settings: StackSettings
  initial?: RasterInspection
  remember?: (next: RasterInspection) => void
  active: number
  select: (id: string) => void
  setMode: (mode: StackSettings['mode']) => void
}

function shortLabel(sheet: Sheet) {
  if (sheet.id.startsWith('local-')) return sheet.label
  if (sheet.id === 'chm-source') return 'CHM'
  if (sheet.id === 'chm') return 'Proxy'
  return sheet.id.toUpperCase()
}

/** Follow the leftmost visible corner using the same projection as the toolkit scene. */
function LayerLabels({
  scene,
  frame,
  camera,
  sheets,
  bases,
  focus,
  active,
}: Pick<Props, 'frame' | 'sheets' | 'active'> & {
  scene: ReadonlyRef<PointSceneHandle>
  camera: SceneCamera
  bases: Map<string, number>
  focus?: [number, number, number]
}) {
  const holder = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLSpanElement>(null)
  const placeLabels = useRef<(() => void) | undefined>(undefined)
  useLayoutEffect(() => {
    const container = holder.current
    if (!container) return
    const place = () => {
      // Project every corner and read all widths before writing styles. Toggling
      // display per label previously forced multiple layouts on every drag.
      const hit = focus && scene.current?.project(focus)
      const height = container.clientHeight
      const tags = container.querySelectorAll<HTMLElement>('[data-sheet]')
      const transforms = new Map<HTMLElement, string>()
      const used: number[] = []
      for (const tag of tags) {
        const base = bases.get(tag.dataset.sheet!)
        if (base === undefined || Math.abs(camera.elevation) > 74) continue
        const grid = sheets.find(({ id }) => id === tag.dataset.sheet)?.grid
        const { left, right, bottom, top: north } = gridBounds(frame, grid)
        const corners = [
          [left, bottom],
          [right, bottom],
          [left, north],
          [right, north],
        ]
        const visible = corners.flatMap(([x, y]) => {
          const position = scene.current?.project([x, y, base])
          return position ? [position] : []
        })
        if (!visible.length) continue
        const [x, y] = visible.sort((a, b) => a[0] - b[0])[0]
        const top = Math.max(4, Math.min(height - 24, y - 12))
        if (used.some((v) => Math.abs(v - top) < 24)) continue
        used.push(top)
        transforms.set(tag, `translate(${Math.max(6, x - tag.offsetWidth - 6)}px,${top}px)`)
      }
      for (const tag of tags) {
        const transform = transforms.get(tag)
        tag.style.visibility = transform ? 'visible' : 'hidden'
        if (transform) tag.style.transform = transform
      }
      // PointScene highlights primary columns. The overlay follows the same projection.
      if (marker.current) {
        marker.current.hidden = !hit
        if (hit) marker.current.style.transform = 'translate(' + (hit[0] - 7) + 'px,' + (hit[1] - 7) + 'px)'
      }
    }
    placeLabels.current = place
    place()
  }, [bases, camera, frame, scene, sheets, focus])
  useLayoutEffect(() => {
    if (!holder.current) return
    const observer = new ResizeObserver(() => placeLabels.current?.())
    observer.observe(holder.current)
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={holder} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <span
        ref={marker}
        hidden
        className="absolute left-0 top-0 size-3.5 rounded-full border-2 border-white bg-teal-500/40 ring-2 ring-slate-900"
      />
      {bases.has('returns') && (
        <span
          data-sheet="returns"
          className="absolute left-0 top-0 rounded bg-[#142d40] px-2 py-1 text-[10px] font-semibold tracking-wide text-slate-100 shadow"
        >
          POINTS
        </span>
      )}
      {sheets.map(
        (sheet, i) =>
          sheet.visible && (
            <span
              data-sheet={sheet.id}
              key={sheet.id}
              className={
                'absolute left-0 top-0 max-w-[80px] truncate rounded px-2 py-1 text-[10px] font-semibold tracking-wide shadow ' +
                (i === active ? 'bg-teal-200 text-teal-950' : 'bg-[#142d40] text-slate-100 ring-1 ring-slate-400/40')
              }
            >
              {shortLabel(sheet)}
            </span>
          ),
      )}
    </div>
  )
}

export function RasterCanvas({
  frame,
  sheets,
  settings,
  cloud,
  points,
  counts,
  active,
  select,
  setMode,
  initial,
  remember,
}: Props) {
  const scene = useRef<PointSceneHandle>(null)
  const [camera, setCamera] = useState<SceneCamera>(initial?.camera ?? HOME)
  // Retain a picked position when adding a finer local grid changes the display lattice.
  const [centre, setCentre] = useState<[number, number] | null>(initial?.centre ?? null)
  const [point, setPoint] = useState<number | null>(initial?.point ?? null)
  useLayoutEffect(() => {
    remember?.({ camera, centre, point })
  }, [remember, camera, centre, point])
  const [error, setError] = useState('')
  const renderStack = useMemo(() => stackRenderer(frame), [frame])
  const stack = useMemo(() => renderStack(sheets, settings), [renderStack, sheets, settings])
  const base = stack.bases.size ? stack.geometry.bounds[5] + settings.gap : 0
  const renderPoints = useMemo(
    () => (points.visible ? pointRenderer(cloud, frame) : null),
    [cloud, frame, points.visible],
  )
  const overlay = useMemo(
    () => renderPoints?.(base, stack.count, points.colour),
    [renderPoints, base, stack.count, points.colour],
  )
  const bounds = stack.geometry.bounds.slice() as typeof stack.geometry.bounds
  if (overlay) bounds[5] = Math.max(bounds[5], overlay.top)
  const bases = useMemo(
    () => (overlay ? new Map(stack.bases).set('returns', overlay.base) : stack.bases),
    [overlay, stack],
  )
  const view = Object.entries(VIEWS).find(
    ([, v]) => v.azimuth === camera.azimuth && v.elevation === camera.elevation,
  )?.[0]
  const grid = sheets[active].grid
  const width = grid?.width ?? frame.width
  const step = stack.geometry.voxelSize
  const cell =
    centre &&
    Math.floor((centre[0] - frame.west) / step) + Math.floor((frame.north - centre[1]) / step) * (frame.width / step)
  const picked = centre ? indexAt(frame, centre, sheets[active]) : -1
  const countIndex = centre ? indexAt(frame, centre) : -1
  const focus = useMemo<[number, number, number] | undefined>(() => {
    if (!centre) return
    if (overlay && point !== null) {
      const pos = overlay.geometry.positions
      return [pos[point * 3], pos[point * 3 + 1], pos[point * 3 + 2]]
    }
    const selected = sheets[active]
    if (!selected.tile || !selected.visible || picked < 0 || !stack.geometry.triangles) return
    const index = stack.geometry.triangles.pickIndices.findIndex((i) => stack.pick(i)?.cell === picked)
    if (index < 0) return
    const [east, north] = cellCentre(frame, picked, selected.grid)
    return [east - frame.west, north - frame.north + frame.height, stack.geometry.triangles.positions[index * 9 + 2]]
  }, [active, centre, frame, overlay, picked, point, sheets, stack])
  const capture = async () => {
    if (!scene.current) return
    setError('')
    try {
      downloadBlob(await scene.current.capture(), cloud.id + '-layers.png')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to prepare a raster image.')
    }
  }
  return (
    <div className="order-1 flex min-h-0 min-w-0 shrink-0 flex-col md:order-2 md:flex-1">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-2 py-1.5 sm:px-3">
        <SegmentedControl
          label="Raster display"
          value={settings.mode}
          onChange={setMode}
          size="sm"
          fullWidth={false}
          options={[
            { value: 'flat', label: 'Sheets', icon: Layers },
            { value: 'relief', label: 'Lit relief', icon: Mountain },
          ]}
        />
        <StyledSelect
          aria-label="Raster camera"
          className={SELECT + ' w-20 sm:ml-auto'}
          value={view ?? 'custom'}
          onChange={(e) => setCamera(VIEWS[e.target.value as keyof typeof VIEWS])}
        >
          {!view && (
            <option disabled value="custom">
              Custom
            </option>
          )}
          {Object.keys(VIEWS).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </StyledSelect>
        <Button
          size="icon-field"
          variant="ghost"
          aria-label="Reset raster camera"
          title="Reset camera"
          onClick={() => setCamera(HOME)}
        >
          <RotateCcw />
        </Button>
        <Button
          size="field"
          variant="outline"
          touchSize="default"
          className={ACTION}
          aria-label="Save layer image as PNG"
          title="Save layer image"
          disabled={!stack.count && !overlay}
          onClick={() => void capture()}
        >
          <Camera />
          <span className="hidden lg:inline">PNG</span>
        </Button>
      </div>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      <div className="relative h-[min(44dvh,105vw)] min-h-60 overflow-hidden bg-[#0b1821] md:h-auto md:min-h-0 md:flex-1">
        <PointScene
          ref={scene}
          {...stack.geometry}
          bounds={bounds}
          overlayPoints={overlay?.geometry}
          pointSize={overlay ? points.size : undefined}
          camera={camera}
          onCameraChange={setCamera}
          label="Raster layer stack"
          gesturePreview
          background="#0b1821"
          selected={!focus && countIndex >= 0 ? stack.selection(active, cell) : null}
          onPick={(index) => {
            if (overlay && index !== null && index >= stack.count) {
              const row = index - stack.count
              setPoint(row)
              setCentre([
                cloud.origin[0] + (cloud.xy?.[row * 2] ?? cloud.positions[row * 3]),
                cloud.origin[1] + (cloud.xy?.[row * 2 + 1] ?? cloud.positions[row * 3 + 1]),
              ])
              return
            }
            setPoint(null)
            const record = stack.pick(index)
            if (!record || index === null) {
              setCentre(null)
              return
            }
            const positions = stack.geometry.positions
            setCentre(
              sheets[record.layer].tile
                ? cellCentre(frame, record.cell, sheets[record.layer].grid)
                : [frame.west + positions[index * 3], frame.north - frame.height + positions[index * 3 + 1]],
            )
            select(sheets[record.layer].id)
          }}
        />
        <LayerLabels
          focus={focus}
          scene={scene}
          frame={frame}
          sheets={sheets}
          bases={bases}
          active={active}
          camera={camera}
        />
        {!stack.count && !overlay && (
          <div
            role="status"
            className="pointer-events-none absolute inset-0 grid place-items-center px-8 text-center text-sm text-slate-200"
          >
            {stack.bases.size
              ? 'No visible cells. Adjust the value mask or mark NoData.'
              : 'Show a layer to inspect its grid.'}
          </div>
        )}
        <span className="pointer-events-none absolute right-2 top-2 rounded bg-[#0b1821]/80 px-2 py-1 text-[10px] text-slate-300">
          {overlay && !stack.count ? (
            num(cloud.ids.length) + ' points'
          ) : (
            <>
              {shortLabel(sheets[active])} · {width} × {grid?.height ?? frame.height} · {grid?.resolution ?? 1} m
            </>
          )}
        </span>
      </div>
      <div
        className="shrink-0 border-t border-white/10 bg-[#102331] px-3 py-2 text-[11px] text-slate-200 md:px-4 md:py-3"
        role="status"
      >
        {cell !== null && centre ? (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <strong>
                {overlay && point !== null
                  ? 'Return ' + num(cloud.ids[point]) + ' · ' + num(cloud.positions[3 * point + 2], 3) + ' m'
                  : picked < 0
                    ? 'Outside selected grid'
                    : sheets[active].tile
                      ? 'Tile ' + tileNumber(picked, width)
                      : 'Cell ' + (Math.floor(picked / width) + 1) + ', ' + ((picked % width) + 1)}
              </strong>
              <span className="tabular-nums">
                {num(centre[0], 2)} E · {num(centre[1], 2)} N
              </span>
              {countIndex >= 0 && <span>{num(counts[countIndex])} returns in 1 m²</span>}
              <Button
                size="icon-2xs"
                variant="ghost"
                className="ml-auto"
                aria-label="Clear raster inspection"
                onClick={() => setCentre(null)}
              >
                <X />
              </Button>
            </div>
            <div className="mt-1 flex max-h-24 flex-wrap gap-x-4 gap-y-1 overflow-y-auto">
              {sheets.map((sheet, i) => {
                const index = indexAt(frame, centre, sheet)
                const v = sheet.values[index]
                return (
                  <span
                    key={sheet.id}
                    className={'break-all tabular-nums ' + (i === active ? 'font-semibold text-teal-200' : '')}
                  >
                    {sheet.tile ? sheet.reference + ' (' + sheet.model + ')' : shortLabel(sheet)} ·{' '}
                    {index < 0
                      ? 'Outside grid'
                      : Number.isFinite(v)
                        ? num(v, sheet.tile?.precision ?? 5) +
                          (sheet.tile?.unit ? ' ' + sheet.tile.unit : sheet.metres ? ' m' : '') +
                          (masked(sheet, v) ? ' (masked)' : '')
                        : 'NoData'}
                    {!sheet.visible && ' (hidden)'}
                  </span>
                )
              })}
            </div>
          </>
        ) : (
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
            <strong>
              {overlay
                ? 'Pick a point or cell to inspect the layers.'
                : sheets.length > 1
                  ? 'Pick a cell to compare the layers.'
                  : 'Pick a cell to read its height.'}
            </strong>
            <span>
              {Math.abs(camera.elevation) > 74 && bases.size > 1
                ? 'Sheets overlap in this view. Use Solo to isolate a layer.'
                : 'Drag to orbit · Shift + drag to pan · Scroll or pinch to zoom'}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
