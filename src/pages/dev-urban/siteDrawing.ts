import { boundsCenter, polygonParts } from '@pgmaps/geo-toolkit/calculations'
import { toDxf, toKml, type DxfEntity } from '@pgmaps/geo-toolkit/export'
import { localPoint } from '@pgmaps/geo-toolkit/planning'
import { buildingFeatures, planStreets, streetFeatures, studioFeatures } from './project'
import type { StreetProfile } from './street/profile'
import { CITY_OUTLINE, type Study, type UrbanScenario } from './types'

/** Keep the same geographic features and source fields as the GeoJSON export. */
export function siteKml(study: Study, scenario: UrbanScenario, street: StreetProfile, baseline: boolean): string {
  return toKml(studioFeatures(study, scenario, street, baseline), {
    name: `PG Maps Urban studio · ${baseline ? 'Existing' : 'Proposed'} site`,
    placemarkName({ properties }) {
      if (properties?.studioLayer === 'study') return 'Site boundary'
      if (properties?.studioLayer === 'street-band')
        return `Street ${properties.segment} · ${properties.name} · ${properties.label}`
    },
  })
}

/** Keep the DXF plan, OBJ model and terrain preview on the same local grid. */
export function siteGeometry(study: Study, scenario: UrbanScenario, street: StreetProfile, baseline: boolean) {
  const centre = boundsCenter(study.site)!
  const [west, south] = study.bounds
  const [x0, y0] = localPoint(centre, [west, south])
  const project = (ring: GeoJSON.Position[]) =>
    ring.map(([lng, lat]): [number, number] => {
      const [x, y] = localPoint(centre, [lng, lat])
      return [x - x0, y - y0]
    })
  const origin = [
    `WGS84 origin (longitude, latitude): ${west}, ${south}`,
    `Horizontal scale at latitude ${centre[1]} degrees. Neighbourhood approximation.`,
  ]
  const buildings = buildingFeatures(study, scenario, baseline)
  const credits: string[] = []
  if (buildings.some(({ properties }) => properties.source.startsWith('PG Maps LiDAR')))
    credits.push('Province of British Columbia · LiDAR. Roof candidates are unverified and may be building parts.')
  const city = buildings.filter(({ properties }) => properties.source.startsWith('City of Prince George'))
  if (city.length)
    credits.push(
      'City of Prince George · Open Data.' +
        (city.every(({ properties }) => properties.source === CITY_OUTLINE) ? '' : ' Civic facilities only.'),
    )
  const bands = baseline ? [] : streetFeatures(scenario, street).features
  return { project, origin, buildings, credits, bands }
}

export function siteDxf(study: Study, scenario: UrbanScenario, street: StreetProfile, baseline: boolean): string {
  const { project, origin, buildings, credits, bands } = siteGeometry(study, scenario, street, baseline)
  const entities: DxfEntity[] = []
  function outlines(layer: string, rings: GeoJSON.Position[][]) {
    rings.forEach((ring, i) => {
      entities.push({ layer: i ? layer + '_HOLES' : layer, points: project(ring), closed: true })
    })
  }
  outlines('SITE', study.site.coordinates)
  for (const { geometry, properties } of buildings) {
    const layer = baseline ? 'BUILDING_EXISTING' : 'BUILDING_' + properties.change
    for (const part of polygonParts(geometry)) outlines(layer, part)
  }
  if (!baseline) {
    planStreets(scenario, street).forEach(({ corridor }, i) => {
      entities.push({ layer: `STREET_${i + 1}_CENTRELINE`, points: project(corridor) })
    })
    for (const { geometry, properties } of bands) {
      outlines(`STREET_${properties?.segment ?? 1}_BANDS`, geometry.coordinates)
    }
  }
  return toDxf(entities, {
    comments: [
      `PG Maps Urban studio - ${baseline ? 'Existing' : 'Proposed'} site plan`,
      'Local metres. X east, Y north. Whole intersecting footprints. Inner rings use separate HOLES layers.',
      ...origin,
      ...credits.map((credit) => credit.replace('·', '-')),
    ],
  })
}
