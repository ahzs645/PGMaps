import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FileText, Trees } from 'lucide-react'
import { PageBackLink } from '@/components/dev/PageBackLink'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { PrintSheet } from '@/components/ui/print-sheet'
import { StatGroup } from '@/components/ui/stat-group'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { ToolState } from '@/lib/state/web/ToolState'
import { useRead } from '@/lib/state/web/hooks'
import { treeTurnover } from '../catalogue'
import { analyse, type Analysis, forestLabels, type Selection, selectionFrom } from './analysis'
import { ClimateFigure, InteriorBalance } from './ClimateFigure'
import { axesFrom, basisLabels, midpointRanges, snapshotDate } from './content'
import { Methods } from './Methods'
import { DownloadIntervals, Records, ZoneTable } from './Records'
import { RegionalRates } from './RegionalRates'
import { intervalsAtom } from './state/web'

const ReportDialog = lazy(() => import('./ReportDialog'))

const periodLabels = { shared: midpointRanges.shared + ' · Boreal range', full: midpointRanges.full + ' · Full record' }

function Sample({ result, selection }: { result: Analysis; selection: Selection }) {
  const { totals } = result
  return (
    <div aria-live="polite" aria-atomic="true">
      <StatGroup
        aria-label="Selected sample"
        className="border-y py-3"
        items={[
          { label: 'Sites', value: totals.sites },
          { label: 'Study units', value: totals.units },
          { label: 'Intervals', value: totals.intervals },
          { label: 'Climate cells', value: totals.cells },
        ]}
      />
      <p className="mt-3 text-sm leading-6 text-muted-foreground print:text-xs">
        A study unit is one plot or a group of nearby plots surveyed together. An interval spans two surveys.{' '}
        {selection.period === 'shared'
          ? 'We keep intervals with midpoints in the years covered by boreal conifers. Survey dates can extend beyond that window.'
          : 'Across all forest types, surveys span 1937–2019, but only 1973–1997 in the boreal region.'}{' '}
        {selection.basis === 'unit'
          ? 'Each unit contributes its median across the selected intervals, then we take the median across units.'
          : 'Each interval counts once, so units measured more often have more influence on the medians.'}
      </p>
    </div>
  )
}

const introduction =
  'How often do trees die, and how often do others reach 10 cm in diameter at breast height? Repeated surveys of tagged trees measure mortality and entry into this size class, known as recruitment.'

function PrintReport({ result, selection }: { result: Analysis; selection: Selection }) {
  return (
    <div className="text-foreground [print-color-adjust:exact]">
      <div className="space-y-4">
        <p className="border-b pb-2 text-xs font-medium">PGMaps · Forest ecology · British Columbia · {snapshotDate}</p>
        <h1 className="text-balance text-2xl font-bold leading-tight">{treeTurnover.title}</h1>
        <p className="text-sm">{introduction}</p>
        <p className="text-sm font-semibold">
          {forestLabels[selection.forest]} · Midpoints {midpointRanges[selection.period]} ·{' '}
          {basisLabels[selection.basis]}
        </p>
        <Sample result={result} selection={selection} />
        <RegionalRates result={result} selection={selection} />
        <InteriorBalance result={result} />
        <p className="border-t pt-2 text-xs leading-4">
          These medians describe historical observations in growth monitoring plots. Uneven coverage and incomplete
          management histories limit regional comparisons. The data cannot establish a province-wide trend.
        </p>
      </div>
      <div className="break-before-page space-y-3">
        <h2 className="text-base font-semibold">Medians by ecological zone</h2>
        <ZoneTable result={result} selection={selection} print />
        <p className="text-xs">
          B.C. Biogeoclimatic Ecosystem Classification (BEC). The interior includes sub-boreal zones.
        </p>
        <Methods />
      </div>
    </div>
  )
}

function Page() {
  useDocumentTitle(treeTurnover.title + ' · PGMaps')
  const { data, loading, error, retry } = useRead(intervalsAtom)
  const [params, setParams] = useSearchParams()
  const [saving, setSaving] = useState(false)
  const axes = useMemo(() => axesFrom(params.get('x'), params.get('y')), [params])
  const pending = useRef<{ base: URLSearchParams; next: URLSearchParams } | null>(null)
  const selection = useMemo(
    () => selectionFrom(params.get('forest'), params.get('period'), params.get('basis')),
    [params],
  )
  const result = useMemo(() => data && analyse(data, selection), [data, selection])
  function change(key: string, value: string) {
    // The router can defer a render while someone changes a second field.
    const next = new URLSearchParams(pending.current?.base === params ? pending.current.next : params)
    next.set(key, value)
    pending.current = { base: params, next }
    setParams(next, { replace: true, preventScrollReset: true })
  }

  return (
    <article className="mx-auto max-w-6xl pgmaps-toolbar-inset pb-12 pt-[var(--pgmaps-toolbar-top)] md:pt-8">
      <ToolPageHeader
        back={<PageBackLink to="/dev/reports" label="reports" />}
        eyebrow="Research report · Forest ecology"
        eyebrowIcon={Trees}
        eyebrowClassName="mb-2 text-muted-foreground"
        title={<span className="block text-balance sm:text-3xl">{treeTurnover.title}</span>}
        description={introduction}
        aside={
          result && (
            <div className="flex flex-wrap gap-2">
              <DownloadIntervals result={result} selection={selection} />
              <Button size="sm" onClick={() => setSaving(true)}>
                <FileText className="size-4" aria-hidden="true" /> Save report
              </Button>
            </div>
          )
        }
      />
      {result ? (
        <div className="mt-6 space-y-8">
          <div className="space-y-4">
            <div className="grid items-end gap-3 sm:grid-cols-3">
              <SelectField
                label="Forest type"
                value={selection.forest}
                onChange={(e) => change('forest', e.target.value)}
              >
                {Object.entries(forestLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Census midpoints"
                value={selection.period}
                onChange={(e) => change('period', e.target.value)}
              >
                {Object.entries(periodLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </SelectField>
              <SelectField label="Weighting" value={selection.basis} onChange={(e) => change('basis', e.target.value)}>
                {Object.entries(basisLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </SelectField>
            </div>
            <Sample result={result} selection={selection} />
          </div>
          <RegionalRates result={result} selection={selection} />
          <ClimateFigure result={result} x={params.get('x')} y={params.get('y')} change={change} />
          <Records result={result} selection={selection} />
          <Methods />
          {saving && (
            <Suspense fallback={<InlineAlert loading>Opening export options…</InlineAlert>}>
              <ReportDialog result={result} selection={selection} axes={axes} onClose={() => setSaving(false)} />
            </Suspense>
          )}
          <PrintSheet>{() => <PrintReport result={result} selection={selection} />}</PrintSheet>
        </div>
      ) : loading ? (
        <InlineAlert loading>Loading census intervals…</InlineAlert>
      ) : (
        <InlineAlert tone="error" title="Could not load the study data">
          <p className="mb-2 break-words">{error}</p>
          <Button size="sm" variant="outline" onClick={retry}>
            Try again
          </Button>
        </InlineAlert>
      )}
    </article>
  )
}

export default function TreeTurnoverReport() {
  return (
    <ToolState>
      <Page />
    </ToolState>
  )
}
