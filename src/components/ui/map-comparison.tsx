import { useEffect, useRef, useState, type PointerEvent, type ReactNode, type Ref } from 'react'
import { Pause, Play } from 'lucide-react'
import { Button } from './button'
import { MapOverlay } from './map-panels'
import { MapSwipe } from './map-swipe'

export type ComparisonMode = 'single' | 'split' | 'lens' | 'replay'
export type ComparisonPosition = { split: number; x: number; y: number }

/** Maintain two full-size render targets across mode changes. Cameras belong to the host. */
export function MapComparison({
  mode,
  first,
  second,
  labels,
  badges,
  children,
  ready,
  testId = 'map-comparison',
  positionRef,
  initialLens,
}: {
  mode: ComparisonMode
  first: Ref<HTMLDivElement>
  second: Ref<HTMLDivElement>
  labels: [string, string]
  badges: [ReactNode, ReactNode]
  children: (sides: Array<0 | 1>) => ReactNode
  ready: boolean
  testId?: string
  initialLens?: string | null
  positionRef: { current: ComparisonPosition }
}) {
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!initialLens || !container.current) return
    const pct = initialLens.split(',').map(Number)
    if (pct.length === 2 && pct.every((x) => x >= 0 && x <= 100)) {
      const [x, y] = pct
      Object.assign(positionRef.current, { x, y })
      container.current.style.setProperty('--cx', x + '%')
      container.current.style.setProperty('--cy', y + '%')
    }
  }, [positionRef, initialLens])
  const [flip, setFlip] = useState(false)
  const [playing, setPlaying] = useState(false)
  const replay = mode === 'replay',
    lens = mode === 'lens'
  useEffect(() => {
    if (!replay || !playing) return
    const id = setInterval(() => setFlip((x) => !x), 1500)
    return () => clearInterval(id)
  }, [playing, replay])
  const position = (x: number, y: number) => {
    const el = container.current!
    positionRef.current.x = Math.max(0, Math.min(100, (100 * x) / el.clientWidth))
    positionRef.current.y = Math.max(0, Math.min(100, (100 * y) / el.clientHeight))
    el.style.setProperty('--cx', positionRef.current.x + '%')
    el.style.setProperty('--cy', positionRef.current.y + '%')
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!lens || !(e.target instanceof HTMLCanvasElement)) return
    const rect = e.currentTarget.getBoundingClientRect()
    position(e.clientX - rect.left, e.clientY - rect.top)
  }
  const clipPath =
    mode === 'single'
      ? 'inset(0 0 0 100%)'
      : lens
        ? 'circle(var(--comparison-radius) at var(--cx,50%) var(--cy,50%))'
        : replay
          ? flip
            ? 'none'
            : 'inset(0 0 0 100%)'
          : 'inset(0 0 0 var(--split,50%))'
  return (
    <div
      ref={container}
      data-testid={testId}
      data-ready={ready}
      className="relative isolate size-full overflow-hidden bg-[#101e24] [--comparison-radius:clamp(80px,17vw,230px)]"
      onPointerMove={move}
      onPointerDown={move}
    >
      <div className="absolute inset-0" ref={first} />
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden
        ref={second}
        style={{ clipPath }}
        data-testid={testId + '-reveal'}
      />
      {/* Keep both WebGL contexts mounted across modes. Only the swipe control changes. */}
      {mode === 'split' && (
        <div className="pointer-events-none absolute inset-0 [&_[role=slider]]:pointer-events-auto">
          <MapSwipe
            left={null}
            right={null}
            leftLabel={labels[0]}
            rightLabel={labels[1]}
            onPositionChange={(percent) => {
              positionRef.current.split = percent
              container.current?.style.setProperty('--split', percent + '%')
            }}
          />
        </div>
      )}
      {lens && (
        <div
          aria-label="Move lens with arrow keys"
          role="group"
          tabIndex={0}
          onKeyDown={(e) => {
            const step = 20,
              box = container.current!,
              rim = e.currentTarget
            const change: Record<string, [number, number]> = {
              ArrowUp: [0, -step],
              ArrowDown: [0, step],
              ArrowLeft: [-step, 0],
              ArrowRight: [step, 0],
            }
            if (!(e.key in change)) return
            e.preventDefault()
            const [dx, dy] = change[e.key]
            position(rim.offsetLeft + dx, Math.min(box.clientHeight, rim.offsetTop + dy))
          }}
          style={{ left: 'var(--cx,50%)', top: 'var(--cy,50%)' }}
          className="pointer-events-none absolute aspect-square w-[calc(2*var(--comparison-radius))] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-lg focus-visible:ring-4"
        />
      )}
      {(!replay || !flip) && badges[0]}
      {mode !== 'single' && (!replay || flip) && badges[1]}
      {children(mode === 'single' ? [0] : replay ? [flip ? 1 : 0] : [0, 1])}
      {replay && (
        <MapOverlay position="bottom-right" className="flex gap-1 p-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setPlaying((v) => !v)}
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause /> : <Play />}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setPlaying(false)
              setFlip((v) => !v)
            }}
          >
            {flip ? 'Show A' : 'Show B'}
          </Button>
        </MapOverlay>
      )}
    </div>
  )
}
