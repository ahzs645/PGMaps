import { polygonParts } from '@pgmaps/geo-toolkit/calculations'
import { footprintPlan, localPoint, type BuildingChange } from '@pgmaps/geo-toolkit/planning'
import { scaleBarFor } from '@/components/ui/map-scale'
import { inventoryNote } from '../study'
import { styledBuildings } from '../style'
import type { Study, UrbanScenario } from '../types'

interface PlanRecord {
  id: string
  name: string
  change: BuildingChange
  color: string
  paths: string[]
  year?: number | null
}

/** Use one local origin and scale for both drawings. Whole footprints remain in the
 * source inventory, with clipping at the site's exterior and holes handled by SVG. */
export function footprintPlans(study: Study, scenario: UrbanScenario) {
  const { origin, width: spanX, depth: spanY } = footprintPlan(study.site)
  const units = 860 / Math.max(spanX, spanY)
  const width = Math.max(600, Math.round(spanX * units) + 140)
  const height = Math.max(500, Math.round(spanY * units) + 140)
  const bar = scaleBarFor(1 / units, width / 4)
  const round = (n: number) => Math.round(n * 100) / 100
  const path = (rings: GeoJSON.Position[][]) =>
    rings
      .map((ring) => {
        const points = ring.map(([lng, lat]) => {
          const [east, north] = localPoint(origin, [lng, lat])
          return `${round(width / 2 + east * units)},${round(height / 2 - north * units)}`
        })
        return `M${points.join(' ')}Z`
      })
      .join('')

  const existing = styledBuildings(study, scenario, true, 'change')
  const proposed = styledBuildings(study, scenario, false, 'change')
  const records = (data: GeoJSON.FeatureCollection): PlanRecord[] =>
    data.features
      .flatMap(({ geometry, properties }) => {
        if (!properties || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) return []
        const { id, name, change, color } = properties
        return [{ id, name, change, color, year: properties.year, paths: polygonParts(geometry).map(path) }]
      })
      .sort((a, b) => Number(a.change !== 'unchanged') - Number(b.change !== 'unchanged'))
  const before = records(existing.data)
  const after = records(proposed.data)
  // An edit may appear in both plans or move across the site boundary. Count its ID once.
  const unique = new Map([...before, ...after].map((item) => [item.id, item]))
  const legend =
    existing.legend.type === 'categories'
      ? existing.legend.items.map((item) => ({
          ...item,
          count: [...unique.values()].filter((record) => record.color === item.color).length,
        }))
      : []
  return {
    width,
    height,
    bar,
    site: path(study.site.coordinates),
    before,
    after,
    legend,
    source: inventoryNote(scenario),
  }
}

export type FootprintPlans = ReturnType<typeof footprintPlans>
