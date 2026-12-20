/**
 * A dated set of independent alignments and timber to deliver from them. The engineering
 * estimate includes earthworks haul. Timber freight is a separate, user-priced movement
 * from origin road to mill. No distances, permissions or product yields are inferred.
 */
import { distinct, int, list, strictObject, text } from '@/lib/jsonGuards'
import { hasCompleteCoverage } from './analysisResult'
import { materialPlanMissing } from './engineeringTypes'
import { projectCurrency } from './costPlaces/projectLocation'
import { MinCostFlow } from './minCostFlow'
import type { RoadAnalysis, RoadProject } from './types'

export const TRANSPORT_LIMITS = { years: 40, roads: 20, mills: 12, lots: 100, rate: 1e6, volume: 1e8, pivots: 20000 }

export interface RoadOpening {
  roadId: string
  year: number
  /** Annual maintenance per kilometre, from the opening year inclusive. */
  upkeep: number | null
}

export interface Mill {
  name: string
  capacity: number | null
}

export interface DeliveryLot {
  roadId: string
  year: number
  product: string
  volume: number | null
  /** Door-to-door rate per cubic metre to each mill, in list order. Null excludes that destination. */
  rates: (number | null)[]
}

export interface TransportPlan {
  currency: string
  endYear: number
  roads: RoadOpening[]
  mills: Mill[]
  lots: DeliveryLot[]
}

function priceOrVolume(value: unknown, max: number) {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max)
    throw Error('Invalid transport price or volume.')
  return value
}

function label(value: unknown) {
  if (typeof value !== 'string' || value.length > 80)
    throw Error('A mill or product name must have at most 80 characters.')
  return value
}

const year = (value: unknown) => int(value, 'Transport year', 1900, 2300)
const roadId = (value: unknown) => text(value, 'Transport road', 100)
const rate = (value: unknown) => priceOrVolume(value, TRANSPORT_LIMITS.rate)
const volume = (value: unknown) => priceOrVolume(value, TRANSPORT_LIMITS.volume)

/** A plan may be a work in progress, even when the user saves. Incomplete inputs block results below. */
export function parseTransportPlan(raw: unknown): TransportPlan {
  const data = strictObject(raw, 'Transport plan', ['currency', 'endYear', 'roads', 'mills', 'lots'])
  const roads = list(data.roads, 'Road openings', TRANSPORT_LIMITS.roads).map((row) => {
    const r = strictObject(row, 'Road opening', ['roadId', 'year', 'upkeep'])
    return { roadId: roadId(r.roadId), year: year(r.year), upkeep: rate(r.upkeep) }
  })
  distinct(
    roads.map((r) => r.roadId),
    'Schedule each road only once.',
  )
  const mills = list(data.mills, 'Mills', TRANSPORT_LIMITS.mills).map((row) => {
    const r = strictObject(row, 'Mill', ['name', 'capacity'])
    return { name: label(r.name), capacity: volume(r.capacity) }
  })
  const lots = list(data.lots, 'Delivery lots', TRANSPORT_LIMITS.lots).map((row) => {
    const r = strictObject(row, 'Delivery lot', ['roadId', 'year', 'product', 'volume', 'rates'])
    return {
      roadId: roadId(r.roadId),
      year: year(r.year),
      product: label(r.product),
      volume: volume(r.volume),
      rates: list(r.rates, 'Mill prices', mills.length, mills.length).map(rate),
    }
  })
  return { currency: text(data.currency, 'Transport currency', 3), endYear: year(data.endYear), roads, mills, lots }
}

export function withoutMill(plan: TransportPlan, index: number): TransportPlan {
  return {
    ...plan,
    mills: plan.mills.filter((_, i) => i !== index),
    lots: plan.lots.map((lot) => ({ ...lot, rates: lot.rates.filter((_, i) => i !== index) })),
  }
}

export type Delivery = {
  Year: number
  Road: string
  Product: string
  Mill: string
  Volume: number
  Rate: number
  Freight: number
}
export type TransportCost = { Year: number; Road: string; Category: string; Amount: number }
export type MillYear = {
  Year: number
  Mill: string
  Capacity: number
  Received: number
  Spare: number
  Utilization: number | null
}
export type NetworkYear = { Year: number; Built: number; Open: number; Roads: number }
export type TransportResult = {
  costs: TransportCost[]
  network: NetworkYear[]
  deliveries: Delivery[]
  utilization: MillYear[]
  notes: string[]
}

type RoadRecord = { name: string; year: number; km: number; build: number; upkeep: number }

/** Each year's supply must flow in full, through permitted lot → mill arcs and a shared mill capacity. */
function allocate(year: number, lots: DeliveryLot[], mills: Mill[], roads: Map<string, RoadRecord>): Delivery[] {
  if (!lots.length) return []
  const sink = lots.length + mills.length
  const supplies = lots.map((lot) => lot.volume!)
  const total = supplies.reduce((a, b) => a + b, 0)
  const network = new MinCostFlow(sink + 1, [...supplies, ...mills.map(() => 0), -total])
  mills.forEach((mill, i) => network.addArc(lots.length + i, sink, 0, mill.capacity!))
  const arcs = lots.flatMap((lot, j) =>
    lot.rates.flatMap((rate, i) =>
      rate === null
        ? []
        : [
            {
              lot,
              mill: mills[i],
              rate,
              arc: network.addArc(j, lots.length + i, rate),
            },
          ],
    ),
  )
  const status = network.solve({ maxCost: Math.max(1, ...arcs.map((a) => a.rate)), maxPivots: TRANSPORT_LIMITS.pivots })
  if (status === 'limit') throw Error('The allocation reached its calculation limit. Reduce the lots or destinations.')
  if (status !== 'optimal')
    throw Error(
      `In ${year}, the eligible mills cannot take all the timber. Check the prices, volumes and annual capacities.`,
    )
  return arcs.flatMap(({ arc, lot, mill, rate }) => {
    const amount = network.flowOf(arc)
    return amount > 0
      ? [
          {
            Year: year,
            Road: roads.get(lot.roadId)!.name,
            Product: lot.product.trim(),
            Mill: mill.name.trim(),
            Volume: amount,
            Rate: rate,
            Freight: rate * amount,
          },
        ]
      : []
  })
}

/** Construction is charged at opening. A shared project crossing allowance is charged only on its first road. */
export function evaluateTransport(
  project: RoadProject,
  analyses: ReadonlyMap<string, RoadAnalysis>,
  plan: TransportPlan,
): TransportResult {
  if (plan.currency !== projectCurrency(project.costLocation))
    throw Error('The project currency changed. Review transport prices before using them in the new currency.')
  if (!plan.roads.length) throw Error('Add at least one road to the schedule.')
  const first = Math.min(...plan.roads.map((r) => r.year))
  if (plan.endYear - first >= TRANSPORT_LIMITS.years)
    throw Error(`The transport schedule can cover up to ${TRANSPORT_LIMITS.years} years.`)
  const roads = new Map<string, RoadRecord>()
  const notes: string[] = []
  let sharedAccounted = false
  for (const opening of [...plan.roads].sort((a, b) => a.year - b.year)) {
    const road = project.alignments.find((r) => r.id === opening.roadId && r.id !== project.designPlaceholderId)
    if (!road || road.mappedRoad)
      throw Error('A scheduled design is missing from the project. Replace or remove its entry.')
    const name = project.alignments.some((a) => a.id !== road.id && a.name === road.name)
      ? `${road.name} (${road.id})`
      : road.name
    if (roads.has(road.id)) throw Error('Schedule each road only once.')
    if (opening.year > plan.endYear) throw Error(`${name} opens after the last year.`)
    if (opening.upkeep === null) throw Error(`Enter annual maintenance for ${name}, or enter 0 to omit it.`)
    const result = analyses.get(road.id)
    if (!result?.stations.length || result.invalidInput || result.completeLength <= 0)
      throw Error(`${name} needs a current estimate with terrain coverage.`)
    if (result.engineering && materialPlanMissing(result.engineering.haul))
      throw Error(`${name} has no adopted material allocation. Resolve it before scheduling construction.`)
    if (!hasCompleteCoverage(result))
      notes.push(
        `${name} has ${result.coveragePercent.toFixed(1)}% section coverage. Construction uses covered quantities only.`,
      )
    if (result.crossingEstimate?.complete === false) notes.push(`${name} has unpriced or incomplete crossings.`)
    const shared = result.crossingEstimate?.sharedSubtotal ?? 0
    // The road estimate has already applied its own contingency to this allowance.
    const repeated = sharedAccounted
      ? shared * (1 + (result.engineering ? (road.engineering?.haul.contingencyPercent ?? 0) / 100 : 0))
      : 0
    if (repeated > 0) notes.push(`${name} excludes the shared crossing allowance already charged to an earlier road.`)
    if (shared > 0) sharedAccounted = true
    roads.set(road.id, {
      name,
      year: opening.year,
      km: result.length / 1000,
      build: result.estimatedCost - repeated,
      upkeep: opening.upkeep,
    })
  }
  distinct(
    plan.mills.map((m) => m.name.trim().toLowerCase()),
    'Give each mill a different name.',
  )
  for (const mill of plan.mills) {
    if (!mill.name.trim() || mill.capacity === null) throw Error('Give each mill a name and annual capacity.')
  }
  for (const lot of plan.lots) {
    const origin = roads.get(lot.roadId)
    if (!origin) throw Error('Choose a scheduled road for each delivery.')
    if (lot.year < origin.year || lot.year > plan.endYear)
      throw Error(`Schedule deliveries from ${origin.name} between ${origin.year} and ${plan.endYear}.`)
    if (!lot.product.trim() || !lot.volume) throw Error('Enter a product and positive delivery volume.')
    if (!lot.rates.some((r) => r !== null))
      throw Error('Enter at least one mill price for each delivery. Leave unavailable destinations blank.')
  }
  const costs: TransportCost[] = [],
    network: NetworkYear[] = [],
    deliveries: Delivery[] = [],
    utilization: MillYear[] = []
  for (let y = first; y <= plan.endYear; y++) {
    const active = [...roads.values()].filter((r) => r.year <= y)
    network.push({
      Year: y,
      Built: active.reduce((n, r) => n + (r.year === y ? r.km : 0), 0),
      Open: active.reduce((n, r) => n + r.km, 0),
      Roads: active.length,
    })
    for (const r of active) {
      costs.push(
        { Year: y, Road: r.name, Category: 'Construction', Amount: r.year === y ? r.build : 0 },
        { Year: y, Road: r.name, Category: 'Maintenance', Amount: r.upkeep * r.km },
      )
    }
    const shipments = allocate(
      y,
      plan.lots.filter((l) => l.year === y),
      plan.mills,
      roads,
    )
    deliveries.push(...shipments)
    for (const d of shipments) costs.push({ Year: y, Road: d.Road, Category: 'Timber freight', Amount: d.Freight })
    for (const mill of plan.mills) {
      const name = mill.name.trim()
      const received = shipments.reduce((amount, d) => amount + (d.Mill === name ? d.Volume : 0), 0)
      const capacity = mill.capacity!
      utilization.push({
        Year: y,
        Mill: name,
        Capacity: capacity,
        Received: received,
        Spare: Math.max(0, capacity - received),
        Utilization: capacity > 0 ? (100 * received) / capacity : null,
      })
    }
  }
  return { costs, network, deliveries, utilization, notes }
}
