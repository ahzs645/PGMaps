import { liveMarks } from '@/lib/chartMarks'
import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import * as plots from '@/lib/plotExport'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Calculator, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NumberField, SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { downloadText } from '@/lib/download'
import {
  DEFAULT_DISTURBANCE_REPORT_OPTIONS,
  disturbanceRun,
  type DisturbanceReport,
  type DisturbanceReportOptions,
  type DisturbanceReportRow,
} from '@/features/forestry-castor/disturbanceReport'
import { castorCsvCell } from '@/features/forestry-castor/outputs'
import { FIRE_REGIME_TYPES, type FireRegimeType } from '@/features/forestry-castor/fireEscape'
import type { CastorProject, CastorResult } from '@/features/forestry-castor/types'
import { number, ResultTable, Section } from './common'
import type { DisturbanceRequest, DisturbanceResponse } from './disturbance.worker'

/** Headline indicators: early cutblocks, roads, and both buffered by 500 m (caribou range practice). */
const HEADLINES = [
  { key: 'cut40', label: 'Cutblocks ≤ 40 years', color: '#b45309' },
  { key: 'road500', label: 'Within 500 m of a road', color: '#7c3aed' },
  { key: 'c40r500', label: 'Cutblocks ≤ 40 y or roads, 500 m buffer', color: '#be123c' },
  { key: 'c80r500', label: 'Cutblocks ≤ 80 y or roads, 500 m buffer', color: '#0f766e' },
] as const

type Status =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'error'; message: string }
  | { status: 'complete'; report: DisturbanceReport; elapsedMs: number }

const ALL = '\u0000all'

function csv(rows: readonly DisturbanceReportRow[]) {
  const columns = rows.length ? (Object.keys(rows[0]) as Array<keyof DisturbanceReportRow>) : []
  return [
    columns.map(castorCsvCell).join(','),
    ...rows.map((row) => columns.map((column) => castorCsvCell(row[column])).join(',')),
  ].join('\r\n')
}

/** Sums the rows of one period (or one group) into hectares and percent of treed area. */
type Headline = (typeof HEADLINES)[number]['key']
type Point = { period: number; year: number; total: number; escapeSum: number; escapeCells: number } & Record<
  Headline | `${Headline}Pct`,
  number
>

function series(rows: readonly DisturbanceReportRow[], group: string): Point[] {
  const periods = new Map<number, Point>()
  for (const row of rows) {
    if (group !== ALL && `${row.compartment}\u0000${row.criticalHabitat}` !== group) continue
    let point = periods.get(row.period)
    if (!point) {
      point = { period: row.period, year: row.year, total: 0, escapeSum: 0, escapeCells: 0 } as Point
      for (const { key } of HEADLINES) point[key] = 0
      periods.set(row.period, point)
    }
    point.total += row.totalAreaHa
    if (row.meanEscape !== null) {
      point.escapeSum += row.meanEscape * row.escapeCells
      point.escapeCells += row.escapeCells
    }
    for (const { key } of HEADLINES) point[key] += row[`${key}Ha`]
  }
  const points = [...periods.values()].sort((a, b) => a.period - b.period)
  for (const point of points)
    for (const { key } of HEADLINES) point[`${key}Pct`] = point.total ? (point[key] / point.total) * 100 : 0
  return points
}

const escape = (point: Point) => (point.escapeCells ? point.escapeSum / point.escapeCells : null)

export function DisturbancePanel({ result, project }: { result: CastorResult; project?: CastorProject | null }) {
  const [options, setOptions] = useState<DisturbanceReportOptions>(DEFAULT_DISTURBANCE_REPORT_OPTIONS)
  // A state belongs to the run it was calculated for; a new run reads as idle.
  const [held, setState] = useState<Status & { source?: CastorResult }>({ status: 'idle' })
  const state: Status = held.source === result ? held : { status: 'idle' }
  const [group, setGroup] = useState(ALL)
  const worker = useRef<Worker | null>(null)
  const zones = useMemo(
    () => [...new Set(result.finalPixels.flatMap((pixel) => Object.keys(pixel.zones)))].sort(),
    [result],
  )
  const patch = (values: Partial<DisturbanceReportOptions>) => {
    setOptions((current) => ({ ...current, ...values }))
    setState({ status: 'idle' })
  }
  useEffect(() => {
    return () => {
      worker.current?.terminate()
      worker.current = null
    }
  }, [result])

  const calculate = () => {
    worker.current?.terminate()
    const started = new Worker(new URL('./disturbance.worker.ts', import.meta.url), { type: 'module' })
    worker.current = started
    setState({ status: 'running', source: result })
    started.onmessage = (event: MessageEvent<DisturbanceResponse>) => {
      const response = event.data
      setState(
        response.type === 'complete'
          ? { status: 'complete', report: response.report, elapsedMs: response.elapsedMs, source: result }
          : { status: 'error', message: response.message, source: result },
      )
      started.terminate()
      if (worker.current === started) worker.current = null
    }
    started.onerror = () =>
      setState({ status: 'error', message: 'The disturbance worker failed to start.', source: result })
    started.postMessage({
      id: 1,
      run: disturbanceRun(result, project ?? undefined),
      options,
    } satisfies DisturbanceRequest)
  }

  const report = state.status === 'complete' ? state.report : null
  const groups = useMemo(
    () => (report ? [...new Set(report.rows.map((row) => `${row.compartment}\u0000${row.criticalHabitat}`))] : []),
    [report],
  )
  const points = useMemo(() => (report ? series(report.rows, group) : []), [report, group])
  const last = points.at(-1)

  return (
    <Section
      title="Cumulative disturbance"
      description="disturbanceCastor's indicators for each period of this run: early cutblocks by age class, unrecovered roads, and both buffered by 250–750 m, counted by compartment and critical-habitat zone. Percentages are of treed area."
      actions={
        report && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadText(csv(report.rows), 'castor-disturbance.csv', 'text/csv;charset=utf-8')}
          >
            <Download className="size-4" /> Download CSV
          </Button>
        )
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField
          label="Critical habitat zone"
          value={options.habitatZone ?? ''}
          onChange={(event) => patch({ habitatZone: event.target.value || null })}
        >
          <option value="">Whole landscape (all)</option>
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </SelectField>
        <NumberField
          label="Road recovery"
          unit="years"
          value={options.recoveryYears}
          min={0}
          max={1000}
          step={1}
          onValueChange={(recoveryYears) => patch({ recoveryYears })}
        />
        <SelectField
          label="Cutblocks"
          value={options.cutblockBasis}
          onChange={(event) =>
            patch({ cutblockBasis: event.target.value as DisturbanceReportOptions['cutblockBasis'] })
          }
        >
          <option value="block-id">Cells in a block (upstream blockid &gt; 0)</option>
          <option value="harvested">Only cells this run harvested</option>
        </SelectField>
        <SelectField
          label="Buffer rule"
          value={options.consistentBuffers ? 'consistent' : 'upstream'}
          onChange={(event) => patch({ consistentBuffers: event.target.value === 'consistent' })}
        >
          <option value="upstream">As upstream (c20r uses &lt;)</option>
          <option value="consistent">Every buffer uses ≤</option>
        </SelectField>
        <SelectField
          label="Fire regime type"
          hint="For cells without an frt column"
          value={String(options.fire.frt)}
          onChange={(event) => patch({ fire: { ...options.fire, frt: Number(event.target.value) as FireRegimeType } })}
        >
          {FIRE_REGIME_TYPES.map((frt) => (
            <option key={frt} value={frt}>
              FRT {frt}
            </option>
          ))}
        </SelectField>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button size="sm" onClick={calculate} disabled={state.status === 'running'}>
          <Calculator className="size-4" /> {state.status === 'running' ? 'Calculating…' : 'Calculate disturbance'}
        </Button>
        {state.status === 'complete' && (
          <span className="text-xs text-muted-foreground">
            {number(state.report.rows.length)} rows in {number(state.elapsedMs)} ms
          </span>
        )}
      </div>
      {state.status === 'error' && (
        <InlineAlert tone="error" className="mt-4">
          {state.message}
        </InlineAlert>
      )}
      {report && (
        <div className="mt-4 space-y-4">
          {report.notes.length > 0 && (
            <InlineAlert title="Inputs">
              <ul className="list-disc space-y-1 pl-4">
                {report.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </InlineAlert>
          )}
          <SelectField
            label="Unit"
            value={group}
            fieldClassName="max-w-md"
            onChange={(event) => setGroup(event.target.value)}
          >
            <option value={ALL}>All compartments and zones</option>
            {groups.map((key) => {
              const [compartment, habitat] = key.split('\u0000')
              return (
                <option key={key} value={key}>
                  {compartment} · {habitat}
                </option>
              )
            })}
          </SelectField>
          <div className="h-72 min-w-0" aria-label="Disturbance chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={points} margin={{ top: 10, right: 10, left: 8, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis {...liveMarks.axis} dataKey="year" fontSize={11} />
                <YAxis
                  {...liveMarks.axis}
                  tickFormatter={(value: number) => `${number(value)}%`}
                  width={48}
                  fontSize={11}
                />
                <Tooltip formatter={(value) => `${number(Number(value), 1)}%`} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {HEADLINES.map(({ key, label, color }) => (
                  <Line
                    shape={liveMarks.line}
                    key={key}
                    dataKey={`${key}Pct`}
                    name={label}
                    stroke={color}
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <AnalysisFigureButton
            build={() =>
              plots.lines(
                'CASTOR disturbance',
                'Year',
                '%',
                HEADLINES.map((h) => ({
                  name: h.label,
                  color: h.color,
                  points: points.map((p) => [p.year, p[(h.key + 'Pct') as keyof typeof p]] as const),
                })),
              )
            }
          />
          {last && (
            <p className="text-xs text-muted-foreground" data-testid="castor-disturbance-final">
              Final period ({last.year}): {number(last.c40r500Pct, 1)}% of {number(last.total, 1)} treed ha within 500 m
              of a road or a cutblock up to 40 years old.
              {escape(last) !== null &&
                ` Mean fireCastor ignition-escape probability ${number(escape(last)! * 100, 1)}% (FRT ${options.fire.frt}, climate at the model's training means).`}
            </p>
          )}
          <ResultTable
            label="Disturbance by period"
            rows={points}
            columns={[
              { key: 'year', label: 'Year', left: true, value: (row) => row.year },
              { key: 'total', label: 'Treed area', unit: 'ha', value: (row) => number(row.total, 1) },
              ...HEADLINES.map(({ key, label }) => ({
                key,
                label,
                unit: '%',
                value: (row: Point) => number(row[`${key}Pct`], 1),
              })),
              {
                key: 'escape',
                label: 'Ignition escape',
                unit: '%',
                value: (row: Point) => {
                  const value = escape(row)
                  return value === null ? '—' : number(value * 100, 1)
                },
              },
            ]}
          />
        </div>
      )}
    </Section>
  )
}
