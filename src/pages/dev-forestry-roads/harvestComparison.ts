import { compareAccessRoutes, type AccessRow, type AccessStart } from './accessReview'
import { runCooperatively, yieldToHost } from './cooperative'
import { distance } from './engine'
import { asSkidReachResult, extractionSpurModel } from './extractionReach'
import { nearestExistingRoadPoint } from './fsrNetwork'
import { groundTrendTerrain } from './groundTrend'
import { traceHarvestExit, type HarvestExit } from './harvestExit'
import { departure, reviewJunction, type HarvestInput } from './harvestJunction'
import { findDecks, harvestGrid, serveDecks, type HarvestService } from './harvestService'
import { approachHeading, junctionCandidates, reverseBearing, sideOf } from './junctionOrientation'
import type { LandingCandidate } from './landingSites'
import type { RouteComparisonControl } from './routeComparison'
import type { SkidRoad } from './skidReach'
import { suggestSpursSteps } from './skidSpurs'
import type { ContextFeature, Coordinate } from './types'

export const HARVEST_SITES = 2
export const HARVEST_TIES = 2
export const HARVEST_DECKS = 2
export const HARVEST_SPURS = 1

export interface HarvestOption {
  id: string
  title: string
  host: string
  junction: Coordinate
  exit: HarvestExit
  roads: AccessRow[]
  decks: LandingCandidate[]
  service: Omit<HarvestService, 'mask'>
  unserved: GeoJSON.Feature[]
  failures: string[]
  unknowns: string[]
  facts: string[]
  clearing: number | null
  costs: ReturnType<typeof harvestCosts>
  perAdditionalM3: number | null
}
export interface HarvestReview {
  options: HarvestOption[]
  rejected: { host: string; at: Coordinate; reason: string }[]
}

const sum = (...values: (number | null)[]) =>
  values.some((v) => v === null || !Number.isFinite(v)) ? null : values.reduce<number>((a, b) => a + b!, 0)
const times = (a: number | null, b: number | null) => (a === null || b === null ? null : a * b)

/** Quoted rates are for the project life. Each reviewed network cost group is charged once.
 * For a two-deck spur the longest haul to the tie is a conservative upper bound. */
export function harvestCosts(
  { plan, network }: Pick<HarvestInput, 'plan' | 'network'>,
  exit: HarvestExit,
  roads: AccessRow[],
  volume: number | null,
  deckCount: number,
  haulM: number,
) {
  const { loaded, empty } = exit
  const length = sum(...roads.map((r) => r.lengthM))
  const items = {
    Construction: roads.length ? sum(network.newConstructionFixedCost, ...roads.map((r) => r.constructionCost)) : 0,
    Flares: roads.length && plan.flareM > 0 ? times(plan.flareCost, roads.length) : 0,
    Drainage: sum(...roads.map((r) => (r.costComplete ? (r.drainage?.allowance ?? 0) : null))),
    Decks: times(plan.deckCost, deckCount),
    Rehabilitation: loaded && empty ? sum(loaded.rehabilitationCost, empty.rehabilitationCost) : null,
    'Access and structures':
      loaded && empty
        ? sum(
            loaded.accessCost,
            empty.accessCost,
            loaded.fixedCost,
            empty.fixedCost,
            loaded.structureCost,
            empty.structureCost,
          )
        : null,
    Maintenance: roads.length ? times(plan.maintenance, length) : 0,
    Deactivation: roads.length ? times(plan.deactivation, length) : 0,
    Extraction: times(volume, plan.extraction),
    Haul:
      loaded && empty
        ? times(
            volume,
            sum(
              times(network.haulRatePerM3Km, (loaded.weightedLengthM + haulM) / 1000),
              times(network.returnHaulRatePerM3Km, (empty.weightedLengthM + haulM) / 1000),
            ),
          )
        : null,
  }
  return { items, total: sum(...Object.values(items)) }
}

export function eligible(option: HarvestOption, decision?: string) {
  return (
    option.service.met &&
    !option.failures.length &&
    option.costs.total !== null &&
    (!option.unknowns.length || !!decision?.trim())
  )
}
export function rankHarvest(options: HarvestOption[], notes: Record<string, string>) {
  return options
    .filter((o) => eligible(o, notes[o.id]))
    .sort((a, b) => a.costs.total! - b.costs.total! || b.service.servedHa - a.service.servedHa)
}

function asRoad(r: AccessRow): SkidRoad {
  return { id: r.alignment!.id, name: r.label, coordinates: r.coordinates, kind: 'design', haulToward: 'start' }
}
function plannedHost(r: AccessRow): ContextFeature {
  return {
    id: r.alignment!.id,
    name: r.label,
    kind: 'existing-road',
    geometry: { type: 'LineString', coordinates: r.coordinates },
  }
}
function along(row: AccessRow, centre: Coordinate) {
  const foot = nearestExistingRoadPoint(centre, plannedHost(row))!
  let m = distance(row.coordinates[foot.segmentIndex], foot.coordinate)
  for (let i = 1; i <= foot.segmentIndex; i++) m += distance(row.coordinates[i - 1], row.coordinates[i])
  return m
}
const reason = (e: unknown) => (e instanceof Error ? e.message : 'Review this location and terrain coverage.')

/** Each row is an independent scenario. No winner is inserted into the design. */
export async function compareHarvest(
  input: HarvestInput,
  control: RouteComparisonControl = {},
): Promise<HarvestReview> {
  const { plan, search, network } = input
  const signal = input.signal ?? control.signal
  input = { ...input, signal }
  control = { ...control, signal }
  const { context, starts } = search
  const options: HarvestOption[] = [],
    rejected: HarvestReview['rejected'] = []
  const missing = [
    ...(!context.some((f) => f.kind === 'avoid')
      ? ['Exclusions unknown. Load prohibited areas or record a site decision.']
      : []),
    ...(!context.some((f) => f.kind === 'stream')
      ? ['Streams unknown. Verify hydrography and any crossing opportunities.']
      : []),
    'Terrain stability and third-party rights require site review. Check deck access, sight obstructions and seasonal restrictions.',
  ]
  const compare = async (start: AccessStart, heading: number | null) => {
    const review = await compareAccessRoutes(
      {
        ...search,
        harvestBlock: undefined,
        fitGuideProfile: true,
        orientation: undefined,
        starts: [start],
        routeOptions: { ...search.routeOptions, startHeading: heading },
      },
      control,
    )
    if (!review.rows.length)
      throw Error(
        (review.attempts[0]?.error ?? 'No fitted road.') + ' Check the departure, constraints and ground coverage.',
      )
    return review.rows
  }
  for (const original of starts) {
    signal?.throwIfAborted()
    const host = context.find((f) => f.id === original.target.featureId)
    if (!host || host.geometry.type !== 'LineString') continue
    const coordinates = host.geometry.coordinates as Coordinate[]
    const reject = (at: Coordinate, why: string) => rejected.push({ host: host.name, at, reason: why })
    const trace = (at: Coordinate) => traceHarvestExit(context, network, host.id, at)
    let base: { mask: Uint8Array; option: HarvestOption } | undefined
    const evaluate = async (
      roads: AccessRow[],
      decks: LandingCandidate[],
      at: Coordinate,
      exit: HarvestExit,
      grid: Awaited<ReturnType<typeof harvestGrid>>,
      checks: ReturnType<typeof reviewJunction>[],
    ) => {
      const {
        service: { mask, ...service },
        ground,
        unserved,
      } = await serveDecks(input, grid, decks, roads.length ? base?.mask : undefined)
      const haulM =
        roads.length === 0
          ? 0
          : roads.length === 1
            ? along(roads[0], decks[0].centre)
            : Math.max(
                along(roads[0], decks[0].centre),
                along(roads[0], roads[1].start.target.coordinate) + along(roads[1], decks[1].centre),
              )
      const costs = harvestCosts(input, exit, roads, service.servedM3, decks.length, haulM)
      const extra = service.additionalM3
      const baseline = base?.option.costs.total
      const option: HarvestOption = {
        id: 'case-' + options.length,
        title: roads.length === 0 ? 'Existing road only' : roads.length > 1 ? 'Branch and spur' : roads[0].label,
        host: host.name,
        junction: at,
        exit,
        roads,
        decks,
        service,
        unserved,
        costs,
        clearing: sum(...checks.map((c) => c.clearing)),
        perAdditionalM3:
          roads.length && extra && extra > 0 && !service.lostHa && costs.total !== null && baseline !== null
            ? (costs.total - (baseline ?? 0)) / extra
            : null,
        failures: [...new Set([...exit.failures, ...checks.flatMap((c) => c.failures)])],
        unknowns: [...new Set([...missing, ...exit.unknowns, ...checks.flatMap((c) => c.unknowns)])],
        facts: checks.flatMap((c) => c.facts),
      }
      options.push(option)
      if (!roads.length && !option.failures.length && (!base || service.servedHa > base.option.service.servedHa))
        base = { mask, option }
      return { option, ground }
    }
    const existing: SkidRoad = { id: host.id, name: host.name, coordinates, kind: 'existing' }
    try {
      const grid = await harvestGrid(input, [existing])
      const decks = findDecks(input, grid.eg, host.id, original.landing).slice(0, HARVEST_DECKS)
      for (const deck of decks) {
        const at = nearestExistingRoadPoint(deck.centre, host)!.coordinate
        await evaluate([], [deck], at, trace(at), grid, [])
      }
    } catch (e) {
      signal?.throwIfAborted()
      reject(original.target.coordinate, 'Existing access — ' + reason(e))
    }
    // Recompute the exit at each shifted junction. The initial bearing is only for shortlisting offsets.
    const sites = [original.landing, ...input.alternatives.filter((p) => distance(p, original.landing) > 1)].slice(
      0,
      HARVEST_SITES,
    )
    for (const landing of sites) {
      const foot = nearestExistingRoadPoint(landing, host)!
      const first = trace(foot.coordinate)
      // An unavailable trip at the footpoint does not rule out another junction.
      const bearing =
        departure(first.loaded?.coordinates ?? []) ??
        departure(coordinates.slice(foot.segmentIndex, foot.segmentIndex + 2))
      const moves = junctionCandidates(landing, coordinates, foot, () => bearing, input.rule, HARVEST_TIES)
      const ties = [foot.coordinate, ...moves.filter((m) => Math.abs(m.offsetM) > 1).map((m) => m.coordinate)].slice(
        0,
        HARVEST_TIES,
      )
      for (const at of ties) {
        await yieldToHost()
        signal?.throwIfAborted()
        try {
          const exit = at === foot.coordinate ? first : trace(at)
          if (exit.failures.length) {
            reject(at, exit.failures.join(' '))
            continue
          }
          const near = nearestExistingRoadPoint(at, host)!
          const start = { target: { ...original.target, ...near, distanceM: distance(at, landing) }, landing }
          if (start.target.distanceM < 2) {
            if (!base) reject(at, 'Check for a usable existing deck at this junction.')
            continue
          }
          const dir = departure(exit.loaded!.coordinates)
          const heading =
            dir === null ? null : reverseBearing(approachHeading(dir, sideOf(landing, at, dir), input.rule.maxTurnDeg))
          const rows = await compare(start, heading)
          for (const row of rows) {
            const check = reviewJunction(input, row, host, exit.loaded!.coordinates, exit.empty!.coordinates)
            const grid = await harvestGrid(input, [asRoad(row)])
            const decks = findDecks(input, grid.eg, row.alignment!.id, landing).slice(0, HARVEST_DECKS)
            if (!decks.length)
              reject(
                at,
                [...check.failures, 'No viable in-block deck. Check footprint, slope, streams and survey extent.'].join(
                  ' ',
                ),
              )
            for (const deck of decks) {
              const { option, ground } = await evaluate([row], [deck], at, exit, grid, [check])
              if (
                !plan.spurs ||
                option.service.met ||
                option.failures.length ||
                !ground ||
                deck !== decks[0] ||
                plan.machine === 'mixed'
              )
                continue
              const suggestion = await runCooperatively(
                suggestSpursSteps(asSkidReachResult(ground), {
                  terrain: search.terrain,
                  ground: groundTrendTerrain(search.terrain, search.options.groundWindowM ?? 0),
                  settings: search.settings,
                  context,
                  routeOptions: { ...search.routeOptions, groundWindowM: search.options.groundWindowM },
                  options: { targetShare: 1, maxSpurs: HARVEST_SPURS, haulExit: at },
                  model: extractionSpurModel(ground),
                }),
                { signal },
              )
              const spur = suggestion.spurs[0]
              if (!spur) {
                reject(
                  at,
                  'No connected spur. ' +
                    (suggestion.skipped[0]?.reason ?? 'Review the extraction method and landings.'),
                )
                continue
              }
              const parent = plannedHost(row)
              const point = nearestExistingRoadPoint(spur.junction, parent)!
              const leg = [
                point.coordinate,
                ...row.coordinates.slice(0, point.segmentIndex + 1).reverse(),
              ] as Coordinate[]
              const branches = await compare(
                {
                  target: {
                    ...point,
                    featureId: parent.id,
                    name: parent.name,
                    distanceM: distance(point.coordinate, spur.landing),
                  },
                  landing: spur.landing,
                },
                departure(spur.coordinates),
              )
              for (const branch of branches) {
                const test = reviewJunction(input, branch, parent, leg, [...leg].reverse())
                const pair = await harvestGrid(input, [asRoad(row), asRoad(branch)])
                const extra = findDecks(input, pair.eg, branch.alignment!.id, spur.landing)[0]
                if (extra) await evaluate([row, branch], [deck, extra], at, exit, pair, [check, test])
                else reject(point.coordinate, 'Spur has no usable landing. Check deck slope and available space.')
              }
            }
          }
        } catch (e) {
          signal?.throwIfAborted()
          reject(at, reason(e))
        }
      }
    }
  }
  return { options, rejected }
}
