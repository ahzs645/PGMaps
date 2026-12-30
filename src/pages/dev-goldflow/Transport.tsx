import { useMemo } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { CartesianChart } from '@/components/CartesianChart'
import { Button } from '@/components/ui/button'
import {
  DashboardActions,
  DashboardLayoutPicker,
  DashboardWorkspace,
  useDashboardLayout,
} from '@/components/ui/dashboard-workspace'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { CheckboxField, NumberField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { StyledSelect } from '@/components/ui/styled-select'
import { TilePane } from '@/components/ui/tiled-workspace'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import type { TransportRequest } from '@/lib/goldflow/runs.worker'
import { CELSIUS } from '@/lib/goldflow/temperature'
import type { Study } from '@/lib/goldflow/study'
import { countsOverTime, summarize, travelBySize } from '@/lib/goldflow/transport'
import { meanAlong, normalFlow } from '@/lib/goldflow/water'
import { AlongCreek } from './AlongCreek'
import { FlowMap } from './FlowMap'
import { digits, FIELD, flowText, percent, SCENARIO_COLORS, sizeText, STATE_LOOK } from './look'
import { grainDefaults, SIZES, type GrainSettings } from './settings'
import type { Done, useRun } from './useRun'
import { FLOW, FLOW_COLUMNS } from './workspaces'

export function GrainFields({
  study,
  grains,
  onGrains,
}: {
  study: Study
  grains: GrainSettings
  onGrains: (grains: GrainSettings) => void
}) {
  const field = (
    key: 'count' | 'density' | 'shape' | 'temperature' | 'roughness' | 'minutes' | 'release' | 'seed',
  ) => ({
    value: grains[key],
    onValueChange: (value: number) => onGrains({ ...grains, [key]: value }),
    updateOn: 'commit' as const,
  })
  return (
    <div className="space-y-3 p-2.5">
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        <NumberField label="Grains" min={100} max={10000} step={100} {...field('count')} />
        <NumberField label="Run length (min)" min={1} max={1440} {...field('minutes')} />
        <NumberField label="Let go over (s)" min={0} max={86400} {...field('release')} />
        <NumberField label="Density (kg/m³)" min={1100} max={22000} step={10} {...field('density')} />
        <NumberField label="Settling factor" min={0.1} max={1} step={0.05} {...field('shape')} />
        <NumberField label="Water (°C)" min={CELSIUS[0]} max={CELSIUS[1]} step={0.5} {...field('temperature')} />
        <NumberField label="Roughness ×" min={0.3} max={3} step={0.05} {...field('roughness')} />
        <NumberField label="Random seed" min={0} max={1e9} {...field('seed')} />
      </div>
      <CheckboxField
        label="Grains can come to rest"
        checked={grains.deposition}
        onCheckedChange={(deposition) => onGrains({ ...grains, deposition })}
      />
      <CheckboxField
        label="Resting grains can move again"
        checked={grains.remobilization}
        onCheckedChange={(remobilization) => onGrains({ ...grains, remobilization })}
      />
      <p className="text-xs text-muted-foreground">
        A settling factor of 1 is a ball; flakes sink more slowly. Gold is about 19,320 kg/m³, quartz 2,650. Cold water
        is thicker, so fine grains sink more slowly in it.
      </p>
      <Button size="xs" variant="outline" onClick={() => onGrains(grainDefaults(study))}>
        Start over
      </Button>
    </div>
  )
}

/** Steady flows side by side: where grains let go at the top of the creek end up in each. */
export function Transport({
  study,
  grains,
  onGrains,
  runs,
  scenario,
  onScenario,
  size,
  onSize,
}: {
  study: Study
  grains: GrainSettings
  onGrains: (grains: GrainSettings) => void
  runs: ReturnType<typeof useRun<TransportRequest>>
  scenario: number
  onScenario: (index: number) => void
  size: number | null
  onSize: (size: number | null) => void
}) {
  const layout = useDashboardLayout(FLOW)
  const { done, busy, error } = runs
  return (
    <>
      <DashboardActions width={560}>
        <StyledSelect
          aria-label="Flow"
          value={String(scenario)}
          onChange={(event) => onScenario(Number(event.target.value))}
          className={`${FIELD} w-52`}
        >
          {study.scenarios.map(({ id, label, discharge }, index) => (
            <option key={id} value={String(index)}>
              {label}, {flowText(discharge)}
            </option>
          ))}
        </StyledSelect>
        <StyledSelect
          aria-label="Grain size"
          value={size === null ? 'all' : String(size)}
          onChange={(event) => onSize(event.target.value === 'all' ? null : Number(event.target.value))}
          className={`${FIELD} w-28`}
        >
          <option value="all">All sizes</option>
          {SIZES.map((each, index) => (
            <option key={each} value={String(index)}>
              {sizeText(each)}
            </option>
          ))}
        </StyledSelect>
        <ToolbarPopover
          label="Run settings"
          caption="Settings"
          icon={<SlidersHorizontal className="size-4" aria-hidden />}
          width={320}
          align="end"
          buttonSize="sm"
        >
          <GrainFields study={study} grains={grains} onGrains={onGrains} />
        </ToolbarPopover>
        <DashboardLayoutPicker config={FLOW} layout={layout} label="Transport layout" />
      </DashboardActions>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      {done ? (
        <Panes {...{ study, done, busy, scenario, onScenario, size, layout }} />
      ) : (
        !error && <p className="p-4 text-sm text-muted-foreground">Running {study.scenarios.length} flows…</p>
      )}
    </>
  )
}

function Panes({
  study,
  done: { request, result },
  busy,
  scenario,
  onScenario,
  size,
  layout,
}: {
  study: Study
  done: Done<TransportRequest>
  busy: boolean
  scenario: number
  onScenario: (index: number) => void
  size: number | null
  layout: ReturnType<typeof useDashboardLayout<import('./workspaces').FlowPane, 'all' | 'map'>>
}) {
  const run = result[scenario]
  // The water the run on screen had, not that of settings still being run.
  const water = useMemo(() => normalFlow(request.network, run.discharge, request.roughness), [request, run])
  const waters = useMemo(
    () =>
      result.map(({ discharge }) => {
        const { speed, depth } = normalFlow(request.network, discharge, request.roughness)
        return { speed: meanAlong(request.network, speed), depth: meanAlong(request.network, depth) }
      }),
    [request, result],
  )
  const summaries = useMemo(() => result.map(summarize), [result])
  const bySize = useMemo(() => result.map((each) => travelBySize(each, SIZES.length)), [result])
  const minutes = useMemo(() => [...run.times].map((seconds) => seconds / 60), [run])
  const counts = useMemo(() => countsOverTime(run), [run])
  const waiting = summaries.some(({ unreleased }) => unreleased > 0)
  return (
    <DashboardWorkspace
      columns={FLOW_COLUMNS}
      layout={layout}
      contents={{
        map: <FlowMap study={study} run={run} water={water} size={size} loading={busy} />,
        along: <AlongCreek study={study} run={run} water={water} kind={request.release.kind} size={size} />,
        table: (
          <TilePane
            title="Flows compared"
            className="p-2"
            aside={`${digits(run.size.length)} grains, ${digits(request.options.duration / 60)} minutes`}
            help="What every grain was doing when the run ended. The shares in a row add up to all the grains. Water speed and depth are means along the main creek. The grains are the same in every row; only the flow differs."
          >
            {() => (
              <div className="min-h-0 flex-1 overflow-auto">
                <EngineeringTable rowHeaders selectedTone="primary">
                  <thead className="sticky top-0">
                    <tr>
                      <ColumnHeader label="Flow" unit="m³/s" className="text-left" />
                      <ColumnHeader label="Mean speed" unit="m/s" />
                      <ColumnHeader label="Mean depth" unit="m" />
                      <ColumnHeader label="Never moved" />
                      <ColumnHeader label="Moved, then rested" />
                      <ColumnHeader label="Still moving" />
                      <ColumnHeader label="Gone" unit="past the mouth" />
                      {waiting && <ColumnHeader label="Not let go" />}
                      <ColumnHeader label="Mean travel" unit="m" />
                    </tr>
                  </thead>
                  <tbody>
                    {summaries.map((row, index) => (
                      <tr key={study.scenarios[index].id} aria-selected={index === scenario}>
                        <th scope="row">
                          <button
                            type="button"
                            className="text-left underline-offset-2 hover:underline"
                            onClick={() => onScenario(index)}
                          >
                            {digits(result[index].discharge, 2)}{' '}
                            <span className="text-muted-foreground">{study.scenarios[index].label}</span>
                          </button>
                        </th>
                        <td>{digits(waters[index].speed, 2)}</td>
                        <td>{digits(waters[index].depth, 2)}</td>
                        <td>{percent(row.neverMoved)}</td>
                        <td>{percent(row.restedAfterTravel)}</td>
                        <td>{percent(row.moving)}</td>
                        <td>{percent(row.exited)}</td>
                        {waiting && <td>{percent(row.unreleased)}</td>}
                        <td>{digits(row.meanTravel)}</td>
                      </tr>
                    ))}
                  </tbody>
                </EngineeringTable>
              </div>
            )}
          </TilePane>
        ),
        time: (
          <TilePane title="Over time" aside={flowText(run.discharge)} className="p-2">
            {() => (
              <div className="min-h-0 flex-1">
                <CartesianChart
                  label="Share of grains doing each thing, by minute"
                  labels={minutes.map((minute) => digits(minute, 1))}
                  x={minutes}
                  xTitle="Minutes"
                  series={STATE_LOOK.map(({ label, color }, state) => ({
                    id: label,
                    label,
                    color,
                    kind: 'line' as const,
                    values: counts[state].map((count) => (count / run.size.length) * 100),
                  })).filter(({ values }) => values.some((value) => value > 0))}
                  domain={[0, 100]}
                  formatValue={(value) => `${digits(value, 1)}%`}
                />
              </div>
            )}
          </TilePane>
        ),
        sizes: (
          <TilePane title="Mean travel by size" aside="m" className="p-2">
            {() => (
              <div className="min-h-0 flex-1">
                <CartesianChart
                  label="Mean metres travelled, by grain size and flow"
                  labels={SIZES.map(sizeText)}
                  series={bySize.map((rows, index) => ({
                    id: study.scenarios[index].id,
                    label: flowText(result[index].discharge),
                    color: SCENARIO_COLORS[index % SCENARIO_COLORS.length],
                    kind: 'bar' as const,
                    values: rows.map(({ meanTravel }) => meanTravel),
                  }))}
                  formatValue={(value) => `${digits(value)} m`}
                />
              </div>
            )}
          </TilePane>
        ),
      }}
    />
  )
}
