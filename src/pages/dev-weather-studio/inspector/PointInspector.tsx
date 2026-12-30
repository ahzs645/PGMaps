import { useMemo, useState } from 'react'
import { ArrowUp, MapPin, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CollapsibleSection, InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import {
  FORECAST_MODELS,
  isDirectModel,
  type ForecastAtmosphere,
  type ForecastField,
  type ForecastRun,
  type WindLevel,
} from '../forecast'
import { coordinates, validPoint, type WeatherPoint } from './locations'
import { compass, levelLabel, reading, type Measure, type Units } from './measurements'
import { ECCC_LICENCE, gridSeries, windProfile } from './gridPoint'
import { LivePoint, type PointSelection } from './LivePoint'
import { MonthlyReference } from './MonthlyReference'
import { MarineReading } from './MarineReading'
import type { MiltonWindFrame } from '../forecast/milton'
import { Readout } from './Readout'
import { AirProfile } from './AirProfile'

interface InspectorProps {
  atmosphere?: ForecastAtmosphere | null
  marine?: MiltonWindFrame | null
  point: WeatherPoint
  run: ForecastRun | null
  frameIndex: number
  level: WindLevel
  accumulationHours: number
  field?: ForecastField | 'none'
  onFrameChange: (index: number) => void
  onLevelChange?: (level: WindLevel) => void
  onClose?: () => void
  active?: boolean
}

export function PointInspector({
  atmosphere,
  marine,
  point,
  run,
  frameIndex,
  level,
  accumulationHours,
  field,
  onFrameChange,
  onLevelChange,
  onClose,
  active = true,
}: InspectorProps) {
  const [units, setUnits] = useState<Units>('metric')
  const [mode, setMode] = useState<'map' | 'point'>('map')
  const [selection, setSelection] = useState<PointSelection>({ model: 'best_match' })
  const [choice, setChoice] = useState<Measure>()
  const defaultMeasure = mode === 'map' && isDirectModel(run?.model) ? 'wind' : 'temperature'
  const requested = choice ?? (!field || field === 'none' ? defaultMeasure : field)
  const measure =
    requested === 'pressureAnomaly' && (mode === 'point' || run?.model !== 'replay') ? 'pressure' : requested
  const { lng, lat } = point
  const series = useMemo(
    () =>
      active && mode === 'map' && run && validPoint(lat, lng)
        ? gridSeries(run, { lng, lat }, level, accumulationHours, field)
        : null,
    [active, mode, run, lng, lat, level, accumulationHours, field],
  )

  if (!active) return null
  if (!validPoint(lat, lng)) return <InlineAlert tone="warning">Select a location on the map.</InlineAlert>
  const modelLabel = run && (FORECAST_MODELS.find((m) => m.id === run.model)?.label ?? run.model)
  return (
    <section aria-label="Point inspector" className="min-w-0 space-y-3 text-xs">
      <div className="flex items-center gap-2">
        <MapPin aria-hidden="true" className="size-4 shrink-0 text-[var(--ws-accent)]" />
        <div className="min-w-0 flex-1">
          {point.label && <h3 className="text-[13px] font-semibold [overflow-wrap:anywhere]">{point.label}</h3>}
          <p className="whitespace-pre-wrap text-muted-foreground tabular-nums">{coordinates(point)}</p>
        </div>
        {onClose && (
          <Button
            type="button"
            size="icon-xs"
            touchSize="default"
            variant="ghost"
            className="shrink-0"
            aria-label="Close point inspector"
            onClick={onClose}
          >
            <X />
          </Button>
        )}
      </div>
      <div className="flex flex-wrap justify-between gap-1">
        <SegmentedControl
          size="sm"
          label="Point data source"
          fullWidth={false}
          options={[
            { value: 'map', label: 'Map grid' },
            { value: 'point', label: 'Forecast' },
          ]}
          value={mode}
          onChange={setMode}
        />
        <SegmentedControl
          size="sm"
          label="Point units"
          fullWidth={false}
          options={[
            { value: 'metric', label: 'Metric' },
            { value: 'imperial', label: 'US' },
          ]}
          value={units}
          onChange={setUnits}
        />
      </div>
      {mode === 'point' ? (
        <LivePoint
          point={point}
          field={measure}
          onFieldChange={setChoice}
          units={units}
          selection={selection}
          onSelection={setSelection}
        />
      ) : marine ? (
        <MarineReading point={point} frame={marine} units={units} />
      ) : !run || !series || !series.hours[frameIndex] ? (
        <InlineAlert>
          {run && !series ? 'No grid values for this location and level.' : 'No map forecast for this time.'}{' '}
          <TextButton onClick={() => setMode('point')}>Load a point forecast</TextButton>
        </InlineAlert>
      ) : (
        <>
          <Readout
            point={point}
            series={series}
            index={frameIndex}
            onChange={onFrameChange}
            units={units}
            field={measure}
            onFieldChange={setChoice}
            label={modelLabel ?? run.model}
          />
          <WindProfile
            atmosphere={atmosphere}
            run={run}
            point={point}
            index={frameIndex}
            units={units}
            selected={level}
            onChange={onLevelChange}
          />
          <p className="text-[11px] leading-4 text-muted-foreground">
            <ExternalLink href={run.sourceUrl}>{run.attribution}</ExternalLink> Interpolated at the selected point.
            {series.hours.length > 1 && ' Drag the chart to move the map timeline.'}
            {run.model === 'replay' && ' Rain and snow are estimates using frozen fraction and a 10:1 snow ratio.'}
          </p>
        </>
      )}
      {mode === 'map' && (
        <MonthlyReference
          point={point}
          units={units}
          series={series}
          index={frameIndex}
          label={modelLabel ?? undefined}
        />
      )}
    </section>
  )
}

function WindProfile({
  atmosphere,
  run,
  point,
  index,
  selected,
  units,
  onChange,
}: {
  atmosphere?: ForecastAtmosphere | null
  run: ForecastRun
  point: WeatherPoint
  index: number
  selected: WindLevel
  units: Units
  onChange?: (level: WindLevel) => void
}) {
  const [open, setOpen] = useState(false)
  if (run.model === 'hrdps_replay') {
    return (
      <>
        <AirProfile run={run} point={point} index={index} selected={selected} units={units} onChange={onChange} />
        <p className="text-[11px] leading-4 text-muted-foreground">
          PGMaps resampled this HRDPS archive. Contains information licensed under the{' '}
          <ExternalLink href={ECCC_LICENCE}>ECCC Data Server End-use Licence</ExternalLink>.
        </p>
      </>
    )
  }
  if (run.model === 'hrdps_native') {
    return (
      <p className="text-[11px] leading-4 text-muted-foreground">
        PGMaps resamples the regional grid. Gaps indicate missing coverage. Contains information licensed under the{' '}
        <ExternalLink href={ECCC_LICENCE}>ECCC Data Server End-use Licence</ExternalLink>.
      </p>
    )
  }
  if (run.model === 'gfs_native') {
    return (
      <>
        {atmosphere && (
          <AirProfile run={run} atmosphere={atmosphere} point={point} index={index} selected={selected} units={units} />
        )}
        <p className="text-[11px] leading-4 text-muted-foreground">
          The GFS map and time series load one level at a time. Select temperature or humidity in Forecast to load it
          for that level.
        </p>
      </>
    )
  }
  const rows = open ? windProfile(run, point, index) : []
  const maximum = Math.max(1, ...rows.map(({ wind }) => (Number.isFinite(wind) ? wind : 0)))
  return (
    <CollapsibleSection
      label="Wind profile"
      summary={levelLabel(selected)}
      open={open}
      onOpenChange={setOpen}
      className="rounded-md border bg-transparent"
      contentClassName="px-3 pb-3"
    >
      {rows.map(({ level, wind, direction }) => (
        <div key={level} className="flex items-center gap-1 py-1 text-[11px] tabular-nums">
          {onChange ? (
            <TextButton
              className="w-14 touch:min-h-8"
              tone={selected === level ? 'accent' : 'muted'}
              onClick={() => onChange(level)}
              aria-pressed={selected === level}
            >
              {levelLabel(level)}
            </TextButton>
          ) : (
            <span className="w-14">{levelLabel(level)}</span>
          )}
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            {Number.isFinite(wind) && (
              <div className="h-full bg-[var(--ws-accent)]" style={{ width: (wind / maximum) * 100 + '%' }} />
            )}
          </div>
          <span className="w-14 text-right">{reading('wind', wind, units)}</span>
          <span className="flex w-[4.25rem] items-center justify-end gap-1 text-muted-foreground">
            {Number.isFinite(direction) && (
              <ArrowUp
                aria-hidden="true"
                className="size-3.5"
                style={{ transform: 'rotate(' + (direction + 180) + 'deg)' }}
              />
            )}
            {wind === 0 ? 'Calm' : compass(direction)}
          </span>
        </div>
      ))}
      <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
        Arrows show air movement. Bearings show where the wind comes from. Levels below terrain may have no data.
      </p>
    </CollapsibleSection>
  )
}
