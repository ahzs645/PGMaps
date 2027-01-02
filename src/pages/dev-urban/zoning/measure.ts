import intersect from '@turf/intersect'
import { geometryBounds, polygonAreaMeters, polygonParts } from '@pgmaps/geo-toolkit/calculations'
import { buildingFloorCount, summarizeBuildings } from '@pgmaps/geo-toolkit/planning'
import { outlinesIn, type CitySheet } from '@/lib/pgCity'
import { intersectionAreaM2 } from '../study'
import type { Study, StudyBuilding } from '../types'

/** The part of the study area in one zone. */
export interface Portion {
  code: string
  areaM2: number
  parts: GeoJSON.Polygon[]
}

/** Zones covering more than 5 m² and 1% of the study area, largest first, as the municipal review counts them. */
export function zonePortions({ zones, origin }: Pick<CitySheet, 'zones' | 'origin'>, study: Study): Portion[] {
  const portions = new Map<string, Portion>()
  const latitude = (study.bounds[1] + study.bounds[3]) / 2
  for (const { item, geometry } of outlinesIn(zones, origin, study.bounds)) {
    const shared = intersect(
      { type: 'Feature', properties: {}, geometry },
      { type: 'Feature', properties: {}, geometry: study.site },
    )
    if (!shared) continue
    const portion = portions.get(item.code) ?? { code: item.code, areaM2: 0, parts: [] }
    portion.areaM2 += polygonAreaMeters(shared.geometry, latitude)
    portion.parts.push(
      ...polygonParts(shared.geometry).map((coordinates) => ({ type: 'Polygon' as const, coordinates })),
    )
    portions.set(item.code, portion)
  }
  return [...portions.values()]
    .filter(({ areaM2 }) => areaM2 > Math.max(5, study.areaM2 / 100))
    .sort((a, b) => b.areaM2 - a.areaM2)
}

/** The zone holding the most building footprint, which is the one worth checking; the largest when nothing is built. */
export function builtZone(portions: readonly Portion[], buildings: readonly StudyBuilding[]): string | null {
  let best = portions[0]?.code ?? null
  let most = 0
  for (const { code, parts } of portions) {
    let built = 0
    for (const { geometry, footprintM2 } of buildings)
      if (footprintM2 > 0) for (const part of parts) built += intersectionAreaM2(geometry, part)
    if (built > most) {
      most = built
      best = code
    }
  }
  return best
}

const round = (value: number) => Math.round(value * 100) / 100

/** What the drawn buildings say about a zone's limits. `partial` lists the figures some buildings have no data for. */
export function measure(buildings: readonly StudyBuilding[], study: Study, portion: Portion | null) {
  const inside = portion
    ? buildings.flatMap((building) => {
        const bounds = geometryBounds(building.geometry)
        const footprintM2 = bounds
          ? portion.parts.reduce((sum, part) => sum + intersectionAreaM2(building.geometry, part), 0)
          : 0
        return footprintM2 > 0 ? [{ ...building, footprintM2 }] : []
      })
    : buildings.filter(({ footprintM2 }) => footprintM2 > 0)
  const areaM2 = portion?.areaM2 ?? study.areaM2
  const summary = summarizeBuildings(inside, areaM2, study.floorHeightM)
  const floors = inside.map((building) => buildingFloorCount(building, study.floorHeightM) ?? 0)
  const unknownHeights = summary.count - summary.heightCount
  const numbers: Partial<Record<'height' | 'storeys' | 'coverage' | 'far' | 'gross', number>> = {}
  if (summary.count) {
    numbers.coverage = Math.min(100, round((summary.coverage ?? 0) * 100))
    if (summary.maxHeightM !== null) numbers.height = round(summary.maxHeightM)
    if (summary.missingFloors < summary.count) {
      numbers.storeys = Math.max(...floors)
      numbers.far = round(summary.far ?? 0)
      numbers.gross = round(summary.floorAreaM2)
    }
  }
  const partial: (keyof typeof numbers)[] = [
    ...(unknownHeights ? (['height'] as const) : []),
    ...(summary.missingFloors ? (['storeys', 'far', 'gross'] as const) : []),
  ]
  return { buildings: inside, areaM2, numbers, partial, unknownHeights, estimatedFloors: summary.estimatedFloors }
}
