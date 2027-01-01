import { csvRows } from '@pgmaps/geo-toolkit/export'
import { createFootprintClipper, summarizeBuildings } from '@pgmaps/geo-toolkit/planning'
import { createStudy, intersectionAreaM2 } from '../study'
import type { UrbanScenario } from '../types'
import type { ComparisonArea } from './areas'
import { comparisonRows, densityRow } from './report'

export interface AreaInput {
  scenario: UrbanScenario
  sites: (ComparisonArea & { current: boolean })[]
}

/** Reclip the full, live inventories. The current study has already dropped
 * out-of-bounds buildings, so it is not a source for other areas. */
export function compareAreas({ scenario, sites }: AreaInput) {
  const clip = createFootprintClipper(intersectionAreaM2)
  return sites.map((area) => {
    const { areaM2, floorHeightM, baseline, proposed } = createStudy({ ...scenario, site: area.site }, clip)
    const a = summarizeBuildings(baseline, areaM2, floorHeightM)
    const b = summarizeBuildings(proposed, areaM2, floorHeightM)
    return {
      ...area,
      areaM2,
      floorHeightM,
      existingMissing: a.missingFloors,
      proposedMissing: b.missingFloors,
      metrics: [...comparisonRows(a, b), densityRow(a, b, areaM2)],
    }
  })
}
export type AreaReport = ReturnType<typeof compareAreas>

export function areasCsv(report: AreaReport) {
  return csvRows(
    [
      [
        'Area',
        'Current',
        'Area (m²)',
        'Floor height (m)',
        'Existing missing floors',
        'Proposed missing floors',
        'Indicator',
        'Unit',
        'Existing',
        'Proposed',
        'Change',
        'Method',
      ],
      ...report.flatMap((area) =>
        area.metrics.map(({ label, unit, existing, proposed, change, method }) => [
          area.name,
          area.current ? 'yes' : 'no',
          area.areaM2,
          area.floorHeightM,
          area.existingMissing,
          area.proposedMissing,
          label,
          unit,
          existing,
          proposed,
          change,
          method,
        ]),
      ),
    ],
    { bom: true },
  )
}

export function areasGeoJson(report: AreaReport): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  return {
    type: 'FeatureCollection',
    features: report.map(({ site, name, current, areaM2, floorHeightM, existingMissing, proposedMissing, metrics }) => {
      const properties: Record<string, string | boolean | number | null> = {
        name,
        current,
        area_m2: areaM2,
        floor_height_m: floorHeightM,
        existing_missing_floors: existingMissing,
        proposed_missing_floors: proposedMissing,
      }
      for (const { label, unit, existing, proposed, change } of metrics) {
        const key = label.toLowerCase().replace(/ /g, '_') + (unit === 'm²' ? '_m2' : '')
        properties['existing_' + key] = existing
        properties['proposed_' + key] = proposed
        properties['change_' + key] = change
      }
      return { type: 'Feature', geometry: site, properties }
    }),
  }
}
