import { PeriodStrip } from '@pgmaps/geo-toolkit/ui'
import { useIsMobile } from '@/hooks/useIsMobile'
import { cn } from '@/lib/utils'
import { aqhiCategory, aqhiColor } from '@/lib/airQuality/aqhi'
import { viewById } from './views'
import { ViewScale } from './Legend'
import { observedText } from './time'
import type { AqhiArea } from '@/lib/airQuality/records'
import type { Period } from './dashboard'

const aqhiView = viewById('aqhi')

/**
 * One AQHI area's observation, four forecasts and health messages: the source's three widgets, its AQHI
 * map panel and the tiles of its AQHI page, as one card. Values and labels are the published ones; the
 * forecast labels come from the row, never from a column position.
 */
export function AqhiCard({
  area,
  period,
  onPeriod,
  now,
  compact = false,
  className,
}: {
  area: AqhiArea
  period?: Period
  onPeriod?: (period: Period) => void
  now: number
  compact?: boolean
  className?: string
}) {
  const mobile = useIsMobile()
  const category = aqhiCategory(area.value)
  const items = [
    {
      id: 'now',
      label: 'Now',
      value: area.value == null ? null : area.text,
      color: aqhiColor(area.value),
      detail: category ? `${category.label} risk` : 'Unavailable',
      ariaLabel: `Observed AQHI ${area.text || 'unavailable'}${area.risk ? `, ${area.risk}` : ''}`,
    },
    ...area.forecasts.map((forecast, i) => ({
      id: String(i),
      label: forecast.label,
      value: forecast.value == null ? null : forecast.text,
      color: aqhiColor(forecast.value),
      detail: compact ? undefined : aqhiCategory(forecast.value)?.label,
      ariaLabel: `Maximum forecast ${forecast.label}: ${forecast.text || 'unavailable'}${forecast.risk ? `, ${forecast.risk}` : ''}`,
    })),
  ]
  return (
    <article className={cn('space-y-2 sm:space-y-3', className)} aria-label={`${area.name} AQHI`}>
      <div className="[container-type:inline-size]">
        <p className="text-xs text-muted-foreground">Observed {observedText(area.observed, now)} · Forecast highs</p>
        {/* Give long period names room beside the observation in narrow panels. */}
        <PeriodStrip
          className="mt-1.5 items-end [&_span:first-child]:whitespace-normal [@container(max-width:36rem)]:!grid-cols-3 [@container(max-width:36rem)]:[&>:first-child]:row-span-2 [@container(max-width:36rem)]:[&>:first-child]:self-center"
          label={`${area.name} observed and forecast AQHI`}
          items={items}
          size={compact || mobile ? 'sm' : 'md'}
          selectedId={onPeriod ? (period ?? 'now') : undefined}
          onSelect={onPeriod ? (id) => onPeriod(id as Period) : undefined}
        />
      </div>
      {!compact && <ViewScale view={aqhiView} value={area.value} markerLabel={`Now ${area.text}`} showList={false} />}
      {(area.plus || area.atRisk || area.general) && (
        <div role="note" className="space-y-1.5 rounded-lg border bg-muted/40 p-2.5 text-xs leading-5">
          {area.plus && <p className="font-medium">{area.plus}</p>}
          {area.atRisk && (
            <p>
              <strong>At-risk population: </strong>
              {area.atRisk}
            </p>
          )}
          {area.general && (
            <p>
              <strong>General population: </strong>
              {area.general}
            </p>
          )}
        </div>
      )}
    </article>
  )
}
