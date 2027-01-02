import intersect from '@turf/intersect'
import { geometryBounds, polygonAreaMeters, polygonBounds, polygonBoxCoverage } from '@pgmaps/geo-toolkit/calculations'
import { createFootprintClipper } from '@pgmaps/geo-toolkit/planning'
import { CITY_OUTLINE, type BBox, type SiteBuilding, type Study, type UrbanScenario } from './types'

export function boundsPolygon([west, south, east, north]: BBox): GeoJSON.Polygon {
  return {
    type: 'Polygon',
    coordinates: [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ],
    ],
  }
}

export function intersectionAreaM2(
  geometry: SiteBuilding['geometry'],
  site: GeoJSON.Polygon,
  siteBounds = polygonBounds(site),
) {
  // Use the same longitude scale as site area, ground coverage and exported site models.
  const latitude = (siteBounds[1] + siteBounds[3]) / 2
  const coverage = polygonBoxCoverage(site, polygonBounds(geometry))
  if (coverage === 'inside') return polygonAreaMeters(geometry, latitude)
  if (coverage === 'outside') return 0
  const clipped = intersect(
    { type: 'Feature', properties: {}, geometry },
    { type: 'Feature', properties: {}, geometry: site },
  )
  return clipped ? polygonAreaMeters(clipped.geometry, latitude) : 0
}

export function buildingInSite(building: SiteBuilding, site: GeoJSON.Polygon) {
  return intersectionAreaM2(building.geometry, site) > 0
}

/** A scenario retains whole sources. Summaries change with the site, without clipping edits permanently. */
export function createStudy(
  { site, baseline, proposed, floorHeightM }: UrbanScenario,
  clip = createFootprintClipper(intersectionAreaM2),
): Study {
  return {
    site,
    bounds: geometryBounds(site)!,
    areaM2: polygonAreaMeters(site),
    baseline: clip(baseline, site),
    proposed: clip(proposed, site),
    floorHeightM,
  }
}

export function inventoryNote(scenario: UrbanScenario) {
  const source = scenario.baseline[0]?.source
  if (!source)
    return scenario.proposed.length
      ? 'Design only · The existing inventory is empty.'
      : 'Blank site · Place a block or draw a footprint to start.'
  if (source.startsWith('PG Maps LiDAR'))
    return 'UNBC · LiDAR roof candidates are unverified and can include parts of the same building.'
  if (source === CITY_OUTLINE)
    return 'Downtown · City building outlines and reported heights. Floors and years are unknown.'
  if (source.startsWith('City of Prince George'))
    return 'City civic facilities only. Year is the installation date. Heights and floors are unknown.'
  return `${source} · Only intersecting buildings count toward this site.`
}
