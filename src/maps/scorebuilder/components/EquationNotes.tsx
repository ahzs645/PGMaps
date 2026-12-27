import type { EquationModel } from '../lib/equationModel'
import type { MetricAvailability } from '../lib/metrics'
import { getDataSourceLabel } from '../lib/recipeCatalogue'
import type { ScoreDataSource, ScoreMetricKey } from '../types'

/** What the blocks cannot say: metrics that add nothing, and why. Shared by the map's bar and the lists. */
export function EquationNotes({
  model,
  unavailable,
  onSelect,
  onEnableDataSource,
}: {
  model: EquationModel
  unavailable: ReadonlyMap<ScoreMetricKey, MetricAvailability>
  /** Left out where the uncounted metrics are listed beside the note. */
  onSelect?: (key: ScoreMetricKey) => void
  onEnableDataSource: (source: ScoreDataSource) => void
}) {
  const off = [...new Set([...unavailable.values()].flatMap((entry) => entry.source ?? []))]
  if (!model.problems.length && !(onSelect && model.unused.length) && !off.length && model.customFormula === null)
    return null
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      {model.problems.map((problem) => (
        <p key={problem} className="font-medium text-warning-foreground">
          {problem}
        </p>
      ))}
      {model.customFormula !== null && (
        <p>A custom formula sets the score, so these groups may not be what it uses. Edit it under Settings.</p>
      )}
      {onSelect && model.unused.length > 0 && (
        <p className="flex flex-wrap items-center gap-1">
          In the recipe but not counted:
          {model.unused.map(({ metric }) => (
            <button
              key={metric.key}
              type="button"
              data-score-builder-unused-term={metric.key}
              onClick={() => onSelect(metric.key)}
              className="rounded border border-dashed border-border px-1.5 py-0.5 transition-colors hover:text-foreground"
            >
              {metric.shortLabel}
            </button>
          ))}
        </p>
      )}
      {off.length > 0 && (
        <p className="flex flex-wrap items-center gap-1">
          Some metrics add nothing or are incomplete while their data is off:
          {off.map((source) => (
            <button
              key={source}
              type="button"
              data-score-builder-enable-source={source}
              onClick={() => onEnableDataSource(source)}
              className="rounded border border-input bg-background px-1.5 py-0.5 font-medium text-foreground transition-colors hover:bg-muted"
            >
              Turn on {getDataSourceLabel(source)}
            </button>
          ))}
        </p>
      )}
    </div>
  )
}
