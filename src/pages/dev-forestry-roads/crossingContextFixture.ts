/**
 * Answers shaped like the live services' at a crossing on blue line 356339599 near Prince George,
 * cut down for tests: `fwa_indexpoint`, `fwa_watershedatmeasure`, `fwa_slopealonginterval`, a road
 * atlas road with a bridge code, an open Ministry of Transportation bridge and a PSCIS assessment.
 */
export const CROSSING_POINT: [number, number] = [-122.7832, 53.9266]

export const INDEX_ANSWER = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-122.78321, 53.92661] },
      properties: { blue_line_key: 356339599, downstream_route_measure: 115.18, distance_to_stream: 0.82 },
    },
  ],
}

export const WATERSHED_ANSWER = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-122.79, 53.92],
            [-122.77, 53.92],
            [-122.77, 53.93],
            [-122.79, 53.93],
            [-122.79, 53.92],
          ],
        ],
      },
      properties: { wscode_ltree: '100.190442', area_ha: 120.17, refine_method: 'DEM' },
    },
  ],
}

export const SLOPE_ANSWER = [
  { idx: 1, downstream_measure: 115.2, downstream_z: 700, upstream_measure: 215.2, upstream_z: 703, gradient: 0.03 },
  { idx: 2, downstream_measure: 215.2, downstream_z: 703, upstream_measure: 315.2, upstream_z: 708, gradient: 0.05 },
]

/** A metre east of the point: within 15 m. */
const east = (m: number): [number, number] => [CROSSING_POINT[0] + m / 65_700, CROSSING_POINT[1]]

export const ROAD_ATLAS_ANSWER = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [east(3), [east(3)[0], CROSSING_POINT[1] + 0.001]] },
      properties: { transport_line_id: 2653076, transport_line_structure_code: 'B' },
    },
    {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [east(-4), [east(-4)[0], CROSSING_POINT[1] + 0.001]] },
      properties: { transport_line_id: 487504, transport_line_structure_code: null },
    },
  ],
}

export const MOT_ANSWER = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 'WHSE_IMAGERY_AND_BASE_MAPS.MOT_ROAD_STRUCTURE_SP.1',
      geometry: { type: 'LineString', coordinates: [east(-6), east(6)] },
      properties: { OBJECTID: 3352166, BMIS_STRUCTURE_TYPE: 'BRIDGE', BMIS_STRUCT_STATUS_TYPE_DESC: 'OPEN/IN USE' },
    },
    {
      type: 'Feature',
      id: 'WHSE_IMAGERY_AND_BASE_MAPS.MOT_ROAD_STRUCTURE_SP.2',
      geometry: { type: 'LineString', coordinates: [east(40), east(50)] },
      properties: { OBJECTID: 3352167, BMIS_STRUCTURE_TYPE: 'BRIDGE', BMIS_STRUCT_STATUS_TYPE_DESC: 'OPEN/IN USE' },
    },
  ],
}

export const PSCIS_ANSWER = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 'WHSE_FISH.PSCIS_ASSESSMENT_SVW.1',
      geometry: { type: 'Point', coordinates: east(8) },
      properties: {
        OBJECTID: 1,
        STREAM_CROSSING_ID: 197512,
        CURRENT_CROSSING_TYPE_CODE: 'CBS',
        CURRENT_CROSSING_SUBTYPE_CODE: 'ROUND',
      },
    },
  ],
}

/** Which service a URL or WFS request is for. */
export function crossingService(url: string, body?: string): string {
  if (url.includes('fwa_indexpoint')) return 'index'
  if (url.includes('fwa_watershedatmeasure')) return 'watershed'
  if (url.includes('fwa_slopealonginterval')) return 'slope'
  if (url.includes('transport_line')) return 'road-atlas'
  if (url.includes('openmaps.gov.bc.ca') && body?.includes('MOT_ROAD_STRUCTURE_SP')) return 'mot'
  if (url.includes('openmaps.gov.bc.ca') && body?.includes('PSCIS_ASSESSMENT_SVW')) return 'pscis'
  return 'unknown'
}

export const CROSSING_ANSWERS: Record<string, unknown> = {
  index: INDEX_ANSWER,
  watershed: WATERSHED_ANSWER,
  slope: SLOPE_ANSWER,
  'road-atlas': ROAD_ATLAS_ANSWER,
  mot: MOT_ANSWER,
  pscis: PSCIS_ANSWER,
}
