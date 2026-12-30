import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Focus, Minus, Plus, SquareDashedMousePointer, View } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { createDistrict } from './districtRenderer'
import { createPlan } from './plan'
import type { CityRenderer, CityFrame, ViewCommand } from './scenario'
import type { CityProbe, CitySite, CityGrid } from './types'

const keyboard: Record<string, ViewCommand> = {
  '+': 'in',
  '=': 'in',
  '-': 'out',
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Home: 'reset',
}
type Props = {
  site: CitySite
  grid: CityGrid
  frame: CityFrame | null
  onCanvas: (canvas: HTMLCanvasElement | null) => void
  onPick: (point: CityProbe | null) => void
  onPlan: (value: boolean) => void
  onError: (message: string) => void
  plan: boolean
  presenting: boolean
}

export function CityCanvas({ site, grid, frame, onCanvas, onPick, onPlan, onError, plan, presenting }: Props) {
  const description = useId()
  const node = useRef<HTMLCanvasElement>(null)
  const view = useRef<CityRenderer | null>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const [fallback, setFallback] = useState(false)
  useLayoutEffect(() => {
    const canvas = node.current
    if (!canvas) return
    const retry = () => {
      if (!fallback) setFallback(true)
      else onError('Your browser could not draw this city. Reload or choose another site.')
    }
    const context = fallback
      ? null
      : canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true, alpha: false })
    let renderer: CityRenderer
    try {
      renderer = context ? createDistrict(canvas, context, site, grid) : createPlan(canvas, site, grid)
    } catch {
      retry()
      return
    }
    onPlan(!context)
    onCanvas(canvas)
    view.current = renderer
    function resize() {
      if (canvas?.clientWidth && canvas.clientHeight) renderer.resize(canvas.clientWidth, canvas.clientHeight)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    canvas.addEventListener('webglcontextlost', retry)
    return () => {
      observer.disconnect()
      canvas.removeEventListener('webglcontextlost', retry)
      view.current = null
      renderer.dispose()
      onCanvas(null)
    }
  }, [site, grid, onCanvas, onError, onPlan, fallback])
  useLayoutEffect(() => {
    if (!frame) return
    const renderer = view.current
    try {
      renderer?.render(frame)
    } catch {
      // Finish the current layout pass before replacing a failed GL canvas.
      queueMicrotask(() => {
        if (renderer !== view.current) return
        if (!fallback) setFallback(true)
        else onError('The city view could not be drawn.')
      })
    }
  }, [frame, fallback, onError])
  function move(action: ViewCommand, pan = false) {
    view.current?.move(action, pan)
  }
  function selectCentre() {
    const canvas = node.current
    if (canvas) onPick(view.current?.pick(canvas.clientWidth / 2, canvas.clientHeight / 2) ?? null)
  }
  function key(event: KeyboardEvent) {
    // Let CityView handle Escape even when this canvas has focus during presentation.
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'Enter' && !presenting && frame) {
      if (!event.repeat) selectCentre()
    } else if (Object.hasOwnProperty.call(keyboard, event.key)) {
      move(keyboard[event.key], event.shiftKey && event.key.startsWith('Arrow'))
    } else return
    event.preventDefault()
  }
  function pick(e: PointerEvent<HTMLCanvasElement>) {
    const start = pointer.current
    pointer.current = null
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5 || !frame || presenting) return
    const rect = e.currentTarget.getBoundingClientRect()
    onPick(view.current?.pick(e.clientX - rect.left, e.clientY - rect.top) ?? null)
  }
  const commands = [
    { name: 'Zoom in', Icon: Plus, action: 'in' as const },
    { name: 'Zoom out', Icon: Minus, action: 'out' as const },
    { name: 'Reset city camera', Icon: Focus, action: 'reset' as const },
    ...(!plan ? [{ name: 'View city from above', Icon: View, action: 'plan' as const }] : []),
    { name: 'Inspect centre', Icon: SquareDashedMousePointer, action: 'pick' as const },
  ]
  return (
    <>
      <canvas
        key={String(fallback)}
        ref={node}
        aria-label={site.location.name + (plan ? ' city plan' : ' 3D city')}
        aria-describedby={description}
        tabIndex={0}
        className="ws-city-canvas"
        onKeyDown={key}
        onPointerDown={(e) => {
          pointer.current = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null
        }}
        onPointerUp={pick}
        onPointerCancel={() => {
          pointer.current = null
        }}
      />
      <span id={description} className="sr-only">
        {plan
          ? 'Zoom in and use the arrows to pan. Shift plus arrows moves in smaller steps.'
          : 'Use the arrows to orbit. Shift plus arrows pans the view.'}{' '}
        Plus and minus zoom. Home resets the view.{' '}
        {presenting ? 'Escape exits presentation.' : 'Enter inspects the centre. Escape clears the reading.'}
      </span>
      {!presenting && frame && (
        <div className="ws-city-nav" role="group" aria-label="City camera">
          {!plan && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Face north"
              title="Face north"
              onClick={() => move('north')}
            >
              <svg className="ws-city-north" viewBox="0 0 20 24" aria-hidden="true">
                <path d="M10 0 15 12 10 10 5 12Z" fill="#f28170" />
                <path d="M10 24 15 12 10 14 5 12Z" fill="currentColor" />
              </svg>
            </Button>
          )}
          {commands.map(({ name, Icon, action }) => (
            <Button
              variant="ghost"
              size="icon"
              key={name}
              title={name}
              aria-label={name}
              onClick={() => (action === 'pick' ? selectCentre() : move(action))}
            >
              <Icon />
            </Button>
          ))}
        </div>
      )}
    </>
  )
}
