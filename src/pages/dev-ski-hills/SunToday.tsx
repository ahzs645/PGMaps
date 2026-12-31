import { useMemo, useState } from 'react'
import { useFetchData } from '@/hooks/useFetchData'
import { clockTime, hillClock, SUN_CELL, SUN_FROM, SUN_TO, sunHours, sunInShort, type HillHorizon } from './sunHours'

const SUN = '#f2b01e'
const SHADE = '#7f93b2'
const MARKS = [8, 11, 14, 17].map((hour) => hour * 60)

/** When a run or lift is in the sun today: a bar over the day, and the same in words. Nothing while it is not known. */
export function SunToday({
  url,
  id,
  hill,
}: {
  /** The hill's horizons (`data/<hill>-horizon.json`); null where they have not been built. */
  url: string | null
  id: string
  hill: { lng: number; lat: number }
}) {
  const { data } = useFetchData<HillHorizon>(url, { optional: true })
  const [today] = useState(() => new Date())
  const sun = useMemo(() => (data ? sunHours(data, id, hill, today) : null), [data, id, hill, today])
  if (!sun) return null
  const now = hillClock(today, hill)
  const along = (minutes: number) => `${((minutes - SUN_FROM) / (SUN_TO - SUN_FROM)) * 100}%`
  return (
    <div data-testid="ski-sun-today">
      <p className="mb-1.5 flex flex-wrap justify-between gap-x-3 text-xs">
        <span className="text-muted-foreground">Sun today</span>
        <span>{sunInShort(sun)}</span>
      </p>
      <div className="relative" aria-hidden="true">
        <div className="flex h-3 overflow-hidden rounded-full" style={{ backgroundColor: SHADE }}>
          {sun.cells.map((share, i) => (
            <span
              key={i}
              className="h-full flex-1"
              style={{ backgroundColor: SUN, opacity: share }}
              title={`${clockTime(SUN_FROM + i * SUN_CELL)}: ${Math.round(share * 100)}% in the sun`}
            />
          ))}
        </div>
        {now >= SUN_FROM && now <= SUN_TO && (
          <span
            className="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
            style={{ left: along(now) }}
          />
        )}
        <div className="relative mt-1 h-3.5 text-2xs tabular-nums text-muted-foreground">
          {MARKS.map((mark, i) => (
            <span
              key={mark}
              className="absolute"
              style={{
                left: along(mark),
                transform: `translateX(${i === 0 ? 0 : i === MARKS.length - 1 ? -100 : -50}%)`,
              }}
            >
              {clockTime(mark)}
            </span>
          ))}
        </div>
      </div>
      <p className="text-2xs text-muted-foreground">The mountains’ shadow only, not the trees’ or cloud’s.</p>
    </div>
  )
}
