import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { CalculationTable } from '@/components/ui/calculation-results'
import { useMemo } from 'react'
import { Download } from 'lucide-react'
import { cn } from '@/lib/utils'
import { csvRows } from '@pgmaps/geo-toolkit/export'
import { downloadText } from '@/lib/download'
import { DEFAULT_LOCALE } from '@/lib/format'
import { InlineAlert } from '@/components/ui/map-panels'
import { RecordDialog, RecordEmptyState } from '@/components/ui/record-dialog'
import { StatGroup, type StatItem } from '@/components/ui/stat-group'
import { formatMetricValue, formatScore } from '../lib/metrics'
import {
  buildEquationModel,
  findEquationTerm,
  formatShare,
  termShareText,
  type EquationModel,
} from '../lib/equationModel'
import { driverSummary, driverUnitNote, getScoreDrivers, lowerFirst, type ScoreDriver } from '../lib/scoreDrivers'
import { areaParts, contributionUnit, type AreaPart } from '../lib/termContributions'
import type {
  ScoredBoundaryRegion,
  ScoreMetricDefinition,
  ScoreMetricKey,
  ScoreMetricWeightMap,
  ScoreMethodSettings,
} from '../types'
import { METRIC_CATEGORY_LABELS } from '../types'
import { BcEnviroScreenRegionProfile } from './BcEnviroScreenRegionProfile'
import { formatNormalizationMethod } from './scoreBuilderPanelUtils'
import { WeightBar } from './WeightBar'

type InsightRow = ScoreDriver & {
  formattedValue: string
  normalizedValue: number
  shareText: string | null
  hasData: boolean
}

interface ScoreBuilderRegionInsightDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  region: ScoredBoundaryRegion | null
  weights: ScoreMetricWeightMap
  methodSettings: ScoreMethodSettings
  isMobile: boolean
  /** Active metric definitions including custom/uploaded recipes, not just the built-ins. */
  metrics: ScoreMetricDefinition[]
}

const MOBILE_MAX_CONTRIBUTIONS = 4

function getCoverageLabel(score: number): { label: string; tone: string } {
  if (score >= 0.85) return { label: 'Strong coverage', tone: 'text-emerald-700 dark:text-emerald-300' }
  if (score >= 0.6) return { label: 'Partial coverage', tone: 'text-amber-700 dark:text-amber-300' }
  return { label: 'Thin coverage', tone: 'text-rose-700 dark:text-rose-300' }
}

function metricHasRegionData(
  metric: ScoreMetricKey,
  region: ScoredBoundaryRegion,
  metrics: ScoreMetricDefinition[],
): boolean {
  const definition = metrics.find((entry) => entry.key === metric)
  if (!definition) return true
  if (definition.category === 'airQuality') return region.counts.monitorCount > 0
  if (definition.category === 'parksRec')
    return region.counts.parkCount + region.counts.trailCount + region.counts.amenityCount > 0
  if (definition.category === 'heatShade')
    return (
      region.counts.treeCount +
        region.counts.matureTreeCount +
        region.counts.forestAreaSqKm +
        region.counts.coolingFacilityCount +
        region.counts.responseFacilityCount >
      0
    )
  if (definition.category === 'foodSafety') return region.counts.restaurantCount > 0
  if (definition.category === 'demographics') return region.counts.populationSum > 0
  if (definition.category === 'property') return region.counts.parcelCount > 0
  if (definition.category === 'safety') return region.counts.crimeCount > 0
  if (definition.category === 'transit') return region.counts.transitStopCount > 0
  if (definition.category === 'walkability')
    return (
      region.counts.sidewalkLengthKm +
        region.counts.walkwayLengthKm +
        region.counts.walkabilityIntersectionCount +
        region.counts.walkabilityCrossingCount +
        region.counts.childcareCount +
        region.counts.walkabilityPoiCount +
        region.counts.class3CrosswalkCount +
        region.counts.pedestrianCrashCount >
      0
    )
  return true
}

function createRegionReportCsv({
  region,
  weights,
  methodSettings,
  model,
  contributionRows,
  componentRows,
}: {
  region: ScoredBoundaryRegion
  weights: ScoreMetricWeightMap
  methodSettings: ScoreMethodSettings
  model: EquationModel
  contributionRows: InsightRow[]
  componentRows: AreaPart[]
}): string {
  const lines = [
    ['Report', 'PGMaps score-builder region report'],
    ['Generated', new Date().toLocaleString(DEFAULT_LOCALE)],
    ['Region', region.region.name],
    ['Code', region.region.code],
    ['Boundary level', region.region.level],
    ['Rank', region.rank],
    ['Score', formatScore(region.score)],
    ['Data coverage', `${(region.dataCoverageScore * 100).toFixed(0)}%`],
    ['Normalization', formatNormalizationMethod(methodSettings.normalization)],
    ['Aggregation', methodSettings.aggregation],
    ['Score method', region.scoreMethodLabel || methodSettings.aggregation],
    [
      'Disclaimer',
      region.bcEnviroScreen
        ? 'Hybrid research reconstruction; not an official Province of British Columbia or paper-author product.'
        : 'User-generated local proxy report. This is not the official CDC/ATSDR Environmental Justice Index.',
    ],
    ...(region.bcEnviroScreen
      ? [
          [],
          ['BC EnviroScreen output', 'Value'],
          ['Environmental exposures', `${((region.bcEnviroScreen.components.exposures ?? 0) * 100).toFixed(1)}%`],
          [
            'Environmental effects',
            `${((region.bcEnviroScreen.components.environmentalEffects ?? 0) * 100).toFixed(1)}%`,
          ],
          [
            'Sensitive populations',
            `${((region.bcEnviroScreen.components.sensitivePopulations ?? 0) * 100).toFixed(1)}%`,
          ],
          [
            'Socioeconomic factors',
            `${((region.bcEnviroScreen.components.socioeconomicFactors ?? 0) * 100).toFixed(1)}%`,
          ],
          ['Landscape burden', region.bcEnviroScreen.landscapeBurdenScore?.toFixed(3) ?? 'missing'],
          ['Population characteristics', region.bcEnviroScreen.populationCharacteristicsScore?.toFixed(3) ?? 'missing'],
          ['Formula mode', region.bcEnviroScreen.formulaMode],
          ['Formula', region.bcEnviroScreen.formulaExpression],
          ['Formula error', region.bcEnviroScreen.formulaError ?? 'none'],
        ]
      : []),
    [],
    ['Module', 'Module rank', 'Raw module sum', 'Active indicators', 'Missing indicators'],
    ...(region.moduleScores || []).map((row) => [
      row.label,
      `${(row.rank * 100).toFixed(1)}%`,
      row.rawScore.toFixed(3),
      row.activeMetricCount,
      row.missingMetricCount,
    ]),
    [],
    ['Domain', 'Module', 'Domain score', 'Active indicators'],
    ...(region.domainScores || []).map((row) => [row.label, row.module, formatScore(row.score), row.activeMetricCount]),
    [],
    ['Component', 'Sub-score', 'Share', 'Share of'],
    ...componentRows.map((row) => [
      row.label,
      formatScore(row.score),
      row.share === null ? '' : formatShare(row.share),
      row.share === null ? '' : row.shareOf,
    ]),
    [],
    [
      'Metric',
      'Category',
      'Weight',
      'Share',
      'Value',
      'Normalized value',
      'Raises the score when',
      contributionUnit(model) === 'points' ? 'Score points' : 'Part of the gap from the average area (%)',
      'Has active data',
    ],
    ...contributionRows.map((row) => [
      row.fullLabel,
      METRIC_CATEGORY_LABELS[row.term.metric.category] || row.term.metric.category,
      weights[row.key],
      row.shareText ?? '',
      row.formattedValue,
      `${(row.normalizedValue * 100).toFixed(1)}%`,
      row.term.effect.raises === -1 ? 'lower' : 'higher',
      row.amount.toFixed(2),
      row.hasData ? 'yes' : 'no',
    ]),
    ...model.unused.map((term) => [
      term.metric.label,
      METRIC_CATEGORY_LABELS[term.metric.category] || term.metric.category,
      weights[term.metric.key],
      'not counted by this method',
    ]),
    [],
    ['Note', driverUnitNote(model)],
  ]
  return csvRows(lines)
}

export function ScoreBuilderRegionInsightDialog({
  open,
  onOpenChange,
  region,
  weights,
  methodSettings,
  isMobile,
  metrics,
}: ScoreBuilderRegionInsightDialogProps) {
  const model = useMemo(
    () => buildEquationModel({ metrics, weights, settings: methodSettings }),
    [methodSettings, metrics, weights],
  )
  // Every counted metric, the strongest first; one that moved nothing is still listed, last.
  const contributionRows = useMemo<InsightRow[]>(() => {
    if (!region) return []
    return getScoreDrivers(region, model, undefined, 0).map((driver) => ({
      ...driver,
      formattedValue: formatMetricValue(driver.term.metric, region.metrics[driver.key], true),
      normalizedValue: region.normalizedMetrics[driver.key] ?? 0,
      shareText: termShareText(findEquationTerm(model, driver.key)?.group ?? null, driver.term),
      hasData: metricHasRegionData(driver.key, region, metrics),
    }))
  }, [metrics, model, region])

  const topPositiveDrivers = useMemo(
    () => contributionRows.filter((row) => row.amount > 0).slice(0, 4),
    [contributionRows],
  )

  // What holds the area back: metrics that pull it below the average, or the heaviest ones it reads low on.
  const topPressureDrivers = useMemo(() => {
    const pulling = contributionRows.filter((row) => row.amount < 0)
    return (
      pulling.length
        ? pulling
        : contributionRows
            .filter((row) => (row.term.share ?? 0) > 0 && row.reading < 99.5)
            .sort((a, b) => b.term.share! * (100 - b.reading) - a.term.share! * (100 - a.reading))
    ).slice(0, 4)
  }, [contributionRows])

  const weakDataRows = useMemo(() => contributionRows.filter((row) => !row.hasData), [contributionRows])
  const componentRows = useMemo(() => (region ? areaParts(model, region) : []), [model, region])

  const coverage = region ? getCoverageLabel(region.dataCoverageScore) : null

  const visibleContributionRows = useMemo(() => {
    if (!isMobile) return contributionRows
    return contributionRows.slice(0, MOBILE_MAX_CONTRIBUTIONS)
  }, [contributionRows, isMobile])

  const topDriverSummary = driverSummary(topPositiveDrivers.slice(0, 3))

  const narrative = useMemo(() => {
    if (!region) return null
    const [strongest] = topPositiveDrivers
    const [weakest] = topPressureDrivers
    const rankPhrase =
      region.rank <= 3
        ? 'near the top'
        : region.score >= 65
          ? 'above the pack'
          : region.score >= 45
            ? 'in the middle of the pack'
            : 'below the pack'
    const reasons = [
      strongest && `The biggest lift comes from ${lowerFirst(strongest.intentLabel)}`,
      weakest && `${strongest ? 'the' : 'The'} main thing holding it back is ${lowerFirst(weakest.fullLabel)}`,
    ].filter(Boolean)
    return `${region.region.name} ranks ${rankPhrase} at #${region.rank} with a ${formatScore(region.score)} score.${
      reasons.length ? ` ${reasons.join('; ')}.` : ''
    }`
  }, [region, topPositiveDrivers, topPressureDrivers])

  // Group visible rows by the method's own groups
  const groupedRows = useMemo(() => {
    const groups: Record<string, typeof visibleContributionRows> = {}
    visibleContributionRows.forEach((row) => {
      const cat = findEquationTerm(model, row.key)?.group?.label ?? 'Metrics'
      if (!groups[cat]) groups[cat] = []
      groups[cat].push(row)
    })
    return groups
  }, [model, visibleContributionRows])

  const handleDownloadReport = () => {
    if (!region) return
    const csv = createRegionReportCsv({ region, weights, methodSettings, model, contributionRows, componentRows })
    const slug =
      region.region.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'region'
    downloadText(csv, `pgmaps-${slug}-score-report.csv`, 'text/csv')
  }

  const summaryStats: StatItem[] = region
    ? [
        { label: 'Rank', value: `#${region.rank}` },
        { label: 'Score', value: formatScore(region.score) },
        { label: 'Area', value: `${region.region.areaKm2.toFixed(1)} km²` },
        { label: 'Sensors', value: region.counts.monitorCount.toLocaleString(DEFAULT_LOCALE) },
        {
          label: 'Data coverage',
          value: `${(region.dataCoverageScore * 100).toFixed(0)}%`,
          valueClassName: coverage?.tone,
        },
        { label: 'Normalization', value: formatNormalizationMethod(methodSettings.normalization), compact: true },
        {
          label: 'Rank confidence',
          value: region.rankConfidence,
          compact: true,
          className: 'col-span-full',
          note: `Rank #${region.rankInterval[0]}-#${region.rankInterval[1]} · score ${formatScore(region.scoreInterval[0])}-${formatScore(region.scoreInterval[1])}`,
        },
        ...(region.scoreMethodLabel
          ? [{ label: 'Score method', value: region.scoreMethodLabel, compact: true, className: 'col-span-full' }]
          : []),
      ]
    : []

  return (
    <RecordDialog
      open={open}
      onClose={() => onOpenChange(false)}
      title={region ? 'Region Score Drivers' : 'Region Insight'}
      subtitle={
        region
          ? `${region.region.name} (Code ${region.region.code})${topDriverSummary ? ` | Top drivers: ${topDriverSummary}` : ''}`
          : 'Select a region to review detailed score contributions.'
      }
      size="md"
      className="max-h-[min(88dvh,720px)] sm:max-h-[min(88dvh,720px)]"
      bodyClassName="space-y-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]"
      contentProps={{ 'data-score-builder-region-insight-dialog': 'true' }}
      summary={region ? <StatGroup variant="tiles" columns={3} items={summaryStats} /> : undefined}
      footerActions={
        region ? (
          <button
            type="button"
            onClick={handleDownloadReport}
            className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download region report
          </button>
        ) : undefined
      }
    >
      {!region ? (
        <RecordEmptyState title="Region details will appear here after selecting a boundary." />
      ) : (
        <>
          {/* Plain-English score summary */}
          {narrative && (
            <div className="rounded-lg border border-cyan-200/70 bg-cyan-50 p-3 text-sm leading-relaxed text-cyan-950 dark:border-cyan-900/70 dark:bg-cyan-950/25 dark:text-cyan-100">
              {narrative}
            </div>
          )}

          {contributionRows.length > 0 && (
            <div className="rounded-lg border border-border bg-background p-3">
              <div className="mb-1 text-sm font-semibold text-foreground">Where the score comes from</div>
              <p className="mb-2 text-xs text-muted-foreground">
                Wider blocks count for more. Fuller ones are readings that raise the score more.
              </p>
              <WeightBar model={model} region={region} />
            </div>
          )}

          <div className="rounded-lg border border-border bg-background p-3 text-xs">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-foreground">Why this score?</div>
              {coverage && <span className={cn('font-semibold', coverage.tone)}>{coverage.label}</span>}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Raising it
                </div>
                <div className="space-y-1">
                  {topPositiveDrivers.map((row) => (
                    <div key={row.key} className="flex justify-between gap-2 rounded bg-muted/25 px-2 py-1">
                      <span className="truncate text-foreground">{row.intentLabel}</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-300">{row.text}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Holding it back
                </div>
                <div className="space-y-1">
                  {topPressureDrivers.map((row) => (
                    <div key={row.key} className="flex justify-between gap-2 rounded bg-muted/25 px-2 py-1">
                      <span className="truncate text-foreground">{row.fullLabel}</span>
                      <span className="font-semibold text-amber-700 dark:text-amber-300">
                        {row.amount < 0 ? row.text : `reads ${Math.round(row.reading)} of 100`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <p className="mt-2 text-muted-foreground">{driverUnitNote(model)}</p>
            {weakDataRows.length > 0 && (
              <InlineAlert tone="warning" className="mt-3">
                Missing or weak active data: {weakDataRows.map((row) => row.fullLabel).join(', ')}.
              </InlineAlert>
            )}
          </div>

          {region.bcEnviroScreen && <BcEnviroScreenRegionProfile region={region} />}

          {componentRows.length > 0 && (
            <div className="rounded-lg border border-border bg-background p-3">
              <div className="mb-2 text-sm font-semibold text-foreground">
                {region.moduleScores?.length ? 'Module ranks' : 'Component sub-scores'}
              </div>
              <FigureMenu
                className="space-y-2"
                build={() =>
                  plots.categories(
                    'Component scores',
                    'Score',
                    componentRows.map((r) => r.label),
                    [{ name: 'Score', color: '#06b6d4', values: componentRows.map((r) => r.score) }],
                    true,
                  )
                }
              >
                {componentRows.map((component) => (
                  <div key={component.key}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-semibold text-foreground">{component.label}</span>
                      <span className="text-muted-foreground">
                        {formatScore(component.score)}
                        {component.share !== null && ` · ${formatShare(component.share)} of ${component.shareOf}`}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-cyan-500" style={{ width: `${component.score}%` }} />
                    </div>
                  </div>
                ))}
              </FigureMenu>
            </div>
          )}

          {region.domainScores && region.domainScores.length > 0 && (
            <div className="rounded-lg border border-border bg-background p-3">
              <div className="mb-2 text-sm font-semibold text-foreground">Domain summaries</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {region.domainScores.map((domain) => (
                  <div key={domain.key} className="rounded border border-border bg-muted/15 px-2 py-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">{domain.label}</span>
                      <span className="font-semibold text-cyan-700 dark:text-cyan-300">
                        {formatScore(domain.score)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {domain.activeMetricCount} indicator{domain.activeMetricCount === 1 ? '' : 's'} · {domain.module}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {region.missingDataFlags && region.missingDataFlags.length > 0 && (
            <InlineAlert
              tone="warning"
              title={region.bcEnviroScreen ? 'Source and missing-data flags' : 'Missing-data flags'}
              className="p-3"
            >
              <ul className="mt-1 space-y-1">
                {region.missingDataFlags.map((flag) => (
                  <li key={flag}>{flag}</li>
                ))}
              </ul>
            </InlineAlert>
          )}

          {/* Coverage snapshot */}
          <div className="rounded-lg border border-border bg-muted/20 p-3 text-xs">
            <div className="mb-2 text-sm font-semibold text-foreground">Coverage Snapshot</div>
            <div className="grid grid-cols-2 gap-2 text-muted-foreground sm:grid-cols-4">
              <div>
                Low-cost:{' '}
                <span className="font-medium text-foreground">
                  {region.counts.lowCostCount.toLocaleString(DEFAULT_LOCALE)}
                </span>
              </div>
              <div>
                Reference:{' '}
                <span className="font-medium text-foreground">
                  {region.counts.referenceCount.toLocaleString(DEFAULT_LOCALE)}
                </span>
              </div>
              <div>
                Active:{' '}
                <span className="font-medium text-foreground">
                  {region.counts.activeCount.toLocaleString(DEFAULT_LOCALE)}
                </span>
              </div>
              <div>
                Networks:{' '}
                <span className="font-medium text-foreground">
                  {formatMetricValue('networkVariety', region.metrics.networkVariety, true)}
                </span>
              </div>
              <div>
                Parks:{' '}
                <span className="font-medium text-foreground">
                  {region.counts.parkCount.toLocaleString(DEFAULT_LOCALE)}
                </span>
              </div>
              <div>
                Trails:{' '}
                <span className="font-medium text-foreground">
                  {region.counts.trailCount.toLocaleString(DEFAULT_LOCALE)}
                </span>
              </div>
              <div>
                Restaurants:{' '}
                <span className="font-medium text-foreground">
                  {region.counts.restaurantCount.toLocaleString(DEFAULT_LOCALE)}
                </span>
              </div>
              <div>
                Population:{' '}
                <span className="font-medium text-foreground">
                  {region.counts.populationSum.toLocaleString(DEFAULT_LOCALE)}
                </span>
              </div>
              <div>
                Parcels:{' '}
                <span className="font-medium text-foreground">
                  {region.counts.parcelCount.toLocaleString(DEFAULT_LOCALE)}
                </span>
              </div>
              <div>
                Crime:{' '}
                <span className="font-medium text-foreground">
                  {region.counts.crimeCount.toLocaleString(DEFAULT_LOCALE)}
                </span>
              </div>
              <div>
                Critical violations:{' '}
                <span className="font-medium text-foreground">
                  {region.counts.criticalViolationCount.toLocaleString(DEFAULT_LOCALE)}
                </span>
              </div>
              <div>
                Follow-ups:{' '}
                <span className="font-medium text-foreground">
                  {region.counts.followUpInspectionCount.toLocaleString(DEFAULT_LOCALE)}
                </span>
              </div>
            </div>
          </div>

          {/* Metric contributions grouped by category */}
          <div className="rounded-lg border border-border bg-background p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">Weighted Metric Drivers</h3>
              <span className="text-xs text-muted-foreground">
                {visibleContributionRows.length} of {contributionRows.length}
              </span>
            </div>
            {topDriverSummary && (
              <div className="mb-2 rounded border border-border bg-muted/20 px-2 py-1.5 text-xs text-muted-foreground">
                Strongest drivers for this score:{' '}
                <span className="font-medium text-foreground">{topDriverSummary}</span>
              </div>
            )}

            {isMobile && contributionRows.length > MOBILE_MAX_CONTRIBUTIONS && (
              <div className="mb-2 rounded border border-cyan-200/60 bg-cyan-50 px-2 py-1 text-xs text-cyan-800 dark:border-cyan-900/70 dark:bg-cyan-950/30 dark:text-cyan-200">
                Compact mobile view showing top {MOBILE_MAX_CONTRIBUTIONS} drivers.
              </div>
            )}

            <div className="space-y-3">
              {Object.entries(groupedRows).map(([category, rows]) => (
                <CalculationTable
                  key={category}
                  caption={category}
                  rows={rows}
                  rowKey={(r) => r.key}
                  columns={[
                    {
                      label: 'Indicator',
                      render: (r) => (
                        <>
                          {r.intentLabel}
                          {!isMobile && <span className="block text-muted-foreground">{r.fullLabel}</span>}
                        </>
                      ),
                    },
                    { label: 'Share', render: (r) => (r.term.share === null ? '–' : formatShare(r.term.share)) },
                    { label: 'Normalized', render: (r) => (r.normalizedValue * 100).toFixed(1) + '%' },
                    { label: 'Metric value', render: (r) => r.formattedValue },
                    {
                      label: 'Contribution',
                      render: (r) => (
                        <span className={cn('font-semibold', r.amount >= 0 ? 'text-success' : 'text-danger')}>
                          {r.text}
                        </span>
                      ),
                    },
                  ]}
                />
              ))}

              {visibleContributionRows.length === 0 && (
                <div className="rounded border border-border bg-muted/20 px-2 py-2 text-xs text-muted-foreground">
                  No active metric weights. Apply a preset or set metric weights above zero.
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </RecordDialog>
  )
}
