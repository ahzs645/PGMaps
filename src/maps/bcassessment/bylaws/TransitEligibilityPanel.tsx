import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { HOUSING_SOURCES } from './sources'
import { SIX_UNIT_TRANSIT_AUDIT, TRANSIT_REVIEW_STOPS } from './transitEvidence'

const audit = SIX_UNIT_TRANSIT_AUDIT
const weekdayOrder = 'Weekday / Saturday / Sunday'

export function TransitEligibilityPanel({
  showStops,
  onToggleStops,
  showScheduleJ,
  onToggleScheduleJ,
}: {
  showStops: boolean
  onToggleStops: () => void
  showScheduleJ: boolean
  onToggleScheduleJ: () => void
}) {
  const [expanded, setExpanded] = useState(showStops)
  return (
    <details
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
      className="rounded-md border bg-background p-2 text-xs"
    >
      <summary className="cursor-pointer font-semibold">
        Six-unit transit screen <Badge tone="neutral">{audit.qualifyingStops} qualifying stops found</Badge>
      </summary>
      <div className="mt-2 space-y-2">
        <p>
          {audit.catchmentParcels} parcels in qualifying 400 m catchments · {audit.scheduleKOverlaps} Schedule K
          overlaps.
        </p>
        <p className="text-muted-foreground">
          Both the retained PGMaps feed and BC Transit’s published feed for {audit.publishedFeedStart} through{' '}
          {audit.publishedFeedEnd} gave the same result across {audit.stopsChecked} stops and {audit.routesChecked}{' '}
          routes.
        </p>
        <p className="text-muted-foreground">
          Checked {audit.checkedOn} · BC Transit feed {audit.publishedFeedVersion}.{' '}
          <a
            className="text-primary underline"
            href="https://github.com/ahzs645/PGMaps/actions/workflows/checks.yml?query=event%3Aschedule"
            target="_blank"
            rel="noreferrer"
          >
            Scheduled source checks
          </a>
        </p>
        <p>
          <span className="font-medium">{weekdayOrder}:</span> the strongest scheduled boarding service anywhere was{' '}
          {audit.highestDepartures.join(' / ')}, against the screen of {audit.neededDepartures.join(' / ')}. The maxima
          can come from different route-stop pairs.
        </p>
        <ul className="space-y-1">
          {TRANSIT_REVIEW_STOPS.map((stop) => (
            <li key={stop.id} className="rounded-md border p-1.5">
              <span className="font-medium">{stop.name}</span> · Route {stop.route} · {stop.departures.join(' / ')}
              {stop.terminalReview && (
                <p className="mt-1 text-warning">
                  Review terminal coding. Counting terminating arrivals gives 32 weekend records. Only 16 scheduled
                  departures carry passengers onward each weekend day.
                </p>
              )}
            </li>
          ))}
        </ul>
        <p>
          The amber UNBC 400 m review area reaches {audit.terminalReviewCadastreParcels} City parcels. Each exceeds the
          4,050 m² statutory size exemption threshold. The smallest is{' '}
          {new Intl.NumberFormat('en-CA').format(audit.terminalReviewSmallestAreaM2)} m².
        </p>
        <Button type="button" size="sm" variant="outline" aria-pressed={showStops} onClick={onToggleStops}>
          {showStops ? 'Hide transit review' : 'Show transit review on map'}
        </Button>
        <div className="space-y-1 border-t pt-2">
          <p>Schedule J shows the City’s UNBC transit-oriented area for the residential parking provision.</p>
          <Button type="button" size="sm" variant="outline" aria-pressed={showScheduleJ} onClick={onToggleScheduleJ}>
            {showScheduleJ ? 'Hide Schedule J tiers' : 'Show Schedule J tiers on map'}
          </Button>
        </div>
        <p className="space-x-2">
          <a className="text-primary underline" href={HOUSING_SOURCES.regulation.url} target="_blank" rel="noreferrer">
            Frequency rule
          </a>
          <a
            className="text-primary underline"
            href={HOUSING_SOURCES.citySchedule.url}
            target="_blank"
            rel="noreferrer"
          >
            Schedule K map
          </a>
          <a className="text-primary underline" href={audit.archivedFeedUrl} target="_blank" rel="noreferrer">
            PGMaps GTFS archive
          </a>
          <a className="text-primary underline" href={audit.publishedFeedUrl} target="_blank" rel="noreferrer">
            BC Transit GTFS
          </a>
        </p>
      </div>
    </details>
  )
}
