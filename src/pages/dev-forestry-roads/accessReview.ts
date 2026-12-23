/**
 * Access review: from an end (a point or a planned block) back to the roads a new road could leave,
 * each compared by the route goals. A new road has to start on an existing road, so the end is the
 * fixed input and each start is a junction on an active mapped road. No DOM or network access.
 */
import { safeAnalyzeRoad } from './analysisResult'
import { blockLandings, nearestBlockEdge, steepestGrades } from './blockAccess'
import type { FsrConnectionTarget } from './fsrConnections'
import { nearestExistingRoadPoint, nearestRoadConnections, isActiveRoad } from './fsrNetwork'
import { searchHaulGrades } from './designStandards'
import { groundTrendTerrain } from './groundTrend'
import {
  junctionCandidates,
  junctionStartHeading,
  measureJunction,
  type JunctionOrientation,
} from './junctionOrientation'
import {
  compareRoutes,
  ROUTE_GOAL_MEASURES,
  ROUTE_GOALS,
  simplifyGuide,
  type RouteComparisonControl,
  type RouteComparisonInput,
  type RouteGoal,
  type RouteRow,
} from './routeComparison'
import { NoRouteError, suggestRoutes } from './routing'
import { alignmentLength } from './engine'
import { optimizeVerticalProfileAsync } from './verticalOptimizer'
import type { Alignment, ContextFeature, Coordinate, RoadTemplate } from './types'

import { accessReach } from './accessReach'
import type { SkidReachSummary } from './skidReach'

export { isActiveRoad } from './fsrNetwork'

/** Starts tried per review; each is a terrain search plus one comparison run per goal. */
export const MAX_ACCESS_STARTS = 4
/** Grades tried, in order, when nothing fits the limit. Past 20% is no truck road. */
const STEEPER_GRADES = [14, 16, 18, 20]
/** Colours per start, so every variant from one road shares its colour on the plan. */
export const ACCESS_START_COLORS = ['#2563eb', '#db2777', '#16a34a', '#9333ea']

export type AccessEnd = { kind: 'point'; coordinate: Coordinate } | { kind: 'block'; block: ContextFeature }
export type AccessStartMode =
  | { kind: 'nearest'; count: number }
  /** `ended`: start from roads whose permit has ended as well. */
  | { kind: 'mapped'; count: number; ended?: boolean }
  | { kind: 'road'; roadId: string }

/** Where a new road would leave an existing road (`target`) and where it ends (`landing`). */
export interface AccessStart {
  target: FsrConnectionTarget
  landing: Coordinate
}

export interface AccessRow extends RouteRow {
  startIndex: number
  start: AccessStart
  /**
   * Steepest sampled ground grades along the road with a loaded truck, which travels from the end
   * back to the junction: uphill is adverse for a loaded truck, downhill is adverse when empty.
   */
  loadedUphillPercent: number | null
  emptyUphillPercent: number | null
  /** Goals this road leads across every start, not only among its own road's variants. */
  overallBest: RouteGoal[]
  skidReach?: SkidReachSummary
  /**
   * With an orientation: the loaded truck's turn onto the host toward the destination (null where
   * the way there is unknown), and whether this start's junction was moved and its heading held.
   */
  junction?: { turnDeg: number | null; oriented: boolean; movedM: number }
}
export interface AccessAttempt {
  start: AccessStart
  error?: string
}
export interface AccessReview {
  rows: AccessRow[]
  attempts: AccessAttempt[]
  reachError?: string
}

/** The end's reference point: the clicked point, or the block's vertex centroid. */
export function accessEndPoint(end: AccessEnd): Coordinate {
  if (end.kind === 'point') return end.coordinate
  if (end.block.geometry.type !== 'Polygon') throw Error('Choose a block drawn or imported as an area.')
  const ring = end.block.geometry.coordinates[0]
  return [ring.reduce((sum, p) => sum + p[0], 0) / ring.length, ring.reduce((sum, p) => sum + p[1], 0) / ring.length]
}

/** The active road nearest a clicked point, within `withinM`, for "start from a road I pick". */
export function pickActiveRoad(at: Coordinate, context: ContextFeature[], withinM = 250): ContextFeature | null {
  let best: { road: ContextFeature; distanceM: number } | null = null
  for (const road of context) {
    if (!isActiveRoad(road)) continue
    const point = nearestExistingRoadPoint(at, road)
    if (point && point.distanceM <= withinM && (!best || point.distanceM < best.distanceM))
      best = { road, distanceM: point.distanceM }
  }
  return best?.road ?? null
}

/** Roads whose permit has ended, marked as such and let through beside the active ones. */
const withEnded = (context: ContextFeature[]) =>
  context.map((f) =>
    f.roadEvidence?.lifecycleStatus === 'RETIRED'
      ? {
          ...f,
          name: f.name + ' (permit ended)',
          roadEvidence: { ...f.roadEvidence, lifecycleStatus: undefined },
        }
      : f,
  )

/**
 * The starts to try. Nearest: the closest active FSR sections, each joined at its footpoint (for a
 * block, at the edge closest to that FSR). A picked road: one start, at the point of that road
 * closest to the end.
 */
export function accessStarts(end: AccessEnd, roads: ContextFeature[], mode: AccessStartMode): AccessStart[] {
  const context = mode.kind === 'mapped' && mode.ended ? withEnded(roads) : roads
  if (mode.kind === 'road') {
    const road = context.find((feature) => feature.id === mode.roadId)
    if (!road || road.kind !== 'existing-road') throw Error('The picked road is no longer in the project.')
    if (!isActiveRoad(road))
      throw Error(`${road.name} is closed or not active, or needs geometry or deactivation review. Pick another road.`)
    const first = nearestExistingRoadPoint(accessEndPoint(end), road)
    if (!first) throw Error(`${road.name} has no line to join.`)
    const landing = end.kind === 'point' ? end.coordinate : nearestBlockEdge(end.block, first.coordinate).coordinate
    const junction = nearestExistingRoadPoint(landing, road) ?? first
    return [{ target: { ...junction, featureId: road.id, name: road.name }, landing }]
  }
  const count = Math.max(1, Math.min(MAX_ACCESS_STARTS, Math.round(mode.count)))
  if (end.kind === 'block')
    return blockLandings(end.block, context, count, mode.kind === 'nearest' ? 'fsr' : 'mapped-roads')
  return nearestRoadConnections(end.coordinate, context, count, mode.kind === 'nearest').map((target) => ({
    target,
    landing: end.coordinate,
  }))
}

export interface AccessReviewInput extends Omit<RouteComparisonInput, 'base' | 'baseAnalysis'> {
  starts: AccessStart[]
  /** A harvest comparison also ranks the guide itself, so it needs a fitted profile. */
  fitGuideProfile?: boolean
  /** Whole block for a common interior end. Edge-only and point runs skip skid reach. */
  harvestBlock?: GeoJSON.Polygon
  /** Names the end in each road's name, e.g. "Block 3" or "Picked end". */
  endName: string
  template: RoadTemplate
  /** Places each junction along its host so loaded trucks turn out toward the haul destination. */
  orientation?: JunctionOrientation
}

/**
 * For each start, a terrain-cost route from the junction to the end is the corridor, and the route
 * goals are compared along it. Roads run from the junction (chainage 0) to the end. A start whose
 * route fails is reported in `attempts` rather than ending the review.
 */
export async function compareAccessRoutes(
  input: AccessReviewInput,
  control: RouteComparisonControl = {},
): Promise<AccessReview> {
  const { starts, endName, template, orientation, harvestBlock, fitGuideProfile, ...shared } = input
  if (!starts.length)
    throw Error(
      'No active FSR is loaded near this end. Load BC FSRs, import an FSR network, or start from a road you pick.',
    )
  const ground = groundTrendTerrain(shared.terrain, shared.options.groundWindowM ?? 0)
  // Roads run junction → end, and loaded trucks the other way, so any haul-direction grade limits
  // apply from the end back to the start.
  const standards = shared.analysisOptions?.gradeStandards
  const haul = shared.routeOptions.haulGrades
  const routeOptions = {
    ...shared.routeOptions,
    groundWindowM: shared.options.groundWindowM,
    haulGrades: searchHaulGrades(
      haul ? { ...haul, loadedDirection: 'end-to-start' } : null,
      shared.settings,
      standards?.loadedDirection === 'end-to-start' ? standards : undefined,
    ).haul,
  }
  /** Which grade would get through, so the planner can weigh it rather than only hear that there is no way. */
  const tooSteep = async (start: AccessStart) => {
    const limit = shared.settings.maxGradePercent
    for (const grade of STEEPER_GRADES.filter((g) => g > limit)) {
      control.onStep?.({ message: `${start.target.name}: trying ${grade}% grades…`, step: 0, total: 1 })
      await new Promise((resolve) => setTimeout(resolve))
      control.signal?.throwIfAborted()
      try {
        const settings = { ...shared.settings, maxGradePercent: grade }
        suggestRoutes(start.target.coordinate, start.landing, shared.terrain, settings, shared.context, {
          ...routeOptions,
          alternatives: 1,
        })
        return `Too steep at ${limit}%. A line fits the mapped ground at ${grade}%. Raise the grade limit to see it, or walk the ground for a gentler one.`
      } catch (error) {
        if (!(error instanceof NoRouteError)) break
      }
    }
    return `The search found no line from here, even at ${STEEPER_GRADES.at(-1)}%. It looks in long straight steps, so a road with switchbacks may still work. Peg one yourself, or try another road.`
  }
  const rows: AccessRow[] = []
  const attempts: AccessAttempt[] = []
  for (const [index, start] of starts.entries()) {
    if (control.signal?.aborted) throw new DOMException('Access review cancelled.', 'AbortError')
    if (start.target.distanceM < 2) {
      attempts.push({ start, error: 'The end already meets this road; inspect the junction instead.' })
      continue
    }
    try {
      // Oriented: junctions along the host, best first, each leaving at the heading that has loaded
      // trucks arrive turned toward the destination; the start's own junction is the fallback.
      const host = orientation && shared.context.find((feature) => feature.id === start.target.featureId)
      const tries =
        orientation && host?.geometry.type === 'LineString'
          ? junctionCandidates(
              start.landing,
              host.geometry.coordinates as Coordinate[],
              start.target,
              orientation.departureAt,
              orientation.rule,
            )
          : []
      let route: ReturnType<typeof suggestRoutes>['routes'][number] | null = null
      let junction = { at: start.target.coordinate, oriented: false, movedM: 0 }
      for (const at of tries) {
        try {
          route = suggestRoutes(at.coordinate, start.landing, shared.terrain, shared.settings, shared.context, {
            ...routeOptions,
            alternatives: 1,
            startHeading: junctionStartHeading(at),
          }).routes[0]
          junction = { at: at.coordinate, oriented: true, movedM: Math.abs(at.offsetM) }
          break
        } catch {
          // This junction cannot be left at its heading; try the next.
        }
      }
      route ??= suggestRoutes(start.target.coordinate, start.landing, shared.terrain, shared.settings, shared.context, {
        ...routeOptions,
        alternatives: 1,
      }).routes[0]
      const departure = orientation?.departureAt(junction.at) ?? null
      // Fresh ids each review, so roads added from two reviews never share one.
      const newId = shared.id ?? (() => `access-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`)
      const base: Alignment = {
        id: newId(),
        name: `${start.target.name} → ${endName}`,
        color: ACCESS_START_COLORS[index % ACCESS_START_COLORS.length],
        points: simplifyGuide(route.coordinates).map((coordinate) => ({
          id: newId(),
          coordinate,
          radiusM: 0,
        })),
        vertical: [],
        template: { ...template },
        overrides: [],
      }
      if (fitGuideProfile) {
        try {
          const fit = await optimizeVerticalProfileAsync(
            base,
            alignmentLength(base),
            shared.terrain,
            shared.settings,
            { context: shared.context, ...shared.analysisOptions, objective: 'total' },
            { signal: control.signal },
          )
          base.vertical = fit.vertical.map((p) => ({ ...p, id: newId() }))
        } catch (cause) {
          if (control.signal?.aborted) throw cause
          // A failed guide can still seed a fitted variant. The harvest gate
          // excludes an unfitted guide even if it wins a route goal.
        }
      }
      const baseAnalysis = safeAnalyzeRoad(
        base,
        shared.terrain,
        shared.settings,
        shared.context,
        shared.analysisOptions,
      )
      const comparison = await compareRoutes(
        { ...shared, routeOptions, base, baseAnalysis },
        {
          signal: control.signal,
          onStep: (progress) =>
            control.onStep?.({
              message: `${start.target.name} (${index + 1} of ${starts.length}): ${progress.message}`,
              step: index * 100 + Math.round((100 * progress.step) / Math.max(1, progress.total)),
              total: starts.length * 100,
            }),
        },
      )
      const before = rows.length
      for (const row of comparison.rows) {
        if (!row.alignment) continue
        // The start's own terrain-cost route is a variant too when it already leads a goal: the
        // comparison then adds no other road for that goal.
        if (row.goal === 'current') {
          if (!comparison.currentLeads.length) continue
          row.best = [...comparison.currentLeads]
          row.label = ROUTE_GOALS.filter((goal) => comparison.currentLeads.includes(goal.id))
            .map((goal) => goal.label)
            .join(' · ')
        }
        // A loaded truck runs from the end back to the junction, against the road's chainage.
        const grades = row.coordinates.length > 1 ? steepestGrades([...row.coordinates].reverse(), ground) : null
        const alignment = {
          ...row.alignment,
          name: `${start.target.name} → ${endName} · ${row.label}`.slice(0, 200),
        }
        rows.push({
          ...row,
          id: `${index}:${row.id}`,
          alignment,
          startIndex: index,
          start: junction.oriented ? { ...start, target: { ...start.target, coordinate: junction.at } } : start,
          loadedUphillPercent: grades?.uphill ?? null,
          emptyUphillPercent: grades?.downhill ?? null,
          overallBest: [],
          ...(orientation && {
            junction: {
              // Trucks arrive at the junction along the road's first stretch, driven backwards.
              turnDeg:
                departure === null || row.coordinates.length < 2
                  ? null
                  : (measureJunction([...row.coordinates].reverse(), departure, orientation.rule)?.turnDeg ?? null),
              oriented: junction.oriented,
              movedM: junction.movedM,
            },
          }),
        })
      }
      // Every goal failed for this start: say why rather than leave it empty.
      const failed = comparison.rows.find((row) => !row.alignment)?.blockers[0]
      attempts.push(rows.length > before ? { start } : { start, error: failed ?? 'No road from here met the limits.' })
    } catch (error) {
      if (control.signal?.aborted) throw error
      attempts.push({
        start,
        error:
          error instanceof NoRouteError && !routeOptions.haulGrades
            ? await tooSteep(start)
            : error instanceof Error
              ? error.message
              : 'Route search failed.',
      })
    }
  }
  // The overall leader of each goal, judged the way one comparison judges its own roads.
  const usable = rows.filter((row) => !row.blockers.length && row.totalCost !== null)
  for (const goal of shared.options.goals) {
    const measure = ROUTE_GOAL_MEASURES[goal]
    const leader = usable
      .filter((row) => measure(row) !== null)
      .sort((a, b) => measure(a)! - measure(b)! || a.totalCost! - b.totalCost!)[0]
    leader?.overallBest.push(goal)
  }
  if (harvestBlock && rows.length) {
    try {
      const summaries = await accessReach(
        {
          routes: rows,
          block: harvestBlock,
          ground,
          context: shared.context,
          resolutionM: shared.resolutionM,
          ...shared.gridAt(starts[0].landing),
        },
        control.signal,
      )
      rows.forEach((row, i) => {
        row.skidReach = summaries[i]
      })
    } catch (error) {
      if (control.signal?.aborted) throw error
      return { rows, attempts, reachError: error instanceof Error ? error.message : 'Skid reach unavailable.' }
    }
  }
  return { rows, attempts }
}

/**
 * The same road driven the other way: points reversed, profile controls and widenings measured from
 * the other end, and left and right swapped, since the left side becomes the right.
 */
export function reverseAlignment(alignment: Alignment): Alignment {
  const length = alignmentLength(alignment)
  const swap = <T extends object>(values: T): T => {
    const next = { ...values } as Record<string, unknown>
    for (const key of Object.keys(values)) {
      if (!key.startsWith('left')) continue
      const other = `right${key.slice(4)}`
      next[key] = (values as Record<string, unknown>)[other]
      next[other] = (values as Record<string, unknown>)[key]
      if (next[key] === undefined) delete next[key]
      if (next[other] === undefined) delete next[other]
    }
    return next as T
  }
  return {
    ...alignment,
    points: [...alignment.points].reverse(),
    vertical: [...alignment.vertical]
      .reverse()
      .map((point) => ({ ...point, chainage: Math.max(0, length - point.chainage) })),
    overrides: alignment.overrides.map((range) => ({
      ...range,
      start: Math.max(0, length - range.end),
      end: Math.max(0, length - range.start),
      side: range.side === 'left' ? 'right' : range.side === 'right' ? 'left' : range.side,
    })),
    template: swap(alignment.template),
  }
}

/** Where an access review started from when its end is an existing road's endpoint. */
export interface AccessOrigin {
  alignmentId: string
  alignmentName: string
  endpoint: 'start' | 'end'
  coordinate: Coordinate
}

/**
 * A chosen variant as an FSR connector: it runs from the road's endpoint to the junction, the way
 * the connector always has, and records where it was meant to meet the FSR.
 */
export function accessConnector(
  row: AccessRow,
  origin: AccessOrigin,
  networkScope: string,
  preference: 'nearest' | 'chosen',
): Alignment {
  if (!row.alignment) throw Error('This variant has no designed road.')
  const road = reverseAlignment(row.alignment)
  const target = row.start.target
  road.points = road.points.map((point, i, all) =>
    i === 0
      ? { ...point, coordinate: origin.coordinate }
      : i === all.length - 1
        ? { ...point, coordinate: target.coordinate }
        : point,
  )
  road.name = `${origin.alignmentName} → ${target.name} · FSR connection`.slice(0, 200)
  road.fsrConnection = {
    targetFeatureId: target.featureId,
    targetName: target.name,
    targetCoordinate: target.coordinate,
    originCoordinate: origin.coordinate,
    originAlignmentId: origin.alignmentId,
    endpoint: origin.endpoint,
    preference,
    networkScope: networkScope.slice(0, 2000) || 'The loaded project road network was searched.',
    straightLineDistanceM: Math.min(100000, target.distanceM),
    routeLengthM: Math.min(100000, row.lengthM ?? alignmentLength(road)),
    searchCost: Math.max(0, row.totalCost ?? 0),
  }
  return road
}
