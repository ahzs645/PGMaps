/** The days as a chart: each from 6:00 to midnight in one bar under its name, to compare how full they are. */
import { ChartGantt } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { TimelineStep } from '@/lib/tripOptions/model'
import { minutesOf, type ResolvedDay } from '@/lib/tripOptions/resolve'
import { dayColour } from '@/lib/trips/model'
import { cn } from '@/lib/utils'

const FROM = 6 * 60
const TO = 24 * 60
const share = (minutes: number) => ((Math.min(TO, Math.max(FROM, minutes)) - FROM) / (TO - FROM)) * 100

const KEY = 'pgmaps-trip-options-day-bars'
function stored() {
  try {
    return localStorage.getItem(KEY) === 'on'
  } catch {
    return false
  }
}
/** Whether the chart is on, kept in this browser. */
export function useDayBars(): [boolean, () => void] {
  const [on, setOn] = useState(stored)
  return [
    on,
    () => {
      setOn(!on)
      try {
        localStorage.setItem(KEY, on ? 'off' : 'on')
      } catch {
        // Storage refused: it holds until the page closes.
      }
    },
  ]
}

export const DayBarsButton = ({ on, onToggle }: { on: boolean; onToggle: () => void }) => (
  <Button size="xs" variant={on ? 'secondary' : 'outline'} aria-pressed={on} onClick={onToggle}>
    <ChartGantt aria-hidden /> Chart
  </Button>
)

/** The hours above the bars. */
export const HourScale = () => (
  <span className="relative block h-4 text-2xs tabular-nums text-muted-foreground" aria-hidden>
    {[6, 12, 18, 24].map((hour) => (
      <span
        key={hour}
        className={cn('absolute', hour === 24 ? 'right-0' : hour > 6 && '-translate-x-1/2')}
        style={hour === 24 ? undefined : { left: `${share(hour * 60)}%` }}
      >
        {hour}:00
      </span>
    ))}
  </span>
)

/** Places in the day's colour, and getting to them lighter between them. */
export function DayBar({ day }: { day: ResolvedDay }) {
  const box = ({ from, to }: TimelineStep) => {
    const [left, right] = [share(minutesOf(from)), share(minutesOf(to))]
    return { left: `${left}%`, width: `${Math.max(0, right - left)}%`, backgroundColor: dayColour(day.index) }
  }
  return (
    <span
      className="relative mt-1.5 block h-2.5 overflow-hidden rounded-full bg-muted"
      data-testid="day-bar"
      aria-hidden
    >
      {day.plan?.timeline.map((step, index) => (
        <span
          key={index}
          title={`${step.from}–${step.to} ${step.label}`}
          className={cn('absolute inset-y-0', step.kind === 'travel' && 'opacity-35')}
          style={box(step)}
        />
      ))}
      {[12, 18].map((hour) => (
        <span key={hour} className="absolute inset-y-0 w-px bg-background" style={{ left: `${share(hour * 60)}%` }} />
      ))}
    </span>
  )
}
