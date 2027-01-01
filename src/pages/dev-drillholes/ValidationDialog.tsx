import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { csvRows } from '@pgmaps/geo-toolkit/export'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { StyledSelect } from '@/components/ui/styled-select'
import { DataTable, type DataTableColumn } from '@/components/ui/table-frame'
import { downloadText } from '@/lib/download'
import { scaleOf } from '@/lib/drillholes/grades'
import { METALS } from '@/lib/drillholes/sites'
import { REACHES, type Validation, type ValidationRow } from '@/lib/drillholes/validation'
import type { ValidationMessage } from '@/lib/drillholes/validation.worker'

export interface Inspection {
  id: string
  metal: number
  reach: number
  from: number
}

const count = new Intl.NumberFormat('en-CA')
const quantity = (n: number, noun: string) => `${count.format(n)} ${noun}${n === 1 ? '' : 's'}`
const percent = new Intl.NumberFormat('en-CA', { style: 'percent', maximumFractionDigits: 1 })

function rate(value: number | null, numerator: number, denominator: number) {
  if (value === null) return '—'
  return (
    <span className="whitespace-nowrap">
      <strong>{percent.format(value)}</strong>
      <span className="block text-2xs text-muted-foreground">
        {count.format(numerator)} / {count.format(denominator)}
      </span>
    </span>
  )
}

const columns: DataTableColumn<ValidationRow>[] = [
  {
    key: 'coverage',
    label: 'Coverage',
    align: 'right',
    render: (row) => rate(row.coverage, row.compared, row.available),
  },
  {
    key: 'precision',
    label: 'Precision',
    align: 'right',
    render: (row) => rate(row.precision, row.both, row.estimated),
  },
  { key: 'recall', label: 'Recall', align: 'right', render: (row) => rate(row.recall, row.both, row.measured) },
  { key: 'testedHoles', label: 'Holes tested', value: (row) => row.testedHoles },
  { key: 'solidReports', label: 'Qualifying reports', value: (row) => row.solidReports },
]

function exportResults(rows: ValidationRow[]) {
  const text = csvRows([
    [
      'metal',
      'cutoff_ppm',
      'reach_m',
      'eligible_intervals',
      'tested_intervals',
      'tested_holes',
      'likely_calls',
      'correct_likely_calls',
      'measured_hits_among_tested',
      'reports_meeting_solid_rule',
      'coverage_fraction',
      'precision_fraction',
      'recall_fraction',
    ],
    ...rows.map((r) => [
      r.metal,
      r.cutoff,
      r.reach,
      r.available,
      r.compared,
      r.testedHoles,
      r.estimated,
      r.both,
      r.measured,
      r.solidReports,
      r.coverage ?? '',
      r.precision ?? '',
      r.recall ?? '',
    ]),
  ])
  downloadText(text, 'drillhole-interpolation.csv', 'text/csv')
}

function Checking({ bytes, onDone }: { bytes: Uint8Array; onDone: (result: Validation) => void }) {
  const [status, setStatus] = useState('Reading the reports…')
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const worker = new Worker(new URL('../../lib/drillholes/validation.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<ValidationMessage>) => {
      if ('result' in data) onDone(data.result)
      else setStatus(`Checked ${count.format(data.done)} of ${count.format(data.total)} reports…`)
    }
    worker.onerror = () => setFailed(true)
    worker.postMessage(bytes)
    return () => worker.terminate()
  }, [bytes, onDone, attempt])
  if (failed)
    return (
      <div role="alert" className="space-y-2">
        <p>This browser could not complete the checks.</p>
        <Button
          size="sm"
          onClick={() => {
            setFailed(false)
            setStatus('Reading the reports…')
            retry(attempt + 1)
          }}
        >
          Try again
        </Button>
      </div>
    )
  return (
    <div role="status" className="space-y-2">
      <p className="font-medium tabular-nums">{status}</p>
      <p>Each hole is hidden in turn, then predicted from neighbouring holes. Close this window to stop.</p>
    </div>
  )
}

/** Results live with this open package. Closing early unmounts Checking and stops its worker. */
export function ValidationDialog({
  open,
  bytes,
  onClose,
  onInspect,
}: {
  open: boolean
  bytes: Uint8Array
  onClose: () => void
  onInspect: (choice: Inspection) => void
}) {
  const [result, setResult] = useState<Validation | null>(null)
  const [metal, setMetal] = useState(0)
  const [grade, setGrade] = useState(1)
  if (!open) return null
  const breaks = scaleOf(metal).breaks
  const rows = result?.results.filter((row) => row.metal === METALS[metal].column && row.cutoff === breaks[grade]) ?? []
  const inputs = result?.inputs
  return (
    <DialogShell
      title="Interpolation checks"
      subtitle="All drillhole reports in this package, regardless of map filters"
      size="lg"
      expandable
      onClose={onClose}
      bodyClassName="space-y-4 text-sm"
    >
      {result && inputs ? (
        <>
          <div className="space-y-1">
            <p className="font-medium tabular-nums">
              {quantity(inputs.holes, 'hole')} · {quantity(inputs.reports, 'report')} ·{' '}
              {quantity(inputs.assays, 'assay interval')}
            </p>
            {(inputs.invalidDepths > 0 || inputs.invalidGrades > 0) && (
              <p className="text-xs text-warning">
                Excluded{' '}
                {[
                  inputs.invalidDepths ? quantity(inputs.invalidDepths, 'interval') + ' with invalid depths' : '',
                  inputs.invalidGrades ? quantity(inputs.invalidGrades, 'unreadable grade') : '',
                ]
                  .filter(Boolean)
                  .join(' and ')}
                .
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium">
              Metal
              <StyledSelect
                aria-label="Metal to check"
                value={String(metal)}
                onChange={(e) => setMetal(Number(e.target.value))}
                className="h-9 w-36 rounded-md border bg-background px-2"
              >
                {METALS.map(({ label }, i) => (
                  <option key={label} value={i}>
                    {label}
                  </option>
                ))}
              </StyledSelect>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              Cut-off
              <StyledSelect
                aria-label="Grade cut-off"
                value={String(grade)}
                onChange={(e) => setGrade(Number(e.target.value))}
                className="h-9 w-36 rounded-md border bg-background px-2"
              >
                {breaks.map((ppm, i) => (
                  <option key={ppm} value={i}>
                    {count.format(ppm)} ppm
                  </option>
                ))}
              </StyledSelect>
            </label>
          </div>
          <p>
            Each hole was hidden in turn. Predicting a two-metre interval required at least two other holes within reach
            in the same report. A likely call means a chance of at least 50%.
          </p>
          {!rows.some((row) => row.compared) && (
            <p className="font-medium">
              Too few neighbouring holes with {METALS[metal].label.toLowerCase()} assays to test any intervals.
            </p>
          )}
          <DataTable
            rows={rows}
            rowKey={(row) => row.reach}
            label="Checks by search distance"
            rowHeaders
            compact
            columns={[
              {
                key: 'reach',
                label: 'Reach',
                render: ({ reach }) => {
                  const id = result.examples[metal][REACHES.indexOf(reach)][grade]
                  return id ? (
                    <Button
                      size="xs"
                      variant="outline"
                      aria-label={`View ${reach} m example in 3D`}
                      onClick={() => onInspect({ id, metal, reach, from: grade + 2 })}
                    >
                      {reach} m · 3D
                    </Button>
                  ) : (
                    reach + ' m'
                  )
                },
              },
              ...columns,
            ]}
            actions={
              <Button variant="ghost" size="sm" onClick={() => exportResults(result.results)}>
                <Download aria-hidden className="size-3.5" />
                CSV · all {result.results.length} combinations
              </Button>
            }
          />
          <div className="space-y-2 text-xs text-muted-foreground">
            <p>
              <strong>Coverage</strong> is the share of eligible intervals tested. <strong>Precision</strong> is the
              share of likely calls that reached the cut-off. <strong>Recall</strong> is the share of measured hits
              found among tested intervals. A dash means the rate could not be calculated.
            </p>
            <p>
              A report qualifies for solid colour with at least 50 tests and 10 likely calls across two or more holes,
              with half or more calls correct. Select a reach to open the most tested qualifying report in 3D. If none
              qualify, the most tested report opens with faint estimates. Its own check may change with terrain
              corrections.
            </p>
            <p>
              These checks use straight drill paths without terrain corrections. A longer reach tests different
              intervals. Use these estimates for exploration only.
            </p>
          </div>
        </>
      ) : (
        <Checking bytes={bytes} onDone={setResult} />
      )}
    </DialogShell>
  )
}
