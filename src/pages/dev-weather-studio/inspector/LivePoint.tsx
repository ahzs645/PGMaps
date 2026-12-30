import { memo, useCallback, useState } from 'react'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { FORECAST_MODELS, isDirectModel, isReplayModel } from '../forecast'
import type { WeatherPoint } from './locations'
import { timelineHours, type Measure, type Units } from './measurements'
import { MonthlyReference } from './MonthlyReference'
import {
  DEFAULT_POINT_HOURS,
  pointForecastUrl,
  pointHours,
  pointModelAvailable,
  readPointForecast,
  type PointDuration,
  type PointModel,
} from './pointForecast'
import { Readout, SELECT_STYLE } from './Readout'
import { useRemote } from './useRemote'

const models: { id: PointModel; label: string }[] = [
  ...FORECAST_MODELS.flatMap(({ id, label }) => (isReplayModel(id) || isDirectModel(id) ? [] : [{ id, label }])),
  { id: 'gfs_seamless', label: 'GFS seamless' },
  { id: 'icon_seamless', label: 'ICON seamless' },
]
const name = (model: PointModel) => models.find(({ id }) => id === model)?.label ?? model
const modelField = 'max-md:grid max-md:grid-cols-[5.5rem_minmax(0,1fr)] max-md:items-center'

/** Keep choices across tab changes, while results belong to only one request. */
export interface PointSelection {
  model: PointModel
  compare?: PointModel
  time?: number
}

interface LivePointProps {
  point: WeatherPoint
  units: Units
  field: Measure
  onFieldChange: (field: Measure) => void
  selection: PointSelection
  onSelection: (selection: PointSelection) => void
}

export const LivePoint = memo(function LivePoint(props: LivePointProps) {
  const { point, selection, onSelection } = props
  const { model, compare } = selection
  const url = pointForecastUrl(point, model, compare)
  const outside = [model, compare].find((id) => id && !pointModelAvailable(point, id))
  const choices = (exclude?: PointModel) =>
    models.map(({ id, label }) => {
      if (id === exclude) return null
      const covered = pointModelAvailable(point, id)
      return (
        <option key={id} value={id} disabled={!covered}>
          {label}
          {!covered && ' · N/A'}
        </option>
      )
    })
  return (
    <div className="space-y-2">
      <div className="grid gap-2 md:grid-cols-2">
        <SelectField
          label="Point model"
          contentClassName={modelField}
          className={SELECT_STYLE}
          value={model}
          onChange={(event) => {
            const selected = event.currentTarget.value as PointModel
            onSelection({ ...selection, model: selected, compare: selected === compare ? undefined : compare })
          }}
        >
          {choices()}
        </SelectField>
        <SelectField
          label="Compare with"
          contentClassName={modelField}
          className={SELECT_STYLE}
          value={compare ?? ''}
          onChange={(event) =>
            onSelection({ ...selection, compare: (event.currentTarget.value || undefined) as PointModel | undefined })
          }
        >
          <option value="">Off</option>
          {choices(model)}
        </SelectField>
      </div>
      {/* A failed model change must never present an earlier forecast under the new name. */}
      {outside ? (
        <InlineAlert tone="warning">{name(outside)} has no coverage here. Choose a global model.</InlineAlert>
      ) : (
        <PointWindow key={url} {...props} />
      )}
      <p className="text-[11px] leading-4 text-muted-foreground">
        Weather by{' '}
        <ExternalLink href="https://open-meteo.com/" hideIcon>
          Open-Meteo
        </ExternalLink>{' '}
        ·{' '}
        <ExternalLink href="https://creativecommons.org/licenses/by/4.0/" hideIcon>
          CC BY 4.0
        </ExternalLink>
        . Coordinates rounded to 0.01°.
      </p>
    </div>
  )
})

/** A longer request applies only to this rounded location and pair of models.
 * Switching either, leaving the inspector or hiding the panel resets it. */
function PointWindow(props: LivePointProps) {
  const {
    point,
    selection: { model, compare },
  } = props
  const [duration, setDuration] = useState<PointDuration>('5d')
  const [retry, setRetry] = useState(0)
  const limit = pointHours(model, compare, 'max')
  const options: { value: PointDuration; label: string }[] = [{ value: '5d', label: '5 days' }]
  if (limit > 168) options.push({ value: '7d', label: '7 days' })
  if (limit > DEFAULT_POINT_HOURS) options.push({ value: 'max', label: durationLabel(limit) })
  const url = pointForecastUrl(point, model, compare, duration)
  return (
    <>
      {options.length > 1 && (
        <SegmentedControl
          label="Point forecast duration"
          size="sm"
          options={options}
          value={duration}
          onChange={setDuration}
        />
      )}
      <p className="text-[11px] leading-4 text-muted-foreground">
        Up to {durationLabel(Math.min(limit, pointHours(model, compare, duration)))}. Drag the chart independently of
        the map. Open-Meteo interpolates coarser model steps to hourly values.
      </p>
      <PointRequest
        key={url + '-' + retry}
        {...props}
        url={url}
        duration={duration}
        onRetry={() => setRetry((n) => n + 1)}
      />
    </>
  )
}

function durationLabel(hours: number) {
  return hours % 24 === 0 ? hours / 24 + ' days' : hours + ' h'
}

function PointRequest({
  url,
  duration,
  point,
  selection,
  onSelection,
  units,
  field,
  onFieldChange,
  onRetry,
}: LivePointProps & {
  url: string
  duration: PointDuration
  onRetry: () => void
}) {
  const { model, compare, time } = selection
  const parse = useCallback(
    (json: unknown) => readPointForecast(json, model, compare, duration),
    [model, compare, duration],
  )
  const response = useRemote(url, parse)
  if (!response) return <InlineAlert loading>Loading {name(model)}…</InlineAlert>
  if (!response.value)
    return (
      <InlineAlert tone="error" title="Forecast unavailable">
        {response.error.includes('429')
          ? 'Open-Meteo has reached its request limit. Try again later.'
          : 'Try another model or check your connection. Regional coverage varies.'}
        <TextButton onClick={onRetry} className="ml-2">
          Retry
        </TextButton>
      </InlineAlert>
    )
  const { primary, comparison } = response.value
  const hours = timelineHours(primary, comparison)
  // A model switch can change the forecast start, duration and local offset.
  // Preserve the selected instant where possible and clamp it to the new series.
  const offset = time === undefined ? 0 : Math.round((time - hours[0].time) / 3_600_000)
  const index = Math.max(0, Math.min(offset, hours.length - 1))
  return (
    <>
      <Readout
        point={point}
        series={primary}
        label={name(model)}
        comparison={comparison}
        compareLabel={compare && name(compare)}
        index={index}
        onChange={(next) => onSelection({ ...selection, time: hours[next].time })}
        units={units}
        field={field}
        onFieldChange={onFieldChange}
      />
      {compare && comparison && !comparison.hours.length && (
        <InlineAlert tone="warning">{name(compare)} has no data here.</InlineAlert>
      )}
      <MonthlyReference point={point} units={units} series={primary} index={index} label={name(model)} />
    </>
  )
}
