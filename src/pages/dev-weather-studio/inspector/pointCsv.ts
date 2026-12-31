import { csvRows } from '@pgmaps/geo-toolkit/export'
import { ERA5_SOURCE, isDirectModel } from '../forecast/types'
import { ECCC_LICENCE } from './gridPoint'
import type { WeatherPoint } from './locations'
import { airLevelLabel, levelLabel, type PointHour, type PointSeries } from './measurements'

const columns: Readonly<Record<Exclude<keyof PointHour, 'time'>, string>> = {
  temperature: 'temperature_C',
  apparent: 'apparent_C',
  humidity: 'relative_humidity_percent',
  pressure: 'sea_level_pressure_hPa',
  pressureAnomaly: 'sea_level_pressure_anomaly_vs_ERA5_1990_2019_hPa',
  ivt: 'ivt_300_1000_hPa_kg_per_m_per_s',
  wind: 'wind_speed_kmh',
  direction: 'wind_from_deg',
  gust: 'surface_gust_kmh',
  precipitation: 'precipitation_mm',
  rain: 'rain_mm',
  snow: 'snowfall_cm',
  cloud: 'cloud_cover_percent',
  cape: 'cape_J_per_kg',
  freezing: 'freezing_level_m',
}

/** Export source units, full precision and all covered hours, including a longer comparison. */
export function pointCsv({ lat, lng }: WeatherPoint, series: PointSeries[]) {
  const hasAnomaly = series.some((set) => set.hours.some((hour) => Number.isFinite(hour.pressureAnomaly)))
  const hasIvt = series.some((set) => set.hours.some((hour) => Number.isFinite(hour.ivt)))
  const keys = (Object.keys(columns) as (keyof typeof columns)[]).filter(
    (key) => (key !== 'pressureAnomaly' || hasAnomaly) && (key !== 'ivt' || hasIvt),
  )
  return csvRows([
    [
      'source',
      'source_url',
      'license_url',
      'model',
      'sampling',
      'latitude',
      'longitude',
      'valid_utc',
      'wind_level',
      'temperature_level',
      'relative_humidity_level',
      'accumulation_hours',
      ...keys.map((key) => columns[key]),
      ...(hasAnomaly ? ['ERA5_1990_2019_mean_hPa', 'pressure_reference_url', 'pressure_reference_credit'] : []),
    ],
    ...series.flatMap((set) =>
      set.hours.map((hour) => [
        set.source,
        set.sourceUrl,
        set.model === 'hrdps_native' || set.model === 'hrdps_replay'
          ? ECCC_LICENCE
          : set.sourceUrl === 'https://open-meteo.com/'
            ? 'https://creativecommons.org/licenses/by/4.0/'
            : null,
        set.model,
        set.kind === 'grid' ? 'interpolated grid' : 'point rounded to 0.01 degrees',
        set.kind === 'grid' ? lat : lat.toFixed(2),
        set.kind === 'grid' ? lng : lng.toFixed(2),
        new Date(hour.time),
        levelLabel(set.level),
        Number.isFinite(hour.temperature) ? airLevelLabel(set, 'temperature') : null,
        Number.isFinite(hour.humidity) ? airLevelLabel(set, 'humidity') : null,
        isDirectModel(set.model) || set.model === 'hrdps_replay' ? null : set.accumulationHours,
        ...keys.map((key) => (Number.isFinite(hour[key]) ? hour[key] : null)),
        ...(hasAnomaly ? pressureReference(hour) : []),
      ]),
    ),
  ])
}

function pressureReference(hour: PointHour) {
  const baseline = hour.pressure - hour.pressureAnomaly
  return Number.isFinite(baseline)
    ? [baseline, ERA5_SOURCE, 'Contains modified Copernicus Climate Change Service information 2024']
    : [null, null, null]
}
