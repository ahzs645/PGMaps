/**
 * The Interior Logging Costs Reporting (ILCR) schedules as typed records, and the derived figures of
 * Schedule 1 (average cost of logging) and Schedule 10 (new road construction), ported from
 * bcgov/nr-ilcr (Apache-2.0): `backend/.../schedule1/Schedule1CostDerivation.java`,
 * `frontend/src/components/schedule1/derived.ts`, `backend/.../schedule10/Schedule10Amounts.java` and
 * the DTOs `SubGrade`, `Stabilizing`, `MaterialComposition`. See `NOTICE-ILCR.md`.
 *
 * ILCR is how Interior licensees report a mill's yearly logging costs to the Ministry for stumpage
 * rate setting; the Interior Appraisal Manual's cost equations (PGMaps' `bcInteriorCost.ts`) are fitted
 * to what it collects. These records are the shape a PGMaps estimate can be reported in; nothing here
 * is sent anywhere. Costs are whole dollars, lengths kilometres, volumes cubic metres. DOM-free.
 */
import { addN, halfUp, perUnitLegacy, subN, sumAsZero, sumN, wholeDollars, type Operand } from './decimal'

export const ILCR_SCHEDULES = [
  { id: '1', title: 'Average Cost of Logging' },
  { id: '2', title: 'Purchased and Private Log Costs' },
  { id: '3', title: 'Forest Management Administration' },
  { id: '4', title: 'Special Log Transportation' },
  { id: '5', title: 'Camp and Access Expenses' },
  { id: '6', title: 'Road Management' },
  { id: '7A', title: 'Bridges' },
  { id: '7B', title: 'Culverts' },
  { id: '8', title: 'Tree to Truck' },
  { id: '9', title: 'Miscellaneous and Unique Costs' },
  { id: '10', title: 'New Road Construction' },
  { id: '11', title: 'Basic Silviculture' },
] as const

/** Schedule 1's entered logging lines (cost item codes 12–18), labelled as ILCR's form labels them. */
export const SCHEDULE1_LINES = [
  { code: 12, label: 'Standing Tree to Loaded Truck' },
  { code: 13, label: 'Log Transportation' },
  { code: 14, label: 'Road Management' },
  { code: 15, label: 'Road Construction Costs' },
  { code: 16, label: 'Post Logging Treatment' },
  { code: 17, label: 'Stumpage and Royalty' },
  { code: 18, label: 'Depletion and Amortization' },
] as const
export type Schedule1LineCode = (typeof SCHEDULE1_LINES)[number]['code']

export interface VolumeCost {
  /** m³ */
  volume?: number | null
  /** $ */
  cost?: number | null
}

export interface Schedule1Input {
  lines: Partial<Record<Schedule1LineCode, VolumeCost>>
  /** Itemized other costs (item 19); a row with no description carries no cost (legacy). */
  otherCosts?: { description: string; cost: number | null }[]
  otherCostsVolume?: number | null
  /** Item 143, carried from Schedule 3, and the volume entered against it. */
  forestMgmtAdmin?: VolumeCost
  /** Item 144's entered volume. */
  subtotalVolume?: number | null
  silviculture?: {
    actualSpent?: VolumeCost
    accruedLessActual?: VolumeCost
    /** Item 139's cost, carried from Schedule 3, and its entered volume. */
    lessAdmin?: VolumeCost
    totalVolume?: number | null
  }
  /** Harvested Crown timber volume from Schedule 3 (item 119): the grand total's divisor. */
  crownVolume?: number | null
}

export interface Schedule1Derived {
  /** `$/m³` by cost item code (12–18, 139, 140, 143, 144, 1, 2). */
  perUnit: Record<number, number | null>
  otherCostsSubtotal: number
  otherCostsPerUnit: number | null
  /** Logging lines + other costs, without Forest Management Administration (what Schedule 2 carries). */
  subtotalNoFma: number
  /** Item 144: logging lines + Forest Management Administration + other costs; never blank. */
  subtotalCompanyLoggingCost: number
  /** Item 140: actual − Schedule 3 silviculture admin + accrued; blank when nothing was entered. */
  totalSilvicultureCost: number | null
  totalCompanyLoggingCost: number | null
  totalCompanyLoggingPerUnit: number | null
}

export function deriveSchedule1(input: Schedule1Input): Schedule1Derived {
  const line = (code: Schedule1LineCode) => input.lines[code] ?? {}
  const otherCostsSubtotal = (input.otherCosts ?? [])
    .filter((row) => row.description !== '')
    .reduce((sum, row) => sum + (row.cost ?? 0), 0)
  const loggingLines = SCHEDULE1_LINES.map(({ code }) => line(code).cost)
  const fma = input.forestMgmtAdmin ?? {}
  const silv = input.silviculture ?? {}
  const perUnit: Record<number, number | null> = {}
  for (const { code } of SCHEDULE1_LINES) perUnit[code] = perUnitLegacy(line(code).cost, line(code).volume)
  perUnit[1] = perUnitLegacy(silv.actualSpent?.cost, silv.actualSpent?.volume)
  perUnit[2] = perUnitLegacy(silv.accruedLessActual?.cost, silv.accruedLessActual?.volume)
  perUnit[139] = perUnitLegacy(silv.lessAdmin?.cost, silv.lessAdmin?.volume)
  perUnit[143] = perUnitLegacy(fma.cost, fma.volume)

  const totalSilvicultureCost = wholeDollars(
    addN(subN(silv.actualSpent?.cost, silv.lessAdmin?.cost), silv.accruedLessActual?.cost),
  )
  perUnit[140] = perUnitLegacy(totalSilvicultureCost, silv.totalVolume)
  const subtotalNoFma = sumAsZero(...loggingLines, otherCostsSubtotal)
  const subtotalCompanyLoggingCost = wholeDollars(sumAsZero(...loggingLines, fma.cost, otherCostsSubtotal))!
  perUnit[144] = perUnitLegacy(subtotalCompanyLoggingCost, input.subtotalVolume)
  const totalCompanyLoggingCost = wholeDollars(addN(subtotalCompanyLoggingCost, totalSilvicultureCost))
  return {
    perUnit,
    otherCostsSubtotal,
    otherCostsPerUnit: perUnitLegacy(otherCostsSubtotal, input.otherCostsVolume),
    subtotalNoFma,
    subtotalCompanyLoggingCost,
    totalSilvicultureCost,
    totalCompanyLoggingCost,
    totalCompanyLoggingPerUnit: perUnitLegacy(totalCompanyLoggingCost, input.crownVolume),
  }
}

/** A Schedule 10 road's sub-grade: costs, transfers and the six deductions reported elsewhere. */
export interface Schedule10SubGrade {
  /** km */
  length?: number | null
  /** m */
  surfaceWidth?: number | null
  actualCost?: number | null
  /** Tree-to-truck transfer; may be negative. */
  ttTransfer?: number | null
  /** Other transfer; may be negative. */
  otherTransfer?: number | null
  lessBridges?: number | null
  lessCulverts?: number | null
  lessLandings?: number | null
  lessEndHaul?: number | null
  lessOverland?: number | null
  lessOtherEngineering?: number | null
}

/** Additional stabilizing (ballast, surfacing) laid on the sub-grade. */
export interface Schedule10Stabilizing {
  /** `N`, `C` or `D` in ILCR's code table. */
  ballastMethodCode?: string | null
  ballastMaterialCode?: string | null
  length?: number | null
  surfaceWidth?: number | null
  /** m */
  depth?: number | null
  /** Distance to the material source (km). */
  distanceToSource?: number | null
  actualCost?: number | null
  ttTransfer?: number | null
  otherTransfer?: number | null
}

/** Percentages of the excavated material; ILCR does not check they add to 100. */
export interface Schedule10Materials {
  solidRockPct?: number | null
  rippableRockPct?: number | null
  coarsePct?: number | null
  finePct?: number | null
  organicPct?: number | null
}

export interface Schedule10RoadDetail {
  roadName: string
  /** ILCR's Road Type code. */
  roadLifetimeCode?: string | null
  bec?: { zone: string; subzone?: string; variant?: string } | null
  sideSlopePct?: number | null
  subGrade: Schedule10SubGrade
  stabilizing?: Schedule10Stabilizing
  materials?: Schedule10Materials
  endHaul?: { distance?: number | null; volume?: number | null }
  overland?: { distance?: number | null; volume?: number | null }
  comments?: string
}

export interface Schedule10Derived {
  subGradeTotalCosts: number
  subGradeTotalDeductions: number
  subGradeTotal: number
  /** $/km, or null with no length. */
  subGradeCostPerKm: number | null
  stabilizingTotal: number
  stabilizingCostPerKm: number | null
  materialTotalPct: number
}

/** Legacy `sumBigDecimalValues` then `roundBigDecimal`: two decimals, null for no terms. */
const sum2 = (...values: Operand[]) => {
  const total = sumN(...values)
  return total === null ? null : halfUp(total, 2)
}
const orZero = (value: Operand) => value ?? 0

/**
 * Schedule 10's derived figures for one road. An absent cost counts as zero in a total (every total is
 * a number), and a cost per km is null when the length is missing or zero, as ILCR serves them.
 */
export function deriveSchedule10(detail: Schedule10RoadDetail): Schedule10Derived {
  const sg = detail.subGrade
  const st = detail.stabilizing ?? {}
  const m = detail.materials ?? {}
  const subGradeTotalCosts = sum2(orZero(sg.actualCost), orZero(sg.ttTransfer), orZero(sg.otherTransfer))!
  const subGradeTotalDeductions = sum2(
    orZero(sg.lessBridges),
    orZero(sg.lessCulverts),
    orZero(sg.lessLandings),
    orZero(sg.lessEndHaul),
    orZero(sg.lessOverland),
    orZero(sg.lessOtherEngineering),
  )!
  const subGradeTotal = halfUp(subGradeTotalCosts - subGradeTotalDeductions, 2)
  const stabilizingTotal = sum2(orZero(st.actualCost), orZero(st.ttTransfer), orZero(st.otherTransfer))!
  return {
    subGradeTotalCosts,
    subGradeTotalDeductions,
    subGradeTotal,
    subGradeCostPerKm: perUnitLegacy(subGradeTotal, sg.length),
    stabilizingTotal,
    stabilizingCostPerKm: perUnitLegacy(stabilizingTotal, st.length),
    materialTotalPct: [m.solidRockPct, m.rippableRockPct, m.coarsePct, m.finePct, m.organicPct].reduce<number>(
      (total, pct) => total + (pct ?? 0),
      0,
    ),
  }
}
