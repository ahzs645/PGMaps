import { nearestBlockEdge } from './blockAccess'
import { investigationCoordinates, isAccessInvestigation } from './investigationWorkspace'
import type { Alignment, ContextFeature, Coordinate, RoadProject } from './types'

/** A full-cost plan needs its candidate, connected network and physical supply/destination locations visible. */
export function roadPlanFitCoordinates(
  project: RoadProject,
  target: 'roads' | 'active',
  active: Alignment,
): Coordinate[] {
  if (isAccessInvestigation(project)) return investigationCoordinates(project)
  // With no road yet the alignment is a hidden placeholder that says nothing about the site: frame the blocks the
  // road is for, or else what was loaded. A returned tenure road can run for tens of kilometres past the block.
  // With nothing loaded either, nothing is returned and the plan frames the terrain (`PlanView.tsx`): the
  // placeholder's few hundred metres zoomed a new 3 km project in to one corner of it.
  if (project.designPlaceholderId) {
    const blocks = project.context.flatMap((feature) =>
      feature.kind === 'harvest' && feature.geometry.type === 'Polygon'
        ? feature.geometry.coordinates[0].map(([x, y]) => [x, y] as Coordinate)
        : [],
    )
    return blocks.length ? blocks : investigationCoordinates(project)
  }
  const roads = target === 'active' ? [active] : project.alignments
  const coordinates = roads.flatMap((alignment) => alignment.points.map((point) => point.coordinate))
  // A block a road reaches is part of the picture: fit the whole block, not just the landing.
  coordinates.push(...reachedBlockCoordinates(project.context, roads))
  if (target === 'roads' && project.accessHistory) {
    const history = project.accessHistory
    const selected = history.paths.find((path) => path.id === history.selectedPathId)
    if (selected) {
      coordinates.push(...selected.coordinates)
      const block = project.context.find((feature) => feature.id === selected.blockId && feature.kind === 'harvest')
      if (block?.geometry.type === 'Polygon')
        coordinates.push(...block.geometry.coordinates[0].map(([x, y]) => [x, y] as Coordinate))
    }
    coordinates.push(...history.anchors.map((anchor) => anchor.coordinate))
    coordinates.push(...history.structures.map((structure) => structure.coordinate))
  }
  if (target === 'active' || !project.totalCostPlanning) return coordinates
  for (const feature of project.context)
    if (feature.kind === 'existing-road' && feature.geometry.type === 'LineString')
      coordinates.push(...feature.geometry.coordinates.map((point) => [point[0], point[1]] as Coordinate))
  const planning = project.totalCostPlanning
  if (planning.outlet) coordinates.push(planning.outlet)
  for (const source of planning.sources) if (source.entrance) coordinates.push(source.entrance)
  return coordinates
}

/** Harvest blocks an alignment starts or ends within REACHED_BLOCK_M of, as their outer-ring coordinates. */
export function reachedBlockCoordinates(context: ContextFeature[], roads: Alignment[]): Coordinate[] {
  const ends = roads.flatMap((road) =>
    road.points.length ? [road.points[0].coordinate, road.points[road.points.length - 1].coordinate] : [],
  )
  return context
    .filter(
      (feature) =>
        feature.kind === 'harvest' &&
        feature.geometry.type === 'Polygon' &&
        ends.some((end) => nearestBlockEdge(feature, end).distanceM <= REACHED_BLOCK_M),
    )
    .flatMap((block) => (block.geometry as GeoJSON.Polygon).coordinates[0].map(([x, y]) => [x, y] as Coordinate))
}
const REACHED_BLOCK_M = 25
