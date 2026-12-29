import { projectCurrency } from './costPlaces/projectLocation'
import { planningCost } from './foundRoadSearch'
import { validRoadLine, validRoadWidth, type PlanRoad } from '@/lib/forestry/planRoad'
import { LOCAL_PLANE_EPSG } from '@/lib/geo/projectedCrs'
import type { PlanBlock } from '@/components/forestry/PlanBlockOffer'
import type { PlanDesign } from '@/components/forestry/PlanLink'
import { unreviewedRoadEvidence } from './existingRoadEvidence'
import { existingRoadQueryBounds } from './existingRoads'
import { importContextGeoJson } from './project'
import { ROUTE_GOALS } from './routeComparison'
import { ROAD_SCENARIOS } from './scenarios'
import { distinctProjectName } from './roadLifecycle'
import { awaitingFirstRoad, isAccessInvestigation } from './investigationWorkspace'
import type { Coordinate, RoadAnalysis, RoadProject, RoadStation } from './types'

type Proposal = Pick<PlanBlock, 'name' | 'geometry' | 'schedule' | 'shape' | 'year' | 'nearestRoad'>

const PLAN_ROAD = 'plan-road'
/** The road the plan sent along, which stands in until the tenure records round the block are read. */
export const isPlanRoad = (feature: RoadProject['context'][number]) => feature.roadEvidence?.sourceId === PLAN_ROAD

/** A proposal for Plan block access. A scheduled year is never a historical harvest date. */
export function planBlockSite(block: Proposal, taken: string[]) {
  const { name, geometry, schedule, shape, year, nearestRoad } = block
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
  const road = nearestRoad
    ? importContextGeoJson({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: nearestRoad.line },
        properties: {
          name: nearestRoad.name.slice(0, 200),
          kind: 'existing-road',
          roadEvidence: { ...unreviewedRoadEvidence(), sourceId: PLAN_ROAD },
        },
      }).map((feature) => ({ ...feature, id: PLAN_ROAD }))
    : []
  return {
    context: [...context, ...road],
    bounds,
    centre,
    name: distinctProjectName(`${name} · ${year} · ${schedule}`.slice(0, 200).trim(), taken),
  }
}

/** Every proposed part (including holes) must still describe the offered block. */
export function roadSiteMatches(block: Proposal, context: RoadProject['context']): boolean {
  const parts = context.filter((f) => f.harvestEvidence?.sourceId === 'plan-block')
  const polygons = block.geometry.type === 'Polygon' ? [block.geometry.coordinates] : block.geometry.coordinates
  return (
    parts.length === polygons.length &&
    parts.every((part, i) => {
      if (
        part.kind !== 'harvest' ||
        part.geometry.type !== 'Polygon' ||
        part.harvestEvidence?.status !== 'proposed' ||
        part.attributes?.schedule !== block.schedule ||
        part.attributes?.shape !== block.shape ||
        part.attributes?.proposedYear !== block.year
      )
        return false
      const rings = polygons[i]
      // Road context keeps the two geographic ordinates, dropping optional GeoJSON heights.
      return (
        part.geometry.coordinates.length === rings.length &&
        part.geometry.coordinates.every(
          (ring, j) =>
            ring.length === rings[j].length && ring.every(([x, y], k) => x === rings[j][k][0] && y === rings[j][k][1]),
        )
      )
    })
  )
}

const tenth = (n: number) => Math.round(n * 10) / 10

/**
 * The mean ground width of the design, cut top to fill toe, and its mean cleared width, weighted by
 * length. Nothing when less than half the road has complete sections: a part does not speak for the whole.
 */
export function designWidths(
  stations: readonly Pick<
    RoadStation,
    'chainage' | 'complete' | 'leftDaylightM' | 'rightDaylightM' | 'clearingWidthM'
  >[],
  length: number,
): Pick<PlanRoad, 'width' | 'widthFrom' | 'clearing'> {
  let measured = 0
  let road = 0
  let cleared = 0
  const across = (s: (typeof stations)[number]) =>
    s.complete && s.leftDaylightM !== null && s.rightDaylightM !== null ? s.leftDaylightM + s.rightDaylightM : null
  for (let i = 1; i < stations.length; i++) {
    const [a, b] = [stations[i - 1], stations[i]]
    const [from, to] = [across(a), across(b)]
    const run = b.chainage - a.chainage
    if (from === null || to === null || !(run > 0)) continue
    measured += run
    road += (run * (from + to)) / 2
    cleared += (run * ((a.clearingWidthM ?? from) + (b.clearingWidthM ?? to))) / 2
  }
  if (!measured || measured < length / 2) return {}
  const width = tenth(road / measured)
  const clearing = tenth(cleared / measured)
  if (!validRoadWidth(width)) return {}
  return { width, widthFrom: 'design', ...(validRoadWidth(clearing) ? { clearing } : {}) }
}

/** A compared route is named for every goal it won, which tells options apart but says nothing once one is chosen. */
function chosenName(name: string) {
  const goals = ROUTE_GOALS.map((g) => g.label)
  const parts = name.trim().split(' · ')
  while (parts.length > 1 && goals.includes(parts[parts.length - 1])) parts.pop()
  return parts.join(' · ')
}

/** The estimate to hand over. A part of the road, or work in another currency, does not speak for the whole. */
function designCost(
  project: RoadProject,
  { estimatedCost, completeLength, length }: { estimatedCost?: number; completeLength?: number; length: number },
): Pick<PlanRoad, 'cost'> {
  const road = project.alignments.find((a) => a.id === project.activeAlignmentId)
  if (!road || road.mappedRoad || !estimatedCost || !(completeLength! >= length * 0.9995)) return {}
  if (projectCurrency(project.costLocation) !== 'CAD') return {}
  const { build, drainage } = planningCost(road, estimatedCost)
  return { cost: { build: Math.round(build), ...(drainage ? { drainage: Math.round(drainage.amount) } : {}) } }
}

/** Share the fitted centreline of the committed alignment, never a sketch or the placeholder. */
export function planRoute(
  project: RoadProject,
  name: string,
  analysis: Pick<RoadAnalysis, 'centerline' | 'length' | 'invalidInput' | 'stations'> &
    Partial<Pick<RoadAnalysis, 'estimatedCost' | 'completeLength'>>,
): PlanRoad | undefined {
  if (
    awaitingFirstRoad(project) ||
    isAccessInvestigation(project) ||
    project.terrain.epsg === LOCAL_PLANE_EPSG ||
    project.terrain.localPlane ||
    analysis.invalidInput ||
    !Number.isFinite(analysis.length) ||
    analysis.length <= 0 ||
    !name.trim() ||
    name.length > 200 ||
    !project.name.trim() ||
    project.name.length > 200
  )
    return
  const geometry = { type: 'LineString' as const, coordinates: analysis.centerline }
  if (!validRoadLine(geometry)) return
  return {
    name: chosenName(name),
    project: project.name.trim(),
    geometry: { type: 'LineString', coordinates: analysis.centerline.map(([lng, lat]) => [lng, lat]) },
    ...designWidths(analysis.stations, analysis.length),
    ...designCost(project, analysis),
  }
}

/** What a project started here can add to a forestry plan: the active route and the blocks proposed beside it.
 * Harvested blocks are history, a block that came from the plan is already in it, and an example is nobody's plan. */
export function planDesign(project: RoadProject, road: PlanRoad | undefined): PlanDesign | null {
  if (project.terrain.epsg === LOCAL_PLANE_EPSG || project.terrain.localPlane) return null
  if (ROAD_SCENARIOS.some((s) => s.name === project.name)) return null
  const blocks = project.context.flatMap((f) =>
    f.kind === 'harvest' &&
    f.geometry.type === 'Polygon' &&
    f.harvestEvidence?.status === 'proposed' &&
    f.harvestEvidence.sourceId !== 'plan-block'
      ? [
          {
            name: f.name.slice(0, 200),
            geometry: {
              type: 'Polygon' as const,
              coordinates: f.geometry.coordinates.map((ring) => ring.map(([lng, lat]) => [lng, lat])),
            },
          },
        ]
      : [],
  )
  return road || blocks.length ? { source: `Road design · ${project.name}`.slice(0, 200), road, blocks } : null
}
