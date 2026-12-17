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
  if (url.includes('openmaps.gov.bc.ca') && body?.includes('GBA_RAILWAY_STRUCTURE_LINES_SP')) return 'rail'
  if (url.includes('openmaps.gov.bc.ca') && body?.includes('FWA_STREAM_NETWORKS_SP')) return 'fwa-segment'
  if (url.includes('openmaps.gov.bc.ca') && body?.includes('FWA_LAKES_POLY')) return 'lake'
  if (url.includes('openmaps.gov.bc.ca') && body?.includes('FWA_WETLANDS_POLY')) return 'wetland'
  if (url.includes('openmaps.gov.bc.ca') && body?.includes('FWA_MANMADE_WATERBODIES_POLY')) return 'man-made'
  if (url.includes('openmaps.gov.bc.ca') && body?.includes('FWA_RIVERS_POLY')) return 'river'
  return 'unknown'
}

export const CROSSING_ANSWERS: Record<string, unknown> = {
  index: INDEX_ANSWER,
  watershed: WATERSHED_ANSWER,
  slope: SLOPE_ANSWER,
  'road-atlas': ROAD_ATLAS_ANSWER,
  mot: MOT_ANSWER,
  pscis: PSCIS_ANSWER,
  rail: { type: 'FeatureCollection', features: [] },
  // The pond the training road crosses near Prince George (DataBC's WFS, 2026-12-17; no geometry asked).
  'fwa-segment': {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: null, properties: { WATERBODY_KEY: 329549259 } }],
  },
  lake: {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: null, properties: { AREA_HA: 0.127610368551461 } }],
  },
  wetland: { type: 'FeatureCollection', features: [] },
  'man-made': { type: 'FeatureCollection', features: [] },
  river: { type: 'FeatureCollection', features: [] },
}

/** Shaped as the snapshot's LCHL file (2026-12-17): codes are indexes into `codes`. */
export const CROSSINGS_GROUP = {
  fields: [
    'id',
    'lon',
    'lat',
    'crossing_source',
    'crossing_feature_type',
    'crossing_type_code',
    'crossing_subtype_code',
    'modelled_crossing_type_source',
    'barrier_status',
    'pscis_status',
    'blue_line_key',
    'downstream_route_measure',
    'stream_order',
    'gradient',
    'channel_width',
  ],
  codes: {
    barrier_status: ['BARRIER', 'PASSABLE', 'POTENTIAL', 'UNKNOWN'],
    crossing_feature_type: ['DAM', 'RAIL', 'ROAD, DEMOGRAPHIC', 'ROAD, RESOURCE/OTHER', 'TRAIL', 'WEIR'],
    crossing_source: ['CABD', 'MODELLED CROSSINGS', 'PSCIS', 'USER_CROSSINGS_MISC'],
    crossing_subtype_code: ['BRIDGE', 'ROUND'],
    crossing_type_code: ['CBS', 'OBS', 'OTHER'],
    modelled_crossing_type_source: ['FWA_STREAM_ORDER', 'MANUAL FIX'],
    pscis_status: ['ASSESSED'],
  },
  rows: [
    ['1009903810', -123.126437, 53.951808, 1, 3, 0, null, null, 2, null, 356002369, 122.4, 1, 0.069, null],
    ['1009903811', -123.1262, 53.95182, 1, 3, 1, null, 1, 1, null, 356002369, 140.0, 1, 0.01, 2.1],
    ['6274', -123.12, 53.9518, 2, 3, 0, 1, null, 0, 0, 356002369, 600, 1, 0.02, 0.91],
    ['1009901509', -122.937421, 53.913749, 1, 3, 0, null, null, 2, null, 356002785, 179.0, 1, 0.0863, null],
  ],
}
