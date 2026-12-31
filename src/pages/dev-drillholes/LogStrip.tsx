import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { Blocks, Maximize, Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useElementSize } from '@/hooks/useElementSize'
import { fitView, panView, showDepth, zoomView, type DepthView } from '@/lib/drillholes/depthView'
import type { Match } from '@/lib/drillholes/formations'
import { formatGrade } from '@/lib/drillholes/grades'
import type { Sample, Span } from '@/lib/drillholes/intervals'
import { GROUPS, METALS, type Interval } from '@/lib/drillholes/sites'
import { cn } from '@/lib/utils'
import { rockFill } from './patterns'
import type { Pointing } from './pointing'
import type { RockColors } from './useRockColors'

const ASSAY_COLOR = '#0e7490'
const DEPTH_STEPS = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500]
const MOST_DEPTH_LABELS = 9
/** Rock names closer together than this many pixels would print over each other. */
const NAME_GAP_PX = 17
/** A short hole is not stretched past this many pixels a metre. */
const MOST_PX_PER_M = 16
const LEAST_HEIGHT_PX = 260
/** Arrow keys move the marked depth by one part in this many of what is shown, Page Up and Down by ten. */
const KEY_STEPS = 100
const ZOOM_STEP = 1.5
/** A press that moves further than this many pixels moved the log, and marks nothing. */
const CLICK_PX = 4
const metres = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })

const covers = (depth: number) => (span: Span) => span.from <= depth && depth <= span.to

export interface Track {
  /** Index into `METALS`. */
  metal: number
  samples: readonly Sample[]
}

type Matches = readonly (Match | null)[] | null
const SURE = { high: 'sure', medium: 'likely', low: 'a guess' } as const
const matchWords = (match: Match) => `${match.name} (${SURE[match.confidence]}: ${match.why})`

const highestOf = (samples: readonly Sample[]) => samples.reduce((most, { value }) => Math.max(most, value), 0)
/** Where samples overlap the shortest speaks for the depth, as in the averages. */
const sampleAt = (samples: readonly Sample[], depth: number) =>
  samples.filter(covers(depth)).sort((a, b) => a.to - a.from - (b.to - b.from))[0]

/** The geology log and the metals' assays, side by side down the hole. */
export function LogStrip({
  id,
  length,
  deepest,
  log,
  rock,
  matches,
  rocks,
  pointing,
  tracks,
  best,
  mark,
  onMark,
  onMetal,
}: {
  /** The hole's. */
  id: string
  length: number
  /** The last depth logged or assayed. */
  deepest: number
  log: readonly Interval[]
  /** Where rock starts, metres down the hole. */
  rock: number | null
  /** The unit of each entry of the log, once asked for. */
  matches: Matches
  rocks: RockColors
  pointing: Pointing
  /** The metals drawn, side by side, each to its own highest sample. */
  tracks: readonly Track[]
  /** Intervals to show behind the assays. */
  best: readonly Span[]
  /** Metres down the hole. */
  mark: number | null
  onMark: (depth: number) => void
  /** A metal's name pressed among several. */
  onMetal: (metal: number) => void
}) {
  const fit = fitView(length, deepest)
  const [chosenView, setView] = useState<DepthView | null>(null)
  // The pointer may be on this hole in the 3D view.
  const under = useSyncExternalStore(pointing.subscribe, pointing.get)
  const pointed = under?.id === id ? under.depth : null
  // A log closed under the pointer never hears it leave.
  useEffect(() => () => pointing.set(null), [pointing])
  const box = useRef<HTMLDivElement>(null)
  const { height } = useElementSize(box)
  const view = chosenView ?? fit

  // A depth chosen in another pane can be outside what is shown.
  const [shownMark, setShownMark] = useState(mark)
  if (shownMark !== mark) {
    setShownMark(mark)
    if (mark !== null) {
      const next = showDepth(view, mark, length)
      if (next !== view) setView(next)
    }
  }

  const zoom = (
    factor: number,
    at = mark !== null && covers(mark)({ from: view.top, to: view.top + view.span }) ? mark : view.top + view.span / 2,
  ) => setView(zoomView(view, factor, at, length))
  const depthAt = (clientY: number) => {
    const area = box.current!.getBoundingClientRect()
    return Math.min(length, Math.max(0, view.top + ((clientY - area.top) / area.height) * view.span))
  }

  const wheel = useEffectEvent((event: WheelEvent) => {
    const away = event.deltaY
    // Fully out, the wheel is the page's again.
    if (!away || (away > 0 && view.span >= length && !event.shiftKey)) return
    event.preventDefault()
    if (event.shiftKey) setView(panView(view, (away / 800) * view.span, length))
    else zoom(Math.exp(Math.max(-0.5, Math.min(0.5, away / 500))), depthAt(event.clientY))
  })
  useEffect(() => {
    const element = box.current
    const listen = (event: WheelEvent) => wheel(event)
    // React's own wheel listener cannot stop the page scrolling.
    element?.addEventListener('wheel', listen, { passive: false })
    return () => element?.removeEventListener('wheel', listen)
  }, [])

  /** Fingers or the mouse button down on the log, and what was shown when the first or second landed. */
  const held = useRef({ points: new Map<number, number>(), from: view, starts: [] as number[], moved: false })
  const hold = () => {
    held.current.from = view
    held.current.starts = [...held.current.points.values()]
  }
  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button) return
    if (!held.current.points.size) held.current.moved = false
    held.current.points.set(event.pointerId, event.clientY)
    hold()
  }
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const { points, from, starts } = held.current
    if (event.pointerType === 'mouse') pointing.set({ id, depth: depthAt(event.clientY) })
    if (!points.has(event.pointerId)) return
    points.set(event.pointerId, event.clientY)
    const area = event.currentTarget.getBoundingClientRect()
    const now = [...points.values()]
    if (now.length > 1) {
      held.current.moved = true
      const apart = Math.max(10, Math.abs(starts[0] - starts[1]))
      const share = ((starts[0] + starts[1]) / 2 - area.top) / area.height
      setView(zoomView(from, apart / Math.max(10, Math.abs(now[0] - now[1])), from.top + share * from.span, length))
    } else if (held.current.moved || Math.abs(now[0] - starts[0]) > CLICK_PX) {
      held.current.moved = true
      event.currentTarget.setPointerCapture(event.pointerId)
      setView(panView(from, ((starts[0] - now[0]) / area.height) * from.span, length))
    }
  }
  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (!held.current.points.delete(event.pointerId)) return
    if (!held.current.moved && event.type === 'pointerup') onMark(depthAt(event.clientY))
    hold()
  }
  const markByKey = (event: KeyboardEvent) => {
    const steps = { ArrowUp: -1, ArrowDown: 1, PageUp: -10, PageDown: 10 }[event.key]
    if (steps !== undefined) onMark(Math.min(length, Math.max(0, (mark ?? view.top) + (steps * view.span) / KEY_STEPS)))
    else if (event.key === '+' || event.key === '=') zoom(1 / ZOOM_STEP)
    else if (event.key === '-') zoom(ZOOM_STEP)
    else if (event.key === '0') setView(null)
    else return
    event.preventDefault()
  }

  const only = tracks.length === 1 ? tracks[0] : null
  const undetected = only?.samples.filter(({ value }) => value === 0).length ?? 0
  const read = pointed ?? mark
  const zoomed = view.span < fit.span
  return (
    <div className="flex flex-1 flex-col text-xs">
      <Readout depth={read} view={view} length={length} log={log} matches={matches} tracks={tracks} onMetal={onMetal} />
      <div
        ref={box}
        onPointerDown={press}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={() => pointing.set(null)}
        role="presentation"
        className="relative flex-1 cursor-crosshair select-none overflow-hidden border-y"
        style={{
          minHeight: LEAST_HEIGHT_PX,
          maxHeight: Math.max(LEAST_HEIGHT_PX, fit.span * MOST_PX_PER_M),
          // A finger scrolls the page past the log until there is more of the log to move to.
          touchAction: zoomed ? 'none' : 'pan-y',
        }}
      >
        <div
          role="slider"
          tabIndex={0}
          aria-label="Depth"
          aria-orientation="vertical"
          aria-valuemin={0}
          aria-valuemax={Math.round(length)}
          aria-valuenow={Math.round(mark ?? 0)}
          aria-valuetext={mark === null ? 'No depth chosen' : describe(mark, log, tracks, matches)}
          onKeyDown={markByKey}
          className="absolute inset-y-0 left-0 w-10 rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
        <Columns
          view={view}
          height={height || LEAST_HEIGHT_PX}
          length={length}
          deepest={deepest}
          log={log}
          rock={rock}
          matches={matches}
          rocks={rocks}
          tracks={tracks}
          best={best}
        />
        {pointed !== null && pointed !== mark && (
          <Line at={pointed} view={view} className="border-t border-sky-500/60" />
        )}
        {mark !== null && <Line at={mark} view={view} className="border-t-2 border-sky-500" marked />}
      </div>
      <div className="mt-1 flex h-7 shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Zoom in on the log"
          title="Zoom in"
          onClick={() => zoom(1 / ZOOM_STEP)}
        >
          <Plus className="size-3.5" aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Zoom out of the log"
          title="Zoom out"
          disabled={view.span >= length}
          onClick={() => zoom(ZOOM_STEP)}
        >
          <Minus className="size-3.5" aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Fit the log"
          title="Fit"
          disabled={!chosenView}
          onClick={() => setView(null)}
        >
          <Maximize className="size-3.5" aria-hidden />
        </Button>
        {log.length > 0 && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="aria-pressed:bg-accent"
            aria-label="Rock patterns"
            title="Rock patterns"
            aria-pressed={rocks.marked}
            onClick={() => rocks.setMarked(!rocks.marked)}
          >
            <Blocks className="size-3.5" aria-hidden />
          </Button>
        )}
        {undetected > 0 && (
          <span className="ml-auto flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <span className="h-2.5 w-1 shrink-0 bg-muted-foreground/50" aria-hidden />
            <span className="truncate">
              Not detected in {undetected} of {only!.samples.length} samples
            </span>
          </span>
        )}
      </div>
    </div>
  )
}

/** Left edges the heads and the columns share: depth, rock, its name, then the metals. */
const NAMES = 'left-24 w-[min(26%,13rem)]'
const TRACKS = { one: 'left-[calc(6.5rem+min(26%,13rem))]', all: 'left-24' }

/** What is at a depth, in a head that keeps its height so that pointing never moves the log. */
function Readout({
  depth,
  view,
  length,
  log,
  matches,
  tracks,
  onMetal,
}: {
  depth: number | null
  view: DepthView
  length: number
  log: readonly Interval[]
  matches: Matches
  tracks: readonly Track[]
  onMetal: (metal: number) => void
}) {
  const index = depth === null ? -1 : log.findIndex(covers(depth))
  const rock = log[index]
  const match = matches?.[index]
  const end = view.top + view.span
  const where =
    depth === null
      ? `${metres.format(view.top)} to ${metres.format(end)} m${end < length || view.top > 0 ? ` of ${metres.format(length)} m` : ''}`
      : [
          `${metres.format(depth)} m`,
          log.length > 0 && (rock ? rock.unit || GROUPS[rock.group].label : 'No geology logged'),
          match && `${match.name} (${SURE[match.confidence]})`,
        ]
          .filter(Boolean)
          .join(' · ')
  const many = tracks.length > 1
  return (
    <div data-log-head="" className={cn('relative shrink-0', !tracks.length ? 'h-6' : many ? 'h-[4.5rem]' : 'h-11')}>
      <p className="truncate font-medium tabular-nums leading-6" title={match ? `${where}: ${match.why}` : where}>
        {where}
      </p>
      <dl className={cn('absolute bottom-1 right-0 top-6 flex gap-2', many ? TRACKS.all : TRACKS.one)}>
        {tracks.map(({ metal, samples }) => {
          const { column, label } = METALS[metal]
          const sample = depth === null ? undefined : sampleAt(samples, depth)
          const said =
            depth === null
              ? `to ${formatGrade(metal, highestOf(samples)).toLowerCase()}`
              : sample
                ? formatGrade(metal, sample.value)
                : 'Not assayed'
          return (
            <div key={metal} className={cn('min-w-0 flex-1', !many && 'flex items-baseline gap-1.5')}>
              <dt className="font-medium">
                {many ? (
                  <button
                    type="button"
                    onClick={() => onMetal(metal)}
                    title={`${label} alone`}
                    aria-label={`${label} alone`}
                    className="underline decoration-dotted underline-offset-2"
                  >
                    {column}
                  </button>
                ) : (
                  label
                )}
              </dt>
              <dd className={cn('tabular-nums text-muted-foreground', many ? 'text-2xs leading-tight' : 'truncate')}>
                {said}
              </dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}

function Line({ at, view, className, marked }: { at: number; view: DepthView; className: string; marked?: boolean }) {
  return (
    <div
      data-depth-mark={marked ? '' : undefined}
      className={cn('pointer-events-none absolute inset-x-0', className)}
      style={{ top: `${((at - view.top) / view.span) * 100}%` }}
    />
  )
}

function Columns({
  view,
  height,
  length,
  deepest,
  log,
  rock,
  matches,
  rocks,
  tracks,
  best,
}: {
  view: DepthView
  height: number
  length: number
  deepest: number
  log: readonly Interval[]
  rock: number | null
  matches: Matches
  rocks: RockColors
  tracks: readonly Track[]
  best: readonly Span[]
}) {
  const end = view.top + view.span
  const only = tracks.length === 1
  const percent = (depth: number) => ((depth - view.top) / view.span) * 100
  const band = ({ from, to }: Span) => ({
    top: `${percent(from)}%`,
    height: `max(1px, ${((to - from) / view.span) * 100}%)`,
  })
  const inView = ({ from, to }: Span) => to >= view.top && from <= end
  const step = DEPTH_STEPS.find((each) => view.span / each <= MOST_DEPTH_LABELS) ?? 1000
  const first = Math.ceil(view.top / step)
  const marks = Array.from({ length: Math.floor(end / step) - first + 1 }, (_, index) => (first + index) * step)
  const gap = (NAME_GAP_PX / height) * 100
  // A label hangs under its line, so one at the very bottom would be cut in half.
  const labelled = (depth: number) => percent(depth) <= 100 - gap
  const names: { at: number; unit: string }[] = []
  for (const { from, to, unit } of log.filter(inView)) {
    // The middle of the part in view, so a thick unit keeps its name when zoomed in.
    const at = percent((Math.max(from, view.top) + Math.min(to, end)) / 2)
    if (unit && at - (names.at(-1)?.at ?? -gap / 2) >= gap) names.push({ at, unit })
  }
  return (
    <>
      {marks.map((depth) => (
        <div
          key={depth}
          className="pointer-events-none absolute inset-x-0 border-t border-border/70"
          style={{ top: `${percent(depth)}%` }}
        >
          {labelled(depth) && (
            <span className="absolute left-0 top-0 tabular-nums text-muted-foreground">{metres.format(depth)} m</span>
          )}
        </div>
      ))}
      <div className="absolute inset-y-0 left-14 w-8">
        {log.map((interval, index) => {
          if (!inView(interval)) return null
          const match = matches?.[index]
          return (
            <div
              key={index}
              className="absolute inset-x-0"
              style={{ ...band(interval), ...rockFill(interval.group, rocks.colors[interval.group], rocks.marked) }}
              title={[
                `${interval.from} to ${interval.to} m: ${interval.unit || GROUPS[interval.group].label}`,
                match && matchWords(match),
              ]
                .filter(Boolean)
                .join(' · ')}
            />
          )
        })}
      </div>
      {(only || !tracks.length) &&
        names.map(({ at, unit }) => (
          <span
            key={at}
            className={cn('absolute -translate-y-1/2 truncate', only ? NAMES : 'left-24 right-0')}
            style={{ top: `${at}%` }}
            title={unit}
          >
            <span className="bg-card pr-1">{unit}</span>
          </span>
        ))}
      <div className={cn('absolute inset-y-0 right-0 flex gap-2', only ? TRACKS.one : TRACKS.all)}>
        {tracks.map(({ metal, samples }) => (
          <MetalTrack
            key={metal}
            metal={metal}
            highest={highestOf(samples)}
            samples={samples.filter(inView)}
            best={only ? best.filter(inView) : []}
            band={band}
          />
        ))}
      </div>
      {rock !== null && rock >= view.top && rock <= end && (
        <div
          data-rock-line=""
          className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-foreground/70"
          style={{ top: `${percent(rock)}%` }}
        >
          <span
            className={cn(
              'absolute right-0 rounded-sm bg-card/90 px-1 text-2xs font-medium tabular-nums',
              percent(rock) > 50 ? 'bottom-0.5' : 'top-0.5',
            )}
          >
            Rock at {metres.format(rock)} m
          </span>
        </div>
      )}
      {deepest < length && deepest < end && (
        <div
          className="pointer-events-none absolute inset-x-0 border-t border-dashed border-muted-foreground"
          style={{ top: `${percent(deepest)}%` }}
        />
      )}
    </>
  )
}

function MetalTrack({
  metal,
  highest,
  samples,
  best,
  band,
}: Track & { highest: number; best: readonly Span[]; band: (span: Span) => { top: string; height: string } }) {
  return (
    <div className="relative min-w-0 flex-1">
      {best.map((interval) => (
        <div
          key={interval.from}
          className="absolute inset-x-0 rounded-sm bg-muted-foreground/20"
          style={band(interval)}
        />
      ))}
      {samples.map((sample, index) => (
        <div
          key={index}
          className={sample.value ? 'absolute left-0' : 'absolute left-0 w-1 bg-muted-foreground/50'}
          style={
            sample.value
              ? { ...band(sample), width: `${(sample.value / highest) * 100}%`, background: ASSAY_COLOR }
              : band(sample)
          }
          title={`${sample.from} to ${sample.to} m: ${METALS[metal].label.toLowerCase()} ${formatGrade(metal, sample.value).toLowerCase()}`}
        />
      ))}
    </div>
  )
}

/** A depth in words, for a screen reader. */
function describe(depth: number, log: readonly Interval[], tracks: readonly Track[], matches: Matches): string {
  const index = log.findIndex(covers(depth))
  const rock = log[index]
  const match = matches?.[index]
  const said = [
    `${metres.format(depth)} m`,
    log.length > 0 && (rock ? rock.unit || GROUPS[rock.group].label : 'no geology logged'),
    match && matchWords(match),
    ...tracks.map(({ metal, samples }) => {
      const sample = sampleAt(samples, depth)
      const label = METALS[metal].label.toLowerCase()
      return sample ? `${label} ${formatGrade(metal, sample.value).toLowerCase()}` : `not assayed for ${label}`
    }),
  ]
  return said.filter(Boolean).join(' · ')
}
