import { useState } from 'react'
import { lasClassName } from '@pgmaps/geo-toolkit/point-clouds/cloud'
import type { SurveyGoal } from '@pgmaps/geo-toolkit/point-clouds/survey'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { CheckboxField, SelectField } from '@/components/ui/form-field'
import { KeyValueRows, MapSwatch, SidebarSection } from '@/components/ui/map-panels'
import { formatBytes, formatNumber } from '@/lib/format'
import { useWebMCPTools } from '@/lib/webmcp'
import { processingRecommendation, SURVEY_GOALS, surveyTools, type SurveyReview } from './survey'
import { GROUND_CLASSES, type AnalysisSummary, type RasterKey } from './types'

export function GroundConfidence({
  summary,
  survey,
  selectRaster,
}: {
  summary: AnalysisSummary
  survey: SurveyReview
  selectRaster: (key: RasterKey) => void
}) {
  const { coverage } = survey.evidence
  const layer = summary.rasters.confidence
  return (
    <SidebarSection title="Terrain confidence" subtitle="Ground evidence within the observed footprint">
      <div className="space-y-3">
        {coverage ? (
          <KeyValueRows
            variant="divided"
            valueClassName="tabular-nums"
            rows={[coverage.measured, coverage.interpolated, coverage.missing].map(({ cells, percent }, i) => ({
              label: (
                <span className="flex items-center gap-1.5">
                  {layer && <MapSwatch color={layer.colors[i]} />}
                  {GROUND_CLASSES[i]}
                </span>
              ),
              value: (
                <>
                  {percent.toFixed(2)}%
                  {cells !== null && <span className="text-muted-foreground"> · {formatNumber(cells)} cells</span>}
                </>
              ),
            }))}
          />
        ) : (
          <p className="text-xs">This product has no separate ground counts.</p>
        )}
        <p className="text-xs leading-5 text-muted-foreground">
          Measured cells contain a ground return. Interpolated cells use nearby ground. Missing cells have no terrain
          estimate. The categories describe ground support. Click the map for a 1 m source value. The 3 m preview can
          miss small gaps.
        </p>
        <div className="flex flex-wrap gap-2">
          {layer && (
            <Button size="sm" variant="outline" onClick={() => selectRaster('confidence')}>
              Map ground classes
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => selectRaster('support')}>
            Support distance
          </Button>
        </div>
      </div>
    </SidebarSection>
  )
}

const scopes = {
  published: 'BC 093G086444',
  file: 'Selected source file',
  stream: 'Selected stream',
  index: 'Regional index',
  block: 'Selected COPC block',
}

export function SurveyPanel({ survey }: { survey: SurveyReview }) {
  const { scope, evidence } = survey
  const [goal, setGoal] = useState<SurveyGoal>(scope === 'published' ? 'terrain' : 'streaming')
  const [shared, setShared] = useState(false)
  const personal = scope !== 'published'
  useWebMCPTools(personal && shared ? surveyTools(survey) : [])
  const plan = processingRecommendation(survey, goal)
  return (
    <SidebarSection title="Survey inspection" subtitle={scopes[scope]}>
      <div className="space-y-3">
        <KeyValueRows
          rows={[
            { label: 'Format', value: evidence.format.toUpperCase() },
            { label: 'Source points', value: formatNumber(evidence.points, { fallback: 'Unknown' }) },
            evidence.bytes !== undefined && { label: 'Size', value: formatBytes(evidence.bytes) },
            { label: 'Horizontal CRS', value: evidence.crs ?? 'Unknown or mixed' },
            { label: 'Height reference', value: evidence.verticalDatum ?? 'Unknown or mixed' },
            evidence.cellMetres !== undefined && { label: 'Ground grid', value: evidence.cellMetres + ' m' },
            !!evidence.acquired && { label: 'Acquired', value: evidence.acquired },
            survey.region?.writer && { label: 'COPC writer', value: survey.region.writer === 'pdal' ? 'PDAL' : 'Rust' },
          ]}
        />
        {evidence.classes ? (
          <DisclosureRow title="Point classes" summary={Object.keys(evidence.classes).length + ' classes'}>
            <KeyValueRows
              rows={Object.entries(evidence.classes).map(([id, total]) => ({
                label: id + ' · ' + lasClassName(Number(id)),
                value: formatNumber(total),
              }))}
            />
          </DisclosureRow>
        ) : (
          <p className="text-xs text-muted-foreground">Full point class counts are unavailable.</p>
        )}
        {evidence.sourceHash && (
          <DisclosureRow title="Source SHA-256" summary={evidence.sourceHash.slice(0, 12) + '…'}>
            <code className="break-all text-xs">{evidence.sourceHash}</code>
            {survey.region && (
              <p className="mt-1 text-xs text-muted-foreground">
                Recorded in the index. Join to the source with this digest and the zero-based original_row.
              </p>
            )}
          </DisclosureRow>
        )}
        <SelectField label="Processing goal" value={goal} onChange={(e) => setGoal(e.target.value as SurveyGoal)}>
          {Object.entries(SURVEY_GOALS).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
        <div className="space-y-2 text-xs leading-5">
          {plan.checks.length > 0 && (
            <>
              <p className="font-medium">Check first</p>
              <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                {plan.checks.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </>
          )}
          <p className="font-medium">Recommended steps</p>
          <ol className="list-decimal space-y-1 pl-4">
            {plan.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
        {personal && typeof globalThis.document?.modelContext?.registerTool === 'function' && (
          <>
            <CheckboxField label="Allow WebMCP survey inspection" checked={shared} onCheckedChange={setShared} />
            <p className="text-3xs leading-4 text-muted-foreground">
              Browser assistants can read this selection’s survey metadata and processing guidance. File names, paths,
              URLs and point records stay private.
            </p>
          </>
        )}
      </div>
    </SidebarSection>
  )
}
