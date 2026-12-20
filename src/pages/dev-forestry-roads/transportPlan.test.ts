import { describe, expect, it } from 'vitest'
import { projectCurrency } from './costPlaces/projectLocation'
import { analyzeRoad } from './engine'
import { createEngineeringDesign } from './engineeringTypes'
import { parseProject, serializeProject } from './project'
import { createDemoProject, demoTerrain } from './terrain'
import { evaluateTransport, parseTransportPlan, withoutMill, type TransportPlan } from './transportPlan'

const project = createDemoProject()
const [a, b] = project.alignments
b.engineering = createEngineeringDesign()
b.engineering.haul.contingencyPercent = 10
const sharedCrossingCosts = [
  {
    id: 'survey',
    label: 'Survey',
    quantity: 1,
    unit: 'job',
    unitRate: 5000,
    source: 'Test',
    sourceUrl: '',
    priceDate: '2028-06-10',
  },
]
const analyses = new Map(
  project.alignments.map((r) => [
    r.id,
    analyzeRoad(r, demoTerrain, project.settings, project.context, { sharedCrossingCosts }),
  ]),
)
const plan: TransportPlan = {
  currency: projectCurrency(project.costLocation),
  endYear: 2030,
  roads: [
    { roadId: b.id, year: 2029, upkeep: 200 },
    { roadId: a.id, year: 2028, upkeep: 100 },
  ],
  mills: [
    { name: 'West', capacity: 100 },
    { name: 'East', capacity: 80 },
  ],
  lots: [
    { roadId: a.id, year: 2028, product: 'Sawlogs', volume: 100, rates: [1, 3] },
    { roadId: a.id, year: 2028, product: 'Pulp', volume: 70, rates: [2, null] },
    { roadId: b.id, year: 2029, product: 'Sawlogs', volume: 100, rates: [0, 2] },
  ],
}
const run = (edit: Partial<TransportPlan> = {}) => evaluateTransport(project, analyses, { ...plan, ...edit })

describe('annual construction and transport', () => {
  it('opens roads by year, charging shared work once and maintenance every active year', () => {
    const { network, costs, notes } = run()
    const first = analyses.get(a.id)!,
      second = analyses.get(b.id)!
    const x = first.length / 1000,
      y = second.length / 1000
    expect(network).toEqual([
      { Year: 2028, Open: x, Built: x, Roads: 1 },
      { Year: 2029, Open: x + y, Built: y, Roads: 2 },
      { Year: 2030, Open: x + y, Built: 0, Roads: 2 },
    ])
    const sum = (category: string) => costs.filter((c) => c.Category === category).reduce((n, c) => n + c.Amount, 0)
    expect(sum('Construction')).toBeCloseTo(first.estimatedCost + second.estimatedCost - 5500)
    expect(sum('Maintenance')).toBeCloseTo(300 * x + 400 * y)
    expect(notes.join(' ')).toMatch(/shared crossing allowance/)
  })
  it('reserves scarce capacity for the only eligible product, splits the rest, and renews capacity each year', () => {
    const { deliveries, utilization } = run()
    expect(utilization[1]).toMatchObject({ Year: 2028, Mill: 'East', Received: 70, Spare: 10, Utilization: 87.5 })
    expect(utilization[4]).toMatchObject({ Year: 2030, Mill: 'West', Received: 0, Spare: 100, Utilization: 0 })
    expect(deliveries).toEqual([
      { Year: 2028, Road: a.name, Product: 'Sawlogs', Mill: 'West', Volume: 30, Rate: 1, Freight: 30 },
      { Year: 2028, Road: a.name, Product: 'Sawlogs', Mill: 'East', Volume: 70, Rate: 3, Freight: 210 },
      { Year: 2028, Road: a.name, Product: 'Pulp', Mill: 'West', Volume: 70, Rate: 2, Freight: 140 },
      { Year: 2029, Road: b.name, Product: 'Sawlogs', Mill: 'West', Volume: 100, Rate: 0, Freight: 0 },
    ])
  })
  it('minimizes total freight across competing lots instead of processing the cheapest rate first', () => {
    const { deliveries } = run({ lots: [plan.lots[0], { ...plan.lots[1], rates: [2, 10] }] })
    expect(deliveries.reduce((n, d) => n + d.Freight, 0)).toBe(380)
  })
  it('preserves a blank price as an excluded destination even when another mill has spare capacity', () => {
    expect(() =>
      run({
        mills: [
          { name: 'West', capacity: 50 },
          { name: 'East', capacity: 200 },
        ],
      }),
    ).toThrow(/2028/)
    const remaining = withoutMill(plan, 0)
    expect(remaining.lots.map((l) => l.rates)).toEqual([[3], [null], [2]])
    expect(() => run(remaining)).toThrow(/mill price/)
  })
  it('permits construction only and blocks inconsistent schedules', () => {
    expect(run({ lots: [], mills: [] }).deliveries).toEqual([])
    expect(() => run({ lots: [{ ...plan.lots[0], year: 2027 }] })).toThrow(/between/)
    expect(() => run({ endYear: 2068 })).toThrow(/40 years/)
    expect(() => run({ roads: [{ ...plan.roads[0], upkeep: null }] })).toThrow(/maintenance/)
    expect(() => run({ currency: 'ZZZ' })).toThrow(/currency/)
    expect(() => evaluateTransport(project, new Map(), plan)).toThrow(/current estimate/)
    expect(() => run({ roads: [{ ...plan.roads[0], roadId: 'missing' }] })).toThrow(/missing/)
  })
  it('round-trips incomplete inputs and rejects malformed, duplicate or oversized project data', () => {
    const incomplete = { ...plan, roads: [{ ...plan.roads[0], upkeep: null }] }
    expect(parseProject(JSON.parse(serializeProject({ ...project, transportPlan: incomplete }))).transportPlan).toEqual(
      incomplete,
    )
    expect(parseProject(JSON.parse(serializeProject(project))).transportPlan).toBeUndefined()
    expect(() => parseTransportPlan({ ...plan, roads: [plan.roads[0], plan.roads[0]] })).toThrow(/only once/)
    expect(() => parseTransportPlan({ ...plan, lots: [{ ...plan.lots[0], rates: [1] }] })).toThrow(/prices/)
    expect(() => parseTransportPlan({ ...plan, lots: [{ ...plan.lots[0], rates: [-1, 2] }] })).toThrow(/price/)
    expect(() => parseTransportPlan({ ...plan, mills: Array(13).fill(plan.mills[0]) })).toThrow(/Mills/)
  })
})
