import area from '@turf/area'
import { boundsFor, type Place } from '@/lib/mapApps/places'
import { regions, boundaryDirectory, type AreaLevel } from '@/lib/mapApps/boundaries'
import {
  EV_AREA_PAINT,
  evDensityFill,
  evScope,
  type EvChargingFeature,
  type EvRegion,
  type EvChargingSummaryStats,
} from '@/maps/pgdata/evChargingModel'

export function evRegions(features: GeoJSON.Feature[], level: AreaLevel): EvRegion[] {
  const fields = regions[level]
  return features.flatMap(({ geometry, properties }) => {
    if (!properties || !(geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon')) return []
    const bounds = boundsFor(geometry)
    if (!bounds) return []
    const feature: EvRegion['feature'] = { type: 'Feature', geometry, properties: {} }
    const supplied = Number(properties.areaKm2 ?? properties.areaSqKm)
    const areaKm2 = supplied > 0 && Number.isFinite(supplied) ? supplied : area(feature) / 1e6
    const code = String(properties[fields.id])
    return [{ code, name: String(properties[fields.name] ?? code), feature, bounds, areaKm2 }]
  })
}

const format = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
export const evTotals = (v: EvChargingSummaryStats) =>
  format(v.stationCount) +
  ' stations · ' +
  format(v.totalPorts) +
  ' reported ports · ' +
  format(v.level2Ports) +
  ' Level 2 · ' +
  format(v.dcFastPorts) +
  ' DC fast'

export function evOverlay(boundaries: EvRegion[], level: AreaLevel, places: Place[]) {
  const rows = new Map<EvChargingFeature, Place>()
  for (const p of places) {
    const c = p.facts?.charger
    if (!c || p.geometry?.type !== 'Point') continue
    rows.set(
      { type: 'Feature', geometry: p.geometry, properties: { network: c.network, level2: c.level2, dcFast: c.fast } },
      p,
    )
  }
  const { stations, stats, data, max } = evScope([...rows.keys()], boundaries)
  if (!data) return
  const areas: Place[] = data.features.map(({ geometry, properties: v }, row) => {
    v.row = row
    return {
      geometry,
      title: v.boundaryName,
      layer: regions[level].label,
      detail: [
        evTotals(v),
        v.densityPer1000Km2 === null ? 'Area unavailable' : format(v.densityPer1000Km2) + ' stations per 1,000 km²',
        'Level 2 stations · ' + format(v.level2StationCount),
        'DC fast stations · ' + format(v.dcFastStationCount),
        'DC fast share of ports · ' + format(v.dcFastPortPercent) + '%',
        'Share of matching stations · ' + format(v.stationSharePercent) + '%',
        ...(v.topNetworkCount ? ['Leading network · ' + v.topNetwork + ' (' + format(v.topNetworkCount) + ')'] : []),
        ...(v.areaKm2 ? ['Area · ' + format(v.areaKm2) + ' km²'] : []),
        'Boundary · ' + v.code,
      ],
    }
  })
  return {
    areas,
    data,
    max,
    paint: { ...EV_AREA_PAINT, fill: evDensityFill(max) },
    note: evTotals(stats) + ' · Darker blue means more stations per 1,000 km². Tap an area for details.',
    stats,
    results: stations.features.map((f) => rows.get(f)!),
  }
}

export function evAreaLink(url: string, level: AreaLevel) {
  const page = new URL(url)
  const selected = boundaryDirectory.find((v) => v.level === level)
  if (selected) {
    page.searchParams.set('evBoundaries', '1')
    page.searchParams.set('evLevel', level)
    page.searchParams.set('evSrc', selected.source.value)
  }
  return page.toString()
}
