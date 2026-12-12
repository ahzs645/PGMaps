import type { AccessRow } from './accessReview'
import { checkConnector } from './connectorChecks'
import { distance } from './engine'
import { nearestExistingRoadPoint } from './fsrNetwork'
import type { TotalCostPlanning } from './fullCostPlanning'
import type { ServiceInput } from './harvestService'
import { bearingDeg } from './haulDestination'
import { measureJunction, type JunctionRule } from './junctionOrientation'
import {
  alignmentJunctionRoad,
  analyzeJunctionTurn,
  contextJunctionRoad,
  findRoadJunctions,
  isJunctionError,
} from './junctionTurn'
import { profileSightDistance, TRUCK_EYE_HEIGHT_M } from './sightDistance'
import type { ContextFeature, Coordinate, VehicleCheck } from './types'

export interface HarvestInput extends ServiceInput {
  network: TotalCostPlanning
  vehicle: VehicleCheck
  rule: JunctionRule
  alternatives: Coordinate[]
}

export function departure(line: Coordinate[]) {
  const next = line.find((p) => distance(line[0], p) > 1)
  return next ? bearingDeg(line[0], next) : null
}

/** A vertical sight screen on both host approaches. Only surveyed Z in the
 * project's datum can establish a vertical match. Bare terrain is a proxy. */
export function reviewJunction(
  input: HarvestInput,
  row: AccessRow,
  host: ContextFeature,
  out: Coordinate[],
  back: Coordinate[],
) {
  const { search, plan, network, vehicle } = input
  const failures = [...row.blockers],
    unknowns: string[] = [],
    facts: string[] = []
  const alignment = row.alignment!
  const at = row.start.target.coordinate
  const checked = checkConnector({
    alignment,
    terrain: search.terrain,
    settings: search.settings,
    context: search.context,
    referenceSurfaces: search.analysisOptions?.referenceSurfaces,
    verticalReference: search.analysisOptions?.verticalReference,
    options: { ...network.connectorChecks, loadedDirection: 'end-to-start' },
    terrainResolutionM: search.resolutionM,
    expectedStart: at,
    expectedEnd: row.start.landing,
  })
  failures.push(...checked.failures.map((f) => f.message))
  for (const issue of checked.unknowns) {
    // Only a known coarse source may be accepted explicitly for reconnaissance.
    // An uncomputed check, unapproved crossing or missing profile cannot be priced away.
    if (issue.code === 'coarse-terrain') unknowns.push(issue.message)
    else failures.push(issue.message)
  }
  if (alignment.vertical.length < 2) failures.push('Fit an independent formation profile before comparing this branch.')
  const road = contextJunctionRoad(host)
  const foot = nearestExistingRoadPoint(at, host)
  if (!road || !foot || host.geometry.type !== 'LineString' || foot.distanceM > 0.05)
    throw Error('Resnap the branch to its intended host.')
  const line = host.geometry.coordinates
  const i = foot.segmentIndex,
    a = line[i],
    b = line[i + 1]
  const datum =
    !!host.referenceVerticalDatum && host.referenceVerticalDatum === search.analysisOptions?.verticalReference
  const z = datum && Number.isFinite(a[2]) && Number.isFinite(b[2]) ? a[2] + foot.fraction * (b[2] - a[2]) : null
  const startZ = checked.analysis?.stations[0]?.designElevation
  if (z === null || startZ == null)
    unknowns.push(
      'Vertical match unknown. Supply surveyed host elevations in the project datum and check the grade break.',
    )
  else {
    const delta = Math.abs(z - startZ)
    facts.push('Vertical difference ' + delta.toFixed(2) + ' m')
    if (delta > plan.matchM) failures.push('Match the formation to the surveyed host within ' + plan.matchM + ' m.')
  }
  const sight = Math.ceil(plan.sightM)
  for (const [side, points] of [
    ['back', line.slice(0, i + 1).reverse()],
    ['ahead', line.slice(i + 1)],
  ] as const) {
    const levels = [z ?? search.terrain.elevationAt(...at)]
    let prev: number[] = z === null ? at : [...at, z],
      along = 0
    for (const p of points) {
      const len = distance(prev as Coordinate, p as Coordinate)
      while (levels.length <= sight && levels.length <= along + len) {
        const f = (levels.length - along) / len
        levels.push(
          datum && Number.isFinite(prev[2]) && Number.isFinite(p[2])
            ? prev[2] + f * (p[2] - prev[2])
            : search.terrain.elevationAt(prev[0] + f * (p[0] - prev[0]), prev[1] + f * (p[1] - prev[1])),
        )
      }
      along += len
      prev = p
      if (levels.length > sight) break
    }
    const view = profileSightDistance(levels, 1, 0, 1, {
      eyeHeightM: TRUCK_EYE_HEIGHT_M,
      objectHeightM: 1.3,
      maxM: sight,
    })
    facts.push('Sight ' + side + ' ' + view.availableM + ' m')
    if (view.limitedBy === 'surface')
      failures.push('Host crest obscures the ' + side + ' approach. Move the junction or revise the profile.')
    else if (view.limitedBy !== 'clear') unknowns.push('Extend the host survey ' + side + ' to verify sight distance.')
    const step = Math.min(15, levels.length - 1)
    if (step > 0 && Number.isFinite(levels[step] + levels[0])) {
      const slope = (100 * (levels[step] - levels[0])) / step
      facts.push('Host ' + side + ' ' + slope.toFixed(1) + '%')
      if (Math.abs(slope) > search.settings.maxGradePercent)
        failures.push('Host approach exceeds the project grade. Check surveyed grades or move the junction.')
    } else unknowns.push('Survey the host approach grades.')
  }
  const found = findRoadJunctions(alignmentJunctionRoad(alignment), [road], plan.hostWidthM / 2).junctions.find(
    (j) => distance(j.coordinate, at) < 1,
  )
  if (!found) unknowns.push('Check the junction geometry and host width.')
  else {
    if (plan.flareM > 0)
      unknowns.push('Survey the corner flare footprint, clearing and excavation. Only its entered allowance is priced.')
    if (found.widthAssumed)
      unknowns.push('Measure the host formation. The turn screen assumes ' + plan.hostWidthM + ' m.')
    for (const [kind, line] of [
      ['out', out],
      ['in', [...back].reverse()],
    ] as const) {
      const direction = departure(line)
      if (direction === null) {
        unknowns.push('Check travel direction at the outlet.')
        continue
      }
      const turn = measureJunction([...row.coordinates].reverse(), direction, input.rule)
      if (turn?.state === 'sharp')
        failures.push('Move the tie-in. The ' + kind + ' turn exceeds ' + input.rule.maxTurnDeg + '°.')
      if (turn) facts.push('Turn ' + kind + ' ' + Math.round(turn.turnDeg) + '°')
      const rad = (direction * Math.PI) / 180
      const similarity = (id: string) => {
        const arm = found.arms.find((a) => a.id === id)!
        return arm.direction[0] * Math.sin(rad) + arm.direction[1] * Math.cos(rad)
      }
      const move = found.movements
        .filter((m) => m.kind === kind)
        .sort((a, b) => similarity(kind === 'out' ? b.to : b.from) - similarity(kind === 'out' ? a.to : a.from))[0]
      if (!move || similarity(kind === 'out' ? move.to : move.from) < 0.5) {
        unknowns.push('Confirm the correct host arm for the ' + kind + ' turn.')
        continue
      }
      const sweep = analyzeJunctionTurn({ arms: found.arms, flareRadiusM: plan.flareM }, move.from, move.to, {
        vehicle: vehicle.vehicle,
        clearanceM: vehicle.clearanceM,
        steerRadiusM: plan.radiusM,
      })
      if (isJunctionError(sweep)) failures.push(sweep.error + ' Check the truck radius and tangent lengths.')
      else if (!sweep.fits)
        failures.push(
          'Truck cannot turn ' +
            kind +
            ' within the formation. ' +
            (sweep.lockExceeded
              ? 'Increase steer radius to suit the steering lock.'
              : sweep.requiredFlareRadiusM !== null
                ? 'Check room for a ' + sweep.requiredFlareRadiusM + ' m corner flare.'
                : 'Review formation width and steer radius. Access needs more than a corner flare.'),
        )
      else if (sweep.bodyBeyondM > 0) unknowns.push('Check body and load clearance beyond the formation.')
    }
  }
  return { failures, unknowns, facts, clearing: checked.analysis?.clearingAreaM2 ?? null }
}
