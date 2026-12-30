import { Accessibility, BriefcaseBusiness, Users } from 'lucide-react'
import { InlineAlert, KeyValueRows, SidebarSection } from '@/components/ui/map-panels'
import { ShareBars } from '@/components/ui/share-bars'
import { StatGroup } from '@/components/ui/stat-group'
import { jobsRange, jobsReached, meanShare } from '@/lib/cityAccess/jobs'
import type { Modes } from '@/lib/cityAccess/measures'
import type { CityAccess, Season } from '@/lib/cityAccess/types'
import { formatNumber } from '@/lib/format'
import { ExternalLink } from '@/components/ui/text-button'
import { FIFTHS } from './look'
import { percentText } from './text'

type Props = { city: CityAccess; modes: Modes; season: Season; limit: number }

const WAYS: { label: string; modes: Modes }[] = [
  { label: 'Walking', modes: { walk: true, bus: false, cycle: false } },
  { label: 'Bus or walking', modes: { walk: true, bus: true, cycle: false } },
  { label: 'Calm cycling or walking', modes: { walk: true, bus: false, cycle: true } },
  { label: 'Any of the three', modes: { walk: true, bus: true, cycle: true } },
]
const wholePercent = (value: number) => `${Math.round(value)}%`

export function JobsPanel({ city, modes, season, limit }: Props) {
  const { jobs, blocks, built } = city
  const share = meanShare(jobsReached(jobs, season, limit, modes), blocks.people, jobs.total) ?? 0
  const [least, most] = jobsRange(jobs, season, limit, modes)
  const { all, bus, walked, cycled } = jobs.commute
  return (
    <>
      <SidebarSection
        title="Jobs"
        icon={BriefcaseBusiness}
        subtitle={`Within ${limit} minutes, setting out ${built.windows.peak}`}
      >
        <StatGroup
          variant="tiles"
          size="sm"
          columns={2}
          items={[
            { label: 'The average person reaches', value: percentText(share) },
            {
              label: `Of ${formatNumber(jobs.total)} jobs`,
              value: formatNumber(Math.round((share * jobs.total) / 100) * 100),
            },
          ]}
        />
        <p className="mt-2 text-xs text-muted-foreground">
          With other speeds and waits, {percentText(least)} to {percentText(most)}.
        </p>
      </SidebarSection>
      <SidebarSection title="By way of travelling" subtitle="Share of the city’s jobs the average person reaches">
        <ShareBars
          aria-label="Share of jobs the average person reaches, by way of travelling"
          layout="stacked"
          formatValue={wholePercent}
          items={WAYS.map(({ label, modes: way }) => ({
            label,
            values: [(meanShare(jobsReached(jobs, season, limit, way), blocks.people, jobs.total) ?? 0) * 100],
          }))}
        />
      </SidebarSection>
      <SidebarSection
        title="How people get to work"
        subtitle="Everyone with a fixed workplace in or near the city, 2021"
      >
        <ShareBars
          aria-label="Share of workers by how they get to work"
          layout="stacked"
          items={[
            { label: 'Bus', count: bus },
            { label: 'Walking', count: walked },
            { label: 'Cycling', count: cycled },
          ].map(({ label, count }) => ({
            label,
            values: [(count / all) * 100],
            display: `${formatNumber(count)} · ${((count / all) * 100).toFixed(1)}%`,
          }))}
        />
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          Nearly everyone else came by car. The census was taken in May 2021, during the pandemic, so the bus is
          probably low.
        </p>
      </SidebarSection>
      <SidebarSection>
        <InlineAlert>
          Jobs are counted by census tract. Where they are inside a tract is estimated from business licences, school
          sizes and the large public employers. <ExternalLink href={jobs.url}>Census table</ExternalLink>
        </InlineAlert>
      </SidebarSection>
    </>
  )
}

export function JobsWho({ city, modes, season, limit }: Props) {
  const { jobs, blocks, groups } = city
  const reached = jobsReached(jobs, season, limit, modes)
  const percent = (people: number[]) => {
    const share = meanShare(reached, people, jobs.total)
    return share === null ? null : share * 100
  }
  const subtitle = `Share of jobs the average person reaches in ${limit} minutes`
  return (
    <>
      <SidebarSection title="By deprivation" icon={Users} subtitle={subtitle}>
        <ShareBars
          aria-label="Share of jobs reached, by deprivation fifth"
          layout="stacked"
          formatValue={wholePercent}
          items={FIFTHS.map((label, i) => ({
            label,
            values: [percent(blocks.people.map((people, block) => (blocks.quintile[block] === i + 1 ? people : 0)))],
          }))}
        />
      </SidebarSection>
      <SidebarSection title="By group" icon={Accessibility} subtitle={subtitle}>
        <ShareBars
          aria-label="Share of jobs reached, by group"
          layout="stacked"
          formatValue={wholePercent}
          items={[
            { label: 'Everyone', values: [percent(blocks.people)] },
            ...groups.map(({ label, people }) => ({ label, values: [percent(people)] })),
          ]}
        />
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          Everyone is counted where they live, whether or not they work. It says how many jobs are near, not whether
          someone could get one of them.
        </p>
      </SidebarSection>
    </>
  )
}

export function JobsBlock({ city, season, block }: Omit<Props, 'modes' | 'limit'> & { block: number }) {
  const { jobs, blocks } = city
  return (
    <SidebarSection
      title={blocks.area[block] || 'Selected block'}
      subtitle={`${formatNumber(blocks.people[block])} people · census block ${blocks.id[block]}`}
    >
      <div className="space-y-3">
        {jobs.limits.map((limit) => (
          <div key={limit} className="border-t pt-2">
            <p className="text-xs font-medium">Jobs within {limit} minutes</p>
            <KeyValueRows
              variant="grid"
              rows={WAYS.map(({ label, modes }) => {
                const count = jobsReached(jobs, season, limit, modes)[block]
                return { label, value: `${formatNumber(count)} · ${percentText(count / jobs.total)}` }
              })}
            />
          </div>
        ))}
      </div>
    </SidebarSection>
  )
}
