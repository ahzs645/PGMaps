import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Navigation2, Layers3, Map as MapIcon, Minus, Plus, Scan, LocateFixed } from 'lucide-react'
import { useElementSize } from '@/hooks/useElementSize'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { usePictureLight } from '@/lib/theme/picture'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { stages, at, type Grid, type Result } from './model'
import type { Settings } from './route'
import { mountDisplay, type Display } from './display'

const options = [
  { value: 'stack', label: 'Layers', icon: Layers3 },
  { value: 'map', label: 'Map', icon: MapIcon },
] as const

export function Board({
  grid,
  result,
  settings,
  pg,
  update,
}: {
  grid: Grid
  result: Result
  settings: Settings
  pg: number
  update: (changes: Partial<Settings>) => void
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const [fallback, setFallback] = useState(false)
  const { width, height } = useElementSize(host)
  const light = usePictureLight()
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const canvas = useRef<HTMLCanvasElement>(null)
  const map = useRef<HTMLCanvasElement>(null)
  const north = useRef<SVGSVGElement>(null)
  const bar = useRef<HTMLSpanElement>(null)
  const pin = useRef<HTMLButtonElement>(null)
  const display = useRef<Display | null>(null)
  const focus = settings.cell ?? pg
  const tier = stages.indexOf(settings.stage)
  const plan = settings.plan || fallback
  const show = useEffectEvent(() => {
    display.current?.change({ width, height, tier, focus, plan, result, light, motion: !reduced })
  })
  useEffect(() => {
    if (!canvas.current || !map.current || !north.current || !bar.current || !pin.current) return
    const dom = { canvas: canvas.current, map: map.current, north: north.current, bar: bar.current, pin: pin.current }
    const frame = requestAnimationFrame(() => {
      display.current = mountDisplay(dom, grid, () => setFallback(true))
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

  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null)
  function start(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0 || !(e.target instanceof HTMLCanvasElement)) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const p = drag.current
    if (p?.id !== e.pointerId) return
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y
    if (!p.moved && Math.hypot(dx, dy) < 4) return
    p.moved = true
    display.current?.drag(dx, dy)
    p.x = e.clientX
    p.y = e.clientY
  }
  function end(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== e.pointerId) return
    if (!drag.current.moved) {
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
    <>
      <div className="bc-map-controls">
        {fallback ? (
          <span className="text-xs">2D map · 3D unavailable</span>
        ) : (
          <SegmentedControl
            options={options}
            value={plan ? 'map' : 'stack'}
            label="Display BC grid"
            fullWidth={false}
            onChange={(v) => update({ plan: v === 'map' })}
          />
        )}
        <Button
          size="sm"
          variant="ghost"
          aria-label="Inspect Prince George"
          title="Inspect Prince George"
          onClick={() => {
            display.current?.home()
            update({ cell: pg })
          }}
        >
          <LocateFixed />
          <span>Prince George</span>
        </Button>
        <div className="ml-auto flex">
          <Button
            size="icon-sm"
            variant="ghost"
            title="Zoom out"
            aria-label="Zoom out"
            onClick={() => display.current?.zoom(1 / 1.6)}
          >
            <Minus />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title="Zoom in"
            aria-label="Zoom in"
            onClick={() => display.current?.zoom(1.6)}
          >
            <Plus />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title="Fit British Columbia"
            aria-label="Fit British Columbia"
            onClick={() => display.current?.home()}
          >
            <Scan />
          </Button>
        </div>
      </div>
      <div
        ref={setHost}
        className="bc-scene"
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
          {focus === pg && <span>Prince George</span>}
        </Button>
        <div className="bc-scale" aria-hidden="true">
          <Navigation2 ref={north} size={18} />
          <b>N</b>
          <span ref={bar} />
        </div>
        <span className="bc-cue text-2xs">{plan ? 'Select a cell' : 'Drag to rotate · Select a cell'}</span>
      </div>
    </>
  )
}
