import { readCampusSite, siteToMap, stallLines } from '@/pages/dev-indoor-maps/campusSite'
import ground from '@/pages/dev-indoor-maps/campus-roads.json?raw'
import drawing from '@/pages/dev-indoor-maps/campus-site.json?raw'

/** The buildings `campusData` draws already, from the City's outline and the visitor. */
const drawn = new Set(['03', '04', '05', '06', '07', '08', '09', '10', '11', '14'])

/**
 * The web page's drawing of the grounds (`groundLook.ts`) with the lots' painted lines and the campus buildings that
 * the phone has no other outline for, which the ground would cover. As text, which is how the map takes it.
 */
export function campusGrounds() {
  const site = readCampusSite(JSON.parse(drawing))
  const { features } = JSON.parse(ground) as GeoJSON.FeatureCollection
  const kept = features.map(({ geometry, properties }) => ({
    type: 'Feature',
    properties: { kind: properties!.kind },
    geometry,
  }))
  const stalls = stallLines(site).features.map(({ geometry, properties }) => ({
    type: 'Feature',
    properties: { kind: 'stall', yellow: properties.yellow },
    geometry,
  }))
  const buildings = site.buildings
    .filter(({ id }) => !drawn.has(id))
    .map(({ parts }) => ({
      type: 'Feature',
      properties: { kind: 'building' },
      geometry: {
        type: 'MultiPolygon',
        coordinates: parts.map((part) => part.map((ring) => ring.map((at) => siteToMap(site, at)))),
      },
    }))
  return JSON.stringify({ type: 'FeatureCollection', features: [...kept, ...stalls, ...buildings] })
}
