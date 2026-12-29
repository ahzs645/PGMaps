import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type TouchEvent } from 'react'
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
  Flag,
  MapPin,
  Undo2,
  Volume2,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { spokenCue } from './routeHelp'
import type { HelpMode } from './TripHelp'
import type { DisplayStorey, Storey } from './indoorLevels'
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

// Keep short cards inside the same 288px strip as guideColumn, including the two 8px margins.
// Container queries use rem so the action labels can adapt when the reader enlarges text.
const card =
  'pointer-events-auto w-full max-w-md rounded-2xl border bg-background shadow-lg [container-type:inline-size] [@media(max-height:500px)_and_(min-width:468px)]:max-w-[272px]'
const actionPadding = '[@container(max-width:15rem)]:px-1'
const wideLabel = '[@container(max-width:12rem)]:sr-only'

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
  arrival,
  shown,
  previewFloor,
  phone,
  show,
  overview,
  finish,
  returnTrip,
  help,
}: {
  guide: GuideStep[]
  index: number
  name?: string
  arrival?: string
  shown?: DisplayStorey
  previewFloor: (level: Storey) => void
  /** The whole map is this trip's: no toolbar above the cards, no panel below, and the buttons say what they do. */
  phone?: boolean
  show: (index: number) => void
  overview: () => void
  finish: () => void
  returnTrip?: () => void
  help?: (mode: HelpMode) => void
}) {
  const step = guide[index]
  const next = guide[index + 1]
  // Larger text can leave the previous floor buttons at the top of a scrolled card.
  // Start each new instruction at its title, keeping focus on the navigation controls.
  const maneuver = useRef<HTMLDivElement>(null)
  function revealCue() {
    if (maneuver.current) maneuver.current.scrollTop = 0
  }
  useLayoutEffect(revealCue, [index])
  const [spoken, setSpoken] = useState<{ text: string; count: number }>()
  const utterance = useRef<SpeechSynthesisUtterance | undefined>(undefined)
  useEffect(
    () => () => {
      if (utterance.current) {
        window.speechSynthesis.cancel()
        utterance.current = undefined
      }
    },
    [guide, index],
  )
  function repeat() {
    revealCue()
    const text = spokenCue(guide, index)
    if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
      setSpoken((last) => ({ text, count: (last?.count ?? 0) + 1 }))
      return
    }
    if (utterance.current) window.speechSynthesis.cancel()
    const cue = new SpeechSynthesisUtterance(text)
    utterance.current = cue
    cue.onend = () => {
      if (utterance.current === cue) utterance.current = undefined
    }
    window.speechSynthesis.speak(cue)
  }
  const swipe = useSwipe((by) => guide[index + by] && show(index + by))
  return (
    <div
      role="group"
      aria-label="Journey steps"
      className={cn(
        'pointer-events-none absolute z-10 flex flex-col justify-between gap-3 [@media(max-height:500px)]:gap-1.5',
        phone
          ? 'inset-x-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] top-[calc(0.5rem+env(safe-area-inset-top))] items-center sm:right-16 [@media(max-height:500px)]:inset-x-[8px] [@media(max-height:500px)_and_(min-width:468px)]:items-start'
          : // Keep the map controls accessible beside the cards when the tablet sidebar is open.
            'bottom-3 left-3 right-16 top-16 items-start max-sm:bottom-9',
      )}
      style={phone ? undefined : { marginTop: 'var(--map-mobile-toolbar-height, 0px)' }}
    >
      <div
        data-map-chrome
        ref={maneuver}
        data-testid="indoor-maneuver"
        className={cn(
          card,
          'flex min-h-0 gap-3 overflow-y-auto p-3 [@media(max-height:500px)]:gap-2 [@media(max-height:500px)]:p-2',
          phone &&
            'touch-pan-y [@media(min-height:501px)]:max-h-[34%] [@media(max-height:500px)_and_(max-width:467px)]:max-h-[28%]',
        )}
        {...(phone && swipe)}
      >
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground [@media(max-height:500px)]:size-9 [@container(max-width:14rem)]:hidden">
          <MoveIcon move={step.move} className="size-7" />
        </span>
        <div role="status" className="my-auto flex min-w-0 flex-1 flex-col break-words">
          {step.distance && <div className="text-2xl font-bold leading-7">{step.distance}</div>}
          <div
            className={
              step.distance
                ? 'text-base font-medium leading-5'
                : 'text-lg font-bold leading-6 [@media(max-height:500px)]:text-base [@media(max-height:500px)]:leading-5'
            }
          >
            {step.title}
          </div>
          {!next && arrival && <p className="mt-1 text-sm font-medium">{arrival}</p>}
          {step.landings ? (
            <div className="mt-1 flex flex-wrap items-center gap-1 text-sm font-medium">
              {step.lift && <span className="mr-1">{step.lift}</span>}
              <div role="group" aria-label="Preview floors" className="flex flex-wrap items-center gap-1">
                {step.landings.map(({ level, label }, i) => (
                  <span key={level}>
                    {i === 1 && ' → '}
                    <Button
                      size="sm"
                      className={actionPadding}
                      variant={shown === level ? 'default' : 'outline'}
                      aria-label={'Preview ' + label}
                      aria-pressed={shown === level}
                      onClick={() => previewFloor(level)}
                    >
                      {label}
                    </Button>
                  </span>
                ))}
              </div>
            </div>
          ) : (
            step.transition && (
              <p className="mt-1 text-sm font-medium">{[step.lift, step.transition].filter(Boolean).join(' · ')}</p>
            )
          )}
          {next && (
            <div
              className={cn(
                'mt-1 flex items-center gap-1.5 text-sm text-muted-foreground',
                step.landings && '[@media(max-height:380px)]:sr-only',
              )}
            >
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
      <div
        data-map-chrome
        data-testid="indoor-trip"
        className={cn(
          card,
          'flex max-h-[65%] shrink-0 flex-col gap-3 overflow-y-auto p-3 max-sm:gap-2 [@media(max-height:500px)]:gap-1.5 [@media(max-height:500px)]:p-2',
          phone && 'gap-2 [@media(min-height:501px)]:max-h-[40%] [@media(max-width:467px)]:max-h-[40%]',
        )}
      >
        <div
          className={cn('[@media(max-height:500px)]:hidden [@container(max-width:14rem)]:hidden', phone && 'md:hidden')}
        >
          <ProgressLine guide={guide} index={index} />
        </div>
        {phone ? (
          <div className="flex items-center justify-between gap-3 [@container(max-width:12rem)]:gap-1">
            <div className="min-w-0">
              <div className="truncate font-semibold [@container(max-width:12rem)]:whitespace-normal">
                {next ? `${step.left.time} · ${Math.round(step.left.metres)} m left` : 'You are there'}
              </div>
              <div className="truncate text-sm text-muted-foreground [@container(max-width:12rem)]:whitespace-normal">
                Step {index + 1} of {guide.length}
                <span
                  className={
                    step.landings
                      ? '[@media(max-height:500px)]:sr-only [@container(max-width:14rem)]:sr-only'
                      : undefined
                  }
                >
                  {' '}
                  · {step.transition ?? step.floor ?? step.place}
                </span>
              </div>
            </div>
            <Button variant="outline" touchSize="lg" className={actionPadding} onClick={overview}>
              Exit
            </Button>
          </div>
        ) : (
          <div>
            <div className="truncate text-sm font-semibold [@media(max-height:500px)]:hidden">
              Directions to {name ?? 'your stop'}
            </div>
            <div className="text-xs text-muted-foreground">
              {step.left.time} · {Math.round(step.left.metres)} m left · Step {index + 1} of {guide.length}
              <span className="sr-only"> · {step.transition ?? step.floor ?? step.place}</span>
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-1">
          {!next && returnTrip ? (
            <Button
              size="sm"
              className={actionPadding}
              variant="outline"
              aria-label="Return to start"
              onClick={returnTrip}
            >
              Return
            </Button>
          ) : (
            help && (
              <Button size="sm" className={actionPadding} variant="outline" onClick={() => help('sign')}>
                I’m lost
              </Button>
            )
          )}
          <Button size="sm" className={actionPadding} variant="ghost" onClick={repeat} aria-label="Repeat instruction">
            <Volume2 /> <span className={wideLabel}>Repeat</span>
          </Button>
          <span role="status" className="sr-only">
            {spoken && <span key={spoken.count}>{spoken.text}</span>}
          </span>
          {help && (
            <Button
              size="sm"
              className={actionPadding}
              variant="ghost"
              aria-label="Report a problem"
              onClick={() => help('report')}
            >
              <Flag className="hidden [@container(max-width:12rem)]:block" /> <span className={wideLabel}>Report</span>
            </Button>
          )}
        </div>
        <div className={cn('grid gap-2', phone ? 'grid-cols-[minmax(0,1fr)_minmax(0,2fr)]' : 'grid-cols-2')}>
          <Button
            variant="secondary"
            size="lg"
            className={cn(phone && 'px-2')}
            aria-label={phone ? 'Back a step' : 'Previous step'}
            disabled={!index}
            onClick={() => show(index - 1)}
          >
            <ArrowLeft className="size-5" />{' '}
            {phone && <span className="[@container(max-width:15rem)]:sr-only">Back</span>}
          </Button>
          {next ? (
            <Button size="lg" className={cn(phone && 'px-2')} aria-label="Next step" onClick={() => show(index + 1)}>
              {phone && 'Next step'}{' '}
              <ArrowRight className={cn('size-5', phone && '[@container(max-width:12rem)]:hidden')} />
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
