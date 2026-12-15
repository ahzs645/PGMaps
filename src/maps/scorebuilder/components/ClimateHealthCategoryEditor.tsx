import { AppSelect } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import {
  CLIMATE_HEALTH_CATEGORIES,
  CLIMATE_HEALTH_CATEGORY_LABELS,
  CLIMATE_HEALTH_REGIONS,
  type ClimateHealthCategory,
  type ClimateHealthRegion,
} from '../constants/climateHealthMetrics'
import type { ScoreMetricDefinition, ScoreMetricWeightMap, ScoreMethodSettings } from '../types'

const CATEGORY_TONES: Record<ClimateHealthCategory, string> = {
  exposure: 'border-orange-200 bg-orange-50/60 dark:border-orange-900/60 dark:bg-orange-950/20',
  sensitivity: 'border-fuchsia-200 bg-fuchsia-50/60 dark:border-fuchsia-900/60 dark:bg-fuchsia-950/20',
  adaptiveCapacity: 'border-sky-200 bg-sky-50/60 dark:border-sky-900/60 dark:bg-sky-950/20',
}

const CATEGORY_HINTS: Record<ClimateHealthCategory, string> = {
  exposure: 'How much of the hazard reaches the area',
  sensitivity: 'Who is more likely to be harmed by it',
  adaptiveCapacity: 'Who has fewer means to avoid or cope with it',
}

/**
 * The climate-health method's controls: the group of dissemination areas scored together, and
 * each category's weight in the index. Indicator weights (the equation's terms) set the shares
 * within a category; these set the categories' shares of the index.
 */
export function ClimateHealthCategoryEditor({
  weights,
  metrics,
  methodSettings,
  onMethodSettingsChange,
}: {
  weights: ScoreMetricWeightMap
  metrics: ScoreMetricDefinition[]
  methodSettings: ScoreMethodSettings
  onMethodSettingsChange: (settings: ScoreMethodSettings) => void
}) {
  const { region, categoryWeights } = methodSettings.climateHealth
  const setClimateHealth = (next: Partial<ScoreMethodSettings['climateHealth']>) =>
    onMethodSettingsChange({ ...methodSettings, climateHealth: { ...methodSettings.climateHealth, ...next } })
  const setCategoryWeight = (category: ClimateHealthCategory, value: number) =>
    setClimateHealth({
      categoryWeights: {
        ...categoryWeights,
        [category]: Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0,
      },
    })

  const activeByCategory = new Map(
    CLIMATE_HEALTH_CATEGORIES.map((category) => [
      category,
      metrics.filter((metric) => metric.climateHealthCategory === category && (weights[metric.key] ?? 0) !== 0),
    ]),
  )
  const counted = CLIMATE_HEALTH_CATEGORIES.filter(
    (category) => categoryWeights[category] > 0 && (activeByCategory.get(category)?.length ?? 0) > 0,
  )
  const countedTotal = counted.reduce((sum, category) => sum + categoryWeights[category], 0)

  return (
    <div className="grid gap-3 rounded-md border border-teal-200 bg-teal-50/40 p-2 dark:border-teal-900/70 dark:bg-teal-950/20">
      <div>
        <div className="font-semibold text-teal-950 dark:text-teal-100">Climate-health vulnerability index</div>
        <p className="mt-0.5 leading-snug text-teal-900/80 dark:text-teal-100/75">
          Each category&apos;s score is the weighted mean of its indicators, standardized across the region; the index
          is the categories&apos; weighted sum, shown as a percentile (20, 40, 60 and 80 are the quintile breaks).
        </p>
      </div>

      <label className="space-y-1">
        <span className="block font-medium text-teal-950 dark:text-teal-100">Scored within</span>
        <AppSelect
          value={region}
          onValueChange={(value) => setClimateHealth({ region: value as ClimateHealthRegion })}
          options={CLIMATE_HEALTH_REGIONS.map((entry) => ({ value: entry.id, label: entry.label }))}
          triggerClassName="h-8 rounded border-teal-300 text-xs focus:ring-1 focus:ring-teal-500 dark:border-teal-900"
        />
        <span className="block leading-snug text-teal-900/75 dark:text-teal-100/70">
          {CLIMATE_HEALTH_REGIONS.find((entry) => entry.id === region)?.description} Needs a census dissemination-area
          boundary; other DAs are left out of the map.
        </span>
      </label>

      <div className="grid gap-2">
        {CLIMATE_HEALTH_CATEGORIES.map((category) => {
          const active = activeByCategory.get(category) ?? []
          const share = counted.includes(category) && countedTotal > 0 ? categoryWeights[category] / countedTotal : 0
          return (
            <section key={category} className={cn('rounded-md border p-2', CATEGORY_TONES[category])}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-foreground">{CLIMATE_HEALTH_CATEGORY_LABELS[category]}</div>
                  <div className="text-xs text-muted-foreground">{CATEGORY_HINTS[category]}</div>
                </div>
                <label className="flex w-28 shrink-0 items-center gap-1">
                  <span className="sr-only">{CLIMATE_HEALTH_CATEGORY_LABELS[category]} weight</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={categoryWeights[category]}
                    onChange={(event) => setCategoryWeight(category, Number(event.target.value))}
                    className="h-8 w-full rounded border border-input bg-background px-2 text-xs"
                    title={`${CLIMATE_HEALTH_CATEGORY_LABELS[category]} category weight`}
                  />
                  <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">
                    {Math.round(share * 100)}%
                  </span>
                </label>
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                {active.length ? (
                  active.map((metric) => (
                    <span
                      key={metric.key}
                      className="rounded border border-border/70 bg-background/75 px-1.5 py-0.5 text-xs text-muted-foreground"
                    >
                      {weights[metric.key]}× {metric.shortLabel}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-muted-foreground">
                    No weighted indicators: the category is left out of the index.
                  </span>
                )}
              </div>
            </section>
          )
        })}
      </div>

      <button
        type="button"
        onClick={() => setClimateHealth({ categoryWeights: { exposure: 1, sensitivity: 1, adaptiveCapacity: 1 } })}
        className="justify-self-start rounded border border-teal-300 bg-background px-2 py-1 text-xs font-medium text-teal-900 hover:bg-teal-100 dark:border-teal-900 dark:text-teal-100 dark:hover:bg-teal-950"
      >
        Weight categories equally
      </button>
    </div>
  )
}
