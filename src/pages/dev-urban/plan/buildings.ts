import { closeRing, measurementCanClose } from '@pgmaps/geo-toolkit/calculations'
import { buildingChange } from '@pgmaps/geo-toolkit/planning'
import type { LngLat, SiteBuilding, Study, UrbanScenario } from '../types'
import { readFootprint } from '../validation'

export function buildingRows(scenario: UrbanScenario, study: Study, baseline: boolean) {
  const before = new Map(scenario.baseline.map((building) => [building.id, building]))
  const after = new Map(scenario.proposed.map((building) => [building.id, building]))
  const originalsInSite = new Set(study.baseline.map(({ id }) => id))
  const visible = baseline ? study.baseline : [...study.proposed, ...study.baseline.filter(({ id }) => !after.has(id))]
  // Always edit whole scenario records. The study's clipped footprint is display data only.
  return visible.map(({ id, footprintM2 }) => {
    const original = before.get(id)
    const proposal = after.get(id)
    const building = baseline ? original! : (proposal ?? original!)
    return {
      building,
      original,
      originalInSite: originalsInSite.has(id),
      footprintM2,
      change: buildingChange(original, proposal),
    }
  })
}

export type BuildingRow = ReturnType<typeof buildingRows>[number]

export function withBuilding(scenario: UrbanScenario, building: SiteBuilding): UrbanScenario {
  const proposed = scenario.proposed.slice()
  const index = proposed.findIndex(({ id }) => id === building.id)
  if (index === -1) proposed.push(building)
  else proposed[index] = building
  return { ...scenario, proposed }
}

export function drawPolygon(points: LngLat[]) {
  if (!measurementCanClose(points)) throw new Error('Choose at least three corners.')
  // Check ring topology before attempting a site intersection.
  return readFootprint({ type: 'Polygon', coordinates: [closeRing(points)] })
}

export function designBuilding(
  scenario: UrbanScenario,
  geometry: SiteBuilding['geometry'],
  attributes: Pick<SiteBuilding, 'floors' | 'heightM' | 'use' | 'floorUses'>,
  copyOf?: string,
): SiteBuilding {
  const names = new Set(scenario.proposed.map(({ name }) => name))
  const base = copyOf ? `${copyOf.slice(0, 88)} copy` : 'Building'
  let number = 1
  while (names.has(`${base} ${number}`)) number++
  return {
    id: crypto.randomUUID(),
    name: `${base} ${number}`,
    geometry,
    floors: attributes.floors,
    heightM: attributes.heightM,
    use: attributes.use,
    ...(attributes.floorUses?.length ? { floorUses: attributes.floorUses.map((range) => ({ ...range })) } : {}),
    source: 'Design',
  }
}
