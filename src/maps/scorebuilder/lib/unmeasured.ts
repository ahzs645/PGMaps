import type { RegionDataCounts, ScoreMetricKey } from '../types'
import type { RegionMetricRow } from './scoring'

/**
 * What each average, share and rate is divided by. Where that is zero there is nothing to
 * measure, which is not a measurement of zero: an area without restaurants has no food risk
 * score, and one without a restaurant that failed has a score of 0. Counts and densities are not
 * here, because no parks in an area is a real zero.
 */
const DIVISORS: Readonly<Partial<Record<ScoreMetricKey, Exclude<keyof RegionDataCounts, 'areaMeasures'>>>> = {
  activeShare: 'statusKnownCount',
  foodRiskScore: 'restaurantRatedCount',
  criticalViolationRate: 'inspectionCount',
  followUpRate: 'inspectionCount',
  avgAssessedValue: 'parcelCount',
  vacantParcelShare: 'parcelCount',
  multiFamilyShare: 'parcelCount',
  commercialShare: 'parcelCount',
  valueGrowth10y: 'propertyGrowthCount',
  buildingAge: 'yearBuiltCount',
  pre1980HousingShare: 'yearBuiltCount',
  landValueShare: 'assessedValueSum',
  crimePerCapita: 'populationSum',
  recentCrimeShare: 'crimeCount',
  transitServiceSpan: 'transitStopCount',
  transitTripsPerStop: 'transitStopCount',
  cimdComposite: 'cimdPopulationWeight',
  cimdResidentialInstability: 'cimdPopulationWeight',
  cimdEconomicDependency: 'cimdPopulationWeight',
  cimdSituationalVulnerability: 'cimdPopulationWeight',
  cimdEthnoCulturalComposition: 'cimdPopulationWeight',
  // Worked out partly from the deprivation index, and wrong without it.
  shadeGap: 'cimdPopulationWeight',
}

/**
 * The rows with `NaN` for every value that could not be measured. The Density and Correlation
 * labs read these, so an area with nothing to measure is left out of the figures and drawn as no
 * data. The Index Lab keeps the zeros: its own coverage rules decide what a missing value does to
 * a score.
 */
export function withoutUnmeasured(rows: RegionMetricRow[]): RegionMetricRow[] {
  return rows.map((row) => {
    const missing = Object.entries(DIVISORS).filter(
      ([key, divisor]) => key in row.metrics && !(row.counts[divisor!] > 0),
    )
    if (!missing.length) return row
    return { ...row, metrics: { ...row.metrics, ...Object.fromEntries(missing.map(([key]) => [key, Number.NaN])) } }
  })
}
