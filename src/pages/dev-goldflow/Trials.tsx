import { useMemo, useRef, useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { CartesianChart } from '@/components/CartesianChart'
import {
  DashboardActions,
  DashboardLayoutPicker,
  DashboardWorkspace,
  useDashboardLayout,
} from '@/components/ui/dashboard-workspace'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { NumberField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { TilePane } from '@/components/ui/tiled-workspace'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import { useElementSize } from '@/hooks/useElementSize'
import type { DrawsRequest, RepeatsRequest } from '@/lib/goldflow/runs.worker'
import type { StorageOptions } from '@/lib/goldflow/storage'
import type { Study } from '@/lib/goldflow/study'
import { SectionPlot } from '../../../vendor/graph-kit/src/react/SectionPlot'
import { AXIS_INK, digits, flowText, percent, roundTicks, STAYED } from './look'
import { drawsRequest, type GrainSettings } from './settings'
import { useRun } from './useRun'
import { TRIAL_COLUMNS, TRIALS } from './workspaces'

/** The value a share of the way up a sorted list. */
const at = (sorted: readonly number[], share: number) => sorted[Math.round(share * (sorted.length - 1))] ?? 0
const spreadOf = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  return [at(sorted, 0.05), at(sorted, 0.5), at(sorted, 0.95)]
}

/** The runs again with other flows, roughness and seeds, to see which answers hold. */
export function Trials({
  study,
  grains,
  discharge,
  storage,
}: {
  study: Study
  grains: GrainSettings
  discharge: number
  /** The flood storage run to repeat, or null without one. */
  storage: StorageOptions | null
}) {
  const layout = useDashboardLayout(TRIALS)
  const [draws, setDraws] = useState(60)
  const [spread, setSpread] = useState(20)
  const [seeds, setSeeds] = useState(16)
  const wanted = useMemo<DrawsRequest>(
    () => drawsRequest(study, grains, discharge, draws, spread / 100),
    [study, grains, discharge, draws, spread],
  )
  const again = useMemo<RepeatsRequest | null>(
    () =>
      storage && {
        kind: 'repeats',
        options: storage,
        seeds,
        first: Math.min(storage.releaseDays, storage.days.length) - 1,
        second: storage.days.length - 1,
      },
    [storage, seeds],
  )
  const flows = useRun(wanted)
  const repeats = useRun(again)
  const box = useRef<HTMLDivElement>(null)
  const { height } = useElementSize(box)
  const found = flows.done?.result ?? null
  const kept = repeats.done?.result ?? null
  const ran = repeats.done?.request ?? null
  const ranked = useMemo(
    () =>
      kept?.zones
        .map((zone, index) => ({ ...zone, index }))
        .sort((a, b) => b.stayed - a.stayed)
        .slice(0, 8) ?? [],
    [kept],
  )
  const xs = found?.map((draw) => draw.discharge) ?? []
  const [lowest, highest] = xs.length ? [Math.min(...xs), Math.max(...xs)] : [0, 1]
  // Room for the end dots, which would otherwise be cut in half.
  const room = (highest - lowest || 0.2) * 0.03
  const [left, right] = [lowest - room, highest + room]
  const high = Math.max(1, ...(found?.map(({ meanTravel }) => meanTravel) ?? [])) * 1.08
  const waiting = <p className="p-2 text-xs text-muted-foreground">Running…</p>
  return (
    <>
      <DashboardActions width={360}>
        <ToolbarPopover
          label="Repeat settings"
          caption="Settings"
          icon={<SlidersHorizontal className="size-4" aria-hidden />}
          width={300}
          align="end"
          buttonSize="sm"
        >
          <div className="grid grid-cols-2 gap-x-3 gap-y-2 p-2.5">
            <NumberField
              label="Runs of the flow"
              min={10}
              max={300}
              value={draws}
              updateOn="commit"
              onValueChange={setDraws}
            />
            <NumberField
              label="Flow and roughness ± (%)"
              min={0}
              max={90}
              value={spread}
              updateOn="commit"
              onValueChange={setSpread}
            />
            <NumberField
              label="Repeats of the days"
              min={2}
              max={60}
              value={seeds}
              updateOn="commit"
              onValueChange={setSeeds}
            />
          </div>
        </ToolbarPopover>
        <DashboardLayoutPicker config={TRIALS} layout={layout} label="Sensitivity layout" />
      </DashboardActions>
      {[flows.error, repeats.error].map(
        (error) =>
          error && (
            <InlineAlert key={error} tone="error">
              {error}
            </InlineAlert>
          ),
      )}
      <DashboardWorkspace
        columns={TRIAL_COLUMNS}
        layout={layout}
        contents={{
          draws: (
            <TilePane
              title="Travel in each run"
              className="p-2"
              loading={flows.busy}
              aside={`${flowText(flows.done?.request.discharge ?? discharge)} ± ${digits((flows.done?.request.spread ?? 0) * 100)}%`}
              help="Each dot is a run with its own flow and channel roughness, both picked at random within the range. The seed changes too."
            >
              {() => (
                <div ref={box} className="min-h-0 flex-1 overflow-hidden">
                  {found ? (
                    <SectionPlot
                      label="Mean travel against flow, one dot a run"
                      layers={[
                        {
                          kind: 'dots',
                          color: '#2563eb',
                          size: 3.5,
                          opacity: 0.7,
                          points: found.map((draw) => ({ x: draw.discharge, y: draw.meanTravel })),
                        },
                      ]}
                      x={[left, right]}
                      y={[0, high]}
                      height={Math.max(160, height)}
                      inset={{ left: 52, right: 16, top: 10, bottom: 34 }}
                      ink={AXIS_INK}
                      xAxis={(frame) => ({
                        title: 'Flow (m³/s)',
                        ticks: roundTicks(left, right, (frame.right - frame.left) / 80).map((value) => ({
                          value,
                          label: digits(value, 2),
                        })),
                      })}
                      yAxis={(frame) => ({
                        grid: true,
                        title: 'Mean travel (m)',
                        ticks: roundTicks(0, high, (frame.bottom - frame.top) / 40).map((value) => ({
                          value,
                          label: digits(value),
                        })),
                      })}
                    />
                  ) : (
                    waiting
                  )}
                </div>
              )}
            </TilePane>
          ),
          ranges: (
            <TilePane
              title="Range of answers"
              className="p-2"
              help="Nine runs in ten fall between the low and high columns. This is not a margin of error on the creek: it covers only the flow and roughness that were varied."
            >
              {() =>
                found ? (
                  <div className="min-h-0 flex-1 overflow-auto">
                    <EngineeringTable rowHeaders>
                      <thead className="sticky top-0">
                        <tr>
                          <ColumnHeader label="Answer" className="text-left" />
                          <ColumnHeader label="Low" unit="5%" />
                          <ColumnHeader label="Middle" unit="50%" />
                          <ColumnHeader label="High" unit="95%" />
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <th scope="row">Mean travel (m)</th>
                          {spreadOf(found.map(({ meanTravel }) => meanTravel)).map((value, index) => (
                            <td key={index}>{digits(value)}</td>
                          ))}
                        </tr>
                        <tr>
                          <th scope="row">Gone past the mouth</th>
                          {spreadOf(found.map(({ exited }) => exited)).map((value, index) => (
                            <td key={index}>{percent(value)}</td>
                          ))}
                        </tr>
                      </tbody>
                    </EngineeringTable>
                  </div>
                ) : (
                  waiting
                )
              }
            </TilePane>
          ),
          zones: (
            <TilePane
              title="Zones over repeats"
              className="p-2"
              loading={repeats.busy}
              aside={ran && kept ? `${ran.seeds} repeats, day ${ran.first + 1} to ${ran.second + 1}` : undefined}
              help="The flood storage run under other random seeds: grains that never moved in each of 20 equal zones. A zone whose fewest is far below its most owes its place to chance."
            >
              {() =>
                kept ? (
                  <div className="min-h-0 flex-1">
                    <CartesianChart
                      label="Grains never moved in each zone, over the repeats"
                      labels={kept.zones.map((_, index) => String(index + 1))}
                      xTitle="Zone, from the top of the creek"
                      series={[
                        {
                          id: 'least',
                          label: 'Fewest',
                          color: '#86efac',
                          kind: 'bar',
                          values: kept.zones.map(({ least }) => least),
                        },
                        {
                          id: 'mean',
                          label: 'Mean',
                          color: STAYED,
                          kind: 'bar',
                          values: kept.zones.map(({ stayed }) => stayed),
                        },
                        {
                          id: 'most',
                          label: 'Most',
                          color: '#4d7c0f',
                          kind: 'bar',
                          values: kept.zones.map(({ most }) => most),
                        },
                      ]}
                      formatValue={(value) => digits(value, 1)}
                    />
                  </div>
                ) : again ? (
                  waiting
                ) : (
                  <p className="p-2 text-xs text-muted-foreground">There is no flood storage run to repeat.</p>
                )
              }
            </TilePane>
          ),
          ranks: (
            <TilePane title="Zones ranked" className="p-2" aside="most left behind first">
              {() =>
                kept && ran ? (
                  <div className="min-h-0 flex-1 overflow-auto">
                    <EngineeringTable rowHeaders>
                      <thead className="sticky top-0">
                        <tr>
                          <ColumnHeader label="Zone" className="text-left" />
                          <ColumnHeader label="Along creek" unit="m" />
                          <ColumnHeader label="At rest first" unit="mean" />
                          <ColumnHeader label="Never moved" unit="mean" />
                          <ColumnHeader label="Fewest to most" />
                          <ColumnHeader label="In top three" unit={`of ${ran.seeds}`} />
                        </tr>
                      </thead>
                      <tbody>
                        {ranked.map((zone) => (
                          <tr key={zone.index}>
                            <th scope="row">{zone.index + 1}</th>
                            <td>
                              {digits(zone.from)} to {digits(zone.to)}
                            </td>
                            <td>{digits(zone.group, 1)}</td>
                            <td>{digits(zone.stayed, 1)}</td>
                            <td>
                              {digits(zone.least)} to {digits(zone.most)}
                            </td>
                            <td>{digits(zone.topThree)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </EngineeringTable>
                  </div>
                ) : null
              }
            </TilePane>
          ),
        }}
      />
    </>
  )
}
