import { fmt, group, type Annual, type Fire, type Point, type Site } from '../model'

/** A BCWS polygon is a separate record. Several can have the same year and fire number. */
export type Perimeter = [
  year: number,
  objectId: number,
  code: string,
  cause: string,
  hectares: number,
  lng: number,
  lat: number,
  parts: number[][][],
]

/** A fire number alone can recur in another year. Do not merge matching
 * records or substitute one published area for the other. */
export function sameFire(year: number, code: string, fires: Fire[] | null, outlines: Perimeter[] | null) {
  if (fires)
    return fires.filter(([y, number]) => y === year && code === number).map((row) => ({ id: row[1], area: row[6] }))
  return (outlines ?? [])
    .filter(([y, , number]) => y === year && code === number)
    .map((row) => ({ id: String(row[1]), area: row[4] }))
}

/** Longitude and latitude delta pairs in 10⁻⁴ degrees, closing vertex omitted. */
function unpack(values: number[]): Point[] {
  let x = 0,
    y = 0
  const ring: Point[] = []
  for (let i = 0; i < values.length; i += 2) {
    x += values[i]
    y += values[i + 1]
    ring.push([x / 1e4, y / 1e4])
  }
  ring.push(ring[0])
  return ring
}

/** Build one source in year order so the frontmost perimeter is the most recent. */
export function perimeterSource(rows: Perimeter[]): GeoJSON.FeatureCollection<GeoJSON.MultiPolygon> {
  return {
    type: 'FeatureCollection',
    features: rows.map(([year, id, code, cause, area, , , parts]) => ({
      type: 'Feature',
      geometry: { type: 'MultiPolygon', coordinates: parts.map((part) => part.map(unpack)) },
      properties: { id: String(id), year, code, cause, area, tint: group(cause).tint },
    })),
  }
}

/** GeoJSON tile simplification can drop every small polygon at BC scale.
 * Keep one point per original perimeter in a separate, stable overview source.
 * The point was taken on the original shape before generalisation and rounding. */
export function locatorSource(small: Perimeter[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: small.map(([year, id, code, cause, area, lng, lat]) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lng, lat] },
      properties: { id: String(id), year, code, cause, area, tint: group(cause).tint },
    })),
  }
}

/** At tile zoom 8 the 2023 supplement retains every outline. Fade only
 * the locator strokes, then disable hit testing with the same zoom limit. */
export const locatorZoom = 8
export const locatorOpacity = ['interpolate', ['linear'], ['zoom'], 6.75, 0.96, locatorZoom, 0]

export function perimeterSites(records: Perimeter[], year: number): Site[] {
  return records
    .filter((row) => row[0] === year)
    .sort((a, b) => b[4] - a[4])
    .map<Site>(([, id, code, cause, hectares, lng, lat]) => ({
      id: String(id),
      name: code,
      at: [lng, lat],
      ...group(cause),
      reading: fmt(hectares) + ' ha',
      value: hectares,
      radius: 0,
      details: [
        ['Fire year', year],
        ['Reported cause', cause],
        ['Perimeter record', String(id)],
        ['Area source', 'BCWS register'],
        ['Location', hectares < 100 ? 'Ring marks location only' : 'Point inside original perimeter'],
        ['Extent', 'Simplified BCWS outline'],
      ],
    }))
}

export function perimeterSeries(records: Perimeter[], from: number, to: number, omitted: string[]): Annual[] {
  const series: Annual[] = Array.from({ length: to - from + 1 }, (_, i) => ({
    year: from + i,
    primary: null,
    secondary: null,
  }))
  for (const [year, , , cause, size] of records) {
    const entry = series[year - from]
    if (entry && !omitted.includes(cause)) entry.primary = (entry.primary ?? 0) + size
  }
  return series
}

export function perimeterFilter(year: number, omitted: string[], previous: boolean, overTen = false) {
  return [
    'all',
    ['>=', ['get', 'year'], previous ? year - 5 : year],
    ['<=', ['get', 'year'], year],
    ...(overTen ? [['>', ['get', 'area'], 10]] : []),
    ...omitted.map((cause) => ['!=', ['get', 'cause'], cause]),
  ]
}

export function perimeterPaint(year: number, omitted: string[], previous: boolean, overTen = false, light = false) {
  const active = ['==', ['get', 'year'], year]
  return {
    filter: perimeterFilter(year, omitted, previous, overTen),
    fillColor: ['case', active, ['get', 'tint'], light ? '#7c909c' : '#9bafba'],
    fillOpacity: ['interpolate', ['linear'], ['get', 'year'], year - 5, 0.09, year - 1, 0.31, year, 0.58],
    lineColor: ['case', active, ...(light ? ['#7a3b06', '#8496a3'] : ['#ffdf9a', '#a2adba'])],
    lineWidth: ['case', active, 1.3, 0.3],
  }
}
