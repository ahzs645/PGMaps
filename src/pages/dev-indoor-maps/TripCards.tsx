import { useRef, type ComponentType, type TouchEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpLeft,
  ArrowUpRight,
  Check,
  ChartNoAxesColumnIncreasing,
  ConciergeBell,
  CornerUpLeft,
  CornerUpRight,
  DoorOpen,
  Footprints,
  MapPin,
  Undo2,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { GuideStep, Move } from './tripGuide'

/** PGMaps Field's cards show the same moves (`apps/mobile/src/indoor/TripCards.tsx`). */
const moves: Record<Move, ComponentType<{ className?: string }>> = {
  start: Footprints,
  straight: ArrowUp,
  left: CornerUpLeft,
  right: CornerUpRight,
  'bear-left': ArrowUpLeft,
  'bear-right': ArrowUpRight,
  around: Undo2,
  lift: ArrowUpDown,
  stairs: ChartNoAxesColumnIncreasing,
  ramp: ArrowUpRight,
  enter: DoorOpen,
  exit: DoorOpen,
  path: Footprints,
  desk: ConciergeBell,
  arrive: MapPin,
}
function MoveIcon({ move, className }: { move: Move; className?: string }) {
  const Icon = moves[move]
  return <Icon className={className} aria-hidden="true" />
}

// Beside the map rather than over and under it on a phone held sideways (`SHORT`).
const card =
  'pointer-events-auto w-full max-w-md rounded-2xl border bg-background shadow-lg [@media(max-height:500px)]:max-w-[17rem]'

/** Further along than up or down, so that a scroll or a tap is not taken for a swipe. */
const SWIPE = 48
export const swiped = (across: number, down: number) =>
  Math.abs(across) < SWIPE || Math.abs(across) < 1.5 * Math.abs(down) ? 0 : across < 0 ? 1 : -1

/** A swipe over the instruction goes on to the next step, or back. */
function useSwipe(go: (by: 1 | -1) => void) {
  const from = useRef<{ x: number; y: number }>(undefined)
  return {
    onTouchStart: ({ touches }: TouchEvent) => {
      from.current = touches.length === 1 ? { x: touches[0].clientX, y: touches[0].clientY } : undefined
    },
    onTouchEnd: ({ changedTouches }: TouchEvent) => {
      const touch = changedTouches[0]
      const start = from.current
      from.current = undefined
      const by = start && swiped(touch.clientX - start.x, touch.clientY - start.y)
      if (by) go(by)
    },
  }
}

/** What to do now, largest, above the map; what is left, with the way back and on, below it. */
export function TripCards({
  guide,
  index,
  name,
  phone,
  show,
  overview,
  finish,
}: {
  guide: GuideStep[]
  index: number
  name?: string
  /** The whole map is this trip's: no toolbar above the cards, no panel below, and the buttons say what they do. */
  phone?: boolean
  show: (index: number) => void
  overview: () => void
  finish: () => void
}) {
  const step = guide[index]
  const next = guide[index + 1]
  const swipe = useSwipe((by) => guide[index + by] && show(index + by))
  return (
    <div
      role="group"
      aria-label="Journey steps"
      className={cn(
        'pointer-events-none absolute z-10 flex flex-col justify-between gap-3',
        phone
          ? 'inset-x-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] top-[calc(0.5rem+env(safe-area-inset-top))] items-center [@media(max-height:500px)]:items-start'
          : 'inset-x-3 bottom-3 top-16 items-start max-sm:bottom-9',
      )}
      style={phone ? undefined : { marginTop: 'var(--map-mobile-toolbar-height, 0px)' }}
    >
      <div
        data-map-chrome
        data-testid="indoor-maneuver"
        className={cn(card, 'flex gap-3 p-3', phone && 'touch-pan-y')}
        {...(phone && swipe)}
      >
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
          <MoveIcon move={step.move} className="size-7" />
        </span>
        <div role="status" className="flex min-w-0 flex-1 flex-col justify-center">
          {step.distance && <div className="text-2xl font-bold leading-7">{step.distance}</div>}
          <div className={step.distance ? 'text-base font-medium leading-5' : 'text-lg font-bold leading-6'}>
            {step.title}
          </div>
          {next && (
            <div className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
              <MoveIcon move={next.move} className="size-3.5 shrink-0" />
              <span className="truncate">Then {next.title[0].toLowerCase() + next.title.slice(1)}</span>
            </div>
          )}
        </div>
        {!phone && (
          <Button variant="ghost" size="icon" aria-label="Route overview" onClick={overview}>
            <X />
          </Button>
        )}
      </div>
      <div data-map-chrome data-testid="indoor-trip" className={cn(card, 'space-y-3 p-3 max-sm:space-y-2')}>
        <div className="[@media(max-height:500px)]:hidden">
          <ProgressLine guide={guide} index={index} />
        </div>
        {phone ? (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate font-semibold">
                {next ? `${step.left.minutes} min · ${Math.round(step.left.metres)} m left` : 'You are there'}
              </div>
              <div className="truncate text-sm text-muted-foreground">
                Step {index + 1} of {guide.length} · {step.floor ?? step.place}
              </div>
            </div>
            <Button variant="outline" touchSize="lg" onClick={overview}>
              Exit
            </Button>
          </div>
        ) : (
          <div>
            <div className="truncate text-sm font-semibold [@media(max-height:500px)]:hidden">
              Directions to {name ?? 'your stop'}
            </div>
            <div className="text-xs text-muted-foreground">
              {step.left.minutes} min · {Math.round(step.left.metres)} m left · Step {index + 1} of {guide.length}
              <span className="sr-only"> · {step.floor ?? step.place}</span>
            </div>
          </div>
        )}
        <div className={cn('grid gap-2', phone ? 'grid-cols-[minmax(0,1fr)_minmax(0,2fr)]' : 'grid-cols-2')}>
          <Button
            variant="secondary"
            size="lg"
            className={cn(phone && 'px-2')}
            aria-label={phone ? 'Back a step' : 'Previous step'}
            disabled={!index}
            onClick={() => show(index - 1)}
          >
            <ArrowLeft className="size-5" /> {phone && 'Back'}
          </Button>
          {next ? (
            <Button size="lg" className={cn(phone && 'px-2')} aria-label="Next step" onClick={() => show(index + 1)}>
              {phone && 'Next step'} <ArrowRight className="size-5" />
            </Button>
          ) : (
            <Button size="lg" aria-label={phone ? 'Done' : 'Finish directions'} onClick={finish}>
              <Check className="size-5" /> {phone && 'Done'}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

/** The trip end to end: a dot for each step, a picture where a floor or a door is crossed. */
function ProgressLine({ guide, index }: { guide: GuideStep[]; index: number }) {
  return (
    <div className="relative mx-3 h-6" aria-hidden="true">
      <div className="absolute inset-x-0 top-2.5 h-1 rounded-full bg-muted-foreground/30" />
      <div
        className="absolute left-0 top-2.5 h-1 rounded-full bg-primary"
        style={{ width: guide[index].at * 100 + '%' }}
      />
      {guide.map((step, i) => {
        const big = step.landmark || i === guide.length - 1 || i === index
        return (
          <span
            key={i}
            style={{ left: step.at * 100 + '%', zIndex: i === index ? 2 : big ? 1 : 0 }}
            className={cn(
              'absolute top-3 grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border',
              big ? 'size-6' : 'size-2',
              i <= index
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-muted-foreground bg-background text-muted-foreground',
            )}
          >
            {big && <MoveIcon move={step.move} className="size-3.5" />}
          </span>
        )
      })}
    </div>
  )
}
