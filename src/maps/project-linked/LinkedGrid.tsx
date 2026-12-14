import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Crosshair,
  Grid2x2,
  Minus,
  PinOff,
  Plus,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { MapGradientLegendItem } from '@/components/ui/map-panels'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useElementSize } from '@/hooks/useElementSize'
import { useIsMobile } from '@/hooks/useIsMobile'
import { LinkedCard } from '../../../standalone/atlas/comparison.js'
import type { LegendProps } from '../../../standalone/atlas/src/drawing'
import { layoutFor } from '../../../standalone/atlas/src/layout'
import { anchored, screen, type AtlasModel, type Point, type Tract } from '../../../standalone/atlas/src/model'
import { useAtlas } from '../../../standalone/atlas/src/useAtlas'
import { areaPoint } from './linkedAreas'

function LinkedLegend({ description, ...scale }: LegendProps) {
  return <MapGradientLegendItem variant="overlay" role="img" aria-label={description} {...scale} />
}

export interface GridHandle {
  select: (area: Tract) => void
  focus: (index: number) => void
  resetLayout: () => void
}

interface Props {
  model: AtlasModel
  selected: number[]
  onArea: (area?: Tract) => void
  table: ReactNode
  choose: () => void
  ref: Ref<GridHandle>
}

export function LinkedGrid(props: Props) {
  const container = useRef<HTMLDivElement>(null)
  const { width, height } = useElementSize(container)
  return (
    <div ref={container} className="h-full min-h-0 flex-1">
      {width > 0 && height > 0 && <Board {...props} width={width} height={height} />}
    </div>
  )
}

function Board({
  model,
  selected,
  choose,
  table,
  onArea,
  ref,
  width,
  height,
}: Props & { width: number; height: number }) {
  const [dialog, setDialog] = useState<'help' | 'places' | 'layout' | null>(null)
  const [first, setFirst] = useState(0)
  const [focus, setFocus] = useState<number | null>(null)
  const [preferred, setPreferred] = useState(4)
  const max = width >= 860 && height >= 530 ? 4 : width >= 306 && height >= 298 ? 2 : 1
  const limit = Math.min(preferred, max)
  const { cols, rows, count, page, pages, start, capacity } = layoutFor(
    selected.length,
    limit,
    Math.min(first, selected.length - 1),
    focus == null ? null : Math.min(focus, selected.length - 1),
    height > width,
  )
  const single = count === 1
  const gap = width < 640 ? 6 : 10
  const narrow = width < 650
  const pad = narrow ? 8 : 12
  // Leave the desktop sidebar's 32px toggle clear of first-column labels and map gestures.
  const left = useIsMobile() ? pad : 36
  const top = 52
  const bottom = 46
  const extra = single && height >= 425 ? (narrow ? 94 : 66) : 0
  const frame = {
    w: (width - left - pad - gap * (cols - 1)) / cols,
    h: Math.max(50, (height - top - bottom - extra - gap * (rows - 1)) / rows),
  }
  const { cam, control, scene, spot, point, pinned } = useAtlas(frame, model)
  const area = model.findTract(point)
  useEffect(() => {
    onArea(area)
  }, [area, onArea])
  const outside = spot.x < 0 || spot.x > frame.w || spot.y < 0 || spot.y > frame.h
  const current = model.metrics[selected[start]]
  const close = () => setDialog(null)
  const jump = useCallback(
    (p: Point, pin: boolean) => {
      control.move({ ...p, zoom: Math.max(control.camera().zoom, model.startZoom ?? 1) })
      control.inspect(p, 'touch')
      if (pin) control.inspect(p, 'pin')
    },
    [control, model.startZoom],
  )
  function zoom(scale: number) {
    const a = control.point()
    const c = control.camera()
    control.move(anchored(a, screen(a, c, frame), c.zoom * scale, frame))
  }
  function turn(step: number) {
    const next = (page + step + pages) % pages
    setFirst(next * capacity)
    if (focus !== null) setFocus(next)
  }
  const show = useCallback(
    (index: number) => {
      const position = selected.indexOf(index)
      if (position < 0) return
      setFirst(position)
      setFocus(position)
    },
    [selected],
  )
  const expand = useCallback(
    (index: number) => {
      if (single) {
        setFocus(null)
        if (preferred === 1) setPreferred(4)
      } else show(index)
    },
    [preferred, show, single],
  )
  useImperativeHandle(
    ref,
    () => ({
      focus: show,
      select(row) {
        const p = areaPoint(row)
        if (p) jump(p, true)
      },
      resetLayout() {
        setFirst(0)
        setFocus(null)
        setPreferred(4)
      },
    }),
    [show, jump],
  )
  const places = (
    <Button
      variant="ghost"
      size="sm"
      aria-label="Go to a place"
      data-testid="location"
      className="min-w-0 px-1.5"
      onClick={() => setDialog('places')}
    >
      <Crosshair className="text-primary" />
      <span className="truncate tabular-nums">
        {model.areaLabel} {area?.name ?? '—'}
      </span>
      <ChevronDown />
    </Button>
  )
  const unpin = (
    <Button
      variant="outline"
      size="sm"
      aria-label={outside ? 'Recenter selection' : 'Unpin selection'}
      onClick={() => (outside ? control.move({ ...point, zoom: cam.zoom }) : control.release())}
    >
      <PinOff />
      {outside ? 'Recenter' : 'Unpin'}
    </Button>
  )
  return (
    <div data-testid="atlas" className="flex h-full flex-col bg-muted/40 text-foreground">
      <div
        className="flex shrink-0 items-center justify-between gap-1 border-b bg-background px-2"
        style={{ height: top }}
      >
        <div className="flex min-w-0 items-center gap-1">
          <Button
            size="sm"
            data-testid="datasets"
            aria-label="Choose datasets"
            onClick={choose}
            className="gap-1.5 px-2"
          >
            <SlidersHorizontal />
            {width >= 360 ? 'Datasets ' : ''}
            {selected.length}
          </Button>
          {max > 1 && (
            <Button
              size="sm"
              aria-label="Change grid"
              variant="outline"
              className="gap-1.5 px-2"
              onClick={() => setDialog('layout')}
            >
              <Grid2x2 />
              {width >= 480 && (
                <span>
                  {cols} × {rows}
                </span>
              )}
            </Button>
          )}
          {!narrow && places}
          {!narrow && table}
        </div>
        <div className="flex items-center gap-0.5">
          <Button
            size="sm"
            className="px-2"
            variant="ghost"
            aria-label="Zoom out"
            disabled={cam.zoom <= 0.65}
            onClick={() => zoom(0.8)}
          >
            <Minus />
          </Button>
          <span className={width < 410 ? 'sr-only' : 'min-w-10 text-center text-xs tabular-nums'}>
            {Math.round((cam.zoom * 100) / (model.startZoom ?? 1))}%
          </span>
          <Button
            size="sm"
            className="px-2"
            variant="ghost"
            aria-label="Zoom in"
            disabled={cam.zoom >= 8}
            onClick={() => zoom(1.25)}
          >
            <Plus />
          </Button>
          <Button size="sm" className="px-2" variant="ghost" aria-label="Reset view" onClick={control.reset}>
            <RotateCcw />
          </Button>
          <Button
            size="sm"
            className="px-2"
            variant="ghost"
            aria-label="How to use and data sources"
            onClick={() => setDialog('help')}
          >
            <CircleHelp />
          </Button>
        </div>
      </div>
      <div
        className="grid shrink-0"
        style={{
          gap,
          paddingLeft: left,
          paddingRight: pad,
          paddingTop: gap,
          gridTemplateColumns: 'repeat(' + cols + ',minmax(0,1fr))',
        }}
      >
        {selected.slice(start, start + count).map((index) => (
          <LinkedCard
            key={index}
            index={index}
            Legend={LinkedLegend}
            {...{ cam, control, scene, spot, pinned, expand }}
            tract={area}
            focus={single}
            hideExpand={max === 1 || selected.length === 1 || (single && capacity > 1)}
          />
        ))}
        {count < rows * cols && (
          <Button
            variant="outline"
            aria-label="Add dataset"
            className="border-dashed text-muted-foreground"
            style={{ height: frame.h, gridColumn: 'span ' + (rows * cols - count) }}
            onClick={choose}
          >
            <Plus />
            Add dataset
          </Button>
        )}
      </div>
      {extra > 0 && (
        <div style={{ height: extra }} className="flex shrink-0 flex-col justify-center gap-1 px-4 pt-2 text-sm">
          <p>{current.detail}</p>
          <p className="text-xs text-muted-foreground">
            {current.table} · {model.period}
          </p>
        </div>
      )}
      <div className="flex min-h-0 flex-1 items-center justify-between gap-1 px-2 text-xs text-muted-foreground">
        {pinned ? unpin : narrow ? places : <span className="pl-1">Hover to inspect · Click to pin · Drag to pan</span>}
        {narrow && table}
        {pages > 1 ? (
          <div className="flex items-center gap-0.5">
            <Button size="sm" className="px-2" aria-label="Previous maps" variant="ghost" onClick={() => turn(-1)}>
              <ChevronLeft />
            </Button>
            <span className="whitespace-nowrap tabular-nums">
              {page + 1} / {pages}
            </span>
            <Button size="sm" className="px-2" aria-label="Next maps" variant="ghost" onClick={() => turn(1)}>
              <ChevronRight />
            </Button>
          </div>
        ) : (
          !narrow && (
            <span className="pr-1">
              {model.source} · {model.period}
            </span>
          )
        )}
      </div>
      {dialog === 'places' && (
        <PanelDialog size="md" title="Go to a place" subtitle={model.locationText(point)} onClose={close}>
          <div className="grid gap-2 sm:grid-cols-2">
            {model.places.map(([name, lon, lat]) => (
              <Button
                key={name}
                variant="outline"
                onClick={() => {
                  jump(model.project(lon, lat), false)
                  close()
                }}
              >
                {name}
              </Button>
            ))}
          </div>
        </PanelDialog>
      )}
      {dialog === 'layout' && (
        <PanelDialog size="md" title="Map layout" onClose={close}>
          <div className="space-y-2">
            {[4, 2, 1]
              .filter((g) => g <= max)
              .map((g) => (
                <ToggleRow
                  key={g}
                  aria-label={g + ' by ' + g}
                  label={g + ' × ' + g}
                  trailing={g === 1 ? 'Single map' : 'Up to ' + g * g + ' maps'}
                  active={(focus !== null ? 1 : limit) === g}
                  onClick={() => {
                    setFirst(start)
                    setFocus(null)
                    setPreferred(g === max ? 4 : g)
                    close()
                  }}
                />
              ))}
          </div>
        </PanelDialog>
      )}
      {dialog === 'help' && (
        <PanelDialog size="md" title="Using linked maps" subtitle={model.title + ' · ' + model.period} onClose={close}>
          <div className="space-y-4 text-sm leading-relaxed">
            <p>
              Use Datasets to choose up to 16 indicators. Each map follows the same marker. Expand a map to read its
              definition. Bookmark this page to reopen the same selection.
            </p>
            <p>
              Hover to inspect, click to pin and drag to pan. On touchscreens, slide one finger to inspect, then lift to
              keep the marker in place. Pan or pinch with two fingers.
            </p>
            <p>
              Focus a map and use the arrow keys to inspect. Enter pins the marker, Escape releases it, + and − zoom and
              0 resets the view.
            </p>
            <h3 className="font-semibold">About the estimates</h3>
            <p>{model.attribution}</p>
            <p>
              Each map uses its own scale. Values outside the limits use the end colours. Grey and N/A mean data is
              unavailable or the marker is outside the mapped area.
            </p>
            <p>{model.limitations}</p>
          </div>
        </PanelDialog>
      )}
    </div>
  )
}
