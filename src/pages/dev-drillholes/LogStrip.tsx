import type { KeyboardEvent, MouseEvent } from 'react'
import { formatGrade } from '@/lib/drillholes/grades'
import type { Sample, Span } from '@/lib/drillholes/intervals'
import { GROUPS, METALS, type Interval } from '@/lib/drillholes/sites'
import { cn } from '@/lib/utils'

const ASSAY_COLOR = '#0e7490'
const DEPTH_STEPS = [5, 10, 20, 25, 50, 100, 200, 500]
const MOST_DEPTH_LABELS = 9
/** Rock names closer together than this share of the depth would print over each other. */
const NAME_GAP_PERCENT = 4
/** Arrow keys move the marked depth by one part in this many of the hole, Page Up and Down by ten. */
const KEY_STEPS = 100
const metres = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })

const covers = (depth: number) => (span: Span) => span.from <= depth && depth <= span.to

export interface Track {
  /** Index into `METALS`. */
  metal: number
  samples: readonly Sample[]
}

const highestOf = (samples: readonly Sample[]) => samples.reduce((most, { value }) => Math.max(most, value), 0)

/** The geology log and the metals' assays, side by side down the hole. */
export function LogStrip({
  depth,
  log,
  tracks,
  best,
  mark,
  onMark,
}: {
  depth: number
  log: readonly Interval[]
  /** The metals drawn, side by side, each to its own highest sample. */
  tracks: readonly Track[]
  /** Intervals to show behind the assays. */
  best: readonly Span[]
  /** Metres down the hole. */
  mark: number | null
  onMark: (depth: number) => void
}) {
  const only = tracks.length === 1 ? tracks[0] : null
  const undetected = only?.samples.filter(({ value }) => value === 0).length ?? 0
  const step = DEPTH_STEPS.find((each) => depth / each <= MOST_DEPTH_LABELS) ?? 1000
  const percent = (meters: number) => (meters / depth) * 100
  const band = ({ from, to }: Span) => ({
    top: `${percent(from)}%`,
    height: `max(1px, ${percent(to - from)}%)`,
  })
  const names: { at: number; unit: string }[] = []
  for (const { from, to, unit } of log) {
    const at = percent((from + to) / 2)
    if (unit && at - (names.at(-1)?.at ?? -Infinity) >= NAME_GAP_PERCENT) names.push({ at, unit })
  }
  const markAt = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    onMark(Math.min(depth, Math.max(0, ((event.clientY - box.top) / box.height) * depth)))
  }
  const markByKey = (event: KeyboardEvent) => {
    const steps = { ArrowUp: -1, ArrowDown: 1, PageUp: -10, PageDown: 10 }[event.key]
    if (steps === undefined) return
    event.preventDefault()
    onMark(Math.min(depth, Math.max(0, (mark ?? 0) + (steps * depth) / KEY_STEPS)))
  }
  const there = mark === null ? null : describe(mark, log, tracks)
  return (
    <div className="mt-3 flex flex-1 flex-col text-xs">
      <div className="relative min-h-80 flex-1 cursor-crosshair" onClick={markAt} role="presentation">
        <div
          role="slider"
          tabIndex={0}
          aria-label="Depth"
          aria-orientation="vertical"
          aria-valuemin={0}
          aria-valuemax={Math.round(depth)}
          aria-valuenow={Math.round(mark ?? 0)}
          aria-valuetext={there ?? 'No depth chosen'}
          onKeyDown={markByKey}
          className="absolute inset-y-0 left-0 w-10 rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
        {Array.from({ length: Math.floor(depth / step) + 1 }, (_, index) => (
          <div
            key={index}
            className="pointer-events-none absolute inset-x-0 border-t border-border/70"
            style={{ top: `${percent(index * step)}%` }}
          >
            <span className="absolute left-0 top-0 tabular-nums text-muted-foreground">{index * step} m</span>
          </div>
        ))}
        <div className="absolute inset-y-0 left-12 w-8">
          {log.map((interval, index) => (
            <div
              key={index}
              className="absolute inset-x-0"
              style={{ ...band(interval), background: GROUPS[interval.group].color }}
              title={`${interval.from} to ${interval.to} m: ${interval.unit || GROUPS[interval.group].label}`}
            />
          ))}
        </div>
        {only &&
          names.map(({ at, unit }) => (
            <span
              key={at}
              className="absolute left-24 max-w-24 -translate-y-1/2 truncate bg-card pr-1"
              style={{ top: `${at}%` }}
              title={unit}
            >
              {unit}
            </span>
          ))}
        <div className={cn('absolute inset-y-0 right-0 flex gap-2', only ? 'left-52' : 'left-24')}>
          {tracks.map(({ metal, samples }) => (
            <MetalTrack key={metal} metal={metal} samples={samples} best={only ? best : []} band={band} />
          ))}
        </div>
        {mark !== null && (
          <div
            data-depth-mark=""
            className="pointer-events-none absolute inset-x-0 border-t-2 border-sky-500"
            style={{ top: `${percent(Math.min(mark, depth))}%` }}
          />
        )}
      </div>
      {there && (
        <p className="mt-2 font-medium tabular-nums" aria-live="polite">
          {there}
        </p>
      )}
      {only ? (
        <p className="mt-2 flex flex-wrap items-center justify-end gap-x-3 text-muted-foreground">
          {undetected > 0 && (
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-1 bg-muted-foreground/50" aria-hidden />
              Not detected in {undetected} of {only.samples.length} samples
            </span>
          )}
          {highestOf(only.samples) > 0 && (
            <span>
              {METALS[only.metal].label}, highest sample {formatGrade(only.metal, highestOf(only.samples))}
            </span>
          )}
        </p>
      ) : (
        tracks.length > 0 && (
          <>
            <dl className="mt-1 flex gap-2 pl-24">
              {tracks.map(({ metal, samples }) => (
                <div key={metal} className="min-w-0 flex-1 border-t pt-1">
                  <dt className="font-medium">
                    <abbr title={METALS[metal].label} className="no-underline">
                      {METALS[metal].column}
                    </abbr>
                  </dt>
                  <dd className="text-2xs text-muted-foreground">{formatGrade(metal, highestOf(samples))}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-muted-foreground">
              Each metal is drawn to its own highest sample, given under it. Compare where they rise, not how wide they
              are.
            </p>
          </>
        )
      )}
    </div>
  )
}

function MetalTrack({
  metal,
  samples,
  best,
  band,
}: Track & { best: readonly Span[]; band: (span: Span) => { top: string; height: string } }) {
  const highest = highestOf(samples)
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

function describe(depth: number, log: readonly Interval[], tracks: readonly Track[]): string {
  const rock = log.find(covers(depth))
  const said = [
    `${metres.format(depth)} m`,
    log.length > 0 && (rock ? rock.unit || GROUPS[rock.group].label : 'no geology logged'),
  ]
  const found = tracks.map(({ metal, samples }) => ({
    metal,
    // Where samples overlap the shortest speaks for the depth, as in the averages.
    sample: samples.filter(covers(depth)).sort((a, b) => a.to - a.from - (b.to - b.from))[0],
  }))
  if (found.length > 1 && !found.some(({ sample }) => sample)) said.push('not assayed')
  else
    for (const { metal, sample } of found) {
      const label = METALS[metal].label.toLowerCase()
      if (sample) said.push(`${label} ${formatGrade(metal, sample.value).toLowerCase()}`)
      else if (found.length === 1) said.push(`not assayed for ${label}`)
    }
  return said.filter(Boolean).join(' · ')
}
