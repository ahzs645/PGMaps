import { liveMarks } from '@/lib/chartMarks'
import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import * as plots from '@/lib/plotExport'
import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Button } from '@/components/ui/button'
import { ChartAxisTitles } from '@/components/ui/chart-axis-titles'
import { DisclosureCard } from '@/components/ui/disclosure'
import { SelectField } from '@/components/ui/form-field'
import { Slider } from '@/components/ui/slider'
import { StatGroup } from '@/components/ui/stat-group'
import { DataTable } from '@/components/ui/table-frame'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { display, schedules, tsa, type CrewData, type MachineDay, type Site } from './cases'

export type { CrewData } from './cases'

const roles = [
  { key: 'feller_buncher', label: 'Feller-buncher', color: 'hsl(var(--chart-2))' },
  { key: 'grapple_skidder', label: 'Grapple skidder', color: 'hsl(var(--chart-3))' },
  { key: 'processor', label: 'Processor', color: 'hsl(var(--chart-4))' },
  { key: 'loader', label: 'Loader', color: 'hsl(var(--chart-1))' },
] as const

function Timeline({ days, machines, scenario }: { days: MachineDay[]; machines: number; scenario: string }) {
  const [index, setIndex] = useState(3)
  const current = Math.min(index, days.length - 1)
  const day = days[current]
  const ticks = days.filter((d, i) => i === 0 || d.day % 20 === 0 || i === days.length - 1).map((d) => d.day)
  return (
    <>
      <section className="min-w-0 space-y-3 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">Daily equipment assignments</h3>
          <output className="text-sm tabular-nums">
            Day {day.day} · {day.assignments} of {machines} machines
          </output>
        </div>
        <ChartAxisTitles y="Machines assigned" x="Day of schedule">
          <div className="h-52 min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart
                data={days}
                barCategoryGap={0}
                margin={{ left: 0, right: 12, top: 8, bottom: 0 }}
                onClick={({ activeTooltipIndex }) => {
                  if (activeTooltipIndex != null && days[Number(activeTooltipIndex)])
                    setIndex(Number(activeTooltipIndex))
                }}
              >
                <CartesianGrid vertical={false} stroke="currentColor" opacity={0.12} />
                <XAxis {...liveMarks.axis} dataKey="day" ticks={ticks} fontSize={11} height={22} tickLine={false} />
                <YAxis
                  {...liveMarks.axis}
                  width={32}
                  fontSize={11}
                  domain={[0, machines]}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  labelFormatter={(v) => 'Day ' + v}
                  contentStyle={{
                    background: 'hsl(var(--popover))',
                    borderColor: 'hsl(var(--border))',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                  itemStyle={{ color: 'hsl(var(--popover-foreground))' }}
                />
                {roles.map((r) => (
                  <Bar
                    shape={liveMarks.bar}
                    key={r.key}
                    dataKey={r.key}
                    stackId="equipment"
                    fill={r.color}
                    name={r.label}
                    isAnimationActive={false}
                  />
                ))}
                <ReferenceLine x={day.day} stroke="currentColor" strokeWidth={2} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartAxisTitles>
        <AnalysisFigureButton
          build={() =>
            plots.bars(
              scenario,
              'Machines',
              days.map((d) => d.day),
              roles.map((r) => ({ name: r.label, values: days.map((d) => d[r.key]) })),
              true,
            )
          }
        />

        <div className="flex items-center gap-4">
          <Button
            variant="outline"
            size="icon-sm"
            touchSize="sm"
            aria-label="Previous day"
            disabled={current === 0}
            onClick={() => setIndex(current - 1)}
          >
            <ChevronLeft />
          </Button>
          <Slider
            aria-label="Schedule day"
            min={1}
            max={days.length}
            value={[current + 1]}
            onValueChange={([value]) => setIndex(value - 1)}
          />
          <Button
            variant="outline"
            size="icon-sm"
            touchSize="sm"
            aria-label="Next day"
            disabled={current === days.length - 1}
            onClick={() => setIndex(current + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {roles.map((r) => (
            <div className="flex flex-wrap items-center justify-between gap-1 border-t pt-2" key={r.key}>
              <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="size-2.5 rounded-sm" style={{ backgroundColor: r.color }} />
                {r.label}
              </dt>
              <dd className="text-sm font-semibold tabular-nums">{day[r.key]}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted-foreground">
          {day.assignments && machines
            ? display((day.assignments / machines) * 100, 1) + '% of the fleet is assigned on day ' + day.day + '.'
            : 'No machines are assigned on day ' + day.day + '.'}{' '}
          Each assignment counts one machine on one day.
        </p>
      </section>
      <DisclosureCard title="Daily counts" summary="Inspect or export the selected schedule by machine role.">
        <DataTable
          compact
          rowHeaders
          label="Daily equipment assignments"
          rows={days}
          rowKey={(r) => r.day}
          maxHeight="max-h-72"
          isSelected={(r) => r.day === day.day}
          csvFileName={'FRESH-days-' + scenario + '.csv'}
          word={false}
          columns={[
            {
              key: 'day',
              label: 'Day',
              value: (r) => r.day,
              render: (r: MachineDay) => <TextButton onClick={() => setIndex(r.day - 1)}>{r.day}</TextButton>,
            },
            ...roles.map((r) => ({ key: r.key, label: r.label, value: (d: MachineDay) => d[r.key] })),
            { key: 'assignments', label: 'Total', value: (r) => r.assignments },
          ]}
        />
      </DisclosureCard>
    </>
  )
}

export function Crews({ site, data }: { site: Site; data: CrewData }) {
  const [choice, setChoice] = useState('base_case')
  const choices = schedules(site, data)
  const scenario = choices.find((c) => c.id === choice) ?? choices[0]
  if (!scenario) return <p role="status">No daily assignments are available for this area.</p>
  const { plan, days } = scenario
  const region = data.regions.regions[tsa[site]]
  const pg = site === 'pg'
  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">
            {region.name} · {pg ? 'Independent FHOPS replay' : 'First-year harvest schedule'}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {pg
              ? '164 crews across ' + plan.landings + ' landing groups'
              : plan.strategic_blocks +
                ' strategic blocks' +
                ' · ' +
                plan.landings +
                (plan.landings === 1 ? ' landing' : ' landings')}
            {' · '}
            {display(plan.delivered_m3)} m³ {pg ? 'completed at the loader' : 'in reported deliveries'}
          </p>
        </div>
        {!pg && (
          <SelectField label="Harvest level" fieldClassName="w-44" value={scenario.id} onValueChange={setChoice}>
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
        )}
      </div>
      <StatGroup
        variant="tiles"
        columns={4}
        items={[
          { label: 'Assignments', value: display(plan.assignments) },
          { label: 'Active days', value: plan.active_days + ' / ' + plan.horizon_days },
          { label: 'Fleet size', value: display(plan.machines) },
          { label: 'Work units', value: display(plan.units) },
        ]}
      />
      <Timeline days={days} machines={plan.machines} scenario={scenario.id} />
      {pg ? (
        <section className="min-w-0 space-y-2 rounded-lg border bg-card p-4">
          <h3 className="text-sm font-semibold">Independent landing groups</h3>
          <p className="text-sm text-muted-foreground">
            The original Prince George run timed out. A separate FHOPS test used a fixed seed and one search iteration
            per landing, then replayed the groups together. It assumed full availability and 1,000 m³ per machine-day.
            All units finished without sequencing errors or landing overruns. Field feasibility and optimality remain
            untested.
          </p>
          <DataTable
            compact
            rowHeaders
            label="Prince George landing groups"
            rows={data.landingTable}
            rowKey={(r) => r.landing_id}
            empty="No landing summaries are available."
            maxHeight="max-h-72"
            csvFileName="FRESH-PG-landings.csv"
            word={false}
            columns={[
              { key: 'landing', label: 'Landing', value: (r) => r.landing_id },
              { key: 'units', label: 'Units', value: (r) => Number(r.units) },
              { key: 'fleet', label: 'Machines', value: (r) => Number(r.machines) },
              { key: 'days', label: 'Assignments', value: (r) => Number(r.machine_days) },
              { key: 'last', label: 'Last day', value: (r) => Number(r.last_day) },
              { key: 'loaded', label: 'Loaded', unit: 'm³', value: (r) => Number(r.terminal_m3) },
            ]}
          />
        </section>
      ) : (
        <section className="min-w-0 space-y-2 rounded-lg border bg-card p-4">
          <h3 className="text-sm font-semibold">Compare harvest levels</h3>
          <DataTable
            compact
            rowHeaders
            label="Quesnel harvest levels"
            rows={choices}
            rowKey={(c) => c.id}
            isSelected={(c) => c.id === scenario.id}
            csvFileName="FRESH-Quesnel-levels.csv"
            word={false}
            columns={[
              {
                key: 'level',
                label: 'Level',
                value: (c) => c.name,
                render: (c) => <TextButton onClick={() => setChoice(c.id)}>{c.name}</TextButton>,
              },
              { key: 'units', label: 'Units', value: (c) => c.plan.units },
              { key: 'fleet', label: 'Machines', value: (c) => c.plan.machines },
              { key: 'active', label: 'Active days', value: (c) => c.plan.active_days },
              { key: 'assignments', label: 'Assignments', value: (c) => c.plan.assignments },
              { key: 'volume', label: 'Reported deliveries', unit: 'm³', value: (c) => c.plan.delivered_m3 },
            ]}
          />
        </section>
      )}
      <p className="text-xs text-muted-foreground">
        The assignment records lack coordinates and verified links to the mill supply points or LiDAR trees. The two
        studies measure volume at different stages.
      </p>
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
        <ExternalLink href={plan.source}>{pg ? 'Prince George inputs' : 'Assignment CSV'}</ExternalLink>
        <ExternalLink href={data.regions.sources.scenarios}>Case summaries</ExternalLink>
        <ExternalLink href={data.regions.sources.withdrawal}>Withdrawn releases</ExternalLink>
      </div>
    </div>
  )
}
