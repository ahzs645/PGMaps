import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { useState } from 'react'
import { TimelineColumnChart, type NumericRange } from '@pgmaps/geo-toolkit/visualizations/react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { StackedShareBar } from '@/components/ui/share-bars'
import { ToolDisclosure, ToolSection } from '@/components/ui/tool-section'
import { footprintName, periodYears } from '../plan'
import type { StepProps } from '../steps/types'
import type { PatchMethods } from './usePatchMethods'
import type { Evolution } from './evolution'

const metrics = {
  changed: 'Existing area reclassified',
  linked: 'Young area in the block’s patches',
  added: 'Young area added by the block',
  young: 'All young forest',
}
const area = (ha: number | null) =>
  ha === null ? '—' : ha.toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' ha'
const event = (r: Evolution[number]) => !!(r.entering.length || r.leaving.length)
const sources = [
  ['harvest', 'Recorded harvest only', '#007b65'],
  ['fire', 'Fire only', '#c96126'],
  ['overlap', 'Harvest and fire', '#8056a3'],
  ['other', 'Other records', '#64748b'],
  ['planned', 'Additional planned area', '#2768bc'],
] as const

type Props = { methods: PatchMethods; setShown: StepProps['setShown'] }

export function PatchEvolution({ methods: m, setShown }: Props) {
  const [metric, setMetric] = useState<keyof typeof metrics>('changed')
  const [range, setRange] = useState<NumericRange>(null)
  const rows = m.annual
  const [year, setYear] = useState<number>()
  const first = m.plan.area.startYear
  const periods = periodYears(first)
  const changeYears = rows?.filter(event)
  const current =
    rows?.find((r) => r.year === year) ?? rows?.find((r) => r.lost.length) ?? rows?.find((r) => r.year === m.shown.year)
  const names = (ids: string[]) => ids.map((id) => footprintName(m.plan, id)).join(', ')
  return (
    <ToolSection
      title="Patch evolution"
      data-testid="patch-evolution"
      summary={rows ? changeYears!.length + ' event years' : 'Annual changes'}
      help="Recompute when an opening first qualifies or ages out. The year picker inspects annual values between map periods. Changed area compares the same schedule with and without the block in each year."
    >
      {!rows && (
        <>
          <p className="text-muted-foreground">
            {m.options[m.base].name} · {first}–{periods.at(-1)} · ages {m.reference.minAge}–{m.reference.maxAge}
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setYear(undefined)
              setRange(null)
              m.runAnnual()
            }}
          >
            {m.annualRunning ? 'Cancel annual calculation' : 'Calculate annual changes'}
          </Button>
          {m.annualRunning && <InlineAlert loading>Checking when openings enter and leave…</InlineAlert>}
          {m.annualError && <InlineAlert tone="error">{m.annualError}</InlineAlert>}
        </>
      )}
      {rows && current && (
        <>
          <SelectField
            label="Annual measure (ha)"
            value={metric}
            onValueChange={(v) => setMetric(v as keyof typeof metrics)}
          >
            {Object.entries(metrics).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </SelectField>

          <FigureMenu
            build={() =>
              plots.lines(metrics[metric], 'Year', 'ha', [
                {
                  name: metrics[metric],
                  points: rows
                    .filter((r) => !range || (r.year >= range[0] && r.year <= range[1]))
                    .map((r) => [r.year, r[metric]]),
                },
              ])
            }
          >
            <TimelineColumnChart
              label={metrics[metric]}
              rows={rows.map((r) => ({ x: r.year, y: r[metric] }))}
              colorFor={() => '#176c9b'}
              height={165}
              range={range}
              onRange={setRange}
              missingLabel="Block outside its age window"
              formatValue={area}
              xAxis={{ format: (v) => String(v) }}
              yAxis={{ width: 44, format: (v) => v.toLocaleString(undefined, { notation: 'compact' }) }}
            />
          </FigureMenu>
          {range && (
            <Button size="xs" variant="outline" onClick={() => setRange(null)}>
              Show all years
            </Button>
          )}
          <SelectField label="Inspect year" value={String(current.year)} onValueChange={(v) => setYear(Number(v))}>
            {rows.map((r) => (
              <option key={r.year} value={r.year}>
                {r.year} · {area(r[metric])}
                {event(r) ? ' · Change' : ''}
              </option>
            ))}
          </SelectField>
          {!!changeYears?.length && (
            <div
              role="group"
              aria-label="Years with eligibility changes"
              className="flex max-h-24 flex-wrap gap-1 overflow-auto"
            >
              {changeYears.map((r) => (
                <Button
                  key={r.year}
                  size="xs"
                  variant={r.year === current.year ? 'default' : 'outline'}
                  aria-pressed={r.year === current.year}
                  onClick={() => setYear(r.year)}
                >
                  {r.year}
                </Button>
              ))}
            </div>
          )}
          <div className="space-y-1 rounded-md bg-muted/50 p-2 tabular-nums" data-testid="evolution-detail">
            <strong>
              {current.year} · {area(current.young)} young · {current.patches}{' '}
              {current.patches === 1 ? 'patch' : 'patches'}
            </strong>
            <p>
              {current.linked === null
                ? 'Block outside the eligible set'
                : current.neighbours.length
                  ? 'Connected to ' + names(current.neighbours)
                  : 'Block stands alone'}
            </p>
            <div className="max-h-32 overflow-auto break-words">
              {!!current.joined.length && <p>New connections · {names(current.joined)}</p>}
              {!!current.lost.length && <p>Lost connections · {names(current.lost)}</p>}
              {!!current.entering.length && <p>Eligible from this year · {names(current.entering)}</p>}
              {!!current.leaving.length && <p>Aged out · {names(current.leaving)}</p>}
            </div>
          </div>
          {current.year !== m.shown.year && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-muted-foreground">Map · {m.shown.year}</span>
              {periods
                .filter((y) => Math.abs(y - current.year) < periods[1] - first && y !== m.shown.year)
                .map((y) => (
                  <Button key={y} variant="outline" size="xs" onClick={() => setShown({ year: y })}>
                    Map {y}
                  </Button>
                ))}
            </div>
          )}
          <ToolDisclosure
            label="Disturbance sources"
            summary={area(current.young)}
            help="Fire and harvest overlap counts once. Other records add only uncovered ground. Planned cuts add only young area beyond those records. Confirm that each fire actually initiated a new stand."
          >
            <FigureMenu
              build={() =>
                plots.bars(
                  'Disturbance sources · ' + current.year,
                  'ha',
                  sources.map((s) => s[1]),
                  [
                    {
                      name: 'Young area',
                      values: sources.map(([key]) => current[key]),
                      colors: sources.map((s) => s[2]),
                    },
                  ],
                  false,
                  undefined,
                  true,
                )
              }
            >
              <StackedShareBar
                aria-label="Distinct young area by source"
                total={current.young}
                segments={sources.map(([key, label, color]) => ({
                  key,
                  color,
                  value: current[key],
                  title: label + ' · ' + area(current[key]),
                }))}
              />
            </FigureMenu>
            {sources.map(([key, label, color]) => (
              <div key={key} className="flex justify-between gap-2">
                <span>
                  <span className="mr-1 inline-block size-2 rounded" style={{ backgroundColor: color }} />
                  {label}
                </span>
                <span className="tabular-nums">{area(current[key])}</span>
              </div>
            ))}
          </ToolDisclosure>
        </>
      )}
    </ToolSection>
  )
}
