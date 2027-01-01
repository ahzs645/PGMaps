/**
 * The weather page's points: radar sites (ECCC's and the NEXRAD sites near BC), surface stations
 * coloured by temperature, and the places ECCC forecasts for. A click picks one for the sidebar.
 */
import { useMemo } from 'react'
import { MapCircleLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import type { CityForecast } from '@/lib/weather/cityForecasts'
import { ECCC_RADAR_SITES } from '@/lib/weather/ecccSites'
import { NEXRAD_SITES } from '@/lib/weather/nexrad'
import { compassPoint, OBSERVATION_UNITS, type Observation } from '@/lib/weather/observations'

/** Temperature colours, °C: cold blues through greens to warm reds; grey for a station without one. */
export const TEMPERATURE_STOPS: readonly [number, string][] = [
  [-30, '#6d28d9'],
  [-20, '#2563eb'],
  [-10, '#38bdf8'],
  [0, '#99f6e4'],
  [10, '#4ade80'],
  [20, '#facc15'],
  [30, '#dc2626'],
]
const NO_TEMPERATURE = '#9ca3af'

const TEMPERATURE_COLOUR = [
  'case',
  ['has', 'temperature'],
  ['interpolate', ['linear'], ['get', 'temperature'], ...TEMPERATURE_STOPS.flat()],
  NO_TEMPERATURE,
] as unknown as string

const SITE_COLOUR = ['match', ['get', 'network'], 'eccc', '#dc2626', '#2563eb'] as unknown as string

type Point = GeoJSON.Feature<GeoJSON.Point, Record<string, unknown>>
const point = (longitude: number, latitude: number, properties: Record<string, unknown>): Point => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [longitude, latitude] },
  properties,
})

const SITES: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    ...ECCC_RADAR_SITES.map((site) =>
      point(site.longitude, site.latitude, { id: `eccc:${site.id}`, network: 'eccc', code: site.id, name: site.name }),
    ),
    ...NEXRAD_SITES.map((site) =>
      point(site.longitude, site.latitude, {
        id: `nexrad:${site.id}`,
        network: 'nexrad',
        code: site.id,
        name: site.name,
      }),
    ),
  ],
}

const value = (observation: Observation, key: keyof typeof OBSERVATION_UNITS, digits = 0) => {
  const number = observation.values[key]
  return number === undefined ? null : `${number.toFixed(digits)} ${OBSERVATION_UNITS[key]}`
}

export function stationRows(observation: Observation): [string, string][] {
  const wind =
    observation.values.windSpeed === undefined
      ? null
      : `${observation.values.windDirection === undefined ? '' : `${compassPoint(observation.values.windDirection)} `}${value(observation, 'windSpeed')}${observation.values.windGust === undefined ? '' : `, gusts ${value(observation, 'windGust')}`}`
  const rows: [string, string | null][] = [
    ['Temperature', value(observation, 'temperature', 1)],
    ['Dew point', value(observation, 'dewPoint', 1)],
    ['Humidity', value(observation, 'humidity')],
    ['Wind', wind],
    ['Precipitation, past hour', value(observation, 'precipitation', 1)],
    ['Snow depth', value(observation, 'snowDepth')],
    ['Pressure (sea level)', value(observation, 'pressure', 1)],
  ]
  return rows.filter((row): row is [string, string] => row[1] !== null)
}

export interface WeatherPointsProps {
  sites: boolean
  /** `eccc:CASPG` or `nexrad:KATX`. */
  selectedSite: string | null
  onSite: (network: 'eccc' | 'nexrad', code: string) => void
  stations: Observation[] | null
  selectedStation: string | null
  onStation: (id: string) => void
  cities: CityForecast[] | null
  selectedCity: string | null
  onCity: (id: string) => void
}

export function WeatherPoints({
  sites,
  selectedSite,
  onSite,
  stations,
  selectedStation,
  onStation,
  cities,
  selectedCity,
  onCity,
}: WeatherPointsProps) {
  const stationData = useMemo<GeoJSON.FeatureCollection | null>(
    () =>
      stations && {
        type: 'FeatureCollection',
        features: stations.map((station) =>
          point(station.longitude, station.latitude, {
            id: station.id,
            name: station.name,
            time: station.time,
            ...(station.values.temperature === undefined ? {} : { temperature: station.values.temperature }),
          }),
        ),
      },
    [stations],
  )
  const stationById = useMemo(() => new Map((stations ?? []).map((station) => [station.id, station])), [stations])
  const cityData = useMemo<GeoJSON.FeatureCollection | null>(
    () =>
      cities && {
        type: 'FeatureCollection',
        features: cities.map((city) =>
          point(city.longitude, city.latitude, {
            id: city.id,
            name: city.name,
            condition: city.current?.condition ?? '',
            temperature: city.current?.temperature ?? undefined,
            warnings: city.warnings.length,
          }),
        ),
      },
    [cities],
  )

  return (
    <>
      {cityData && (
        <MapCircleLayer
          data={cityData}
          color="#ffffff"
          radius={4.5}
          strokeColor="#0f172a"
          strokeWidth={1.5}
          selectedId={selectedCity}
          onFeatureClick={(id) => onCity(id)}
          hoverHtml={(properties) =>
            mapTooltipHtml({
              title: String(properties.name ?? 'Forecast'),
              subtitle: 'ECCC city forecast',
              rows: [
                ['Now', String(properties.condition || 'not reported')],
                ...(typeof properties.temperature === 'number'
                  ? ([['Temperature', `${properties.temperature} °C`]] as [string, string][])
                  : []),
                ...(Number(properties.warnings) > 0
                  ? ([['Warnings', String(properties.warnings)]] as [string, string][])
                  : []),
              ],
              footer: 'Click for the forecast',
            })
          }
        />
      )}
      {stationData && (
        <MapCircleLayer
          data={stationData}
          color={TEMPERATURE_COLOUR}
          radius={5}
          strokeColor="#1f2937"
          strokeWidth={0.75}
          selectedId={selectedStation}
          onFeatureClick={(id) => onStation(id)}
          hoverHtml={(properties) => {
            const station = stationById.get(String(properties.id))
            return mapTooltipHtml({
              title: String(properties.name ?? 'Station'),
              subtitle: station ? `Observed ${new Date(station.time).toLocaleTimeString()}` : undefined,
              rows: station ? stationRows(station).slice(0, 4) : [],
            })
          }}
        />
      )}
      {sites && (
        <MapCircleLayer
          data={SITES}
          color={SITE_COLOUR}
          radius={6}
          opacity={0.95}
          strokeColor="#ffffff"
          strokeWidth={2}
          selectedId={selectedSite}
          onFeatureClick={(_id, _event, properties) =>
            onSite(properties.network === 'eccc' ? 'eccc' : 'nexrad', String(properties.code))
          }
          hoverHtml={(properties) =>
            mapTooltipHtml({
              title: `${String(properties.code)} · ${String(properties.name)}`,
              subtitle: properties.network === 'eccc' ? 'ECCC radar' : 'US NEXRAD radar',
              footer: properties.network === 'eccc' ? 'Click for its scan images' : 'Click to draw its scan on the map',
            })
          }
        />
      )}
    </>
  )
}
