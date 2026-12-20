/**
 * A PGMaps road estimate written as an ILCR Schedule 10 road detail. A PROPOSED mapping, for the owner
 * to confirm: ILCR reports a mill's actual costs after the fact, a PGMaps design estimates one road
 * ahead of it, and the two split costs differently. What is mapped and what is left out is returned
 * with the record so nothing is dropped silently. DOM-free.
 */
import type { Schedule10Materials, Schedule10RoadDetail } from './schedules'

/** One new road's estimated costs, in the terms Schedule 10 asks for. Dollars, km, m. */
export interface RoadEstimate {
  roadName: string
  lengthKm: number
  surfaceWidthM?: number | null
  /**
   * The whole new-road construction cost: clearing, stripping, cut, fill and its placement, haul of
   * material along the road, mobilization and fixed costs, structures included.
   */
  constructionCost: number
  /** Parts of `constructionCost` ILCR takes on other schedules: they become its "Less" lines. */
  bridgesCost?: number | null
  culvertsCost?: number | null
  landingsCost?: number | null
  endHaulCost?: number | null
  /** Surfacing or ballast laid on the sub-grade: material, pit preparation and its haul. */
  surfacingCost?: number | null
  surfacingDepthM?: number | null
  distanceToSourceKm?: number | null
  materials?: Schedule10Materials
  sideSlopePct?: number | null
  bec?: { zone: string; subzone?: string; variant?: string } | null
}

export function schedule10FromRoadEstimate(estimate: RoadEstimate): Schedule10RoadDetail {
  const surfaced = (estimate.surfacingCost ?? 0) > 0
  return {
    roadName: estimate.roadName,
    bec: estimate.bec ?? null,
    sideSlopePct: estimate.sideSlopePct ?? null,
    subGrade: {
      length: estimate.lengthKm,
      surfaceWidth: estimate.surfaceWidthM ?? null,
      actualCost: Math.round(estimate.constructionCost),
      lessBridges: roundOrNull(estimate.bridgesCost),
      lessCulverts: roundOrNull(estimate.culvertsCost),
      lessLandings: roundOrNull(estimate.landingsCost),
      lessEndHaul: roundOrNull(estimate.endHaulCost),
    },
    stabilizing: surfaced
      ? {
          length: estimate.lengthKm,
          surfaceWidth: estimate.surfaceWidthM ?? null,
          depth: estimate.surfacingDepthM ?? null,
          distanceToSource: estimate.distanceToSourceKm ?? null,
          actualCost: Math.round(estimate.surfacingCost!),
        }
      : undefined,
    materials: estimate.materials,
  }
}

const roundOrNull = (value: number | null | undefined) => (value == null ? null : Math.round(value))

/** The road designer's full-cost ledger, by its field names (`fullCostComparison.ts`'s `FullCostLedger`). */
export interface RoadCostLedgerLike {
  newConstruction: number
  internalMaterialHaul: number
  newConstructionFixed: number
  sourceMaterials: number
  sourcePreparation: number
  supplyNetworkHaul: number
  supplyConnectorHaul: number
  networkRehabilitation: number
  networkAccess: number
  networkStructures: number
  networkFixed: number
  contingency: number
}

export interface LedgerMapping {
  estimate: RoadEstimate
  /** Ledger amounts not reported on Schedule 10, each with where it would go instead. */
  leftOut: { key: keyof RoadCostLedgerLike; amount: number; reason: string }[]
}

/**
 * The road designer's ledger as a Schedule 10 estimate. New construction, its internal haul and fixed
 * costs are the sub-grade's actual cost; materials from sources, their preparation and supply haul are
 * the stabilizing cost (the designer's materials are surfacing, fill and waste together, so this
 * over-states stabilizing where a source supplies fill). Work on the existing network is road
 * management or upgrading (Schedule 6 and 7A/7B), and contingency is not a cost, so both are left out.
 * Structures inside new construction are not split out unless `structures` says how much they were.
 */
export function roadEstimateFromLedger(
  ledger: RoadCostLedgerLike,
  road: { name: string; lengthKm: number; surfaceWidthM?: number | null },
  structures: { bridges?: number; culverts?: number } = {},
): LedgerMapping {
  const leftOut: LedgerMapping['leftOut'] = []
  const leave = (key: keyof RoadCostLedgerLike, reason: string) => {
    if (ledger[key] > 0) leftOut.push({ key, amount: ledger[key], reason })
  }
  leave('networkRehabilitation', 'Existing road upgrading: Schedule 6 (road management), not new construction.')
  leave('networkAccess', 'Existing road access: Schedule 6 (road management).')
  leave('networkStructures', 'Structures on existing roads: Schedules 7A (bridges) and 7B (culverts).')
  leave('networkFixed', 'Fixed costs on the existing network: Schedule 6.')
  leave('contingency', 'An allowance, not an incurred cost: ILCR reports actual costs.')
  return {
    estimate: {
      roadName: road.name,
      lengthKm: road.lengthKm,
      surfaceWidthM: road.surfaceWidthM ?? null,
      constructionCost: ledger.newConstruction + ledger.internalMaterialHaul + ledger.newConstructionFixed,
      bridgesCost: structures.bridges ?? null,
      culvertsCost: structures.culverts ?? null,
      surfacingCost:
        ledger.sourceMaterials + ledger.sourcePreparation + ledger.supplyNetworkHaul + ledger.supplyConnectorHaul,
    },
    leftOut,
  }
}
