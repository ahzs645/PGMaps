import { FLOOD_POINT_BUCKETS } from '@/lib/mapApps/floodLegend'
import { BC_RFC_ARCGIS_ROOT, BC_RFC_SNOW_BASINS_URL } from '@/lib/studyArea/rfc'
import {
  floodModeLabel,
  readFloodStations,
  meetsFloodRisk,
  type FloodStationFeature,
  type FloodPointMode,
  type FloodRiskFilter,
  type FloodBasinCollection,
} from '@/maps/pgdata/floodData'
import type { Place } from '@/lib/mapApps/places'
import type { Reader } from './source'

function floodPlace({ geometry, properties: p }: FloodStationFeature): Place {
  const order = FLOOD_POINT_BUCKETS.findIndex((item) => item.test(p.riskScore))
  const bucket = FLOOD_POINT_BUCKETS[order]
  const forecast = p.mode !== 'current'
  return {
    title: p.name,
    layer: 'River stations',
    legendLabel: bucket.label,
    color: bucket.color,
    legendOrder: order,
    geometry,
    detail: [
      p.id.replace(/^(coffee|clever)-/, ''),
      'Source · BC River Forecast Centre · ' + floodModeLabel(p.mode),
      p.basin,
      'Reading · ' + p.reading,
      ...(forecast
        ? [
            'Observed return period · ' + p.observedReturnPeriod,
            'Return period · ' + p.forecastReturnPeriod + ' (forecast)',
            'Five-day maximum · ' + p.forecastMaximum,
          ]
        : ['Return period · ' + p.observedReturnPeriod, 'Mean annual discharge · ' + p.forecastMaximum]),
      (forecast ? 'Issued · ' : 'Updated · ') + p.updatedAt,
    ],
    facts: { flood: { mode: p.mode, score: p.riskScore, updated: p.updatedAt } },
  }
}

export const floodNote = (mode: FloodPointMode) =>
  'BC River Forecast Centre · ' + floodModeLabel(mode) + '. Check issue dates and official advisories.'

export async function floodMap(r: Pick<Reader, 'get' | 'signal'>, mode: FloodPointMode) {
  const stations = await readFloodStations((url) => r.get(url), mode, BC_RFC_ARCGIS_ROOT, r.signal)
  if (!stations.length) throw Error('No stations reported for ' + floodModeLabel(mode) + '.')
  return { places: stations.map(floodPlace), note: floodNote(mode) }
}

export function byFloodRisk(places: Place[], risk: FloodRiskFilter) {
  return risk === 'all' ? places : places.filter((p) => meetsFloodRisk(p.facts?.flood?.score ?? -1, risk))
}

export async function floodBasins(r: Pick<Reader, 'json'>) {
  const data = await r.json<FloodBasinCollection>(BC_RFC_SNOW_BASINS_URL)
  if (!data?.features?.length) throw Error('No snow basins available.')
  return data
}
