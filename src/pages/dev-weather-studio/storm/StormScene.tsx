import { useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronsDown, ChevronsUp, Focus, Minus, Orbit, Plane, Plus, Scan } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { flightAnnouncement } from './flightOverlay'
import type { StormLegend as Legend } from './legend'
import { StormLegend } from './StormLegend'
import { usePictureLight } from '@/lib/theme/picture'
import { DEFAULT_CAMERA } from './projection'
import { mountScene } from './scene'
import type { StormCamera, StormSceneProps } from './types'

const TOOLS = [
  { label: 'Zoom in', icon: Plus, action: 'in' },
  { label: 'Zoom out', icon: Minus, action: 'out' },
  { label: 'Look straight down', icon: Scan, action: 'top' },
  { label: 'Reset storm camera', icon: Focus, action: 'reset' },
  { label: 'Flight view', icon: Plane, action: 'flight' },
  { label: 'Auto-rotate storm', icon: Orbit, action: 'rotate' },
] as const

const FLIGHT_CONTROLS = [
  { label: 'Fly forward (W)', icon: ArrowUp, forward: 0.04, climb: 0 },
  { label: 'Fly backward (S)', icon: ArrowDown, forward: -0.04, climb: 0 },
  { label: 'Climb (E)', icon: ChevronsUp, forward: 0, climb: 0.05 },
  { label: 'Descend (Q)', icon: ChevronsDown, forward: 0, climb: -0.05 },
]

/** Suppress the placeholder during a brief transition between cached scans. */
function MissingVolume() {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const handle = window.setTimeout(() => setVisible(true), 750)
    return () => window.clearTimeout(handle)
  }, [])
  return visible ? (
    <p
      className="pointer-events-none absolute inset-0 grid place-content-center text-center text-xs text-muted-foreground"
      role="status"
    >
      No volume to display yet.
      <span>Check the active source and time.</span>
    </p>
  ) : null
}

export function StormScene({
  settings,
  onChange,
  volume,
  canvasRef,
  cameraRef,
  initialCamera,
  presentation = false,
  playing = false,
  empty,
}: StormSceneProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<ReturnType<typeof mountScene> | null>(null)
  const [announcement, announce] = useState('')
  const [reading, setReading] = useState(0)
  const [flight, setFlight] = useState(false)
  const [key, setKey] = useState<{ legend: Legend | null; creditSpace: number }>({ legend: null, creditSpace: 0 })
  const card = useRef<HTMLDivElement>(null)
  const description = useId()
  const light = usePictureLight()

  useLayoutEffect(() => {
    const instance = mountScene(canvas.current!, announce, setFlight, (legend, creditSpace) =>
      setKey({ legend, creditSpace }),
    )
    scene.current = instance
    return () => {
      instance.dispose()
      scene.current = null
    }
  }, [])
  // Tell the picture what the legend covers, so its labels and flight readout stay clear of it.
  const hasLegend = !presentation && !!key.legend
  useLayoutEffect(() => {
    const panel = card.current?.firstElementChild as HTMLElement | null | undefined
    if (!panel) return scene.current?.setCard(null, presentation)
    const measure = () =>
      scene.current?.setCard({ right: panel.offsetLeft + panel.offsetWidth, top: panel.offsetTop }, false)
    const observer = new ResizeObserver(measure)
    observer.observe(panel)
    observer.observe(canvas.current!)
    measure()
    return () => observer.disconnect()
  }, [hasLegend, presentation, key.creditSpace])
  useLayoutEffect(() => scene.current?.update(volume, settings, playing, light), [volume, settings, playing, light])
  useLayoutEffect(() => {
    if (initialCamera) scene.current?.setCamera(initialCamera)
  }, [initialCamera])
  useImperativeHandle(canvasRef, () => canvas.current!, [])
  useImperativeHandle(
    cameraRef,
    () => ({
      getCamera: () => scene.current?.getCamera() ?? DEFAULT_CAMERA,
      setCamera: (next: StormCamera) => scene.current?.setCamera(next),
      drawForExport: (ctx: CanvasRenderingContext2D, phaseMs?: number) =>
        scene.current?.drawForExport(ctx, phaseMs) ?? false,
    }),
    [],
  )

  function operate(action: (typeof TOOLS)[number]['action']) {
    if (action === 'rotate') return onChange({ ...settings, rotate: !settings.rotate })
    if (action === 'in' || action === 'out') {
      const current = scene.current?.getCamera()
      if (current) scene.current?.setCamera({ ...current, zoom: current.zoom * (action === 'in' ? 1.25 : 0.8) })
      return
    }
    if (settings.rotate) onChange({ ...settings, rotate: false })
    if (action === 'flight') {
      scene.current?.toggleFlight()
      canvas.current?.focus({ preventScroll: true })
      return
    }
    scene.current?.setCamera(action === 'top' ? { ...DEFAULT_CAMERA, yaw: 0, pitch: 90 } : DEFAULT_CAMERA)
    if (action === 'reset') scene.current?.clearProbe()
  }
  return (
    <div className="relative size-full min-h-0 overflow-hidden bg-[var(--ws-bg)]">
      <canvas
        ref={canvas}
        tabIndex={0}
        onKeyDownCapture={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey) return
          if (['Home', 'f', 'F'].includes(event.key) && settings.rotate) onChange({ ...settings, rotate: false })
        }}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.repeat || event.key.toLowerCase() !== 'r') return
          const camera = scene.current?.getCamera()
          const message = camera && volume && flightAnnouncement(volume, camera, settings.cloudTops)
          if (!message) return
          event.preventDefault()
          announce(message)
          // Repeat an unchanged reading only when explicitly requested.
          setReading((id) => id + 1)
        }}
        className="block size-full cursor-grab touch-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-300 active:cursor-grabbing"
        aria-label="Interactive 3D storm volume"
        aria-describedby={description}
        aria-keyshortcuts={flight ? 'R' : undefined}
      />
      <p className="sr-only" id={description}>
        Drag to orbit, hold Shift to pan, or use two fingers to pan and pinch to zoom. Use arrow keys to orbit, WASD to
        pan, plus or minus to zoom, and Home to reset. Click to read the{' '}
        {volume?.satellite ? 'nearest cloud top' : volume?.atmosphere ? 'highest relative humidity' : 'strongest echo'}{' '}
        along the line of sight. Enter samples the centre. Escape clears the reading. F enters and exits flight. In
        flight, use WASD to move, E to climb, Q to descend and the arrows to look around. Press R for a screen reader
        report at the camera.
      </p>
      <span
        className={
          announcement.startsWith('No ') && !presentation
            ? 'pointer-events-none absolute left-1/2 top-[65%] -translate-x-1/2 rounded-md border border-border bg-[var(--ws-panel)] px-3 py-2 text-center text-xs shadow-md'
            : 'sr-only'
        }
        role="status"
      >
        <span key={reading}>{announcement}</span>
      </span>
      {hasLegend && key.legend && (
        <div ref={card} className="contents">
          <StormLegend legend={key.legend} creditSpace={key.creditSpace} />
        </div>
      )}
      {!volume && (empty ?? <MissingVolume />)}
      {!presentation && (!empty || volume) && (
        <div
          role="group"
          aria-label="Storm camera"
          className="absolute right-3 top-3 flex max-h-[calc(100%-1.5rem)] flex-col items-center overflow-y-auto rounded-lg border border-border bg-[var(--ws-panel)] p-0.5 shadow-lg"
        >
          {TOOLS.filter(({ action }) => !flight || action !== 'rotate').map(({ icon: Icon, label, action }) => (
            <Button
              type="button"
              key={label}
              size="icon-field"
              touchSize="default"
              variant="ghost"
              className="aria-pressed:bg-primary/15 aria-pressed:text-primary"
              disabled={action === 'flight' && !flight && !volume}
              title={action === 'flight' ? (flight ? 'Return to orbit (F)' : 'Fly into the storm (F)') : label}
              aria-label={label}
              aria-pressed={action === 'rotate' ? settings.rotate : action === 'flight' ? flight : undefined}
              onClick={() => operate(action)}
            >
              <Icon aria-hidden="true" />
            </Button>
          ))}
          {flight &&
            FLIGHT_CONTROLS.map(({ label, icon: Icon, forward, climb }) => (
              <Button
                type="button"
                size="icon-field"
                touchSize="default"
                variant="ghost"
                className="shrink-0"
                key={label}
                title={label}
                aria-label={label}
                onClick={() => {
                  scene.current?.moveEye(forward, 0, climb)
                  canvas.current?.focus({ preventScroll: true })
                }}
              >
                <Icon aria-hidden="true" />
              </Button>
            ))}
          <InfoTip label="Storm navigation" className="size-8 items-center justify-center touch:size-10">
            {flight
              ? 'Drag or use arrows to look around. WASD moves, E climbs and Q descends. Shift-drag or use two fingers to move sideways and change height. Height can be exaggerated. Terrain coverage varies. R reads the camera sample to a screen reader. F returns to orbit.'
              : 'Drag or use arrows to orbit. Shift-drag, two fingers or WASD pan the view. Press F for a flight inside the scene.'}{' '}
            Scroll, pinch or press +/− to zoom. Home resets the camera. Click to inspect the
            {volume?.satellite
              ? ' nearest cloud top'
              : volume?.atmosphere
                ? ' highest relative humidity'
                : ' strongest echo'}{' '}
            along your line of sight.
            {!volume?.satellite && ' Peak and top include the full column, even above a cut.'}
          </InfoTip>
        </div>
      )}
    </div>
  )
}
