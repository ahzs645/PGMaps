// Expected figures are the ones bcgov/nr-ilcr pins in its own tests: `Schedule10AmountsTest.java`
// (the seeded sub-grade chain) and `frontend/.../schedule1/__tests__/derived.test.ts` (transcribed there
// from `Schedule1ServiceTest`).
import { describe, expect, it } from 'vitest'
import { addN, halfUp, perUnitLegacy, subN, sumAsZero, sumN } from './decimal'
import { roadEstimateFromLedger, schedule10FromRoadEstimate } from './fromRoadEstimate'
import { deriveSchedule1, deriveSchedule10, ILCR_SCHEDULES } from './schedules'

describe('ILCR money arithmetic', () => {
  it('divides at scale 10 then rounds to 2, HALF_UP (Schedule10AmountsTest.dividesAndRounds)', () => {
    expect(perUnitLegacy(126000, 12.5)).toBe(10080)
    expect(perUnitLegacy(40000, 3)).toBe(13333.33)
    expect(perUnitLegacy(200000, 30000)).toBe(6.67)
    expect(perUnitLegacy(150000, 55)).toBe(2727.27)
  })

  it('returns null rather than throwing on a zero or missing divisor', () => {
    expect(perUnitLegacy(126000, 0)).toBeNull()
    expect(perUnitLegacy(null, 12.5)).toBeNull()
    expect(perUnitLegacy(126000, undefined)).toBeNull()
  })

  it('rounds half away from zero exactly, where a double would not', () => {
    expect(halfUp(1.005, 2)).toBe(1.01) // 1.005 is 1.00499999… as a double
    expect(halfUp(-2.5)).toBe(-3)
  })

  it('keeps the legacy null rules apart', () => {
    expect(addN(null, null)).toBeNull()
    expect(addN(null, 5)).toBe(5)
    expect(subN(null, 5)).toBeNull()
    expect(subN(7, null)).toBe(7)
    expect(sumN(null, null)).toBeNull()
    expect(sumAsZero(null, null)).toBe(0)
  })
})

describe('Schedule 1, average cost of logging', () => {
  // derivedTotals_foldInSchedule3AndLineItems
  const derived = deriveSchedule1({
    lines: { 12: { volume: 100, cost: 40000 }, 13: { volume: 50, cost: 10000 } },
    forestMgmtAdmin: { cost: 600000, volume: 1000 },
    subtotalVolume: 2000,
    otherCosts: [],
    silviculture: {
      actualSpent: { volume: 10, cost: 200000 },
      accruedLessActual: { volume: 10, cost: 50000 },
      lessAdmin: { cost: 150000 },
      totalVolume: 500,
    },
    crownVolume: 4000,
  })

  it('folds Forest Management Administration into item 144 but not into the no-FMA subtotal', () => {
    expect(derived.subtotalCompanyLoggingCost).toBe(650000)
    expect(derived.subtotalNoFma).toBe(50000)
  })

  it('totals silviculture and company logging, per Crown m³', () => {
    expect(derived.totalSilvicultureCost).toBe(100000)
    expect(derived.totalCompanyLoggingCost).toBe(750000)
    expect(derived.totalCompanyLoggingPerUnit).toBe(187.5)
  })

  it('divides each line by its own volume', () => {
    expect(derived.perUnit[12]).toBe(400)
    expect(derived.perUnit[13]).toBe(200)
    expect(derived.perUnit[143]).toBe(600)
    expect(derived.perUnit[144]).toBe(325)
    expect(derived.perUnit[140]).toBe(200)
  })

  it('leaves total silviculture blank, not negative, when nothing was spent', () => {
    const blank = deriveSchedule1({
      lines: { 12: { volume: 100, cost: 40000 } },
      silviculture: { lessAdmin: { cost: 150000 } },
    })
    expect(blank.totalSilvicultureCost).toBeNull()
    expect(blank.subtotalCompanyLoggingCost).toBe(40000)
    expect(blank.totalCompanyLoggingCost).toBe(40000)
    expect(blank.totalCompanyLoggingPerUnit).toBeNull()
    expect(deriveSchedule1({ lines: {} }).subtotalCompanyLoggingCost).toBe(0)
  })

  it('counts only itemized other costs', () => {
    const other = deriveSchedule1({
      lines: {},
      otherCosts: [
        { description: 'Helicopter standby', cost: 12000 },
        { description: '', cost: 999 },
      ],
      otherCostsVolume: 400,
    })
    expect(other.otherCostsSubtotal).toBe(12000)
    expect(other.otherCostsPerUnit).toBe(30)
  })
})

describe('Schedule 10, new road construction', () => {
  it('reproduces the pinned sub-grade chain (Schedule10AmountsTest.pinnedSubGradeChain)', () => {
    const d = deriveSchedule10({
      roadName: 'Fixture',
      subGrade: {
        length: 12.5,
        actualCost: 150000,
        ttTransfer: -5000,
        otherTransfer: 2000,
        lessBridges: 1000,
        lessCulverts: 2000,
        lessLandings: 3000,
        lessEndHaul: 6000,
        lessOverland: 4000,
        lessOtherEngineering: 5000,
      },
      stabilizing: { length: 3, actualCost: 40000 },
      materials: { solidRockPct: 10, rippableRockPct: 20, coarsePct: 40, finePct: 20, organicPct: 10 },
    })
    expect(d).toEqual({
      subGradeTotalCosts: 147000,
      subGradeTotalDeductions: 21000,
      subGradeTotal: 126000,
      subGradeCostPerKm: 10080,
      stabilizingTotal: 40000,
      stabilizingCostPerKm: 13333.33,
      materialTotalPct: 100,
    })
  })

  it('serves zero totals for no cost lines, a negative total for deductions alone, null $/km without length', () => {
    expect(deriveSchedule10({ roadName: 'Empty', subGrade: { length: 12.5 } })).toMatchObject({
      subGradeTotal: 0,
      subGradeCostPerKm: 0,
      stabilizingTotal: 0,
      stabilizingCostPerKm: null,
      materialTotalPct: 0,
    })
    const deductionsOnly = deriveSchedule10({
      roadName: 'Deductions',
      subGrade: {
        lessBridges: 1000,
        lessCulverts: 2000,
        lessLandings: 3000,
        lessEndHaul: 6000,
        lessOverland: 4000,
        lessOtherEngineering: 5000,
      },
    })
    expect(deductionsOnly.subGradeTotal).toBe(-21000)
    expect(deductionsOnly.subGradeCostPerKm).toBeNull()
  })
})

describe('A PGMaps road estimate as Schedule 10 (proposed mapping)', () => {
  it('reports construction with structures as deductions, and surfacing as stabilizing', () => {
    const detail = schedule10FromRoadEstimate({
      roadName: 'Spur 4',
      lengthKm: 2.4,
      surfaceWidthM: 5,
      constructionCost: 96000.4,
      culvertsCost: 8000,
      surfacingCost: 30000,
      surfacingDepthM: 0.3,
    })
    const d = deriveSchedule10(detail)
    expect(d.subGradeTotal).toBe(88000)
    expect(d.subGradeCostPerKm).toBe(36666.67)
    expect(d.stabilizingCostPerKm).toBe(12500)
    expect(
      schedule10FromRoadEstimate({ roadName: 'Dirt', lengthKm: 1, constructionCost: 1 }).stabilizing,
    ).toBeUndefined()
  })

  it('maps the road designer’s ledger and lists what it leaves out', () => {
    const { estimate, leftOut } = roadEstimateFromLedger(
      {
        newConstruction: 80000,
        internalMaterialHaul: 6000,
        newConstructionFixed: 4000,
        sourceMaterials: 15000,
        sourcePreparation: 2000,
        supplyNetworkHaul: 9000,
        supplyConnectorHaul: 1000,
        networkRehabilitation: 12000,
        networkAccess: 0,
        networkStructures: 3000,
        networkFixed: 0,
        contingency: 13200,
      },
      { name: 'Option B', lengthKm: 1.8 },
      { culverts: 5000 },
    )
    expect(estimate.constructionCost).toBe(90000)
    expect(estimate.surfacingCost).toBe(27000)
    expect(estimate.culvertsCost).toBe(5000)
    expect(leftOut.map((item) => [item.key, item.amount])).toEqual([
      ['networkRehabilitation', 12000],
      ['networkStructures', 3000],
      ['contingency', 13200],
    ])
  })

  it('lists the twelve schedules', () => {
    expect(ILCR_SCHEDULES.map((s) => s.id)).toEqual(['1', '2', '3', '4', '5', '6', '7A', '7B', '8', '9', '10', '11'])
  })
})
