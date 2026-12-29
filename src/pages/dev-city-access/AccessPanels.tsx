import { Accessibility, CircleHelp, Clock, Users } from 'lucide-react'
import { InlineAlert, KeyValueRows, SidebarSection } from '@/components/ui/map-panels'
import { ShareBars } from '@/components/ui/share-bars'
import { StatGroup } from '@/components/ui/stat-group'
import { concentration, mainReason, shortfall, type Modes } from '@/lib/cityAccess/measures'
import { EVERYDAY, needOf, peopleByArea, peopleByReason, walkSpeed, type Need } from '@/lib/cityAccess/need'
import { rangeOf } from '@/lib/cityAccess/ranges'
import type { CityAccess, Season } from '@/lib/cityAccess/types'
import { formatNumber } from '@/lib/format'
import { REASON_LOOK } from './look'
import { minutesText, percentText } from './text'

type Props = { city: CityAccess; need: Need; modes: Modes; season: Season }

const measured = (city: CityAccess, need: Need, people = need.people) =>
  shortfall(need.minutes, people, need.standard, city.built.limitMinutes)

/** Pulls a share apart from "nobody to count". */
const percentOf = (part: { rate: number; people: number }) => (part.people ? part.rate * 100 : null)

export function AccessPanel({ city, need, modes, season, onNeed }: Props & { onNeed: (id: string) => void }) {
  const result = measured(city, need)
  const [least, most] = rangeOf(city, need.id, modes, season)
  return (
    <>
      <SidebarSection title={need.label} icon={Clock} subtitle={`${need.standard} minutes to ${need.noun}`}>
        <StatGroup
          variant="tiles"
          size="sm"
          columns={2}
          items={[
            { label: 'Within the standard', value: percentText(1 - result.rate) },
            { label: 'Beyond it', value: formatNumber(Math.round(result.missing)) },
          ]}
        />
        <p className="mt-2 text-xs text-muted-foreground">
          With other speeds and waits, {percentText(least)} to {percentText(most)} are within it.
        </p>
        {result.missing > 0 && (
          <p className="mt-1 text-xs text-muted-foreground">
            Counting {need.counted}. Those beyond it are {Math.round(result.minutesOver)} minutes over on average.
          </p>
        )}
      </SidebarSection>
      <SidebarSection title="Every service" subtitle="Share within its standard. Choose one to map it.">
        <ShareBars
          aria-label="Share of people within the standard, by service"
          layout="stacked"
          formatValue={(value) => `${Math.round(value)}%`}
          selectedKey={need.id}
          onSelect={(key) => onNeed(key ?? EVERYDAY)}
          items={[EVERYDAY, ...city.services.map((service) => service.id)].map((id) => {
            const row = needOf(city, id, modes, season)
            return {
              key: id,
              label: `${row.label} · ${row.standard} min`,
              values: [(1 - measured(city, row).rate) * 100],
            }
          })}
        />
      </SidebarSection>
    </>
  )
}

const FIFTHS = ['Least deprived fifth', 'Second fifth', 'Middle fifth', 'Fourth fifth', 'Most deprived fifth']

export function WhoPanel({ city, need }: Props) {
  const all = measured(city, need)
  const ofFifth = FIFTHS.map((label, i) => ({
    label,
    ...measured(
      city,
      need,
      need.people.map((people, block) => (city.blocks.quintile[block] === i + 1 ? people : 0)),
    ),
  }))
  const lean = concentration(
    need.minutes.map((minutes) => Number(minutes > need.standard)),
    need.people,
    city.blocks.quintile,
  )
  // The groups are counted among everyone, so they say nothing about a service counted among children.
  const groups = need.people === city.blocks.people ? city.groups : []
  return (
    <>
      <SidebarSection
        title="By deprivation"
        icon={Users}
        subtitle={`Share of ${need.counted} beyond ${need.standard} minutes: ${need.label.toLowerCase()}`}
      >
        <ShareBars
          aria-label="Share beyond the standard, by deprivation fifth"
          layout="stacked"
          formatValue={(value) => `${Math.round(value)}%`}
          items={ofFifth.map((row) => ({ label: row.label, values: [percentOf(row)] }))}
        />
        {lean !== null && (
          <p className="mt-3 text-xs leading-5 text-muted-foreground">
            {Math.abs(lean) < 0.05
              ? 'Missing out is spread about evenly between more and less deprived areas.'
              : lean > 0
                ? 'Missing out falls more on less deprived areas.'
                : 'Missing out falls more on deprived areas.'}{' '}
            Concentration index {lean.toFixed(2)}, from −1 (all on the most deprived) to 1.
          </p>
        )}
      </SidebarSection>
      {groups.length > 0 && (
        <SidebarSection title="By group" icon={Accessibility}>
          <ShareBars
            aria-label="Share beyond the standard, by group"
            layout="stacked"
            formatValue={(value) => `${Math.round(value)}%`}
            items={[
              { label: 'Everyone', values: [percentOf(all)] },
              ...groups.map((group) => ({
                label: group.label,
                values: [percentOf(measured(city, need, group.people))],
              })),
            ]}
          />
          <p className="mt-3 text-xs leading-5 text-muted-foreground">
            Groups are published for areas of about 500 people and shared out among their blocks by population, which
            evens out differences within an area.
          </p>
        </SidebarSection>
      )}
    </>
  )
}

export function HelpPanel({ city, need }: Props) {
  const total = need.people.reduce((sum, people) => sum + people, 0)
  const reasons = peopleByReason(need)
  const areas = peopleByArea(need, city.blocks.area)
    .filter((row) => row.missing >= 1)
    .slice(0, 8)
  return (
    <>
      <SidebarSection
        title="What would help"
        icon={CircleHelp}
        subtitle={`The first change that would bring ${need.noun} within ${need.standard} minutes`}
      >
        <ShareBars
          aria-label="People by what would help"
          layout="stacked"
          items={reasons.map(({ reason, people }) => ({
            label: REASON_LOOK[reason].label,
            values: [(people / total) * 100],
            display: `${formatNumber(Math.round(people))} · ${percentText(people / total)}`,
          }))}
        />
        <dl className="mt-3 space-y-2 text-xs leading-5">
          {reasons
            .filter(({ reason }) => reason !== 'met')
            .map(({ reason }) => (
              <div key={reason}>
                <dt className="font-medium">{REASON_LOOK[reason].label}</dt>
                <dd className="text-muted-foreground">{REASON_LOOK[reason].help}</dd>
              </div>
            ))}
        </dl>
      </SidebarSection>
      {areas.length > 0 && (
        <SidebarSection title="Where" subtitle={`Neighbourhoods with the most ${need.counted} beyond the standard`}>
          <ShareBars
            aria-label="Share beyond the standard, by neighbourhood"
            layout="stacked"
            items={areas.map((row) => ({
              label: row.area,
              values: [(row.missing / row.people) * 100],
              display: `${formatNumber(Math.round(row.missing))} · ${percentText(row.missing / row.people)}`,
            }))}
          />
        </SidebarSection>
      )}
      <SidebarSection>
        <InlineAlert>
          A first look at where to look closer. It does not weigh cost, or check that a path or bus could go there.
        </InlineAlert>
      </SidebarSection>
    </>
  )
}

type BlockProps = Omit<Props, 'need'> & { block: number }

export function BlockDetails({ city, block, modes, season }: BlockProps) {
  const { blocks, services } = city
  const walkKmh = walkSpeed(city, season)
  const quintile = blocks.quintile[block]
  const busesAnHour = blocks.busesAnHour[block]
  return (
    <SidebarSection
      title={blocks.area[block] || 'Selected block'}
      subtitle={`${formatNumber(blocks.people[block])} people · census block ${blocks.id[block]}`}
    >
      <KeyValueRows
        variant="grid"
        rows={[
          { label: 'Deprivation', value: quintile ? FIFTHS[quintile - 1] : 'Not published' },
          {
            label: 'Buses at the best stop within a 400 m walk',
            value: busesAnHour ? `${busesAnHour.toFixed(1)} an hour, midday` : 'None',
          },
        ]}
      />
      <div className="mt-3 space-y-3">
        {services.map((service) => {
          const times = service.times[season]
          const reason = mainReason(times, block, service.standard, modes, walkKmh)
          return (
            <div key={service.id} className="border-t pt-2">
              <p className="text-xs font-medium">
                {service.label} <span className="font-normal text-muted-foreground">· {service.standard} min</span>
              </p>
              <KeyValueRows
                variant="grid"
                rows={[
                  ...(service.zone && service.zone[block] >= 0
                    ? [{ label: 'Catchment', value: service.places[service.zone[block]].name }]
                    : []),
                  { label: 'Walk', value: minutesText(times.walk[block]) },
                  { label: 'Bus or walk', value: minutesText(times.bus[block]) },
                  { label: 'Calm cycling', value: minutesText(times.calm[block]) },
                  { label: 'Cycling, any street', value: minutesText(times.ride[block]) },
                  { label: 'What would help', value: REASON_LOOK[reason].label },
                ]}
              />
            </div>
          )
        })}
      </div>
    </SidebarSection>
  )
}
