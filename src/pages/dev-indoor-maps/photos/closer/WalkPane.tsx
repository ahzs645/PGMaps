/**
 * The walk that a photo is of, to go along: the photo, and under it the whole walk from the side, by time and height.
 * What does not fit is marked, and can be set between the photos before and after it.
 */
import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { Pause, Play, Route, StepForward } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useElementSize } from '@/hooks/useElementSize'
import type { LibraryPhoto } from '../library'
import { walkTime, type Walk } from '../walks'
import { pointColours } from './pointColours'
import { SPEEDS, type PlayWalk, type Speed } from './usePlayWalk'
import { clashOf, isLoose, type Step, type WalkPath } from './walkPath'

const { agrees: FITS, off: LOOSE } = pointColours
/** Pixels: how high the walk from the side is, and the room round it for the heights and the times. */
const HIGH = 116
const ROOM = { left: 42, right: 10, top: 10, foot: 20 }
/** Metres between the lines that tell the height: about a floor, and less on a level walk. */
const lineEach = (metres: number) => (metres > 10 ? 5 : metres > 4 ? 2 : 1)

const clock = (time?: string) => time?.slice(11, 19) ?? ''
const metres = (value: number) => `${Math.round(value).toLocaleString()} m`

/** Why a place does not fit: how far it is from the one beside it, for the time between them. */
function whyNot(steps: readonly Step[], i: number) {
  const clash = clashOf(steps, i)
  if (!clash) return 'It does not fit with the photos before and after it.'
  const { before, seconds, metres: far, up } = clash
  const apart = seconds < 1 ? 'less than a second' : seconds < 1.5 ? 'a second' : `${Math.round(seconds)} seconds`
  const how = Math.abs(up) > far ? `${metres(Math.abs(up))} ${up > 0 ? 'above' : 'below'}` : `${metres(far)} from`
  return `It does not fit the walk: ${how} the photo ${before ? 'before' : 'after'} it, taken ${apart} ${before ? 'earlier' : 'later'}.`
}

function SideView({ steps, at, onOpen }: { steps: readonly Step[]; at: number; onOpen: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(box, { box: 'content' })
  const last = Math.max(1, steps[steps.length - 1].seconds)
  const heights = steps.flatMap(({ height }) => height ?? [])
  const low = Math.min(...heights, Infinity) - 1
  const high = Math.max(...heights, -Infinity) + 1
  const across = Math.max(1, width - ROOM.left - ROOM.right)
  const foot = HIGH - ROOM.foot
  const x = (seconds: number) => ROOM.left + (seconds / last) * across
  const y = (height?: number) =>
    height === undefined ? foot : ROOM.top + (1 - (height - low) / (high - low)) * (foot - ROOM.top)
  const line = steps
    .filter((step) => !step.misfit && step.height !== undefined)
    .map((step, i) => `${i ? 'L' : 'M'}${x(step.seconds).toFixed(1)} ${y(step.height).toFixed(1)}`)
    .join('')
  const each = lineEach(high - low)
  const floors: number[] = []
  for (let height = Math.ceil(low / each) * each; height <= high; height += each) floors.push(height)
  const go = (event: PointerEvent) => {
    const seconds = ((event.clientX - event.currentTarget.getBoundingClientRect().left - ROOM.left) / across) * last
    const near = steps.reduce((a, b) => (Math.abs(b.seconds - seconds) < Math.abs(a.seconds - seconds) ? b : a))
    if (near !== steps[at]) onOpen(near.photo.id)
  }
  const key = (event: KeyboardEvent) => {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: steps.length - 1 }[event.key]
    if (to === undefined) return
    // Elsewhere the arrows follow the table, which may have another order.
    event.preventDefault()
    event.stopPropagation()
    if (steps[to]) onOpen(steps[to].photo.id)
  }
  const here = steps[at]
  return (
    <div ref={box} className="shrink-0">
      {width > 0 && (
        <svg
          role="slider"
          tabIndex={0}
          aria-label="Along the walk"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={at + 1}
          aria-valuetext={`Photo ${at + 1} of ${steps.length}, ${clock(here.photo.time)}`}
          data-testid="walk-side"
          width={width}
          height={HIGH}
          className="block cursor-ew-resize touch-none select-none rounded-md bg-muted/40 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onKeyDown={key}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId)
            go(event)
          }}
          onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && go(event)}
        >
          {floors.map((height) => (
            <g key={height}>
              <line x1={ROOM.left} x2={width - ROOM.right} y1={y(height)} y2={y(height)} className="stroke-border" />
              <text x={ROOM.left - 5} y={y(height) + 3} textAnchor="end" className="fill-muted-foreground text-2xs">
                {height} m
              </text>
            </g>
          ))}
          {[steps[0], steps[steps.length - 1]].map(({ photo, seconds }, i) => (
            <text
              key={i}
              x={x(seconds)}
              y={HIGH - 6}
              textAnchor={i ? 'end' : 'start'}
              className="fill-muted-foreground text-2xs tabular-nums"
            >
              {clock(photo.time)}
            </text>
          ))}
          <path d={line} fill="none" stroke={FITS} strokeWidth={2} strokeLinejoin="round" />
          {steps.filter(isLoose).map((step) => (
            <rect
              key={step.photo.id}
              x={x(step.seconds) - 3}
              y={y(step.height) - 3}
              width={6}
              height={6}
              transform={`rotate(45 ${x(step.seconds)} ${y(step.height)})`}
              fill={step.misfit ? LOOSE : 'none'}
              stroke={LOOSE}
              strokeWidth={1.5}
            />
          ))}
          <line
            x1={x(here.seconds)}
            x2={x(here.seconds)}
            y1={ROOM.top - 4}
            y2={foot + 4}
            className="stroke-foreground"
            strokeWidth={1.5}
          />
          <circle
            cx={x(here.seconds)}
            cy={y(here.height)}
            r={5}
            fill={isLoose(here) ? LOOSE : FITS}
            className="stroke-background"
            strokeWidth={2}
          />
        </svg>
      )}
    </div>
  )
}

export function WalkPane({
  photo,
  url,
  walk,
  path,
  play,
  locked,
  onOpen,
  onBetween,
}: {
  photo: LibraryPhoto
  url?: string
  /** The walk it is of, if it is of one. */
  walk?: Walk
  path?: WalkPath
  play: PlayWalk
  locked: boolean
  onOpen: (id: string) => void
  /** Sets it between the sure photos before and after it, where there are such. */
  onBetween?: () => void
}) {
  const steps = path?.steps
  const at = steps?.findIndex((step) => step.photo.id === photo.id) ?? -1
  const wrong = useMemo(() => steps?.flatMap((step, i) => (step.misfit ? [i] : [])) ?? [], [steps])
  const roughly = useMemo(() => steps?.filter((step) => isLoose(step) && !step.misfit).length ?? 0, [steps])
  const step = steps?.[at]
  if (!walk || !path || !steps || !step)
    return (
      <p className="p-3 text-sm">
        {photo.pano
          ? 'A panorama is not part of a walk.'
          : 'This photo is not part of a walk: it has no exact time, or fewer than three were taken one after another there.'}
      </p>
    )
  const open = (id: string) => {
    play.stop()
    onOpen(id)
  }
  const marks = [
    wrong.length && `${wrong.length.toLocaleString()} that nobody could walk to in the time`,
    roughly && `${roughly.toLocaleString()} known only roughly (open marks)`,
  ].filter(Boolean)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2" data-testid="walk-pane">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Button
          size="sm"
          variant={play.playing ? 'default' : 'outline'}
          disabled={play.ended && steps.length < 2}
          onClick={() => {
            if (play.ended) onOpen(steps[0].photo.id)
            play.toggle()
          }}
        >
          {play.playing ? <Pause /> : <Play />} {play.playing ? 'Pause' : 'Play the walk'}
        </Button>
        <SegmentedControl<`${Speed}`>
          label="Speed"
          size="sm"
          value={`${play.speed}`}
          onChange={(value) => play.setSpeed(Number(value) as Speed)}
          options={SPEEDS.map((speed) => ({ value: `${speed}` as const, label: `${speed}×` }))}
        />
        <span className="tabular-nums text-muted-foreground">
          {(at + 1).toLocaleString()} of {steps.length.toLocaleString()} · {walkTime(walk)} · {metres(path.metres)}
        </span>
        {wrong.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            disabled={wrong.length === 1 && wrong[0] === at}
            title="Opens the next photo that does not fit the walk."
            onClick={() => open(steps[wrong.find((i) => i > at) ?? wrong[0]].photo.id)}
          >
            <StepForward /> {wrong.length === 1 ? '1 does not fit' : `${wrong.length} do not fit`}
          </Button>
        )}
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-md bg-muted/60">
        {url ? (
          <img
            src={url}
            alt={photo.title ?? photo.name}
            draggable={false}
            className="absolute inset-0 size-full object-contain"
          />
        ) : (
          <p className="p-3 text-sm">Its picture is not kept here.</p>
        )}
      </div>
      <div className="flex min-h-9 flex-wrap items-center gap-2 text-xs">
        <p role={play.playing ? undefined : 'status'} className={isLoose(step) ? undefined : 'text-muted-foreground'}>
          {step.misfit
            ? whyNot(steps, at)
            : step.loose !== undefined
              ? `Its place is only known to about ${metres(step.loose)}.`
              : marks.length
                ? `Orange marks: ${marks.join(', ')}.`
                : 'Every place fits with the ones before and after it.'}
        </p>
        {isLoose(step) && onBetween && !play.playing && (
          <Button size="sm" variant="outline" disabled={locked} onClick={onBetween}>
            <Route /> Set it between the others
          </Button>
        )}
      </div>
      <SideView steps={steps} at={at} onOpen={open} />
    </div>
  )
}
