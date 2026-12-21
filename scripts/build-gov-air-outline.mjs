// Derive the dashboard's small overview graphic from the same Province of B.C.
// air zones it displays. Run from the repository root when the zones change.
import { readFileSync, writeFileSync } from 'node:fs'
import { area, polygon, simplify } from '@turf/turf'
import polygonClipping from 'polygon-clipping'

const source = 'vendor/bcdatamapper/datascrapers/air/output/bc/caaqs-2022-2024-air-zones.geojson'
const { features } = JSON.parse(readFileSync(source, 'utf8'))
const polygons = polygonClipping.union(...features.map((zone) => zone.geometry.coordinates))

// At zoom 4, 150 km² on the coast covers about 17 pixels. Smaller islands
// merge into the mainland stroke. Ignore interior seams between the air zones.
const parts = polygons
  .map(([ring]) => polygon([ring]))
  .filter((part) => area(part) >= 150_000_000)
  .map((part) => simplify(part, { tolerance: 0.01, highQuality: true }).geometry.coordinates)
// Repair any intersections made by simplifying adjacent shorelines.
const coordinates = polygonClipping
  .union(...parts)
  .map(([ring]) => [ring.map(([x, y]) => [Number(x.toFixed(4)), Number(y.toFixed(4))])])
const outline = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { id: 'bc', source: 'Province of British Columbia, CAAQS air zones 2022–2024' },
      geometry: { type: 'MultiPolygon', coordinates },
    },
  ],
}
writeFileSync('src/pages/dev-gov-air/bc-overview.geojson', JSON.stringify(outline) + '\n')
