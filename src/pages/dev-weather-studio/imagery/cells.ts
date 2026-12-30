import type { FeatureCollection, MultiPolygon, Polygon, Point } from 'geojson'

// EUMETView's MSG RDT-CW layer exposes the same UTC scans via WMS (time
// dimension) and WFS (NWC SAF polygons, centres and cell properties).
const RDT = 'https://view.eumetsat.int/geoserver/wfs'
export const CELL_COLORS = {
  Growing: '#ff6955',
  Mature: '#ffcb55',
  Decaying: '#9cbdff',
  New: '#65f6cc',
  Other: '#eee8ff',
}
export type CellPhase = keyof typeof CELL_COLORS
export interface StormCell {
  id: string
  phase: CellPhase
  stage: string
  minimum: number | null
  mean: number | null
  pressure: number | null
  lon: number
  lat: number
}
export interface CellSet {
  cells: StormCell[]
  data: FeatureCollection<MultiPolygon | Polygon | Point, StormCell>
}

function valid(value: unknown, min: number, max: number) {
  return typeof value === 'number' && value >= min && value <= max ? value : null
}

function phaseOf(stage: string): CellPhase {
  switch (stage) {
    case 'Growing':
    case 'Mature':
    case 'Decaying':
      return stage
    case 'Triggering_from_split':
    case 'Triggering':
    case 'Initiation':
      return 'New'
    default:
      return 'Other'
  }
}

/** UTC, temperatures and growth phases come directly from the detection
 * product. Missing/sentinel attributes never enter sorting or map labels. */
export function readCells(time: number, raw: FeatureCollection): CellSet {
  const cells: StormCell[] = []
  const data: CellSet['data'] = { type: 'FeatureCollection', features: [] }
  for (const feature of raw.features) {
    const { properties: p, geometry } = feature
    if (!p || Date.parse(p.time) !== time || !['Polygon', 'MultiPolygon'].includes(geometry?.type)) continue
    if (!Array.isArray(p.point?.coordinates)) continue
    const [lon, lat] = p.point.coordinates
    if (valid(lon, -180, 180) === null || valid(lat, -90, 90) === null) continue
    const stage = typeof p.PhaseLife === 'string' ? p.PhaseLife : 'Unknown'
    const cell: StormCell = {
      id: String(feature.id ?? cells.length),
      phase: phaseOf(stage),
      stage: stage.replace(/_/g, ' '),
      minimum: valid(p.BTmin, -120, 60),
      mean: valid(p.BTmoy, -120, 60),
      pressure: valid(p.CTPressure, 1, 1100),
      lon,
      lat,
    }
    data.features.push(
      { type: 'Feature', properties: cell, geometry: geometry as Polygon | MultiPolygon },
      { type: 'Feature', properties: cell, geometry: { type: 'Point', coordinates: [lon, lat] } },
    )
    cells.push(cell)
  }
  if (raw.features.length && !cells.length) throw new Error('No matching detections for this time.')
  cells.sort((a, b) => (a.minimum ?? Infinity) - (b.minimum ?? Infinity))
  return { cells, data }
}

export async function fetchCells(time: number, signal: AbortSignal) {
  const filter = encodeURIComponent('time=' + new Date(time).toISOString().replace('.000Z', 'Z'))
  const url =
    RDT +
    '?service=WFS&version=2.0.0&request=GetFeature&typeNames=msg_fes%3Ardt&outputFormat=application%2Fjson&count=1500&srsName=EPSG%3A4326&CQL_FILTER=' +
    filter
  const data: FeatureCollection = { type: 'FeatureCollection', features: [] }
  for (let start = 0; start < 9000; start += 1500) {
    const response = await fetch(start === 0 ? url : url + '&startIndex=' + start, { signal })
    if (!response.ok) throw new Error('Meteosat cell request failed.')
    const batch = await response.json()
    if (batch?.type !== 'FeatureCollection' || !Array.isArray(batch.features))
      throw new Error('Could not read storm cells.')
    data.features.push(...batch.features)
    if (batch.features.length < 1500) return readCells(time, data)
  }
  throw new Error('Incomplete storm cell scan.')
}
