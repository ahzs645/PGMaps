import { useEffect, useMemo, useState } from 'react'
import { Download, ShieldAlert } from 'lucide-react'
import { geometryBounds } from '@pgmaps/geo-toolkit/calculations'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { CollapsibleSection, InlineAlert, KeyValueRows, MapSwatch } from '@/components/ui/map-panels'
import { NULL_COLOR } from '@/components/ui/map-styles'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useFetchData } from '@/hooks/useFetchData'
import { downloadText } from '@/lib/download'
import { formatMeasure, formatPercent } from '@/lib/format'
import { panelToggle } from '../panels'
import { bboxesOverlap } from '../../dev-avast/geometry'
import type { Study } from '../types'
import { useStudyWorker } from '../useStudyWorker'
import {
  CONSTRAINTS,
  cityBoundary,
  readConstraintSource,
  type City,
  type Constraint,
  type ConstraintInput,
} from './model'
import type { Assessment, ConstraintResult } from './overlay'
import { constraintReport, limitations } from './report'

const createWorker = () => new Worker(new URL('./constraints.worker.ts', import.meta.url), { type: 'module' })
const options = [
  { value: 'flood', label: 'Flood hazard' },
  { value: 'wildfire', label: 'Wildfire' },
] as const
const area = (m2: number) => (m2 > 0 && m2 < 0.1 ? '<0.1 m²' : formatMeasure(m2, 'm²', { maximumFractionDigits: 1 }))
type Report = ReturnType<typeof constraintReport>

function Summary({ result, report, baseline }: { result: Assessment; report: Report; baseline: boolean }) {
  const [failed, setFailed] = useState(false)
  const partial = result.coverage === 'partial'
  const counts = (records: Assessment['existing']) => {
    if (!records) return 'Unavailable'
    if (!records.eligible) return 'No mapped footprints'
    return `${records.hits.length} of ${records.eligible}`
  }
  function save() {
    try {
      downloadText(JSON.stringify(report), `urban-${result.layer}-constraints.geojson`, 'application/geo+json')
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  return (
    <>
      {partial && (
        <InlineAlert tone="warning">
          Only {area(result.assessedM2)} of {area(result.totalM2)} falls inside the City. Measurements cover that
          portion only, shown with a dashed outline.
        </InlineAlert>
      )}
      <StatGroup
        variant="tiles"
        size="sm"
        columns={2}
        items={[
          { label: 'Mapped overlap', value: area(result.mappedM2) },
          {
            label: partial ? 'Of assessed area' : 'Site share',
            value:
              result.share > 0 && result.share < 0.0001
                ? '<0.01%'
                : formatPercent(result.share, { maximumFractionDigits: 2 }),
          },
        ]}
      />
      {!result.mask && <p>No mapped overlap in the assessed area.</p>}
      <KeyValueRows
        rows={[
          { label: 'Existing records intersecting', value: counts(result.existing) },
          { label: 'Proposed records intersecting', value: counts(result.proposed) },
        ]}
      />
      <p className="text-muted-foreground">
        Overlaps count once in the area. Each footprint with a positive intersection counts once.
        {result[baseline ? 'existing' : 'proposed']?.hits.length
          ? ` Outlines show the ${baseline ? 'existing' : 'proposed'} intersections.`
          : ''}
      </p>
      <TextButton aria-label="Export constraints GeoJSON" onClick={save}>
        <Download className="size-3.5" aria-hidden /> Export constraints GeoJSON
      </TextButton>
      {failed && <InlineAlert tone="error">Could not save the planning areas.</InlineAlert>}
    </>
  )
}

interface Options {
  study: Study
  active: boolean
  baseline: boolean
}

export function useConstraints({ study, active, baseline }: Options) {
  const [enabled, setEnabled] = useState(false)
  const [layer, setLayer] = useState<Constraint>('flood')
  const [city, setCity] = useState<City | 'failed'>()
  const show = active && enabled
  const config = CONSTRAINTS[layer]

  useEffect(() => {
    if (!show || city) return
    const controller = new AbortController()
    cityBoundary(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setCity(value)
      },
      () => {
        if (!controller.signal.aborted) setCity('failed')
      },
    )
    return () => controller.abort()
  }, [show, city])

  const boundary = city && city !== 'failed' ? city : null
  const bounds = useMemo(() => geometryBounds(boundary), [boundary])
  const outside = bounds && !bboxesOverlap(study.bounds, bounds)
  const source = useFetchData(config.source, {
    enabled: show && !!boundary && !outside,
    transform: readConstraintSource,
  })
  const input = useMemo(
    () => (show && boundary && source.data ? { study, city: boundary, source: source.data, layer } : null),
    [show, study, boundary, source.data, layer],
  )
  const reply = useStudyWorker<ConstraintInput, ConstraintResult>(input, createWorker, 'planning area')
  const result = reply && 'result' in reply ? reply.result : null
  const report = useMemo(() => (result && result.coverage !== 'outside' ? constraintReport(result) : null), [result])

  function content() {
    if (city === 'failed')
      return (
        <InlineAlert tone="warning">
          City boundary unavailable. Coverage is unknown.{' '}
          <TextButton onClick={() => setCity(undefined)}>Retry</TextButton>
        </InlineAlert>
      )
    if (outside || result?.coverage === 'outside')
      return (
        <InlineAlert>
          This site is outside the Prince George municipal boundary. Planning coverage is unknown.
        </InlineAlert>
      )
    if (source.error)
      return (
        <InlineAlert tone="warning">
          Planning layer unavailable. Overlap is unknown. <TextButton onClick={source.retry}>Retry</TextButton>
        </InlineAlert>
      )
    if (reply && 'error' in reply)
      return (
        <InlineAlert tone="warning">
          {reply.error} <TextButton onClick={source.retry}>Retry</TextButton>
        </InlineAlert>
      )
    if (!result || !report)
      return <InlineAlert loading>{input ? 'Clipping planning areas…' : 'Loading local planning data…'}</InlineAlert>
    return <Summary result={result} report={report} baseline={baseline} />
  }

  return {
    panel: active && (
      <CollapsibleSection
        label="Site constraints"
        icon={ShieldAlert}
        toggleProps={{ ...panelToggle('constraints'), 'aria-label': 'Site constraints' }}
        summary={enabled ? config.label : 'Flood and wildfire'}
        summaryWhenCollapsedOnly
        contentClassName="space-y-3 px-3 pb-3 text-xs leading-5"
      >
        <SegmentedControl label="Planning layer" options={options} value={layer} onChange={setLayer} />
        <ToggleRow label="Show planning areas" tone="amber" active={enabled} onClick={() => setEnabled(!enabled)} />
        <p className="flex items-center gap-2">
          <MapSwatch color={config.color} /> City of Prince George · OCP 2025 · {config.label}
        </p>
        {show && content()}
        <p className="text-muted-foreground">{limitations} Coverage uses a simplified BC municipal boundary.</p>
      </CollapsibleSection>
    ),
    layers: report && (
      <>
        {result?.coverage === 'partial' && (
          <MapLineLayer
            data={report}
            sourceKey="urban-constraints"
            layerOrder={23}
            interactive={false}
            filter={['==', ['get', 'kind'], 'assessed_site']}
            color={NULL_COLOR}
            dashArray={[3, 2]}
            width={2}
          />
        )}
        <MapFillLayer
          data={report}
          sourceKey="urban-constraints"
          layerOrder={24}
          interactive={false}
          filter={['==', ['get', 'kind'], 'planning_overlap']}
          fillColor={config.color}
          lineColor={config.color}
          fillOpacity={0.42}
        />
        <MapLineLayer
          data={report}
          sourceKey="urban-constraints"
          layerOrder={39}
          interactive={false}
          filter={['==', ['get', 'scenario'], baseline ? 'existing' : 'proposed']}
          color={config.color}
          width={3}
          opacity={1}
        />
      </>
    ),
  }
}
