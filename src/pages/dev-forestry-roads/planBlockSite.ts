import type { PlanBlock } from '@/components/forestry/PlanBlockOffer'
import { existingRoadQueryBounds } from './existingRoads'
import { importContextGeoJson } from './project'
import { distinctProjectName } from './roadLifecycle'
import type { Coordinate } from './types'

/** A proposal for Plan block access. A scheduled year is never a historical harvest date. */
export function planBlockSite(
  block: Pick<PlanBlock, 'name' | 'geometry' | 'schedule' | 'shape' | 'year'>,
  taken: string[],
) {
  const { name, geometry, schedule, shape, year } = block
  const parts = importContextGeoJson({
    type: 'Feature',
    id: 'plan-block',
    geometry,
    properties: {
      name,
      kind: 'harvest',
      sourceAttributes: { schedule, shape, proposedYear: year },
      harvestEvidence: {
        source: 'user',
        sourceId: 'plan-block',
        status: 'proposed',
        yearMethod: 'unknown',
        dataSource: `Block planning · ${schedule} · ${shape} · proposed for ${year}`,
      },
    },
  })
  const context = parts.map((part, index) => {
    const suffix = parts.length > 1 ? ` (part ${index + 1})` : ''
    return { ...part, name: name.slice(0, 200 - suffix.length) + suffix }
  })
  const points: Coordinate[] = context.flatMap(({ geometry }) =>
    geometry.type === 'Polygon' ? geometry.coordinates[0].map(([x, y]): Coordinate => [x, y]) : [],
  )
  // Cover the same neighbourhood that Plan block access searches for mapped roads.
  const bounds = existingRoadQueryBounds(points)
  const centre: Coordinate = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]
  return {
    context,
    bounds,
    centre,
    name: distinctProjectName(`${name} · ${year} · ${schedule}`.slice(0, 200).trim(), taken),
  }
}
