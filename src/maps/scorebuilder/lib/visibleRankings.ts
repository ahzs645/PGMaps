import { MINIMUM_DATA_COVERAGE, type ScoredBoundaryRegion } from '../types'

// Filter after scoring against the whole study area. Only the displayed ranks change.
export function visibleRankings(
  scores: readonly ScoredBoundaryRegion[],
  requireCoverage = true,
  passes?: (row: ScoredBoundaryRegion) => boolean,
): ScoredBoundaryRegion[] {
  return scores
    .filter((row) => (!requireCoverage || row.dataCoverageScore >= MINIMUM_DATA_COVERAGE) && (!passes || passes(row)))
    .map((row, index) => ({
      ...row,
      rank: index + 1,
      rankInterval: [index + 1, index + 1] as [number, number],
    }))
}
