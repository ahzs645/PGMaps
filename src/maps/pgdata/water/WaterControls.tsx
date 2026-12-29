import { InlineAlert, LegendItem, MapGradientLegendItem, StatGrid, ToggleChip } from '@/components/ui/map-panels'
import { DEFAULT_LOCALE } from '@/lib/format'
import { pointDensityKeys } from '@/lib/mapApps/densityLegend'
import { formatDate } from '../shared'
import { WATER_AREA_NOTES, WATER_AREA_RAMP } from './areas'
import { WATER_HAZARD_DOT_COLORS } from './constants'
import { noticeKindColor, noticeKindLabel } from './noticeKinds'
import { formatMetricValue, getBoundaryMetricLabel } from './utils'
import type { WaterPointCategory } from './types'
import type { WaterState } from './useWaterData'

export function WaterLayerControls({ water }: { water: WaterState }) {
  return (
    <div className="flex flex-wrap gap-2">
      <ToggleChip active={water.showPoints} onClick={() => water.setShowPoints((current) => !current)}>
        {water.showPoints ? 'Hide points' : 'Show points'}
      </ToggleChip>
      <ToggleChip active={water.showHeatmap} onClick={() => water.setShowHeatmap((current) => !current)} tone="cyan">
        {water.showHeatmap ? 'Hide heatmap' : 'Show heatmap'}
      </ToggleChip>
      <ToggleChip active={water.timeline.open} onClick={water.timeline.toggle} tone="violet">
        {water.timeline.open ? 'Hide timeline' : 'Show timeline'}
      </ToggleChip>
    </div>
  )
}

export function WaterLegend({ water }: { water: WaterState }) {
  const activePointItem: { category: WaterPointCategory; color: string; label: string } =
    water.layerMode === 'samples'
      ? { category: 'samples', color: '#0891b2', label: 'Sampling activity' }
      : water.layerMode === 'notices'
        ? { category: 'notice', color: '#dc2626', label: 'Notices by type' }
        : { category: 'facility', color: WATER_HAZARD_DOT_COLORS.Unknown, label: 'Facilities by hazard' }

  const togglePointCategory = (category: WaterPointCategory) => {
    if (!water.showPoints) {
      water.setShowPoints(true)
      if (!water.visiblePointCategories.includes(category)) water.togglePointCategory(category)
      return
    }
    water.togglePointCategory(category)
  }

  return (
    <div className="w-full space-y-2 text-xs text-muted-foreground">
      <LegendItem
        color={activePointItem.color}
        label={activePointItem.label}
        active={water.showPoints && water.visiblePointCategories.includes(activePointItem.category)}
        onClick={() => togglePointCategory(activePointItem.category)}
      />
      {water.layerMode === 'facilities' && water.showPoints && water.visiblePointCategories.includes('facility') && (
        <div className="space-y-1 border-l border-border/70 pl-2">
          {water.hazardOptions.map((rating) => (
            <LegendItem
              key={rating}
              color={WATER_HAZARD_DOT_COLORS[rating] ?? WATER_HAZARD_DOT_COLORS.Unknown}
              label={rating}
              value={(water.shownHazardCounts[rating] ?? 0).toLocaleString(DEFAULT_LOCALE)}
              className="text-xs"
            />
          ))}
        </div>
      )}
      {water.layerMode === 'notices' && water.showPoints && water.visiblePointCategories.includes('notice') && (
        <div className="space-y-1 border-l border-border/70 pl-2">
          {water.noticeKindOptions.map((kind) => (
            <LegendItem
              key={kind}
              color={noticeKindColor(kind)}
              label={noticeKindLabel(kind)}
              value={(water.noticeKindCounts[kind] ?? 0).toLocaleString(DEFAULT_LOCALE)}
              active={(water.selectedNoticeKinds ?? water.noticeKindOptions).includes(kind)}
              onClick={() => water.toggleNoticeKind(kind)}
              className="text-xs"
            />
          ))}
        </div>
      )}
      <LegendItem
        color="#7dd3fc"
        label={`${getBoundaryMetricLabel(water.boundaryMetric)} by area`}
        active={water.showBoundaries}
        onClick={() => water.setShowBoundaries((current) => !current)}
      />
      {water.showBoundaries && (
        <div className="px-1">
          <MapGradientLegendItem
            colors={[...WATER_AREA_RAMP]}
            minLabel="1"
            maxLabel={formatMetricValue(water.boundaryMaxValue, water.boundaryMetric)}
          />
          <p className="mt-1 leading-relaxed">{WATER_AREA_NOTES[water.layerMode]}</p>
        </div>
      )}
      {water.showHeatmap && (
        <div className="px-1">
          <div className="mb-1 font-medium text-foreground">{pointDensityKeys.water.title}</div>
          <MapGradientLegendItem {...pointDensityKeys.water.gradient} />
        </div>
      )}
    </div>
  )
}

export function WaterSourceNotes({ water }: { water: WaterState }) {
  const summary = water.combinedNoticesSummary.data
  const interiorHealth = water.interiorHealth
  const facilityRecordCount = Object.values(water.facilityTypeCounts).reduce((sum, count) => sum + count, 0)
  const noticeOnlyPointCount = Math.max(0, water.facilities.length - facilityRecordCount)
  const count = (value: number | null | undefined) => (value ?? 0).toLocaleString(DEFAULT_LOCALE)
  return (
    <>
      <p>
        Drinking water extracts read {formatDate(water.manifest.data?.generatedAt ?? water.scrapedAt?.toISOString())}
        {interiorHealth?.scrapedAt
          ? `; Interior Health's advisories read ${formatDate(interiorHealth.scrapedAt.toISOString())}`
          : ''}
        . Notices may have been issued or lifted since.
      </p>
      <p>
        Includes facilities, bacteriological samples, chemical results, and active notices from HealthSpace, WaterToday
        {interiorHealth ? ' and Interior Health' : ''} ({count(water.notices.length)} notices once the same notice from
        two sources is shown once).
      </p>
      <div className="space-y-2 pt-1">
        <InlineAlert>
          Facilities, samples, and active public notices are joined where the facility names match.
        </InlineAlert>
        <StatGrid
          columns={2}
          stats={[
            { label: 'facilities', value: count(facilityRecordCount) },
            { label: 'sample/result rows', value: count(water.samples.length) },
            { label: 'active notices', value: count(water.notices.length) },
            { label: 'notice-only points', value: count(noticeOnlyPointCount) },
          ]}
        />
        <StatGrid
          columns={2}
          stats={[
            { label: 'HealthSpace', value: count(summary?.healthspace_count) },
            { label: 'WaterToday', value: count(summary?.watertoday_count) },
            ...(interiorHealth
              ? [
                  { label: 'Interior Health', value: count(interiorHealth.advisoryCount) },
                  { label: 'joined with WaterToday', value: count(interiorHealth.joined) },
                ]
              : []),
          ]}
        />
        {interiorHealth && (
          <InlineAlert>
            {count(interiorHealth.joined)} of Interior Health&apos;s advisories are the same notice WaterToday lists,
            matched by place and either the start date or the system named in WaterToday&apos;s details; each shows
            once, with Interior Health&apos;s type and date. The other {count(interiorHealth.added)} were matched to no
            other source&apos;s notice. A WaterToday notice Interior Health does not list stays on the map: it may be a
            First Nations system, which Interior Health does not regulate.
          </InlineAlert>
        )}
        <InlineAlert>
          HealthSpace is Northern Health&apos;s list
          {interiorHealth ? ', and Interior Health publishes its own' : ''}. Elsewhere in BC the layer has only what
          WaterToday lists.{' '}
          <a
            href={interiorHealth?.mapUrl ?? 'https://drinkingwaterforeveryone.ca/advisorymap/'}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            Interior Health&apos;s advisory map
          </a>
          {interiorHealth?.systemCount ? ` lists ${count(interiorHealth.systemCount)} water systems.` : '.'}
        </InlineAlert>
      </div>
    </>
  )
}
