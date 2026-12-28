import { useEffect, useState } from 'react'
import { Clock } from 'lucide-react'
import { DisclosureRow } from '@/components/ui/disclosure'
import { ExternalLink } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import { comingDates, dateText, datesText, dayNames, spansText, todayHours, weekRows } from './hoursText'
import { hoursText, isOpen, type Hours } from './openHours'

/** The clock, every half minute, so a place closes while the page stays open. */
function useMinute() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

/** "Open now · until 17:00" or "Closed · Opens Monday at 8:30", in campus time wherever the reader is. */
export function OpenNow({ hours, className }: { hours: Hours; className?: string }) {
  const now = useMinute()
  const open = isOpen(hours, now)
  const text = hoursText(hours, now)
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', className)}>
      <span
        aria-hidden
        className={cn('size-2 shrink-0 rounded-full border', open ? 'border-success bg-success' : 'border-current')}
      />
      {open ? text.replace(/^Open until/, 'Open now · until') : text === 'Closed' ? text : 'Closed · ' + text}
    </span>
  )
}

/** Today's hours, then the week, the dates to come, and where they were read. */
export function HoursCard({ hours }: { hours: Hours }) {
  const now = useMinute()
  const today = todayHours(hours, now)
  const coming = comingDates(hours, now)
  const { source, checked } = hours
  return (
    <div className="space-y-1.5 rounded-lg border p-3 text-sm">
      <div className="flex items-start gap-2">
        <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <OpenNow hours={hours} className="text-sm" />
          <div className="text-xs text-muted-foreground">
            Today: {spansText(today.spans)}
            {today.note && ' · ' + today.note}
          </div>
        </div>
      </div>
      <DisclosureRow title="All hours" className="text-xs">
        <dl className="space-y-1 text-xs">
          {weekRows(hours).map(({ first, last, spans }) => (
            <div key={first} className="flex justify-between gap-3">
              <dt>{first === last ? dayNames[first] : dayNames[first] + ' to ' + dayNames[last]}</dt>
              <dd className="text-right tabular-nums">{spansText(spans)}</dd>
            </div>
          ))}
          {coming.map((dates, i) => (
            <div key={i} className="flex justify-between gap-3">
              <dt>
                {datesText(dates)}
                {dates.note && <span className="block text-muted-foreground">{dates.note}</span>}
              </dt>
              <dd className="shrink-0 text-right tabular-nums">{spansText(dates.spans)}</dd>
            </div>
          ))}
        </dl>
      </DisclosureRow>
      <p className="text-xs text-muted-foreground">
        {source &&
          (/^https:/.test(source) ? <ExternalLink href={source}>Where they are published</ExternalLink> : source)}
        {source && checked && ' · '}
        {checked && 'Checked ' + dateText(checked)}
      </p>
    </div>
  )
}
