import { readFileSync } from 'node:fs'
import { instantiateCableLayout } from './cableLayout/cableLayoutWasm'
import { describe, it, expect } from 'vitest'
import { accessStarts } from './accessReview'
import { DEFAULT_DRAINAGE_SETTINGS } from './drainageRun'
import { X_BEYOND, X_COVERED, X_UNKNOWN } from './extractionReach'
import { compareHarvest, harvestCosts, rankHarvest } from './harvestComparison'
import { traceHarvestExit } from './harvestExit'
import type { HarvestInput } from './harvestJunction'
import { defaultHarvestPlanning } from './harvestPlanning'
import { measureService } from './harvestService'
import { DEFAULT_JUNCTION_RULE } from './junctionOrientation'
import { parseProject } from './project'
import { DEFAULT_CROSS_DRAIN_COST } from './routeComparison'
import { DEFAULT_ROUTE_OPTIONS } from './routing'
import { DEFAULT_VEHICLE_CHECK } from './sweptPath'
import { localMetricGrid } from './terrain'
import { createFullCostTrainingProject, fullCostTrainingCoordinate as at } from './trainingFullCostScenario'

function example() {
  const project = createFullCostTrainingProject()
  const network = project.totalCostPlanning!
  const host = project.context[0]
  const block = project.context[3]
  const plan = {
    ...defaultHarvestPlanning(block.id, project),
    maintenance: 3,
    deactivation: 2,
    extraction: 4,
    deckCost: 200,
    density: 200,
  }
  const exit = () => traceHarvestExit(project.context, network, host.id, at(100, 400))
  const landing = at(100, 400)
  const input: HarvestInput = {
    network,
    plan,
    alternatives: [],
    screen: async () => [],
    rule: { ...DEFAULT_JUNCTION_RULE, windowM: 0 },
    vehicle: DEFAULT_VEHICLE_CHECK,
    search: {
      terrain: { elevationAt: () => 100 },
      resolutionM: 1,
      settings: project.settings,
      template: project.alignments[0].template,
      starts: accessStarts({ kind: 'point', coordinate: landing }, project.context, { kind: 'mapped', count: 1 }),
      context: project.context,
      harvestBlock: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 300],
            [200, 300],
            [200, 500],
            [0, 500],
            [0, 300],
          ].map(([x, y]) => at(x, y)),
        ],
      },
      endName: block.name,
      routeOptions: DEFAULT_ROUTE_OPTIONS,
      gridAt: localMetricGrid,
      options: {
        goals: ['cost'],
        corridorHalfWidthM: 180,
        groundWindowM: 0,
        crossingCost: 0,
        crossDrainCost: DEFAULT_CROSS_DRAIN_COST,
        drainage: DEFAULT_DRAINAGE_SETTINGS,
      },
    },
  }
  return { project, network, host, evidence: host.roadEvidence!.network!, exit, plan, input }
}

describe('harvest access', () => {
  it('requires a continuous loaded and return route to a specific outlet', () => {
    const { exit, network, evidence, project } = example()
    expect(exit().failures).toEqual([])
    expect(exit().loaded?.roadIds).toHaveLength(2)
    evidence.direction = 'forward'
    expect(exit().failures.join(' ')).toMatch(/return/)
    evidence.direction = 'both'
    project.context.splice(1, 1)
    expect(exit().loaded).toBeNull()
    network.outlet = null
    expect(exit().failures.join(' ')).toMatch(/No haul outlet/)
  })
  it('keeps closures, seasonal exclusions, permissions and overloaded structures visible', () => {
    const { evidence, exit } = example()
    evidence.access = 'permission-required'
    evidence.seasons = ['winter']
    evidence.bridgeStatus = 'reviewed'
    evidence.bridgeLoadTonnes = 20
    const errors = exit().failures.join(' ')
    expect(errors).toMatch(/permission/)
    expect(errors).toMatch(/summer/)
    expect(errors).toMatch(/20 t/)
    evidence.access = 'closed'
    expect(exit().failures.join(' ')).toMatch(/closed/)
  })
  it('charges fixed access once, hauls both ways and withholds incomplete totals', () => {
    const { plan, network, evidence, exit } = example()
    evidence.accessCost = 700
    network.haulRatePerM3Km = 2
    network.returnHaulRatePerM3Km = 1
    const price = () => harvestCosts({ plan, network }, exit(), [], 100, 1, 0)
    expect(price().items['Access and structures']).toBe(700)
    expect(price().total).toBeCloseTo(700 + 400 + 200 + 330, 0)
    network.returnHaulRatePerM3Km = null
    expect(price().total).toBeNull()
  })
  it('uses a union for mixed operations, measures incremental volume, and keeps unknown volume unknown', () => {
    const { plan } = example()
    const cells = Int32Array.of(0, 1, 2, 3)
    const states = [
      Uint8Array.of(X_COVERED, X_COVERED, X_BEYOND, X_UNKNOWN),
      Uint8Array.of(X_BEYOND, X_COVERED, X_COVERED, X_BEYOND),
    ]
    const density = Float32Array.of(25, 40, 200, 50)
    const read = () =>
      measureService(cells, 1, states, density, { ...plan, targetUnit: 'm3', target: 260 }, Uint8Array.of(1, 1, 0, 1))
    expect(read()).toMatchObject({ servedHa: 3, servedM3: 265, additionalM3: 200, met: true, lostHa: 1 })
    density[2] = NaN
    expect(read()).toMatchObject({ servedM3: null, additionalM3: null, met: false })
  })
  it('retains valid planning inputs on save and refuses malformed rates and targets', () => {
    const { project, plan } = example()
    expect(parseProject({ ...project, harvestPlanning: plan }).harvestPlanning).toEqual(plan)
    for (const patch of [{ target: 101 }, { density: -1 }, { extraction: -4 }, { radiusM: 0 }])
      expect(() => parseProject({ ...project, harvestPlanning: { ...plan, ...patch } })).toThrow()
  })
  it('compares a host with no new road and requires a marked site decision before ranking', async () => {
    const { input } = example()
    const result = await compareHarvest(input)
    const first = result.options[0]
    expect(first?.roads, result.rejected.map((r) => r.reason).join(' ')).toEqual([])
    expect(first.service.servedHa).toBeCloseTo(4, 1)
    expect(first.costs.total).toBeCloseTo(3400, 0)
    expect(rankHarvest(result.options, {})).toEqual([])
    const notes = { [first.id]: 'Reviewed synthetic demonstration' }
    expect(rankHarvest(result.options, notes)).toEqual([first])
    expect(rankHarvest([{ ...first, failures: ['closed'] }], notes)).toEqual([])
    expect(rankHarvest([{ ...first, service: { ...first.service, met: false } }], notes)).toEqual([])
  })
  it('uses the actual skyline screen and counts mixed service only once', async () => {
    const { input } = example()
    const engine = await instantiateCableLayout(
      readFileSync(new URL('./cableLayout/cable_layout.wasm', import.meta.url)),
    )
    let runs = 0
    input.screen = async (batches) => {
      runs++
      return batches.flatMap((batch) => engine.cover(batch))
    }
    input.plan.machine = 'cable'
    const cable = await compareHarvest(input)
    input.plan.machine = 'mixed'
    const mixed = await compareHarvest(input)
    expect(runs).toBeGreaterThan(1)
    expect(cable.options.length, cable.rejected.map((r) => r.reason).join(' ')).toBeGreaterThan(0)
    expect(mixed.options[0].service.servedHa).toBeCloseTo(4, 1)
  })
  it('keeps closed exits and missing outlets from ranking and supports cancellation', async () => {
    const { input } = example()
    input.network.outlet = null
    const report = await compareHarvest(input)
    expect(report.rejected[0]?.reason).toMatch(/outlet/)
    expect(report.options.every((o) => o.failures.length)).toBe(true)
    const controller = new AbortController()
    controller.abort()
    await expect(compareHarvest(input, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })
  it('fits a connected spur and remeasures the combined service without assuming the target was reached', async () => {
    const { input, project } = example()
    Object.assign(input.plan, { spurs: true, target: 99, flareM: 30, flareCost: 1000 })
    input.search.harvestBlock = {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [0, 800],
          [-600, 800],
          [-600, 0],
          [0, 0],
        ].map(([x, y]) => at(x, y)),
      ],
    }
    input.search.starts = accessStarts({ kind: 'point', coordinate: at(-150, 400) }, project.context, {
      kind: 'mapped',
      count: 1,
    })
    const { options } = await compareHarvest(input)
    const combined = options.find((o) => o.roads.length === 2)!
    expect(combined.decks).toHaveLength(2)
    expect(combined.roads[1].start.target.featureId).toBe(combined.roads[0].alignment?.id)
    expect(combined.roads.every((r) => r.alignment!.vertical.length >= 2)).toBe(true)
    expect(combined.service.servedHa).toBeGreaterThan(options[0].service.servedHa)
    expect(combined.service.met).toBe(false)
    expect(combined.unserved.length).toBeGreaterThan(0)
    expect(rankHarvest([combined], { [combined.id]: 'Synthetic test' })).toEqual([])
  }, 30000)
  it('runs a new branch through the fitted connector and deck checks', async () => {
    const { input, project } = example()
    input.search.harvestBlock = project.context[3].geometry as GeoJSON.Polygon
    input.search.starts = accessStarts({ kind: 'point', coordinate: at(0, 0) }, project.context, {
      kind: 'mapped',
      count: 1,
    })
    const result = await compareHarvest(input)
    const branch = result.options.find((o) => o.roads.length)
    expect(branch, result.rejected.map((r) => r.reason).join(' ')).toBeDefined()
    expect(branch!.roads[0].alignment!.vertical.length).toBeGreaterThanOrEqual(2)
    expect(branch!.facts.join(' ')).toMatch(/Sight/)
    expect(branch!.unknowns.join(' ')).toMatch(/Vertical match/)
    expect(branch!.service.servedHa).toBeGreaterThan(0)
  }, 30000)
})
