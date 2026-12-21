import { buildRoadNetwork, roadNetworkInputs, shortestRoadNetworkPath, type RoadNetworkPath } from './roadNetwork'
import type { TotalCostPlanning } from './fullCostPlanning'
import type { ContextFeature, Coordinate } from './types'

export interface HarvestExit {
  loaded: RoadNetworkPath | null
  empty: RoadNetworkPath | null
  failures: string[]
  unknowns: string[]
}

/** Pin both attachments to reviewed roads. A map crossing, or a routable one-way trip, is insufficient. */
export function traceHarvestExit(
  context: ContextFeature[],
  plan: TotalCostPlanning,
  roadId: string,
  coordinate: Coordinate,
): HarvestExit {
  const result: HarvestExit = { loaded: null, empty: null, failures: [], unknowns: [] }
  const { outlet, outletRoadId, networkPolicy } = plan
  const graph = buildRoadNetwork(roadNetworkInputs(context), networkPolicy, [
    { id: 'entry', coordinate, roadId },
    ...(outlet ? [{ id: 'exit', coordinate: outlet, ...(outletRoadId ? { roadId: outletRoadId } : {}) }] : []),
  ])
  const excluded = graph.excludedRoads.filter((r) => r.roadId === roadId || r.roadId === outletRoadId)
  for (const road of excluded)
    result.failures.push(road.name + ' — ' + road.reasons.join(' ') + ' Review this section in Existing roads.')
  if (!outlet) result.failures.push('No haul outlet. Set a destination on the reviewed network.')
  for (const a of graph.attachments.values()) {
    if (!a.nodeId)
      result.failures.push(
        (a.id === 'entry' ? 'Junction' : 'Outlet') +
          ' — ' +
          (a.reason ?? 'No connection.') +
          ' Check the road ID, level and snap tolerance.',
      )
  }
  if (result.failures.length) return result
  const options = { objective: 'distance' as const, allowUnpricedCosts: true, distanceRatePerM: 0 }
  const loaded = shortestRoadNetworkPath(graph, 'entry', 'exit', options)
  const empty = shortestRoadNetworkPath(graph, 'exit', 'entry', { ...options, paidCostItemIds: loaded?.costItemIds })
  result.loaded = loaded
  result.empty = empty
  if (!loaded || !empty) {
    result.failures.push(
      'No continuous ' +
        (!loaded ? 'loaded' : 'return') +
        ' route. Review directions, connecting sections and documented junctions.',
    )
    for (const road of graph.excludedRoads.slice(0, 3))
      result.failures.push('Excluded — ' + road.name + ' · ' + road.reasons.join(' '))
  }
  for (const path of [loaded, empty])
    if (path) {
      result.unknowns.push(...path.warnings)
      if (path.junctionGapM + path.attachmentDistanceM > 0.05)
        result.unknowns.push('Check the gap at a snapped network connection on site.')
    }
  result.unknowns = [...new Set(result.unknowns)]
  return result
}
