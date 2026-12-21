import { ExternalLink, LineChart, Thermometer } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { MapOptionsPanel } from '@/components/ui/map-options-panel'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { AppSelect } from '@/components/ui/select'
import type { MapOptions } from '@/lib/mapOptions/mapOptions'
import {
  FORECAST_CREDIT,
  FORECAST_LAYER_KEYS,
  FORECAST_LAYERS,
  FORECAST_LICENCE_URL,
  FORECAST_MODELS,
  forecastLegendUrl,
  modelsFor,
  runLabel,
  type ForecastLayerKey,
} from '@/lib/weather/forecastLayers'
import { POINT_FORECAST_CREDIT, POINT_MODELS, type PointModelKey } from '@/lib/weather/pointForecast'
import { GeometLegendImage } from './GeometLegendImage'
import { PointForecastChart } from './PointForecastChart'
import type { ForecastGroup } from './useForecastGroup'

const timeFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'short',
})

const LAYER_OPTIONS = FORECAST_LAYER_KEYS.map((key) => ({ value: key, label: FORECAST_LAYERS[key].label }))
const POINT_MODEL_OPTIONS = POINT_MODELS.map((model) => ({ value: model.key, label: model.label }))

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className="mb-1 block text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

const linkClass = 'inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline'

/** The Forecast group's controls: field, model, valid time, opacity, legend and credit. Shown while it is on. */
export function ForecastSection({ group }: { group: ForecastGroup }) {
  const layer = FORECAST_LAYERS[group.layer]
  const models = modelsFor(group.layer)
  const source = group.source
  const [legendFailed, setLegendFailed] = useState<string | null>(null)
  const legend = source ? forecastLegendUrl(source) : null
  const label = group.time
    ? `${timeFormat.format(Date.parse(group.time))} · ${runLabel(group.model, group.time, group.times.run)}`
    : group.times.loading
      ? 'Reading the forecast hours…'
      : 'No forecast hours yet'
  return (
    <SidebarSection title="Forecast" icon={Thermometer}>
      <div className="space-y-3" data-testid="forecast-section">
        <Field label="Field">
          <AppSelect
            value={group.layer}
            onValueChange={(value) => group.setLayer(value as ForecastLayerKey)}
            options={LAYER_OPTIONS}
            triggerAriaLabel="Forecast field"
            className="w-full"
          />
        </Field>
        <p className="text-xs leading-5 text-muted-foreground">{layer.description}</p>
        {models.length > 1 ? (
          <SegmentedControl
            label="Forecast model"
            size="sm"
            fullWidth
            value={group.model}
            options={models.map((key) => ({ value: key, label: FORECAST_MODELS[key].label }))}
            onChange={group.setModel}
          />
        ) : (
          <p className="text-xs">
            Model: <span className="font-medium">{FORECAST_MODELS[group.model].label}</span>
          </p>
        )}
        <p className="text-xs leading-5 text-muted-foreground">{FORECAST_MODELS[group.model].description}</p>
        {source?.experimental && (
          <InlineAlert tone="warning">ECCC marks this model’s layer as experimental.</InlineAlert>
        )}
        {layer.note && <p className="text-xs leading-5 text-muted-foreground">{layer.note}</p>}

        <div className="space-y-1">
          <PlaybackControls
            frame={group.frame}
            frameCount={Math.max(1, group.axis.length)}
            onFrameChange={group.onFrame}
            playing={group.playing}
            onPlayingChange={group.setPlaying}
            intervalMs={1000}
            frameLabel={label}
            label="Forecast hour"
            disabled={group.axis.length < 2}
          />
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {group.following ? 'Following the present hour.' : 'Hour chosen by hand.'}
              {group.lagging && ' Reading the next field’s hours…'}
            </span>
            {!group.following && (
              <Button variant="ghost" size="xs" onClick={group.followNow}>
                Back to now
              </Button>
            )}
          </div>
          {group.times.error && <InlineAlert tone="warning">{group.times.error}</InlineAlert>}
        </div>

        <NumericRangeField
          label="Opacity"
          value={Math.round(group.opacity * 100)}
          min={0}
          max={100}
          step={5}
          unit="%"
          onChange={(value) => group.setOpacity(value / 100)}
        />

        {legend && legendFailed !== legend && (
          <figure className="space-y-1">
            <figcaption className="text-xs font-medium text-muted-foreground">Legend ({layer.unit})</figcaption>
            <GeometLegendImage
              key={legend}
              src={legend}
              alt={`${layer.label} legend in ${layer.unit}, from GeoMet`}
              className="max-h-72"
              onError={() => setLegendFailed(legend)}
            />
          </figure>
        )}
        {legend && legendFailed === legend && (
          <p className="text-xs text-muted-foreground">GeoMet did not return a legend for this layer.</p>
        )}

        <p className="text-2xs leading-4 text-muted-foreground">
          <a href={FORECAST_LICENCE_URL} target="_blank" rel="noreferrer" className={linkClass}>
            {FORECAST_CREDIT} <ExternalLink className="size-3" aria-hidden="true" />
          </a>
          . {source ? `GeoMet layer ${source.layer}.` : ''}
        </p>
      </div>
    </SidebarSection>
  )
}

/** The weather chart for a point chosen on the map, from one Open-Meteo model, with the units and temperature shown. */
export function PointForecastSection({
  group,
  options,
  onOptions,
}: {
  group: ForecastGroup
  options: MapOptions
  onOptions: (patch: Partial<MapOptions>) => void
}) {
  const { chart, point } = group
  return (
    <SidebarSection title="Weather at a point" icon={LineChart}>
      <div className="space-y-3" data-testid="point-forecast-section">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={group.picking ? 'default' : 'outline'}
            size="xs"
            onClick={() => group.setPicking(!group.picking)}
            aria-pressed={group.picking}
          >
            {group.picking ? 'Click the map… (Esc to stop)' : point ? 'Pick another point' : 'Pick a point on the map'}
          </Button>
          {point && (
            <Button variant="ghost" size="xs" onClick={() => group.setPoint(null)}>
              Clear
            </Button>
          )}
        </div>
        {point && (
          <>
            <Field label="Model">
              <AppSelect
                value={group.chartModel}
                onValueChange={(value) => group.setChartModel(value as PointModelKey)}
                options={POINT_MODEL_OPTIONS}
                triggerAriaLabel="Weather chart model"
                className="w-full"
              />
            </Field>
            <p className="text-xs leading-5 text-muted-foreground">
              {POINT_MODELS.find((model) => model.key === group.chartModel)?.description} Point {point[1].toFixed(2)},{' '}
              {point[0].toFixed(2)}
              {chart.data?.elevation != null && `, model ground ${Math.round(chart.data.elevation)} m`}.
            </p>
            {chart.error && <InlineAlert tone="warning">{chart.error}</InlineAlert>}
            {chart.loading && !chart.data && <p className="text-xs text-muted-foreground">Reading the forecast…</p>}
            {chart.data && (
              <div className={chart.loading ? 'opacity-60 transition-opacity' : undefined} aria-busy={chart.loading}>
                <PointForecastChart forecast={chart.data} display={options.temperatureDisplay} units={options.units} />
              </div>
            )}
          </>
        )}
        <MapOptionsPanel options={options} onChange={onOptions} sections={['units', 'weather']} />
        <p className="text-2xs leading-4 text-muted-foreground">
          <a href={POINT_FORECAST_CREDIT.url} target="_blank" rel="noreferrer" className={linkClass}>
            {POINT_FORECAST_CREDIT.label} <ExternalLink className="size-3" aria-hidden="true" />
          </a>
          , under{' '}
          <a href={POINT_FORECAST_CREDIT.licenceUrl} target="_blank" rel="noreferrer" className={linkClass}>
            {POINT_FORECAST_CREDIT.licence}
          </a>
          . The point is rounded to 0.01° before it is sent.
        </p>
      </div>
    </SidebarSection>
  )
}
