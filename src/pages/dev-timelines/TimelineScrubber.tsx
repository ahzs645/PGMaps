import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useElementSize } from '@/hooks/useElementSize'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { cn } from '@/lib/utils'
import type { TimelineSpec } from './catalogue'
import { Hand } from './hand'
import { startHaptics } from './haptics'
import { clamp, readPalette, type Kit } from './kit'
import type { Chip, Readout, Scene, Variant } from './variants/base'

interface Status {
  readout: Readout
  chips: Chip[]
  cursor: string | null
}

/**
 * One scrubber on a canvas: it turns pointer, wheel and keys into the variant's moves, draws it every
 * frame, and says so when the moment it stands on changes. `demo` counts up to replay the gesture.
 */
export function TimelineScrubber({
  kit,
  spec,
  variant,
  demo,
  compact,
  haptics,
  onScene,
  className,
}: {
  kit: Kit
  spec: TimelineSpec
  variant: Variant
  demo: number
  /** A phone: a lower canvas, and one line for the readout and one for the buttons. */
  compact: boolean
  haptics: boolean
  onScene: (scene: Scene) => void
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const size = useElementSize(box)
  const { resolvedTheme, forcedTheme } = useTheme()
  const dark = (forcedTheme ?? resolvedTheme) === 'dark'
  const [status, setStatus] = useState<Status | null>(null)
  const report = useRef(onScene)
  useEffect(() => {
    report.current = onScene
  })
  const hand = useMemo(() => new Hand(kit, spec, variant), [kit, spec, variant])
  useEffect(() => () => hand.stopDemo(), [hand])
  const played = useRef(demo)
  useEffect(() => {
    if (demo === played.current) return
    played.current = demo
    hand.playDemo()
  }, [demo, hand])

  useLayoutEffect(() => {
    const element = canvas.current
    if (!element || !size.width || !size.height) return
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    element.width = Math.round(size.width * ratio)
    element.height = Math.round(size.height * ratio)
    const context = element.getContext('2d')!
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    kit.resize(context, size.width, size.height, getComputedStyle(element).fontFamily, compact)
    kit.setPalette(readPalette(element, dark))
    variant.layout()
  }, [kit, variant, size, dark, compact])

  useEffect(() => {
    if (!haptics || !box.current) return
    kit.setHaptics(startHaptics(box.current))
    return () => kit.setHaptics(null)
  }, [kit, haptics])

  useEffect(() => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)')
    let request = 0
    let before = performance.now()
    let [saidScene, saidStatus] = ['', '']
    let coloured = false
    const frame = (now: number) => {
      request = requestAnimationFrame(frame)
      if (!kit.width) return
      const dt = clamp(now - before, 1, 48)
      before = now
      // The page's colours change in an effect after this component's, so they are read a frame later.
      if (!coloured && canvas.current) {
        kit.setPalette(readPalette(canvas.current, dark))
        coloured = true
      }
      const drawn = hand.tick(dt)
      const pointer = ghost.current
      if (pointer) {
        pointer.toggleAttribute('data-on', !!drawn)
        pointer.toggleAttribute('data-pressed', !!drawn?.pressed)
        if (drawn) pointer.style.transform = `translate(${drawn.x}px, ${drawn.y}px)`
      }
      variant.advance?.(dt)
      kit.clear(calm.matches)
      variant.frame(dt)

      const scene = variant.scene()
      const sceneKey = JSON.stringify(scene)
      if (sceneKey !== saidScene) {
        saidScene = sceneKey
        report.current(scene)
      }
      const next = { readout: variant.readout(), chips: variant.chips(), cursor: variant.cursor() }
      const nextKey = JSON.stringify(next)
      if (nextKey !== saidStatus) {
        saidStatus = nextKey
        setStatus(next)
      }
    }
    request = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(request)
  }, [kit, variant, dark, hand])

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return
      event.preventDefault()
      hand.wheel(event.deltaX)
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [hand])

  const at = (event: React.PointerEvent): [x: number, y: number, touch: boolean] => {
    const { left, top } = event.currentTarget.getBoundingClientRect()
    return [event.clientX - left, event.clientY - top, event.pointerType === 'touch']
  }
  const readout = status?.readout
  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div className={cn('px-3', compact && 'flex gap-1.5 text-sm leading-5')}>
        <p
          className={cn(
            'font-semibold tabular-nums',
            !compact ? 'text-lg leading-6' : spec.dated ? 'sr-only' : 'whitespace-nowrap',
          )}
          data-testid="timeline-moment"
        >
          {readout?.title ?? '\u00a0'}
        </p>
        <p
          className={cn(
            'text-sm leading-5 text-muted-foreground',
            // Room for the longest line, so the panel never changes height while you scrub.
            compact
              ? 'h-5 min-w-0 truncate'
              : spec.vertical
                ? 'line-clamp-5 min-h-[6.25rem]'
                : 'line-clamp-2 min-h-10 workspace-desktop:min-h-5',
          )}
        >
          {readout?.detail}
        </p>
      </div>
      <div
        ref={box}
        role="slider"
        tabIndex={0}
        aria-label={`${spec.name} timeline`}
        aria-orientation={spec.vertical ? 'vertical' : 'horizontal'}
        aria-valuemin={0}
        aria-valuemax={readout?.max ?? 0}
        aria-valuenow={readout?.now ?? 0}
        aria-valuetext={readout && `${readout.title}. ${readout.detail}`}
        className={cn(
          'relative min-h-0 touch-none select-none overflow-hidden rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring',
          spec.vertical && 'flex-1',
        )}
        style={spec.vertical ? undefined : { height: compact ? spec.compact : spec.height }}
        onKeyDown={(event) => {
          if (event.metaKey || event.ctrlKey || event.altKey) return
          if (hand.key(event.key, event.shiftKey)) event.preventDefault()
        }}
        onPointerDown={(event) => {
          if (event.button) return
          event.currentTarget.setPointerCapture(event.pointerId)
          hand.press(...at(event))
        }}
        onPointerMove={(event) => hand.move(...at(event))}
        onPointerUp={(event) => hand.lift(...at(event))}
        onPointerCancel={(event) => hand.lift(...at(event))}
        onPointerLeave={() => hand.leave()}
      >
        <canvas
          ref={canvas}
          aria-hidden
          className="absolute inset-0 size-full"
          style={{ cursor: status?.cursor ?? 'none' }}
        />
        <div
          ref={ghost}
          aria-hidden
          className="group pointer-events-none absolute left-0 top-0 opacity-0 transition-opacity data-[on]:opacity-100"
        >
          <span className="absolute -left-3 -top-3 size-8 scale-150 rounded-full border-2 border-foreground opacity-0 transition group-data-[pressed]:scale-100 group-data-[pressed]:opacity-90" />
          <svg viewBox="0 0 26 26" className="size-6 -translate-x-1 -translate-y-0.5 fill-background stroke-foreground">
            <path d="M4 3v17l4.6-4.2 3 6.6 3-1.3-3-6.5h6.3z" strokeWidth={1.4} />
          </svg>
        </div>
      </div>
      {!!status?.chips.length && (
        <div className={cn('flex gap-1.5 px-3 pt-1', compact ? 'overflow-x-auto pb-1.5' : 'flex-wrap pb-3')}>
          {status.chips.map((chip) => (
            <Button
              key={chip.label}
              type="button"
              size="xs"
              touchSize="sm"
              variant={chip.on ? 'default' : 'outline'}
              aria-pressed={chip.on}
              className="shrink-0 tabular-nums"
              onClick={() => {
                hand.stopDemo()
                chip.press()
              }}
            >
              {chip.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
