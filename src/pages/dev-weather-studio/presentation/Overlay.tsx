import { Check, Mic, Square, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { drawCaptions } from './captions'
import { frameAvailable } from './capture'
import { anchor, drawInk, type Point, type Pen, type Stroke } from './ink'
import type { Scene } from './types'

type CanvasRef = { current: HTMLCanvasElement | null }

function prepare(canvas: HTMLCanvasElement) {
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  const scale = Math.min(2, window.devicePixelRatio || 1)
  const ctx = canvas.getContext('2d')
  if (!ctx || width < 1 || height < 1) return null
  if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale)
  if (canvas.height !== Math.round(height * scale)) canvas.height = Math.round(height * scale)
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
  ctx.clearRect(0, 0, width, height)
  return { width, height, ctx }
}

function Titles({ scene }: { scene: Scene }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const paint = () => {
      const surface = prepare(canvas)
      if (surface && frameAvailable(scene)) {
        scene.map?.off('render', paint)
        drawCaptions(surface.ctx, scene, surface.width, surface.height, false)
      }
    }
    paint()
    if (scene.map && !frameAvailable(scene)) scene.map.on('render', paint)
    // The stage renders the new storm on its own animation frame. Wait for
    // that exact scan before switching the visible timestamp.
    const storm = scene.stormCanvasRef.current
    const scan = new MutationObserver(() => {
      if (!frameAvailable(scene)) return
      scan.disconnect()
      paint()
    })
    if (storm && scene.volumeTime && !frameAvailable(scene)) {
      scan.observe(storm, { attributes: true, attributeFilter: ['data-volume-time'] })
    }
    const observer = new ResizeObserver(paint)
    observer.observe(canvas)
    const timer = scene.clock !== 'off' ? window.setInterval(paint, 1000) : undefined
    return () => {
      observer.disconnect()
      scan.disconnect()
      scene.map?.off('render', paint)
      window.clearInterval(timer)
    }
  }, [scene])
  return (
    <canvas
      ref={ref}
      className="absolute inset-0 size-full"
      role="img"
      aria-label={[scene.headline, scene.title, scene.timeLabel, scene.attribution].filter(Boolean).join(' · ')}
    />
  )
}

interface InkProps {
  inkRef: CanvasRef
  map: Scene['map']
  strokes: Stroke[]
  pen: Pen
  label: string
  drawing: boolean
  onAdd: (stroke: Stroke) => void
}

function Ink({ inkRef, map, strokes, pen, label, drawing, onAdd }: InkProps) {
  const drag = useRef<{ id: number; stroke: Stroke; last: Point } | null>(null)
  const paint = useCallback(() => {
    const canvas = inkRef.current
    const surface = canvas && prepare(canvas)
    if (!surface) return
    const { ctx, width, height } = surface
    for (const stroke of strokes) drawInk(ctx, stroke, map, width, height)
    if (drag.current) drawInk(ctx, drag.current.stroke, map, width, height)
  }, [map, strokes, inkRef])

  useLayoutEffect(() => {
    const canvas = inkRef.current
    if (!canvas) return
    if (!drawing) drag.current = null
    paint()
    const observer = new ResizeObserver(paint)
    observer.observe(canvas)
    map?.on('move', paint)
    return () => {
      observer.disconnect()
      map?.off('move', paint)
    }
  }, [inkRef, map, paint, drawing])

  function trace(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawing) return
    const current = drag.current
    if (event.type === 'pointerdown') {
      if (current || event.button !== 0) return
    } else if (current?.id !== event.pointerId) return
    const target = event.currentTarget
    const bounds = target.getBoundingClientRect()
    const point: Point = [event.clientX - bounds.left, event.clientY - bounds.top]
    const anchored = anchor(point, map, bounds.width, bounds.height)
    if (!anchored.every(Number.isFinite)) return
    if (event.type === 'pointerdown') {
      if (pen === 'label') {
        if (label.trim()) onAdd({ pen, points: [anchored], label: label.trim() })
        return
      }
      target.setPointerCapture(event.pointerId)
      drag.current = { id: event.pointerId, stroke: { pen, points: [anchored] }, last: point }
      return
    }
    if (!current) return
    const { stroke, last } = current
    if (Math.hypot(last[0] - point[0], last[1] - point[1]) >= 2) {
      if (stroke.pen === 'arrow') stroke.points[1] = anchored
      else stroke.points.push(anchored)
      current.last = point
      paint()
    }
    if (event.type === 'pointerup') {
      drag.current = null
      if (stroke.points.length > 1) onAdd(stroke)
    }
  }
  return (
    <canvas
      ref={inkRef}
      className="absolute inset-0 size-full"
      style={{ pointerEvents: drawing ? 'auto' : 'none', touchAction: 'none', cursor: 'crosshair' }}
      aria-label="Presenter annotations"
      onPointerDown={trace}
      onPointerMove={trace}
      onPointerUp={trace}
      onLostPointerCapture={(event) => {
        if (drag.current?.id === event.pointerId) {
          drag.current = null
          paint()
        }
      }}
    />
  )
}

function Duration({ start }: { start: number }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(Math.floor((performance.now() - start) / 1000)), 500)
    return () => clearInterval(timer)
  }, [start])
  return (
    <span className="tabular-nums">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </span>
  )
}

function OnAirActions({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const view = ref.current?.parentElement?.parentElement
    let timer = 0
    const show = () => {
      setVisible(true)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setVisible(false), 2200)
    }
    show()
    view?.addEventListener('pointermove', show)
    view?.addEventListener('pointerdown', show)
    return () => {
      window.clearTimeout(timer)
      view?.removeEventListener('pointermove', show)
      view?.removeEventListener('pointerdown', show)
    }
  }, [])
  return (
    <div
      ref={ref}
      className={
        'absolute right-3 top-16 flex flex-col gap-1 transition-opacity hover:opacity-100 focus-within:opacity-100 focus-within:pointer-events-auto ' +
        (visible ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0')
      }
    >
      {children}
    </div>
  )
}

export function Overlay({
  scene,
  captureActions,
  error,
  microphone,
  recordingSince,
  stopRecording,
  touring,
  stopTour,
  undo,
  done,
  ...ink
}: InkProps & {
  scene: Scene
  captureActions: ReactNode
  error: string
  microphone: boolean
  recordingSince: number | 'starting' | null
  stopRecording: () => void
  touring: boolean
  stopTour: () => void
  undo: () => void
  done: () => void
}) {
  const actions = recordingSince !== null || touring || ink.drawing
  if (!actions && !scene.presenting && !ink.strokes.length) return null
  return (
    <div className="pointer-events-none absolute inset-0" data-weather-presentation="">
      {(ink.drawing || ink.strokes.length > 0) && <Ink {...ink} key={scene.mode} />}
      {scene.presenting && <Titles scene={scene} />}
      {scene.presenting && <OnAirActions>{captureActions}</OnAirActions>}
      {scene.presenting && error && (
        <p role="alert" className="absolute bottom-28 left-3 max-w-xs rounded bg-red-950 p-2 text-xs text-red-100">
          {error}
        </p>
      )}
      {actions && (
        <div
          className={
            scene.presenting
              ? scene.placement === 'lower'
                ? 'absolute right-3 top-40 flex max-w-[90%] flex-wrap justify-end gap-1'
                : 'absolute bottom-28 right-3 flex max-w-[90%] flex-wrap justify-end gap-1'
              : 'absolute left-1/2 top-24 flex w-max max-w-[90%] -translate-x-1/2 flex-wrap justify-center gap-1'
          }
        >
          {ink.drawing && (
            <>
              <Button
                className="pointer-events-auto"
                variant="secondary"
                size="sm"
                onClick={undo}
                disabled={!ink.strokes.length}
                aria-label="Undo last annotation"
              >
                <Undo2 />
              </Button>
              <Button className="pointer-events-auto" size="sm" onClick={done}>
                <Check /> Done
              </Button>
            </>
          )}
          {touring && (
            <Button className="pointer-events-auto" variant="secondary" size="sm" onClick={stopTour}>
              <Square /> Stop tour
            </Button>
          )}
          {recordingSince !== null && (
            <Button
              className="pointer-events-auto bg-red-700 text-white hover:bg-red-800"
              size="sm"
              onClick={stopRecording}
              aria-label={recordingSince === 'starting' ? 'Cancel recording startup' : 'Stop and save recording'}
              title={microphone ? 'Recording with microphone' : 'Silent recording'}
            >
              <Square className="fill-current" /> {microphone && <Mic aria-hidden="true" />}
              {recordingSince === 'starting' ? 'Starting…' : <Duration start={recordingSince} />}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
