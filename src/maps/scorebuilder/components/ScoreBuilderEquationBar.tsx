import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, Info, Plus, X } from 'lucide-react'
import { CalculationFormula } from '@/components/ui/calculation-results'
import type { BoundarySource, RegionLevel } from '@/maps/airquality'
import type {
  ScoreDataSource,
  ScoredBoundaryRegion,
  ScoreMethodSettings,
  ScoreMetricDefinition,
  ScoreMetricKey,
  ScoreMetricWeightMap,
} from '../types'
import {
  equationGroups,
  equationSummary,
  equationTerms,
  findEquationTerm,
  formatShare,
  overlapFor,
  setGroupWeight,
  termShareText,
  type EquationGroup,
  type EquationModel,
  type EquationTerm,
} from '../lib/equationModel'
import { formatScore, getUnavailableWeightedMetrics, type MetricAvailability } from '../lib/metrics'
import { directedReading } from '../lib/termContributions'
import { EquationNotes } from './EquationNotes'
import { MetricPickerDialog } from './MetricLibrary'
import { WeightBar } from './WeightBar'
import { DirectionControl, GroupWeightControl, InactiveTermNotice, WeightControl } from './WeightRow'
import { getDefaultMetricWeight } from './scoreBuilderPanelUtils'

interface ScoreBuilderEquationBarProps {
  model: EquationModel
  weights: ScoreMetricWeightMap
  boundarySource: BoundarySource
  selectedRegionLevel: RegionLevel
  equationPreview: string
  methodSettings: ScoreMethodSettings
  onMethodSettingsChange: (settings: ScoreMethodSettings) => void
  metrics: ScoreMetricDefinition[]
  enabledDataSources: ScoreDataSource[]
  onEnableDataSource: (source: ScoreDataSource) => void
  onWeightChange: (metric: ScoreMetricKey, value: number) => void
  onAddMetric: (metric: ScoreMetricKey, value: number) => void
  /** The area picked on the map: the blocks fill by how high it sits on each metric. */
  region: ScoredBoundaryRegion | null
}

type Editing = { group: string } | { term: ScoreMetricKey } | null

const actionClass =
  'inline-flex h-7 items-center gap-1 rounded-md border border-input bg-background px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50'

/**
 * The desktop equation editor over the map: a block per metric, as wide as its part of the score
 * (`WeightBar`), and one line under it that edits whatever is picked. The line is always there, so the map
 * below keeps its height. Undo, redo and export live in the header.
 */
export function ScoreBuilderEquationBar({
  model,
  weights,
  boundarySource,
  selectedRegionLevel,
  equationPreview,
  methodSettings,
  onMethodSettingsChange,
  metrics,
  enabledDataSources,
  onEnableDataSource,
  onWeightChange,
  onAddMetric,
  region,
}: ScoreBuilderEquationBarProps) {
  const [metricDialogOpen, setMetricDialogOpen] = useState(false)
  const [formulaOpen, setFormulaOpen] = useState(false)
  const [equationOpen, setEquationOpen] = useState(true)
  const [editing, setEditing] = useState<Editing>(null)
  const [openGroupKey, setOpenGroupKey] = useState<string | null>(null)

  const terms = useMemo(() => equationTerms(model), [model])
  const groups = useMemo(() => equationGroups(model), [model])
  const unavailableTerms = useMemo(
    () => getUnavailableWeightedMetrics(metrics, weights, enabledDataSources, boundarySource, selectedRegionLevel),
    [boundarySource, enabledDataSources, metrics, selectedRegionLevel, weights],
  )
  const openGroup = groups.find((group) => group.key === openGroupKey) ?? null
  const editedGroup = editing && 'group' in editing && editing.group === openGroup?.key ? openGroup : null
  const picked = editing && 'term' in editing ? findEquationTerm(model, editing.term) : null
  // Something is always being edited, so the line does not come and go: the heaviest metric to start with.
  const heaviest = useMemo(
    () => terms.reduce<EquationTerm | null>((top, term) => ((term.share ?? 0) > (top?.share ?? -1) ? term : top), null),
    [terms],
  )
  const shown = editedGroup ? null : (picked ?? (heaviest && findEquationTerm(model, heaviest.metric.key)))
  const empty = terms.length === 0 && model.unused.length === 0
  const pair = model.layout === 'pair'

  const openAt = (key: string | null) => {
    setOpenGroupKey(key)
    setEditing(key ? { group: key } : null)
  }

  return (
    <div className="shrink-0 border-b border-border bg-background px-4 py-2" data-score-builder-results-preview="true">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          <span className="text-sm font-semibold text-foreground">Score</span>
          {!empty && (
            <>
              {': '}
              {region && equationOpen ? (
                <>
                  <span className="font-medium text-foreground">
                    {region.region.name} scores {formatScore(region.score)}
                  </span>
                  {pair || model.layout === 'checklist'
                    ? `, ${equationSummary(model)}`
                    : '. Fuller blocks raise it, wider ones count more.'}
                </>
              ) : (
                equationSummary(model)
              )}
              {!equationOpen && !pair && `, ${terms.length} metric${terms.length === 1 ? '' : 's'}`}
            </>
          )}
        </div>
        {equationOpen && !pair && (
          <button type="button" onClick={() => setMetricDialogOpen(true)} className={actionClass}>
            <Plus className="h-3.5 w-3.5" />
            Add metric
          </button>
        )}
        <button
          type="button"
          disabled={empty}
          title={empty ? 'Add a metric before viewing the formula.' : 'Show the formula'}
          aria-expanded={formulaOpen}
          aria-label="Equation details"
          onClick={() => setFormulaOpen((current) => !current)}
          className={actionClass}
        >
          <Info className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-expanded={equationOpen}
          aria-label={equationOpen ? 'Hide equation' : 'Show equation'}
          title={equationOpen ? 'Hide equation' : 'Show equation'}
          onClick={() => setEquationOpen((current) => !current)}
          className={actionClass}
        >
          {equationOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>

      {equationOpen && (
        <div className="mt-1.5 space-y-1.5">
          {empty && !pair ? (
            <p className="py-2 text-xs text-muted-foreground">Add a metric to start scoring.</p>
          ) : (
            <>
              <WeightBar
                model={model}
                selectedKey={shown?.term.metric.key ?? null}
                onSelect={(term) => setEditing({ term })}
                openGroup={openGroup?.key ?? null}
                onOpenGroup={openAt}
                region={region}
                unavailable={unavailableTerms}
              />
              {editedGroup ? (
                <GroupLine
                  group={editedGroup}
                  onChange={(value) =>
                    onMethodSettingsChange(setGroupWeight(methodSettings, editedGroup.weight!, value))
                  }
                  onClose={() => openAt(null)}
                />
              ) : (
                shown &&
                !pair && (
                  <TermLine
                    model={model}
                    term={shown.term}
                    group={shown.group}
                    region={region}
                    unavailable={unavailableTerms.get(shown.term.metric.key) ?? null}
                    onEnableDataSource={onEnableDataSource}
                    onChange={(value) => onWeightChange(shown.term.metric.key, value)}
                    onCloseGroup={openGroup ? () => openAt(null) : undefined}
                  />
                )
              )}
              <EquationNotes
                model={model}
                unavailable={unavailableTerms}
                onSelect={(term) => setEditing({ term })}
                onEnableDataSource={onEnableDataSource}
              />
            </>
          )}
          {!empty && formulaOpen && (
            <CalculationFormula expression={`// for each region: ${equationPreview}`} copyText={equationPreview} />
          )}
        </div>
      )}

      <MetricPickerDialog
        open={metricDialogOpen}
        onOpenChange={setMetricDialogOpen}
        weights={weights}
        metrics={metrics}
        boundarySource={boundarySource}
        regionLevel={selectedRegionLevel}
        description="Choose one metric to add to the equation."
        onPick={(metric) => {
          onAddMetric(metric, getDefaultMetricWeight(metric))
          setOpenGroupKey(null)
          setEditing({ term: metric })
        }}
      />
    </div>
  )
}

function TermLine({
  model,
  term,
  group,
  region,
  unavailable,
  onEnableDataSource,
  onChange,
  onCloseGroup,
}: {
  model: EquationModel
  term: EquationTerm
  group: EquationGroup | null
  region: ScoredBoundaryRegion | null
  unavailable: MetricAvailability | null
  onEnableDataSource: (source: ScoreDataSource) => void
  onChange: (value: number) => void
  onCloseGroup?: () => void
}) {
  const { metric, weight, effect } = term
  const share = termShareText(group, term)
  const missing = region?.bcEnviroScreen?.missingIndicators.includes(metric.key)
  const facts = [
    effect.counted ? share : 'not counted by this method',
    effect.counted && !effect.usesSign && effect.raises === -1 ? 'lower raises the score' : null,
    region && effect.counted && model.layout !== 'checklist'
      ? missing
        ? 'no data for this area'
        : `this area reads ${Math.round(directedReading(term, region.normalizedMetrics[metric.key] ?? 0) * 100)} of 100`
      : null,
  ].filter(Boolean)
  const overlap = overlapFor(model, metric.key)
  return (
    <div className="space-y-1" data-score-builder-term-editor={metric.key}>
      <div className="flex min-h-7 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1 basis-60">
          <span className="font-semibold text-foreground">{metric.label}</span>
          {facts.length > 0 && `, ${facts.join(', ')}`}
        </span>
        {effect.counted && effect.usesWeight && (
          <WeightControl metric={metric} weight={weight} onChange={onChange} className="w-44" />
        )}
        {effect.usesSign && <DirectionControl metric={metric} weight={weight} effect={effect} onChange={onChange} />}
        {weight !== 0 && (
          <button
            type="button"
            onClick={() => onChange(0)}
            aria-label={`Remove ${metric.shortLabel}`}
            className={actionClass}
          >
            <X className="h-3 w-3" />
            Remove
          </button>
        )}
        {onCloseGroup && (
          <button type="button" onClick={onCloseGroup} className={actionClass}>
            All groups
          </button>
        )}
      </div>
      {overlap && <p className="text-xs text-muted-foreground">{overlap.note}</p>}
      {unavailable && (
        <InactiveTermNotice metric={metric} unavailable={unavailable} onEnableDataSource={onEnableDataSource} />
      )}
    </div>
  )
}

function GroupLine({
  group,
  onChange,
  onClose,
}: {
  group: EquationGroup
  onChange: (value: number) => void
  onClose: () => void
}) {
  return (
    <div className="flex min-h-7 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span className="min-w-0 flex-1 basis-60">
        <span className="font-semibold text-foreground">{group.description ?? group.label}</span>
        {group.share !== null && `, ${formatShare(group.share)} of ${group.shareOf}. Shares are now of this group.`}
      </span>
      <GroupWeightControl group={group} onChange={onChange} className="w-44" />
      <button type="button" onClick={onClose} className={actionClass}>
        All groups
      </button>
    </div>
  )
}
