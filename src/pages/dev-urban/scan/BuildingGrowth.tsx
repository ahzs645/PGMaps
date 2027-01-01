import { useMemo, useState } from 'react'
import { History } from 'lucide-react'
import { buildingTimeline } from '@pgmaps/geo-toolkit/planning'
import { toCsv } from '@pgmaps/geo-toolkit/export'
import { MapTimeline } from '@pgmaps/geo-toolkit/ui/map-timeline'
import { CollapsibleSection, InlineAlert, MapSwatch } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { formatArea, formatPercent } from '@/lib/format'
import { downloadText } from '@/lib/download'
import { panelToggle } from '../panels'
import { MAP_COLORS } from '../style'
import type { Study, UrbanScenario } from '../types'
import { PlanDrawing } from './ComparePlans'
import { footprintPlans } from './plans'

interface Props {
  study: Study
  scenario: UrbanScenario
  baseline: boolean
}

const years = { earlier: MAP_COLORS.site, current: MAP_COLORS.selected, unknown: MAP_COLORS.street }

function sourceYear(year: number) {
  // These are recorded years only. Explicitly set the century even for years 1–99.
  const start = new Date(2000, 0, 1)
  const end = new Date(2000, 11, 31, 23, 59, 59, 999)
  start.setFullYear(year)
  end.setFullYear(year)
  const key = String(year)
  return { key, label: key, tickLabel: key, periodStart: true, start, end }
}

function Playback({ study, scenario, baseline, timeline }: Props & { timeline: ReturnType<typeof buildingTimeline> }) {
  const { cohorts, undatedCount, datedShare } = timeline
  const plans = useMemo(() => footprintPlans(study, scenario), [study, scenario])
  const buckets = useMemo(() => cohorts.map((row) => sourceYear(row.year)), [cohorts])
  const values = useMemo(() => new Map(cohorts.map((row) => [String(row.year), row.count])), [cohorts])
  const [index, setIndex] = useState(0)
  const [failed, setFailed] = useState(false)
  const current = Math.min(index, cohorts.length - 1)
  const row = cohorts[current]
  const records = (baseline ? plans.before : plans.after)
    .filter(({ year }) => year == null || year <= row.year)
    .map((item) => ({
      ...item,
      color: item.year == null ? years.unknown : item.year === row.year ? years.current : years.earlier,
    }))
  function download() {
    try {
      const csv = toCsv(
        [
          'scenario',
          'year',
          'count',
          'footprintM2',
          'cumulativeCount',
          'cumulativeFootprintM2',
          'undatedCount',
          'datedShare',
        ],
        cohorts.map((cohort) => ({
          ...cohort,
          scenario: baseline ? 'Existing' : 'Proposed',
          undatedCount,
          datedShare,
        })),
        { bom: true },
      )
      downloadText(csv, 'urban-recorded-years.csv', 'text/csv;charset=utf-8')
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  return (
    <>
      <div className="flex items-baseline justify-between gap-2 tabular-nums">
        <strong className="text-base">{row.year}</strong>
        <span>
          Through this year · {row.cumulativeCount} · {formatArea(row.cumulativeFootprintM2)}
        </span>
      </div>
      <svg
        role="img"
        aria-label={`Footprints recorded through ${row.year} and undated footprints`}
        className="block max-h-72 w-full rounded-lg border"
        viewBox={`0 0 ${plans.width} ${plans.height}`}
      >
        <PlanDrawing plans={plans} existing={baseline} records={records} dated />
      </svg>
      <ul className="flex flex-wrap gap-x-3 gap-y-1">
        <li>
          <MapSwatch color={years.earlier} /> Earlier · {row.cumulativeCount - row.count}
        </li>
        <li>
          <MapSwatch color={years.current} /> This year · {row.count}
        </li>
        <li>
          <MapSwatch color={years.unknown} /> Undated · {undatedCount}
        </li>
      </ul>
      {buckets.length > 1 ? (
        <MapTimeline
          label="Recorded year"
          placement="inline"
          density="mini"
          buckets={buckets}
          value={current}
          onValueChange={setIndex}
          values={values}
          valueLabel="footprints"
        />
      ) : (
        <p>Only one year is recorded.</p>
      )}
      <p className="text-muted-foreground">
        Steps skip years without records. Totals count dated footprints in today's inventory, including overlaps.
        Demolished buildings and past outlines are unknown.
      </p>
      <TextButton onClick={download}>Download recorded years CSV</TextButton>
      {failed && <InlineAlert tone="error">Could not save the recorded years. Try again.</InlineAlert>}
    </>
  )
}

export function BuildingGrowth(props: Props) {
  const { study, baseline } = props
  const [open, setOpen] = useState(false)
  const buildings = baseline ? study.baseline : study.proposed
  const timeline = useMemo(() => buildingTimeline(buildings), [buildings])
  const { datedShare } = timeline
  const share =
    datedShare === null ? 'No footprints' : formatPercent(datedShare, { maximumFractionDigits: 2 }) + ' dated'
  const civic = buildings.some((b) => b.source === 'City of Prince George · civic facility')
  return (
    <CollapsibleSection
      icon={History}
      label="Building timeline"
      summary={share}
      summaryWhenCollapsedOnly
      open={open}
      onOpenChange={setOpen}
      toggleProps={{ ...panelToggle('growth'), 'aria-label': 'Building timeline' }}
      contentClassName="space-y-3 px-3 pb-3 text-xs leading-5"
    >
      <p>
        {baseline ? 'Existing' : 'Proposed'} · {share} by footprint area.
        {civic && ' Civic dates record asset installation. Construction may have occurred in a different year.'}
      </p>
      {datedShare === null || datedShare < 0.6 ? (
        <InlineAlert>
          Playback requires recorded years for at least 60% of the footprint area. Import dated footprints, try Civic
          sites or enter years in Site plan.
        </InlineAlert>
      ) : (
        open && <Playback key={baseline ? 'existing' : 'proposed'} {...props} timeline={timeline} />
      )}
    </CollapsibleSection>
  )
}
