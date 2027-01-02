import { CONSTRAINTS } from './model'
import type { Assessment } from './overlay'

export const limitations =
  'Advisory planning areas only. They do not establish current hazards, safety or permit requirements. Confirm with the City of Prince George.'

export function constraintReport(result: Assessment) {
  const source = CONSTRAINTS[result.layer]
  const features: GeoJSON.Feature<GeoJSON.MultiPolygon>[] = []
  const add = (kind: string, geometry: GeoJSON.MultiPolygon, areaM2: number, properties?: Record<string, unknown>) =>
    features.push({ type: 'Feature', geometry, properties: { kind, area_m2: areaM2, ...properties } })
  add('assessed_site', result.assessed, result.assessedM2)
  if (result.mask) add('planning_overlap', result.mask, result.mappedM2, { layer: source.label })
  const inventories = (['existing', 'proposed'] as const).map((scenario) => {
    const records = result[scenario]
    for (const hit of records?.hits ?? []) {
      add('footprint_overlap', hit.geometry, hit.areaM2, { scenario, building_id: hit.id, name: hit.name })
    }
    return {
      scenario,
      assessed_records: records?.eligible ?? null,
      intersecting_records: records?.hits.length ?? null,
    }
  })
  return {
    type: 'FeatureCollection' as const,
    features,
    metadata: {
      source: `City of Prince George · Official Community Plan 2025 · ${source.label}`,
      local_snapshot: source.source,
      source_layer: `https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Official_Community_Plan_2025/FeatureServer/${source.layer}`,
      assessment_boundary:
        'BC Geographic Warehouse, ABMS_MUNICIPALITIES_SP, City of Prince George (38). Local simplified boundary, 3 m tolerance.',
      method:
        'Intersect the site with the municipality, then the union of mapped areas. Measure in local metres at the site centre latitude. Count each mapped footprint with a positive-area intersection once per scenario. Footprint areas may overlap. Null counts indicate unavailable measurements.',
      limitations:
        limitations +
        ' Outside the assessed portion, coverage is unknown. A zero indicates no mapped intersection in the snapshot.',
      coverage: result.coverage,
      site_area_m2: result.totalM2,
      assessed_area_m2: result.assessedM2,
      overlap_m2: result.mappedM2,
      share_of_assessed_area: result.share,
      share_of_site: result.coverage === 'full' ? result.share : null,
      inventories,
    },
  }
}
