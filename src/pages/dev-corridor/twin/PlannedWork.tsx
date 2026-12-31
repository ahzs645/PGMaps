import { useMemo } from 'react'
import { piecewiseTimeScale, type TimeSegment } from '@pgmaps/geo-toolkit/calculations/piecewise-time'
import { kindNames } from './model'
import { useTwin } from './store'
import { whenWords, workHours } from './whatIf'

/** The hours a plan's work takes, drawn under the replay's timeline on the same scale. */
export function PlannedWork({ segments }: { segments: readonly TimeSegment[] }) {
  const { site, items } = useTwin()
  const scale = useMemo(() => piecewiseTimeScale(segments), [segments])
  const works = items.filter((item) => item.hours)
  if (!works.length) return null
  return (
    <ul className="tw-plannedwork" aria-label="Planned work">
      {works.map((item) => {
        const { start, end } = workHours(item)
        const [left, right] = [scale.position(start) * 100, scale.position(end) * 100]
        return (
          <li key={item.id} title={`${kindNames[item.kind]}: ${whenWords(site, item)}`}>
            <i style={{ left: `${left}%`, width: `${Math.max(0.6, right - left)}%` }} />
            <span style={left > 60 ? { right: `${100 - left}%` } : { left: `${right}%` }}>
              {kindNames[item.kind]}, {item.hours} h
            </span>
          </li>
        )
      })}
    </ul>
  )
}
