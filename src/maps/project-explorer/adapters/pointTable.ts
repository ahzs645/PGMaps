import { toCsv } from '@pgmaps/geo-toolkit/export'
import type { ResearchRecordsLocation } from './researchRecordsTypes'

export function measuredPoints(locations: ResearchRecordsLocation[], labels: Record<string, string>) {
  return locations.flatMap(({ id, name, coordinates, measurement }) =>
    measurement && coordinates
      ? [
          {
            id,
            name,
            group: measurement.group,
            category: measurement.category,
            status: labels[measurement.category],
            value: measurement.value,
            unit: measurement.unit,
            longitude: coordinates.lon,
            latitude: coordinates.lat,
          },
        ]
      : [],
  )
}

type Point = ReturnType<typeof measuredPoints>[number]
export type PointSort = 'name' | 'group' | 'value'

export function sortPoints(points: Point[], key: PointSort, descending: boolean) {
  return [...points].sort((a, b) => {
    const x = a[key],
      y = b[key]
    if (x === null || y === null) return Number(x === null) - Number(y === null)
    const result = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
    return result * (descending ? -1 : 1) || a.name.localeCompare(b.name)
  })
}

export function exportPoints(points: Point[], format: 'CSV' | 'JSON' | 'GeoJSON') {
  if (format === 'CSV')
    return toCsv(['id', 'name', 'group', 'category', 'status', 'value', 'unit', 'longitude', 'latitude'], points, {
      bom: true,
    })
  if (format === 'JSON') return JSON.stringify(points)
  return JSON.stringify({
    type: 'FeatureCollection',
    features: points.map(({ longitude, latitude, ...properties }) => ({
      type: 'Feature',
      properties,
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
    })),
  })
}
