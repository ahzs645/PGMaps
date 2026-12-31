import { EmptyHint } from '@/components/ui/result-list'
import { StatGroup } from '@/components/ui/stat-group'
import {
  GAS_ANALYSIS_LABELS,
  formatDateCode,
  formatValue,
  gasComposition,
  gasFlags,
  gasRecord,
  latestGasSample,
} from '@/lib/bcer/data'
import type { BcerWellDetail } from '@/lib/bcer/types'
import { RankedChart } from '../charts'
import { RecordTable } from '../RecordTable'
import type { RecordSection } from '../recordWorkspace'
import { PaneFacts, chartView, type RecordView } from './recordView'

/** The sections that show the export's own sheets, each table with its CSV. */
export function sourceViews(
  section: Exclude<RecordSection, 'overview' | 'production' | 'analytics' | 'gas'>,
  well: BcerWellDetail,
): Record<string, RecordView> {
  const waNum = well.overview.waNum
  const table = (title: string, rows: BcerWellDetail['casings'], empty: string, file: string): RecordView => ({
    kind: 'table',
    label: title,
    title,
    content: <RecordTable fill rows={rows} label={title} empty={empty} fileName={`well-${waNum}-${file}`} />,
  })
  switch (section) {
    case 'completions':
      return {
        fracSummary: table('Frac summary', well.fracSummary, 'No frac summary rows.', 'frac-summary'),
        fracDescriptions: table(
          'Frac descriptions',
          well.fracDescriptions,
          'No frac descriptions.',
          'frac-descriptions',
        ),
      }
    case 'drilling':
      return {
        events: table('Drilling events', well.drillingEvents, 'No drilling event rows.', 'drilling-events'),
        survey: table(
          'Directional survey',
          well.directionalSurvey,
          'No directional survey rows.',
          'directional-survey',
        ),
      }
    case 'casings':
      return { casings: table('Casings', well.casings, 'No casing rows.', 'casings') }
    case 'payZones':
      return { payZones: table('Pay zones', well.payZones, 'No pay zone rows.', 'pay-zones') }
    case 'abandonment':
      return { abandonment: table('Abandonment', well.abandonment, 'No abandonment rows.', 'abandonment') }
  }
}

export function gasViews(well: BcerWellDetail): Record<string, RecordView> {
  const sample = latestGasSample(well.gasAnalysis)
  const composition = gasComposition(sample)
  const flags = gasFlags(sample)
  const sampled = sample ? `Sampled ${formatDateCode(sample.sampleDate)}` : undefined
  return {
    composition: chartView(
      { label: 'Composition', title: 'Gas composition, latest sample', aside: sampled },
      composition.length,
      sample ? 'The latest sample reports no mole fractions.' : 'No gas samples.',
      <RankedChart
        height="fill"
        data={composition.map((row) => ({
          key: row.component,
          label: row.component,
          value: row.value,
          color: row.color,
        }))}
        color="#10b981"
        label="Mole fractions of the latest gas sample"
        percent
      />,
    ),
    screening: {
      kind: 'facts',
      label: 'Screening',
      title: 'Screening, latest sample',
      content: sample ? (
        <PaneFacts>
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5 text-xs">
              {flags.length ? (
                flags.map((flag) => (
                  <span key={flag} className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5">
                    {flag}
                  </span>
                ))
              ) : (
                <span className="text-muted-foreground">No screening flags.</span>
              )}
            </div>
            <StatGroup
              variant="tiles"
              size="sm"
              columns={2}
              items={[
                { label: 'Gas molecular weight', wrapLabel: true, value: formatValue(sample.molclrWtOfGas, 3) },
                { label: 'C5 yield (mL/mol)', wrapLabel: true, value: formatValue(sample.c5MlMol, 3) },
              ]}
            />
            <p className="text-xs text-muted-foreground">
              Flags are the BCER viewer's screens: H₂S ≥ 0.01 %, CO₂ ≥ 2 %, helium ≥ 0.1 %, dry gas C1 ≥ 85 % with
              C6–C10 under 1 %, liquids-rich C6–C10 ≥ 2 % or C5 over 20 mL/mol.
            </p>
          </div>
        </PaneFacts>
      ) : (
        <EmptyHint>No gas samples.</EmptyHint>
      ),
    },
    every: {
      kind: 'table',
      label: 'Every sample',
      title: 'Every sample',
      aside: 'Mole fractions',
      content: (
        <RecordTable
          fill
          rows={well.gasAnalysis.map(gasRecord)}
          label="Gas analysis"
          labels={GAS_ANALYSIS_LABELS}
          empty="No gas analysis rows."
          fileName={`well-${well.overview.waNum}-gas-analysis`}
        />
      ),
    },
  }
}
