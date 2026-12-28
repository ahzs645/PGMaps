import type { FeatureCollection, MultiLineString, Point } from 'geojson'
import type { Corridor, Reading } from './princeGeorge'

export const layers = {
  roads: 'Highway volumes',
  city: 'City count locations',
  stations: 'Monitoring stations',
  surveys: 'Turning movement surveys',
  history: 'Historical counts',
}
export type Layer = keyof typeof layers
export type Area = 'pg' | 'bc'
export type Metric = 'annual' | 'summer'
export type TrafficRecord = {
  id: string
  title: string
  detail: string
  geometry?: MultiLineString | Point
  anchor: [number, number]
  url?: string
  link?: string
  readings?: Reading[]
  year?: number
  volume?: number
  category?: string
  station?: string
  stationUrl?: string
}

export const citySource =
  'https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Transportation_Infrastructure/FeatureServer/35'
const reports = 'https://prdoas6.pub-apps.th.gov.bc.ca'
export const pgBounds = [-123.03, 53.75, -122.47, 54.08] as const
export const pgCenter: [number, number] = [-122.755, 53.905]
export const bcBounds: [number, number, number, number] = [-132.3, 48.3, -114.5, 60.1]

export function inPG([lon, lat]: number[]) {
  const [w, s, e, n] = pgBounds
  return lon >= w && lon <= e && lat >= s && lat <= n
}

function stationUrl(id: string | number) {
  return reports + '/tig-public/Report.do?pdbSiteId=' + encodeURIComponent(id)
}

function segmentUrl(id: string) {
  return reports + '/tig-public/UTVSIdentify.do?SEGMENT_NUMBER=' + encodeURIComponent(id)
}

export function localRoads(segments: TrafficRecord[], corridors: Record<string, Corridor>): TrafficRecord[] {
  const byId = new Map(segments.map((segment) => [segment.id, segment.geometry]))
  return Object.entries(corridors).map(([id, corridor]) => ({
    id,
    title: 'Hwy ' + corridor.highway,
    station: corridor.station,
    stationUrl: stationUrl(corridor.reportId),
    detail: corridor.name,
    anchor: corridor.anchor,
    readings: corridor.readings,
    geometry: byId.get(id),
    url: segmentUrl(id),
    link: 'Segment report',
  }))
}

export function normalize(layer: Layer, input: unknown): TrafficRecord[] {
  const collection = input as FeatureCollection<Point | MultiLineString, Record<string, unknown>>
  if (!Array.isArray(collection?.features) || !collection.features.length) throw new Error('No traffic features')
  return collection.features.map(({ geometry, properties: p }): TrafficRecord => {
    const str = (field: string) => String(p[field] ?? '').trim()
    if (layer === 'roads') {
      if (geometry.type !== 'MultiLineString') throw new Error('Expected highway lines')
      const id = str('SEGMENT_NUMBER')
      const line = geometry.coordinates.reduce((a, b) => (b.length > a.length ? b : a))
      const [lng, lat] = line[Math.floor(line.length / 2)]
      return {
        id,
        geometry,
        anchor: [lng, lat],
        title: 'Segment ' + id,
        detail: str('DESCRIPTION'),
        url: segmentUrl(id),
        link: 'Segment report',
        // The rendering value is undated. Never pair it with a feature edit date.
        volume: typeof p.MAP_RENDERING_AADT === 'number' ? Math.round(p.MAP_RENDERING_AADT) : undefined,
      }
    }
    if (geometry.type !== 'Point') throw new Error('Expected traffic points')
    const [lng, lat] = geometry.coordinates
    const point = { geometry, anchor: [lng, lat] as [number, number] }
    switch (layer) {
      case 'city':
        return {
          ...point,
          id: str('gisuid'),
          title: str('StreetName1') + ' & ' + str('StreetName2'),
          detail: 'City count ID ' + str('CountID'),
          url: citySource,
          link: 'City layer',
        }
      case 'stations': {
        const reportId = str('PDB_SITE_ID')
        return {
          ...point,
          id: str('TMS_EXT_ID') + '-' + reportId,
          station: str('SITE_CODE'),
          title: str('SITE_CODE') + ' · ' + str('TMS_DESCRIPTION').replace(/^\d+;\s*/, ''),
          detail: str('DESCRIPTION') || str('TYPE_DESCRIPTION'),
          category: reportId ? str('TYPE_DESCRIPTION') + ' · Report ' + reportId : str('TYPE_DESCRIPTION'),
          url: reportId ? stationUrl(reportId) : undefined,
          link: 'Station report (PDF)',
        }
      }
      case 'surveys': {
        const id = str('SURVEY_ID')
        return {
          ...point,
          id,
          title: str('PRIMARY_ROAD_NAME') + ' & ' + str('SECONDARY_ROAD_NAME'),
          detail: str('START_DATE') + ' · ' + str('DURATION_TYPE_DESCRIPTION') + ' · #' + str('SURVEY_NUMBER'),
          category: str('SURVEY_TYPE_DESCRIPTION'),
          year: Number(str('START_DATE').slice(-4)),
          url: reports + '/tsg/jsp/main/DownloadData?submitbottom=Download&tsgCheckBox.1=' + encodeURIComponent(id),
          link: 'Download survey (ZIP)',
        }
      }
      case 'history': {
        const id = str('TMP_ID')
        return {
          ...point,
          id,
          title: str('ROAD_NAME') + ' · ' + id,
          detail: str('LOCATION_DESCRIPTION'),
          year: Number(p.LAST_YEAR),
          volume: typeof p.AADT === 'number' ? p.AADT : undefined,
          url: reports + '/tig-public/servlet/TIGReportGenerator?TMPIDS=' + encodeURIComponent(id),
          link: 'Historical report (PDF)',
        }
      }
    }
  })
}

export function scopeRows(data: TrafficRecord[], layer: Layer, area: Area, corridors: Record<string, Corridor>) {
  if (area === 'bc' || layer === 'city') return data
  if (layer === 'roads') return localRoads(data, corridors)
  return data.filter((row) => inPG(row.anchor))
}

export function recordsAtPoint(rows: TrafficRecord[], selected: TrafficRecord) {
  if (selected.geometry?.type !== 'Point') return []
  return rows.filter((r) => r.anchor[0] === selected.anchor[0] && r.anchor[1] === selected.anchor[1])
}

export function mapPoints(row: TrafficRecord): [number, number][] {
  if (row.geometry?.type !== 'MultiLineString') return [row.anchor]
  return row.geometry.coordinates.flat().map(([x, y]) => [x, y])
}

export function yearOptions(rows: TrafficRecord[]) {
  return Array.from(new Set(rows.flatMap((r) => r.readings?.map(([year]) => year) ?? (r.year ? [r.year] : [])))).sort(
    (a, b) => b - a,
  )
}

export function filterRows(rows: TrafficRecord[], query: string, year: number, metric: Metric) {
  const words = query.trim().toLowerCase().split(/\s+/)
  const result: TrafficRecord[] = []
  for (const row of rows) {
    const search = [row.title, row.detail, row.id, row.category, row.station].join(' ').toLowerCase()
    if (!words.every((word) => search.includes(word))) continue
    if (row.readings) {
      const index = metric === 'annual' ? 1 : 2
      const reading = row.readings
        .slice()
        .reverse()
        .find((r) => (!year || r[0] === year) && r[index] != null)
      if (reading) result.push({ ...row, year: reading[0], volume: reading[index] ?? undefined })
    } else if (!year || row.year === year) result.push(row)
  }
  return result.sort(
    (a, b) => (b.volume ?? -1) - (a.volume ?? -1) || (b.year ?? 0) - (a.year ?? 0) || a.title.localeCompare(b.title),
  )
}

export const bands = [
  { min: 0, label: 'Under 5,000', color: '#119c93' },
  { min: 5000, label: '5,000–9,999', color: '#1184c6' },
  { min: 10000, label: '10,000–14,999', color: '#3754cc' },
  { min: 15000, label: '15,000–19,999', color: '#843fc4' },
  { min: 20000, label: '20,000+', color: '#c52765' },
]
export const noVolume = '#8291a4'
export const pointColors = { city: '#087e85', stations: '#3955c6', surveys: '#a541a4' }
export function colorFor(layer: Layer, volume?: number) {
  if (layer !== 'roads' && layer !== 'history') return pointColors[layer]
  if (volume == null) return noVolume
  return bands.reduce((color, band) => (volume >= band.min ? band.color : color), noVolume)
}

// Keep report-only roads visible while preserving a monotone volume scale.
export function roadWidth(volume?: number) {
  return volume == null ? 1.8 : 2 + Math.min(12, Math.sqrt(volume / 25000) * 8)
}
