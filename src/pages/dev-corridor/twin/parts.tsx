import type { ReactNode } from 'react'
import {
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
  type LucideIcon,
} from 'lucide-react'
import { Sparkline } from '@pgmaps/geo-toolkit/ui/sparkline'
import { likelihoodWords, valueAt, type RiskLevel } from '@pgmaps/geo-toolkit/calculations/watch'
import {
  clock,
  formatReading,
  hoursApart,
  levelColors,
  levelWords,
  type ConditionKind,
  type Source,
  type TwinSite,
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
  <span className="tw-level" style={{ color: levelColors[level] }}>
    <i />
    {levelWords[level]}
  </span>
)
export const Dot = ({ level }: { level: RiskLevel }) => (
  <i className="tw-dot" style={{ background: levelColors[level] }} />
)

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
  if (crossing === null) return { title: 'Stays under high risk', detail: 'through this outlook' }
  return { title: `Reaches high risk in ${hoursApart(crossing - time)}`, detail: clock(site, crossing) }
}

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
