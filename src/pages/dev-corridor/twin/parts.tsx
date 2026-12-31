import { cssPictureColour } from '@/lib/theme/picture'
import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import type { ComponentProps, ReactNode } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Droplets,
  Flame,
  Leaf,
  Mountain,
  Shovel,
  Siren,
  TreePine,
  Waves,
  Wind,
  X,
  type LucideIcon,
} from 'lucide-react'
import { OutlookChart as Outlook } from '@pgmaps/geo-toolkit/ui/outlook-chart'
import { LevelMark } from '@pgmaps/geo-toolkit/ui/level-mark'
import { Sparkline } from '@pgmaps/geo-toolkit/ui/sparkline'
import { likelihoodWords, valueAt, type RiskLevel, type WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import {
  clock,
  formatReading,
  hoursApart,
  levelColors,
  levelWords,
  type ConditionKind,
  type Source,
  type TwinSite,
  isDrill,
  type TwinCondition,
  onRecord,
} from './model'
import type { Live } from './store'

const icons: Record<ConditionKind, LucideIcon> = {
  fire: Flame,
  fuel: Leaf,
  wind: Wind,
  river: Waves,
  erosion: Droplets,
  rain: CloudRain,
  slope: Mountain,
  digging: Shovel,
  rupture: Siren,
  clearance: TreePine,
}
export function ConditionIcon({ kind, size = 14 }: { kind: ConditionKind; size?: number }) {
  const Icon = icons[kind]
  return <Icon size={size} strokeWidth={1.9} aria-hidden="true" />
}

export const LevelBadge = ({ level }: { level: RiskLevel }) => (
  <span className="tw-level" style={{ color: cssPictureColour(levelColors[level]) }}>
    <Dot level={level} />
    {levelWords[level]}
  </span>
)
export const Dot = ({ level }: { level: RiskLevel }) => (
  <LevelMark className="tw-dot" level={level} colors={levelColors} />
)

type OutlookProps = ComponentProps<typeof Outlook> & {
  /** A third line on the same axes. `twin.css` gives the lines their colours. */
  also?: { series: readonly WatchSample[]; label: string }
  /** Hours at which something happens for good, such as a slide. */
  events?: readonly { time: number; label: string }[]
}
/** The toolkit's outlook chart with its report figure. */
export function OutlookChart({ also, events = [], ...props }: OutlookProps) {
  const { series, compare, label, seriesLabel = 'Outlook', unit = '', threshold, formatTime, height = 96 } = props
  const [start, end] = [series[0]?.[0] ?? 0, series[series.length - 1]?.[0] ?? 1]
  const share = (time: number) => ((time - start) / (end - start || 1)) * 100
  return (
    <>
      <FigureMenu
        build={() =>
          plots.lines(
            label,
            'Time',
            unit,
            [
              { name: seriesLabel, points: series },
              ...[compare, also]
                .filter((item) => item !== undefined)
                .map((item) => ({
                  name: item.label,
                  points: item.series.filter(([at]) => at >= start && at <= end),
                })),
            ],
            formatTime,
            undefined,
            threshold && [{ value: threshold.value, label: threshold.label, extendScale: true }],
          )
        }
        disabled={!(series.length > 1)}
      >
        {/* The toolkit draws two lines and a band. A band with no width is a third line on the same scale. */}
        <Outlook
          {...props}
          band={also ? also.series.map(([time, value]) => [time, value, value] as const) : props.band}
        />
        {events
          .filter(({ time }) => time >= start && time <= end)
          .map((event) => (
            <span
              key={event.label}
              className="tw-chartevent"
              data-side={share(event.time) > 55 ? 'left' : undefined}
              style={{ left: `${share(event.time)}%`, height: height - 16 }}
            >
              <span>{event.label}</span>
            </span>
          ))}
      </FigureMenu>
    </>
  )
}

/** The last day and the next two of a reading. */
export function Spark({ item, width }: { item: Pick<Live, 'series' | 'level' | 'condition'>; width?: number }) {
  const values = Array.from({ length: 25 }, (_, i) => valueAt(item.series, -24 + i * 3))
  return (
    <Sparkline
      values={values}
      width={width}
      endColor={levelColors[item.level]}
      label={`${item.condition.name}, a day back to two days ahead`}
    />
  )
}

/** Which one of a set is open, with buttons to the ones beside it and to close it. */
export function Stepper({
  noun,
  icon: Icon,
  index,
  count,
  plural = `${noun}s`,
  round = false,
  label,
  onStep,
  onClose,
}: {
  noun: string
  plural?: string
  icon: LucideIcon
  index: number
  count: number
  /** Whether the last leads on to the first. */
  round?: boolean
  /** Said in place of the number and the count. */
  label?: string
  onStep: (index: number) => void
  onClose: () => void
}) {
  const step = (by: number) => () => onStep((index + by + count) % count)
  return (
    <div className="tw-stepper">
      <i aria-hidden="true">
        <Icon size={15} strokeWidth={1.8} />
      </i>
      <span>{label ?? `${noun[0].toUpperCase()}${noun.slice(1)} ${index + 1} of ${count}`}</span>
      <div role="group" aria-label={`Step through ${plural}`}>
        <button
          type="button"
          aria-label={`Previous ${noun}`}
          title={`Previous ${noun}`}
          disabled={!round && index === 0}
          onClick={step(-1)}
        >
          <ChevronLeft size={16} />
        </button>
        <button
          type="button"
          aria-label={`Next ${noun}`}
          title={`Next ${noun}`}
          disabled={!round && index === count - 1}
          onClick={step(1)}
        >
          <ChevronRight size={16} />
        </button>
        <button type="button" aria-label={`Close ${noun}`} title={`Close ${noun}`} onClick={onClose}>
          <X size={15} />
        </button>
      </div>
    </div>
  )
}

export function Section({ title, detail, children }: { title: string; detail?: ReactNode; children: ReactNode }) {
  return (
    <section className="tw-section">
      <h3>
        {title}
        {detail && <span>{detail}</span>}
      </h3>
      {children}
    </section>
  )
}

/** The words for a likelihood: a count of runs in calibrated words, or a plain statement of record. */
export const likelihoodText = (item: Live) =>
  item.condition.likelihood ? item.condition.likelihood.words : likelihoodWords(item.likelihood)

export function crossingText(item: Live, time: number, site: TwinSite): { title: string; detail: string } {
  const { condition, crossing, level } = item
  if (level === 'high') return { title: 'Past the high-risk threshold', detail: condition.thresholdLabel }
  if (crossing !== null && crossing - time < 0.1)
    return { title: 'Reaches high risk now', detail: clock(site, crossing) }
  if (crossing === null) return { title: 'Stays under high risk', detail: 'through this outlook' }
  return { title: `Reaches high risk in ${hoursApart(crossing - time)}`, detail: clock(site, crossing) }
}

/** Marks a made-up condition wherever it is listed, so nobody acts on it as real. */
export const Drill = ({ condition }: { condition: TwinCondition }) =>
  isDrill(condition) ? <em className="tw-drill">Drill</em> : null

/** A likelihood as a figure. What is on record has happened, so it gets its words and no made-up percentage. */
export const chanceText = (item: Pick<Live, 'condition' | 'likelihood'>) =>
  onRecord(item.condition) ? item.condition.likelihood!.words : `${Math.round(item.likelihood * 100)}%`

/** What stands beside `chanceText`: what the figure counts, or that it is a report. Never the same words twice. */
export const likelihoodNote = (item: Live) =>
  onRecord(item.condition)
    ? 'reported, not modelled'
    : item.condition.likelihood
      ? item.condition.likelihood.words.toLowerCase()
      : `${likelihoodText(item).toLowerCase()} within 24 h`

export const readingText = (item: Live) => formatReading(item.condition, item.value)

export function Bars({ value }: { value: 1 | 2 | 3 | 4 }) {
  return (
    <span className="tw-bars" role="img" aria-label={`Confidence ${value} of 4`}>
      {[1, 2, 3, 4].map((bar) => (
        <i key={bar} className={bar <= value ? 'is-on' : ''} />
      ))}
    </span>
  )
}

export function Sources({ list }: { list: readonly Source[] }) {
  return (
    <p className="tw-sources">
      {list.map((source, i) => (
        <span key={source.href}>
          {i > 0 && ' · '}
          <a href={source.href} target="_blank" rel="noreferrer">
            {source.label}
          </a>
        </span>
      ))}
    </p>
  )
}

export function Meter({ label, share, detail }: { label: string; share: number; detail: string }) {
  return (
    <div className="tw-meter">
      <span>{label}</span>
      <span>{detail}</span>
      <i>
        <i style={{ width: `${share}%` }} />
      </i>
    </div>
  )
}
