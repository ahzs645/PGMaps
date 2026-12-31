import { CloudRain, Gauge, Layers, Radar, Thermometer, Wind } from 'lucide-react'
import { SidebarSection, InlineAlert } from '@/components/ui/map-panels'
import { ToggleRow } from '@/components/ui/toggle-row'
import { StatGroup } from '@/components/ui/stat-group'
import { HeightControl } from './WindPanel'
import {
  clock,
  conditions,
  windAt,
  type Height,
  FORECAST,
  formatReading,
  reading,
  type Sample,
  type WeatherLayer,
} from './weather'

const options = [
  { key: 'wind', label: FORECAST.wind.label, icon: Wind },
  { key: 'temperature', label: FORECAST.temperature.label, icon: Thermometer },
  { key: 'precipitation', label: FORECAST.precipitation.label, icon: CloudRain },
  { key: 'pressure', label: FORECAST.pressure.label, icon: Gauge },
  { key: 'radar', label: 'Past radar', icon: Radar },
  { key: 'off', label: 'Off', icon: Layers },
] as const

export function WeatherPanel({
  layer,
  onChange,
  sample,
  hour,
  loading,
  failed,
  refresh,
  label,
  day,
  height,
  setHeight,
  children,
}: {
  layer: WeatherLayer
  onChange: (layer: WeatherLayer) => void
  sample?: Sample
  hour: number
  loading: boolean
  failed: boolean
  refresh: () => void
  label?: string
  day: number
  height: Height
  setHeight: (h: Height) => void
  children: React.ReactNode
}) {
  const visibility = reading(sample, 'visibility', hour)
  const { from, speed } = windAt(sample, hour, height)
  return (
    <SidebarSection
      title="Weather"
      icon={Wind}
      className="space-y-3"
      actions={
        layer !== 'off' && (
          <button onClick={refresh} disabled={loading} className="text-xs font-medium underline disabled:opacity-50">
            Refresh
          </button>
        )
      }
    >
      <div className="grid grid-cols-2 gap-1.5">
        {options.map(({ key, label, icon }) => (
          <ToggleRow
            key={key}
            label={label}
            active={layer === key}
            icon={icon}
            layout="tile"
            tone="sky"
            onClick={() => onChange(key)}
          />
        ))}
      </div>
      {layer === 'wind' && (
        <>
          <HeightControl height={height} setHeight={setHeight} />
          <p className="text-xs text-muted-foreground">Wind height above ground · *20 m estimated from 10 and 80 m</p>
        </>
      )}
      {loading && <InlineAlert loading>Loading {layer === 'radar' ? 'radar' : 'forecast'}…</InlineAlert>}
      {failed && (
        <InlineAlert tone="error">{layer === 'radar' ? 'Radar' : 'Forecast'} unavailable. Try Refresh.</InlineAlert>
      )}
      {label && (
        <p className="text-xs font-medium">
          {layer === 'radar' ? 'Observed radar' : 'Pin forecast'} · {label}
        </p>
      )}
      {children}
      {sample && (
        <StatGroup
          variant="tiles"
          size="sm"
          columns={2}
          items={[
            { label: 'Weather', value: conditions(reading(sample, 'weather_code', hour)) },
            { label: 'Cloud cover', value: formatReading(reading(sample, 'cloud_cover', hour), '%', 0) },
            {
              label: 'Wind at ' + height + ' m' + (from === null ? '' : ' from ' + Math.round(from) + '°'),
              value: formatReading(speed, 'm/s'),
            },
            { label: 'Gusts at 10 m', value: formatReading(reading(sample, 'wind_gusts_10m', hour), 'm/s') },
            { label: 'Air temperature', value: formatReading(reading(sample, 'temperature_2m', hour), '°C') },
            { label: 'Precipitation · 1 h', value: formatReading(reading(sample, 'precipitation', hour), 'mm') },
            { label: 'Pressure · sea level', value: formatReading(reading(sample, 'pressure_msl', hour), 'hPa', 0) },
            { label: 'Visibility', value: formatReading(visibility === null ? null : visibility / 1000, 'km') },
            { label: 'Feels like', value: formatReading(reading(sample, 'apparent_temperature', hour), '°C') },
            { label: 'Relative humidity', value: formatReading(reading(sample, 'relative_humidity_2m', hour), '%', 0) },
            { label: 'UV index', value: formatReading(reading(sample, 'uv_index', hour), '') },
            {
              label: 'Sunrise / sunset · PT',
              value: clock(sample.daily?.sunrise?.[day]) + ' / ' + clock(sample.daily?.sunset?.[day]),
            },
          ]}
        />
      )}
      {layer === 'radar' ? (
        <p className="text-xs leading-5 text-muted-foreground">
          <a href="https://www.rainviewer.com/" target="_blank" rel="noreferrer" className="underline">
            RainViewer
          </a>{' '}
          · Past radar observations. Blank areas can mean missing coverage.
        </p>
      ) : (
        layer !== 'off' && (
          <p className="text-xs leading-5 text-muted-foreground">
            <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="underline">
              Open-Meteo
            </a>{' '}
            · 5 days in Pacific time. Pin and nearby sample coordinates are sent for model forecasts. Winds can differ
            at flight height.
          </p>
        )
      )}
    </SidebarSection>
  )
}
