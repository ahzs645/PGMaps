import { exposureLabel, type Profile } from './profile'

const scenarios = ['existing', 'proposed'] as const
type Scenario = (typeof scenarios)[number]

/** Export both scenarios. Map layers request one scenario and only draw the
 * below-roof portion of each known obstruction. */
export function sightlineFeatures(profile: Profile, selected?: Scenario) {
  const { points, lengthM, site, eyeM, targetM, pointAt } = profile
  const features: GeoJSON.Feature<GeoJSON.Point | GeoJSON.LineString>[] = points.map((point, i) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: point },
    properties: { kind: i === 0 ? 'observer' : 'target', height_m: i === 0 ? eyeM : targetM },
  }))
  function add(kind: string, fromM: number, toM: number, properties?: Record<string, unknown>) {
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [pointAt(fromM), pointAt(toM)] },
      properties: { kind, from_m: fromM, to_m: toM, ...properties },
    })
  }

  add('ray', 0, lengthM)
  for (const { fromM, toM } of site) add('in_site', fromM, toM)
  for (const scenario of selected ? [selected] : scenarios) {
    const result = profile[scenario]
    const attributes = (hit: (typeof result.hits)[number]) => ({
      scenario,
      building_id: hit.id,
      name: hit.name,
      height_m: hit.heightM,
      estimated: hit.estimated,
      unresolved_reason: hit.unknown,
    })
    for (const hit of result.hits) {
      if (hit.unknown) add('unresolved', hit.fromM, hit.toM, attributes(hit))
      else if (!selected) add('footprint', hit.fromM, hit.toM, attributes(hit))
    }
    for (const hit of result.hits) {
      if (hit.blocked) add('blocked', hit.blocked.fromM, hit.blocked.toM, attributes(hit))
    }
  }
  return { type: 'FeatureCollection' as const, features }
}

export function exportSightline(profile: Profile) {
  const { lengthM, headingDeg, eyeM, targetM, floorHeightM, inSiteM } = profile
  return {
    ...sightlineFeatures(profile),
    metadata: {
      method:
        'Straight section above flat ground. Includes mapped footprint interiors within the site. Excludes terrain, trees, external segments and point tangencies. Wall runs and exact roof contacts may be unresolved. Supplied heights take priority over floors multiplied by assumed floor height.',
      distance_m: lengthM,
      heading_deg_clockwise_from_north: headingDeg,
      in_site_m: inSiteM,
      eye_height_m: eyeM,
      target_height_m: targetM,
      floor_height_m: floorHeightM,
      results: scenarios.map((scenario) => {
        const result = profile[scenario]
        return {
          scenario,
          status: result.status,
          outcome: exposureLabel(result),
          records_crossed: result.crossed,
          heights_estimated: result.estimated,
          records_unresolved: result.unresolved,
          first_blocker_id: result.firstBlocker?.id ?? null,
          first_blocked_m: result.firstBlocker?.blocked?.fromM ?? null,
        }
      }),
    },
  }
}
