import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { CollapsibleSection, KeyValueRows } from '@/components/ui/map-panels'
import { StatGroup } from '@/components/ui/stat-group'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { cn } from '@/lib/utils'
import { ERA5_SOURCE, isDirectModel, isReplayModel, NATIVE_FIELDS } from '../forecast'
import type { WeatherPoint } from './locations'
import { pointCsv } from './pointCsv'
import { DEFAULT_POINT_HOURS } from './pointForecast'
import {
  MEASURES,
  airLevelLabel,
  compass,
  levelLabel,
  measureName,
  reading,
  timelineHours,
  validTime,
  type Measure,
  type PointSeries,
  type Units,
} from './measurements'
import { SECONDARY, WeatherTrace } from './WeatherTrace'

const TILES = {
  temperature: 'Temp',
  apparent: 'Feels like',
  humidity: 'Humidity',
  wind: 'Wind',
  gust: 'Surface gust',
  precipitation: 'Precip',
}

type Tile = keyof typeof TILES | 'pressure'

function lastReading(series: PointSeries, field: Measure) {
  for (let i = series.hours.length - 1; i >= 0; i--) {
    if (Number.isFinite(series.hours[i][field])) return series.hours[i].time
  }
}

function tileLabel(key: Tile, series: PointSeries) {
  if (key === 'pressure') return measureName(key, series)
  if (key === 'precipitation') return 'Precip ' + series.accumulationHours + ' h'
  if (key === 'temperature' || key === 'humidity') return TILES[key] + ' ' + airLevelLabel(series, key)
  if (key === 'wind' && (isDirectModel(series.model) || series.model === 'hrdps_replay'))
    return 'Wind ' + levelLabel(series.level)
  return TILES[key]
}

export const SELECT_STYLE =
  'w-full min-w-0 rounded-md border border-border bg-[var(--ws-raised)] px-2 py-1.5 text-xs text-foreground touch:min-h-10'

interface ReadoutProps {
  point: WeatherPoint
  series: PointSeries
  label: string
  index: number
  onChange: (index: number) => void
  units: Units
  field: Measure
  onFieldChange: (field: Measure) => void
  comparison?: PointSeries
  compareLabel?: string
}

export function Readout({
  point,
  series,
  label,
  index,
  onChange,
  units,
  field,
  onFieldChange,
  comparison,
  compareLabel,
}: ReadoutProps) {
  const available = MEASURES.filter(
    (key) => lastReading(series, key) != null || (comparison && lastReading(comparison, key) != null),
  )
  const shown = available.includes(field) ? field : available[0]
  const hour = series.hours[index]
  const hours = timelineHours(series, comparison)
  const time = hours[index]?.time
  if (time == null || !shown) return null

  const value = (key: Measure) => reading(key, hour?.[key] ?? NaN, units)
  const compareValue = comparison?.hours[index]?.[shown]
  const primaryEnd = lastReading(series, shown)
  const comparisonEnd = comparison && lastReading(comparison, shown)
  const level = levelLabel(series.level)
  const native = series.kind === 'grid' && (isDirectModel(series.model) || series.model === 'hrdps_replay')
  const tiles: Tile[] = native
    ? ['wind', 'pressure', ...NATIVE_FIELDS.filter((key) => series.model === 'hrdps_replay' || available.includes(key))]
    : (Object.keys(TILES) as Tile[])
  const download = (
    <TextButton
      aria-label="Download point forecasts in metric units as CSV"
      title="Download all forecast hours in metric units"
      onClick={() =>
        downloadText(
          pointCsv(point, comparison ? [series, comparison] : [series]),
          'weather-' + series.model + '-' + new Date(series.hours[0].time).toISOString().slice(0, 10) + '.csv',
          'text/csv',
        )
      }
    >
      <Download aria-hidden="true" className="size-3.5" /> CSV
    </TextButton>
  )

  return (
    <div className="space-y-2 tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-x-2 text-[11px] text-muted-foreground">
        <span>{label}</span>
        <time dateTime={new Date(time).toISOString()}>{validTime(time)}</time>
        {series.localTime && <div className="w-full text-right">{series.localTime(time)}</div>}
      </div>
      {shown !== field && (
        <p className="text-[11px] leading-4 text-muted-foreground">{measureName(field, series)} unavailable here.</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <StyledSelect
          aria-label="Chart variable"
          value={shown}
          onChange={(event) => onFieldChange(event.currentTarget.value as Measure)}
          className={SELECT_STYLE + ' flex-[1_1_9rem] max-md:basis-[13.25rem]'}
        >
          {available.map((key) => (
            <option key={key} value={key}>
              {measureName(key, series)}
            </option>
          ))}
        </StyledSelect>
        <strong className="shrink-0 text-base font-semibold text-[var(--ws-accent)]">{value(shown)}</strong>
      </div>
      {comparison && comparison.hours.length > 0 && (
        <div className="flex flex-wrap justify-between gap-x-2 text-[11px]">
          <span className="text-[var(--ws-accent)]">━ {label}</span>
          <span style={{ color: SECONDARY }}>
            ┄ {compareLabel} · {comparisonEnd != null ? reading(shown, compareValue ?? NaN, units) : 'No data'}
          </span>
        </div>
      )}
      <WeatherTrace
        series={series}
        comparison={comparison}
        label={label}
        compareLabel={compareLabel}
        field={shown}
        units={units}
        index={index}
        onChange={onChange}
      />
      {series.kind === 'point' && hours.length > DEFAULT_POINT_HOURS && (
        <div role="group" aria-label="Step through point forecast" className="grid grid-cols-4 gap-1">
          {[-24, -1, 1, 24].map((step) => (
            <Button
              key={step}
              size="sm"
              variant="outline"
              className="px-1 text-xs touch:min-h-10"
              disabled={index + step < 0 || index + step >= hours.length}
              aria-label={
                (step < 0 ? 'Back ' : 'Forward ') + Math.abs(step) + (Math.abs(step) === 1 ? ' hour' : ' hours')
              }
              onClick={() => onChange(index + step)}
            >
              {step < 0 ? '−' : '+'}
              {Math.abs(step)} h
            </Button>
          ))}
        </div>
      )}
      {series.kind === 'point' && (
        <div className="text-[11px] leading-4 text-muted-foreground">
          <p>
            {label} {primaryEnd != null ? 'ends ' + validTime(primaryEnd) : 'has no data for this variable.'}
          </p>
          {comparisonEnd != null && (
            <p>
              {compareLabel} ends {validTime(comparisonEnd)}
            </p>
          )}
        </div>
      )}
      <StatGroup
        columns={native ? 2 : 3}
        variant="tiles"
        size="sm"
        className="gap-1.5"
        items={tiles.map((key) => ({
          key,
          label: tileLabel(key, series),
          value: value(key),
          className: cn(
            'px-0.5 py-1.5',
            key !== shown && 'bg-[var(--ws-raised)]',
            native && tiles.length === 3 && key === tiles[2] && 'col-span-2',
          ),
          valueClassName: 'text-[13px] font-semibold',
          onToggle: available.includes(key) ? () => onFieldChange(key) : undefined,
          pressed: key === shown,
          pressedClassName: 'border-[var(--ws-accent)] bg-cyan-400/10',
          toggleLabel: 'Graph ' + measureName(key, series),
        }))}
      />
      <KeyValueRows
        rows={[
          { label: 'Wind from · ' + level, value: hour?.wind === 0 ? 'Calm' : compass(hour?.direction ?? NaN) },
          !native && { label: measureName('pressure', series), value: value('pressure') },
          shown === 'pressureAnomaly' &&
            hour && {
              label: 'ERA5 mean · 1990–2019',
              value: reading('pressure', hour.pressure - hour.pressureAnomaly, units),
            },
        ]}
      />
      {shown === 'pressureAnomaly' && (
        <p className="text-[11px] leading-4 text-muted-foreground">
          The anomaly is GFS sea level pressure minus the smoothed{' '}
          <ExternalLink href={ERA5_SOURCE} className="text-[11px]">
            ERA5 mean
          </ExternalLink>{' '}
          for the same UTC day and hour.
        </p>
      )}
      {shown === 'rain' && !isReplayModel(series.model) && (
        <p className="text-[11px] leading-4 text-muted-foreground">
          Open-Meteo reports large-scale rain here. Total precipitation also includes showers and snow.
        </p>
      )}
      {shown === 'ivt' && (
        <p className="text-[11px] leading-4 text-muted-foreground">
          Integrated water vapour transport measures horizontal moisture flow through the 300–1000 hPa column above
          ground. It stays the same when you change wind level or rainfall duration.
        </p>
      )}
      {native ? (
        <div className="flex items-center justify-between rounded-md border px-3 py-2">
          <span className="text-[11px] text-muted-foreground">Metric units · UTC</span>
          {download}
        </div>
      ) : (
        <CollapsibleSection
          label="More readings"
          className="rounded-md border bg-transparent"
          contentClassName="px-3 pb-3"
          actions={download}
        >
          <KeyValueRows
            rows={(['cloud', 'rain', 'snow', 'ivt', 'cape', 'freezing'] as const).map(
              (key) => available.includes(key) && { label: measureName(key, series), value: value(key) },
            )}
          />
          <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
            Totals cover the preceding {series.accumulationHours} h. Snowfall is depth and precipitation is water
            equivalent. A dash means data is missing. CSV files use metric units and UTC.
          </p>
        </CollapsibleSection>
      )}
    </div>
  )
}
