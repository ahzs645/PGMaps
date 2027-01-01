import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { House, Layers3, LocateFixed, Minus, Navigation2, Plus } from 'lucide-react'
import { useElementSize } from '@/hooks/useElementSize'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { usePictureLight } from '@/lib/theme/picture'
import { Button } from '@/components/ui/button'
import { MapControlGroup, MapControlItem, MapControlStack } from '@/components/ui/map-control-button'
import { PictureScaleBar, type PictureScale } from '@/components/ui/map-scale-bar'
import { PictureCredits } from '@/components/ui/picture-credits'
import { stages, at, type Grid, type Result } from './model'
import type { Settings } from './route'
import { mountDisplay, type Display } from './display'

export function Board({
  grid,
  result,
  settings,
  pg,
  update,
  children,
}: {
  grid: Grid
  result: Result
  settings: Settings
  pg: number
  update: (changes: Partial<Settings>) => void
  /** The heading over the picture. */
  children: ReactNode
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const [fallback, setFallback] = useState(false)
  const { width, height } = useElementSize(host)
  const light = usePictureLight()
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const canvas = useRef<HTMLCanvasElement>(null)
  const map = useRef<HTMLCanvasElement>(null)
  const north = useRef<SVGSVGElement>(null)
  const scale = useRef<PictureScale>(null)
  const pin = useRef<HTMLButtonElement>(null)
  const display = useRef<Display | null>(null)
  const focus = settings.cell ?? pg
  const tier = stages.indexOf(settings.stage)
  const plan = settings.plan || fallback
  const show = useEffectEvent(() => {
    display.current?.change({ width, height, tier, focus, plan, result, light, motion: !reduced })
  })
  useEffect(() => {
    if (!canvas.current || !map.current || !north.current || !pin.current) return
    const dom = { canvas: canvas.current, map: map.current, north: north.current, pin: pin.current }
    const frame = requestAnimationFrame(() => {
      display.current = mountDisplay(
        dom,
        grid,
        (metresPerPixel) => scale.current?.(metresPerPixel),
        () => setFallback(true),
      )
      show()
    })
    return () => {
      cancelAnimationFrame(frame)
      display.current?.dispose()
      display.current = null
    }
  }, [grid])
  useEffect(() => {
    show()
  }, [width, height, tier, focus, plan, result, reduced, light])

  const touch = useMediaQuery('(pointer: coarse)')
  const drag = useRef<{ id: number; x: number; y: number; by: 'move' | 'turn' | 'finger'; moved: boolean } | null>(null)
  function start(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || (e.button !== 0 && e.button !== 2) || !(e.target instanceof HTMLCanvasElement)) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const by = e.pointerType === 'touch' ? 'finger' : e.shiftKey || e.button === 2 ? 'turn' : 'move'
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, by, moved: false }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const p = drag.current
    if (p?.id !== e.pointerId) return
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y
    if (!p.moved && Math.hypot(dx, dy) < 4) return
    p.moved = true
    display.current?.drag(dx, dy, p.by)
    p.x = e.clientX
    p.y = e.clientY
  }
  function end(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== e.pointerId) return
    if (!drag.current.moved && e.button === 0) {
      const rect = e.currentTarget.getBoundingClientRect()
      update({ cell: display.current?.pick(e.clientX - rect.left, e.clientY - rect.top) ?? null })
    }
    drag.current = null
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return
    const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
    const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
    if (dx || dy) {
      const step = e.shiftKey ? 10 : 1
      const cell = at(grid, (focus % grid.width) + dx * step, Math.floor(focus / grid.width) + dy * step)
      if (cell !== null) update({ cell })
    } else if (e.key === 'Enter') update({ cell: focus })
    else if (e.key === 'Escape') update({ cell: null })
    else if (e.key === '+' || e.key === '=') display.current?.zoom(1.6)
    else if (e.key === '-') display.current?.zoom(1 / 1.6)
    else if (e.key === 'Home') display.current?.home()
    else return
    e.preventDefault()
  }
  return (
    <div className="cv-scene bc-scene">
      <div
        ref={setHost}
        className="bc-grid"
        role="group"
        data-testid="screening-grid"
        tabIndex={0}
        aria-label="Inspect the BC grid. Arrow keys move one cell, Shift moves ten. Enter selects, Escape clears and Home fits the grid."
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={() => {
          drag.current = null
        }}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={key}
      >
        <canvas ref={canvas} hidden={plan} aria-label="Stacked BC screening layers" />
        <canvas ref={map} hidden={!plan} aria-label="BC screening map" />
        <Button
          ref={pin}
          size="icon-2xs"
          variant="ghost"
          className="bc-pin"
          onClick={() => update({ cell: focus })}
          aria-label={focus === pg ? 'Prince George grid cell' : 'Selected grid cell'}
        >
          <i />
          {focus === pg && <span className="cv-tag">Prince George</span>}
        </Button>
      </div>
      {children}
      <MapControlStack label="Map tools">
        <MapControlGroup>
          <MapControlItem label="Fit British Columbia" onClick={() => display.current?.home()}>
            <House className="size-4" />
          </MapControlItem>
          <MapControlItem label="Zoom in" onClick={() => display.current?.zoom(1.6)}>
            <Plus className="size-4" />
          </MapControlItem>
          <MapControlItem label="Zoom out" onClick={() => display.current?.zoom(1 / 1.6)}>
            <Minus className="size-4" />
          </MapControlItem>
        </MapControlGroup>
        <MapControlGroup>
          <MapControlItem
            label="3D layers"
            title={fallback ? '3D is unavailable in this browser' : '3D layers'}
            pressed={!plan}
            disabled={fallback}
            onClick={() => update({ plan: !plan })}
          >
            <Layers3 className="size-4" />
          </MapControlItem>
          <MapControlItem
            label="Inspect Prince George"
            onClick={() => {
              display.current?.home()
              update({ cell: pg })
            }}
          >
            <LocateFixed className="size-4" />
          </MapControlItem>
        </MapControlGroup>
      </MapControlStack>
      <div className="cv-note">
        {fallback ? (
          <span>2D map · 3D unavailable</span>
        ) : settings.cell === null ? (
          <span>
            {plan ? 'Select a cell' : touch ? 'Drag to turn · Select a cell' : 'Drag to move · Shift + drag to turn'}
          </span>
        ) : null}
      </div>
      <span className="bc-north" title="North">
        <Navigation2 ref={north} size={14} aria-hidden="true" />N
      </span>
      <PictureScaleBar ref={scale} maxWidth={90} />
      <PictureCredits>Global Wind Atlas 4.0 · NRCan · BC · Mapzen</PictureCredits>
    </div>
  )
}
