import { Bus, Milestone } from 'lucide-react'
import { InlineAlert, KeyValueRows, SidebarSection } from '@/components/ui/map-panels'
import { ShareBars } from '@/components/ui/share-bars'
import { StatGroup } from '@/components/ui/stat-group'
import { ExternalLink } from '@/components/ui/text-button'
import { tripsThen } from '@/lib/cityAccess/buses'
import type { BusRoute, CityAccess } from '@/lib/cityAccess/types'
import { formatNumber } from '@/lib/format'

type Props = { city: CityAccess; selected: string | null; onRoute: (number: string | null) => void }

const against = (value: number, target: number) => `${value} · target ${target}`

export function BusPanel({ city: { buses, built }, selected, onRoute }: Props) {
  const { routes, stops, year, when } = buses
  const route = routes.find(({ number }) => number === selected)
  const busiest = routes[0].daily
  return (
    <>
      <SidebarSection title="Bus riders" icon={Bus} subtitle={`Counted by BC Transit, ${year.label}`}>
        <StatGroup
          variant="tiles"
          size="sm"
          columns={2}
          items={[
            { label: 'Rides in the year', value: formatNumber(year.rides) },
            { label: 'Rides a person', value: String(Math.round(year.perPerson)) },
          ]}
        />
        <InlineAlert className="mt-3">
          These are the newest public figures by route, from before the pandemic. BC Transit told council in 2025 that
          riders had not all come back.
        </InlineAlert>
      </SidebarSection>
      {route && <RouteDetails route={route} when={when} timetable={built.timetable} />}
      <SidebarSection title="By route" subtitle={`Boardings on a weekday, fall ${when}. Choose one to map it.`}>
        <ShareBars
          aria-label="Boardings on a weekday, by route"
          layout="stacked"
          max={busiest}
          selectedKey={selected}
          onSelect={onRoute}
          items={routes.map(({ number, name, daily, trips }) => ({
            key: number,
            label: `${number} ${name}${trips ? '' : ' · no longer runs'}`,
            values: [daily],
            display: formatNumber(daily),
          }))}
        />
      </SidebarSection>
      <SidebarSection
        title="Busy stops with no shelter or bench"
        icon={Milestone}
        subtitle={`Boardings a day in ${when}, from the plan`}
      >
        <KeyValueRows
          variant="grid"
          rows={stops.map(({ name, daily, bench }) => ({
            label: name,
            value: `${Math.round(daily)}${bench ? ' · bench now' : ''}`,
          }))}
        />
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          The plan’s ten busiest without either. “Bench now” is from the city’s list of stops. Boardings at every other
          stop are not published.
        </p>
      </SidebarSection>
      <SidebarSection>
        <p className="text-xs leading-5 text-muted-foreground">
          From the <ExternalLink href={buses.url}>{buses.source}</ExternalLink>. Boardings by route are measured off its
          chart, to about 5.
        </p>
      </SidebarSection>
    </>
  )
}

function RouteDetails({ route, when, timetable }: { route: BusRoute; when: string; timetable: string }) {
  return (
    <SidebarSection
      title={`Route ${route.number} ${route.name}`}
      subtitle={`How full it was, and how often it runs on the timetable for ${timetable}`}
    >
      <KeyValueRows
        variant="grid"
        rows={[
          { label: `Boardings a weekday, ${when}`, value: formatNumber(route.daily) },
          { label: 'Boardings a trip', value: against(route.perTrip, route.perTripTarget) },
          { label: 'Boardings a service hour', value: against(route.perHour, route.perHourTarget) },
          { label: `Trips a weekday, ${when}`, value: `About ${tripsThen(route)}` },
          {
            label: 'Trips a weekday now',
            value: route.trips ? formatNumber(route.trips) : 'No longer runs',
          },
        ]}
      />
    </SidebarSection>
  )
}
