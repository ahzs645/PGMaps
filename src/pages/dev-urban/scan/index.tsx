import { useMemo, useState, type ReactNode } from 'react'
import { Download, ScanSearch } from 'lucide-react'
import { summarizeBuildings, type BuildingSummary } from '@pgmaps/geo-toolkit/planning'
import { NumberField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { formatNumber, formatPercent } from '@/lib/format'
import { BuildingColourField } from '../BuildingColourField'
import type { GroundComparison, GroundInput } from '../ground'
import type { ColorMode, ContextData, SelectBuilding, Study, UrbanScenario } from '../types'
import { useStudyWorker } from '../useStudyWorker'
import { createAccessLookup, scanContext } from './analysis'
import { ComparePlans } from './ComparePlans'
import { AccessIndicators, FormIndicators, GroundIndicators, UseIndicators } from './indicators'
import { comparisonRows, siteCsv } from './report'

interface ScanPanelProps {
  study: Study
  scenario?: UrbanScenario
  tools?: ReactNode
  context: ContextData | null
  unavailable: (keyof ContextData)[]
  colorMode: ColorMode
  onColorMode(mode: ColorMode): void
  onFloorHeight(value: number): void
  onSelect: SelectBuilding
  selectedId: string | null
  baseline: boolean
}

const indicators = [
  { value: 'form', label: 'Form' },
  { value: 'use', label: 'Use' },
  { value: 'access', label: 'Access' },
] as const

const createGroundWorker = () => new Worker(new URL('./ground.worker.ts', import.meta.url), { type: 'module' })

export function ScanPanel({
  study,
  scenario,
  tools,
  context,
  unavailable,
  colorMode,
  onColorMode,
  onFloorHeight,
  onSelect,
  selectedId,
  baseline,
}: ScanPanelProps) {
  const [view, setView] = useState<(typeof indicators)[number]['value']>('form')
  const [radiusM, setRadiusM] = useState(400)
  const [grossM2PerHome, setGrossM2PerHome] = useState<number | null>(null)
  const { areaM2, floorHeightM, site } = study
  const reply = useStudyWorker<GroundInput, GroundComparison>(study, createGroundWorker, 'ground coverage')
  const ground = reply && ('result' in reply ? reply.result : { existing: reply, proposed: reply })
  const existing = useMemo(
    () => summarizeBuildings(study.baseline, areaM2, floorHeightM),
    [study.baseline, areaM2, floorHeightM],
  )
  const proposed = useMemo(
    () => summarizeBuildings(study.proposed, areaM2, floorHeightM),
    [study.proposed, areaM2, floorHeightM],
  )
  const local = useMemo(
    () => context && scanContext(site, areaM2, context, unavailable),
    [site, areaM2, context, unavailable],
  )
  const lookup = useMemo(() => context && createAccessLookup(context, unavailable), [context, unavailable])
  const summary = baseline ? existing : proposed
  const buildings = baseline ? study.baseline : study.proposed
  // Leave nearest-feature work until Access is opened or a comparison is downloaded.
  const distances = useMemo(
    () => (view === 'access' && local && lookup ? lookup(buildings) : null),
    [view, local, lookup, buildings],
  )
  const focus = { onSelect, selectedId, buildings }
  const download = () => {
    if (!ground) return
    const csv = siteCsv({
      study,
      ground,
      existing,
      proposed,
      context: local,
      existingAccess: local && lookup ? lookup(study.baseline) : null,
      proposedAccess: local && lookup ? lookup(study.proposed) : null,
      radiusM,
      grossM2PerHome,
    })
    downloadText(csv, 'urban-scan.csv', 'text/csv;charset=utf-8')
  }

  function indicatorContent() {
    const empty = <InlineAlert>No footprints intersect this site in the selected scenario.</InlineAlert>
    if (view === 'form') {
      return (
        <>
          {buildings.length ? <FormIndicators {...focus} summary={summary} areaM2={areaM2} /> : empty}
          <GroundIndicators result={baseline ? ground?.existing : ground?.proposed} />
        </>
      )
    }
    if (view === 'use') {
      if (!buildings.length) return empty
      return <UseIndicators summary={summary} grossM2PerHome={grossM2PerHome} onGrossM2PerHome={setGrossM2PerHome} />
    }
    if (!context && !unavailable.length) return <InlineAlert loading>Loading local layers…</InlineAlert>
    if (!local) return <InlineAlert>Prince George layers are unavailable or outside this site.</InlineAlert>
    return (
      <AccessIndicators
        {...focus}
        metrics={local}
        areaM2={areaM2}
        radiusM={radiusM}
        onRadius={setRadiusM}
        distances={distances}
      />
    )
  }

  return (
    <>
      <SidebarSection
        title="Site comparison"
        icon={ScanSearch}
        actions={
          <>
            <InfoTip label="How the comparison works">
              Areas are in square metres. Coverage divides the footprint sum by site area. The floor area ratio divides
              total floor space by site area. Change compares the proposal with existing records. Coverage changes are
              in percentage points.
            </InfoTip>
            <TextButton aria-label="Download site CSV" disabled={!ground} onClick={download}>
              <Download aria-hidden className="size-3.5" /> Site CSV
            </TextButton>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <BuildingColourField value={colorMode} onChange={onColorMode} />
            <NumberField
              label="Floor height"
              aria-label="Floor height"
              value={floorHeightM}
              unit="m"
              min={2}
              max={8}
              step={0.1}
              updateOn="commit"
              clampOn="commit"
              onValueChange={onFloorHeight}
            />
          </div>
          <Comparison existing={existing} proposed={proposed} baseline={baseline} />
          {scenario && <ComparePlans study={study} scenario={scenario} />}
          <p className="text-xs leading-4 text-muted-foreground">
            Each record counts once. Areas stop at the site edge and include overlaps. Floors use supplied counts or
            height divided by floor height, rounded to at least one.
          </p>
          {(existing.missingFloors > 0 || proposed.missingFloors > 0) && (
            <InlineAlert tone="warning">
              Missing floor counts and heights exclude {existing.missingFloors} existing and {proposed.missingFloors}{' '}
              proposed records from floor totals. Their change is unavailable.
            </InlineAlert>
          )}
        </div>
      </SidebarSection>
      {tools}
      <SidebarSection title={baseline ? 'Existing indicators' : 'Proposed indicators'}>
        <div className="space-y-3 text-xs">
          <SegmentedControl value={view} onChange={setView} options={indicators} label="Urban indicators" size="sm" />
          {indicatorContent()}
        </div>
      </SidebarSection>
    </>
  )
}

function comparisonValue(label: string, value: number | null, change = false) {
  if (value == null) return '—'
  const signDisplay = change ? 'exceptZero' : 'auto'
  if (label === 'Coverage')
    return change
      ? `${formatNumber(value * 100, { maximumFractionDigits: 2, signDisplay })} pp`
      : formatPercent(value, { maximumFractionDigits: 2 })
  return formatNumber(value, {
    maximumFractionDigits: label === 'Floor area ratio' ? 4 : 0,
    signDisplay,
    notation: Math.abs(value) > 999_999 ? 'compact' : 'standard',
  })
}

function Comparison({
  existing,
  proposed,
  baseline,
}: {
  existing: BuildingSummary
  proposed: BuildingSummary
  baseline: boolean
}) {
  return (
    <table
      className="w-full table-fixed text-right text-xs tabular-nums [overflow-wrap:anywhere]"
      aria-label="Existing and proposed buildings"
    >
      <thead className="text-muted-foreground">
        <tr>
          <th scope="col" className="w-[34%] pb-1 text-left font-medium">
            Metric
          </th>
          <th scope="col" className="pb-1 font-medium">
            Existing
          </th>
          <th scope="col" className="pb-1 font-medium">
            Proposed
          </th>
          <th scope="col" className="pb-1 font-medium">
            Change
          </th>
        </tr>
      </thead>
      <tbody>
        {comparisonRows(existing, proposed).map(({ label, unit, existing, proposed, change }) => (
          <tr key={label} className="border-t border-border/70">
            <th scope="row" className="py-1.5 text-left font-normal text-muted-foreground">
              {label}
              {unit === 'm²' ? ' (m²)' : ''}
            </th>
            <td className={baseline ? 'font-semibold' : undefined}>{comparisonValue(label, existing)}</td>
            <td className={!baseline ? 'font-semibold' : undefined}>{comparisonValue(label, proposed)}</td>
            <td>{comparisonValue(label, change, true)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
