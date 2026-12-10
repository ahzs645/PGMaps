import type { GroundLayer } from '@/lib/legal/groundInstruments'

/** DRA road centrelines to identify a connection or crossing for review. */
export const pitRoadLayer: GroundLayer = {
  id: 'pit-roads',
  title: 'Digital Road Atlas road centrelines',
  typeName: 'pub:WHSE_BASEMAPPING.DRA_DGTL_ROAD_ATLAS_MPAR_SP',
  geometryField: 'GEOMETRY',
  key: 'DIGITAL_ROAD_ATLAS_LINE_ID',
  catalogue: 'https://catalogue.data.gov.bc.ca/dataset/bb060417-b6e6-4548-b837-f9060d94743e',
  fields: ['DIGITAL_ROAD_ATLAS_LINE_ID', 'ROAD_NAME_FULL', 'ROAD_CLASS', 'HIGHWAY_ROUTE_NUMBER'],
  geometry: 'line',
  near: { metres: 0, why: 'Measure the length of each mapped centreline inside the footprint.' },
  feature: {
    id: { label: 'Road segment', fields: ['DIGITAL_ROAD_ATLAS_LINE_ID'], fallback: 'DIGITAL_ROAD_ATLAS_LINE_ID' },
    name: ['ROAD_NAME_FULL', 'ROAD_CLASS'],
    details: [{ label: 'Highway route', field: 'HIGHWAY_ROUTE_NUMBER' }],
    identifiers: [{ label: 'DRA segment', field: 'DIGITAL_ROAD_ATLAS_LINE_ID' }],
  },
  date: null,
  dateNote:
    'The Digital Road Atlas shows the present road network. Check the road authority and designation on the review date.',
  context:
    'Named and classified road segments help locate the access point. Verify its status with the road authority.',
}
