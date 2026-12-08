import { Plus, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  ColumnHeader,
  EngineeringTable,
  engineeringCellInputClass,
  engineeringPinnedColumnClass,
} from '@/components/ui/engineering-table'
import { TabBar } from '@/components/ui/tab-bar'
import { TableFrame } from '@/components/ui/table-frame'
import { NumberField } from './Controls'
import { nearestStation, verticalCurveSummary } from './engine'
import { verticalFitNote } from './curveFit'
import { CurveReviewPanel } from './CurveReviewPanel'
import { ClearingPanel, SlopeStakePanel } from './BuilderSchedulePanels'
import { SweptPathPanel, type VehicleToolsProps } from './SweptPathPanel'
import { GradeCell, GradeHoldPicker } from './GradeScheduleFields'
import { ScheduleToolbar, ScheduleToolbarContext } from './scheduleToolbar'
import { pviBaseline, type GradeHold } from './gradeEdit'
import type { SweptManeuver, SweptPathResult } from './sweptPath'
import type { JunctionTurnProps } from './JunctionTurnPanel'
import type { Alignment, RoadAnalysis, TerrainMetadata, VehicleCheck, VerticalPoint } from './types'

export interface SweptPathProps {
  result: SweptPathResult | null
  error: string
  onChange?: (check: VehicleCheck | undefined) => void
  showOnPlan: boolean
  onShowOnPlan: (show: boolean) => void
  /** Frame a turn on the plan and select its governing station. */
  onFocus?: (turn: SweptManeuver) => void
  /** The project's roads, for turns at this road's junctions. */
  junctions?: JunctionTurnProps
  /** Vehicle at a station, point traces, driven paths and turning templates. */
  tools?: VehicleToolsProps
}

const fmt = (value: number | null | undefined) => (value == null ? '—' : value.toFixed(2))
/** A schedule cell's input reads as table text until it is hovered or focused, like a spreadsheet cell. */
const cellInput = engineeringCellInputClass
/** Only this column stays put when the table scrolls sideways, so a row can always be identified. */
const pinned = engineeringPinnedColumnClass
export function DesignSchedules({
  alignment,
  analysis,
  station,
  onStation,
  onVerticalChange,
  children,
  terrainOnly = false,
  terrain,
  swept,
  clearingLimitM = null,
}: {
  alignment: Alignment
  analysis: RoadAnalysis
  station: number
  onStation: (s: number) => void
  onVerticalChange?: (points: VerticalPoint[]) => void
  children: ReactNode
  terrainOnly?: boolean
  terrain?: TerrainMetadata
  swept?: SweptPathProps
  /** The job's clearing width limit (`DesignStandards.maxClearingWidthM`), marked in the clearing schedule. */
  clearingLimitM?: number | null
}) {
  const [tab, setTab] = useState<'sampled' | 'horizontal' | 'vertical' | 'stakes' | 'clearing' | 'swept'>('sampled')
  const [gradeHold, setGradeHold] = useState<GradeHold>('back')
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null)
  const failingTurns = new Set(swept?.result?.maneuvers.filter((t) => !t.fits).map((t) => t.id)).size
  let vertical: ReturnType<typeof verticalCurveSummary> = []
  try {
    vertical = verticalCurveSummary(alignment)
  } catch {
    /* Invalid intermediate geometry is reported by the workspace. */
  }
  const at = nearestStation(analysis.stations, station)
  // A road following the ground first takes PVIs at its ends, or the one added would level it.
  const controlBaseline = pviBaseline(alignment.vertical, analysis.stations, analysis.length, () => crypto.randomUUID())
  const update = (id: string, patch: Partial<VerticalPoint>) =>
    onVerticalChange?.(
      alignment.vertical.map((v) => (v.id === id ? { ...v, ...patch } : v)).sort((a, b) => a.chainage - b.chainage),
    )
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {/* The tabs and the shown view's toolbar share one row; the slot is empty for views without one. */}
      <div className="flex min-w-0 items-center gap-1.5">
        <TabBar
          label="Road data schedule"
          stretch
          className="min-w-0 flex-1"
          value={terrainOnly ? 'sampled' : tab}
          onChange={setTab}
          // Short labels keep all four tabs on one row at phone widths; names stay descriptive.
          options={[
            { value: 'sampled', label: 'Samples' },
            { value: 'horizontal', label: 'Curves', ariaLabel: 'Horizontal curves', disabled: terrainOnly },
            { value: 'vertical', label: 'Vertical', ariaLabel: 'Vertical controls', disabled: terrainOnly },
            { value: 'stakes', label: 'Stakes', ariaLabel: 'Slope-stake book', disabled: terrainOnly },
            { value: 'clearing', label: 'Clearing', ariaLabel: 'Clearing-width schedule', disabled: terrainOnly },
            ...(swept
              ? [
                  {
                    value: 'swept' as const,
                    label: 'Swept path',
                    ariaLabel: failingTurns
                      ? `Swept path, ${failingTurns} turn${failingTurns === 1 ? ' needs' : 's need'} widening`
                      : 'Swept path',
                    badge: failingTurns ? (
                      <span className="rounded-full bg-red-600 px-1.5 text-3xs text-white">{failingTurns}</span>
                    ) : undefined,
                    disabled: terrainOnly,
                  },
                ]
              : []),
          ]}
        />
        <div ref={setToolbar} className="flex shrink-0 items-center gap-1 empty:hidden" />
      </div>
      <div className="min-h-0 flex-1">
        <ScheduleToolbarContext.Provider value={toolbar}>
          {(tab === 'sampled' || terrainOnly) && children}
          {tab === 'horizontal' && !terrainOnly && (
            <CurveReviewPanel
              alignment={alignment}
              analysis={analysis}
              station={station}
              onStation={onStation}
              terrain={terrain}
              swept={swept?.result ?? null}
              onOpenSwept={swept ? () => setTab('swept') : undefined}
            />
          )}
          {tab === 'stakes' && !terrainOnly && (
            <SlopeStakePanel
              alignment={alignment}
              analysis={analysis}
              terrain={terrain}
              station={station}
              onStation={onStation}
            />
          )}
          {tab === 'clearing' && !terrainOnly && (
            <ClearingPanel
              alignment={alignment}
              analysis={analysis}
              terrain={terrain}
              station={station}
              onStation={onStation}
              limitM={clearingLimitM}
            />
          )}
          {tab === 'swept' && swept && !terrainOnly && (
            <div className="h-full overflow-auto overscroll-none">
              <SweptPathPanel
                check={alignment.vehicleCheck}
                result={swept.result}
                error={swept.error}
                onChange={swept.onChange}
                onStation={onStation}
                showOnPlan={swept.showOnPlan}
                onShowOnPlan={swept.onShowOnPlan}
                onFocus={swept.onFocus}
                alignment={alignment}
                junctions={swept.junctions}
                tools={swept.tools}
              />
            </div>
          )}
          {tab === 'vertical' && !terrainOnly && (
            <div className="flex h-full min-h-0 flex-col gap-2">
              <ScheduleToolbar>
                <GradeHoldPicker value={gradeHold} onChange={setGradeHold} disabled={!onVerticalChange} compact />
                <Button
                  size="icon"
                  variant="outline"
                  className="size-8 shrink-0"
                  aria-label="Add control at selected station"
                  title={`Add a vertical control at the selected station · ${alignment.vertical.length} control${alignment.vertical.length === 1 ? '' : 's'} now`}
                  disabled={
                    !onVerticalChange ||
                    at?.designElevation == null ||
                    alignment.vertical.length >= 500 ||
                    !controlBaseline
                  }
                  onClick={() => {
                    if (at?.designElevation == null || !controlBaseline) return
                    onVerticalChange?.(
                      [
                        ...controlBaseline.filter((v) => Math.abs(v.chainage - at.chainage) > 0.001),
                        {
                          id: crypto.randomUUID(),
                          chainage: at.chainage,
                          elevation: at.designElevation,
                          curveLength: 0,
                        },
                      ].sort((a, b) => a.chainage - b.chainage),
                    )
                  }}
                >
                  <Plus aria-hidden="true" />
                </Button>
              </ScheduleToolbar>
              <TableFrame label="Vertical controls" fill bordered={false}>
                <EngineeringTable data-testid="road-vertical-control-table">
                  <thead>
                    <tr>
                      {[
                        ['PVI', ''],
                        ['L-Stn', 'm'],
                        ['Elevation', 'm'],
                        ['VC length', 'm'],
                        ['Grade in', '%'],
                        ['Grade out', '%'],
                        ['K', 'm/%'],
                        ['Status', ''],
                        ['', ''],
                      ].map(([label, unit], i) => (
                        <ColumnHeader
                          key={i}
                          label={label}
                          unit={unit}
                          className={i === 0 ? `${pinned} z-20 text-left` : undefined}
                        />
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {alignment.vertical.map((v, index) => {
                      const curve = vertical.find((c) => c.pviId === v.id)
                      const previous = alignment.vertical[index - 1],
                        next = alignment.vertical[index + 1]
                      const incoming = previous
                        ? (100 * (v.elevation - previous.elevation)) / (v.chainage - previous.chainage)
                        : null
                      const outgoing = next
                        ? (100 * (next.elevation - v.elevation)) / (next.chainage - v.chainage)
                        : null
                      const status = curve?.valid ? 'Fitted' : v.curveLength > 0 ? 'Unfitted' : 'Tangent'
                      return (
                        <tr key={v.id} className="group" aria-selected={Math.abs(v.chainage - station) < 0.001}>
                          <td
                            className={`${pinned} bg-background text-left group-aria-selected:bg-rose-100 dark:group-aria-selected:bg-rose-950`}
                          >
                            <button
                              className="font-mono underline decoration-dotted"
                              onClick={() => onStation(v.chainage)}
                            >
                              V{index + 1}
                            </button>
                          </td>
                          {(['chainage', 'elevation', 'curveLength'] as const).map((key) => (
                            <td key={key} className="min-w-20 !p-0.5">
                              <NumberField
                                label={`Schedule PVI ${index + 1} ${key === 'curveLength' ? 'curve length' : key}`}
                                hideLabel
                                value={v[key]}
                                min={key === 'elevation' ? -12000 : 0}
                                max={key === 'elevation' ? 12000 : key === 'curveLength' ? 10000 : 100000}
                                precision={2}
                                fixedDecimals
                                inputClassName={cellInput}
                                disabled={!onVerticalChange}
                                onChange={(value) => update(v.id, { [key]: value })}
                              />
                            </td>
                          ))}
                          {(
                            [
                              ['in', incoming, previous?.id ?? null],
                              ['out', outgoing, next ? v.id : null],
                            ] as const
                          ).map(([side, grade, backId]) => (
                            <td key={side} className="min-w-20 !p-0.5">
                              <GradeCell
                                label={`Schedule PVI ${index + 1} grade ${side}`}
                                value={grade}
                                points={alignment.vertical}
                                backId={backId}
                                hold={gradeHold}
                                controls={alignment.verticalControls}
                                onVerticalChange={onVerticalChange}
                              />
                            </td>
                          ))}
                          <td>{fmt(curve?.k)}</td>
                          <td
                            className={`text-left ${status === 'Unfitted' ? 'text-warning' : 'text-muted-foreground'}`}
                            title={
                              status === 'Tangent'
                                ? 'Tangent break: no vertical curve'
                                : (verticalFitNote(curve) ?? undefined)
                            }
                          >
                            {status}
                          </td>
                          <td className="!p-0.5 text-center">
                            <Button
                              size="icon-2xs"
                              variant="ghost"
                              className="text-muted-foreground hover:text-destructive [&_svg]:size-3.5"
                              disabled={!onVerticalChange}
                              aria-label={`Remove schedule PVI ${index + 1}`}
                              title={`Remove V${index + 1}`}
                              onClick={() => onVerticalChange?.(alignment.vertical.filter((p) => p.id !== v.id))}
                            >
                              <X aria-hidden="true" />
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </EngineeringTable>
              </TableFrame>
            </div>
          )}
        </ScheduleToolbarContext.Provider>
      </div>
    </div>
  )
}
