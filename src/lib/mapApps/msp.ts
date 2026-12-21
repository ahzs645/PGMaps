export const MSP_FACILITIES_URL = '/data/health/msp-facilities.geojson'
export const MSP_CENTER: [number, number] = [-124.7, 53.3]

export type PayeeType = 'hospital' | 'clinic' | 'diagnostic_facility'

interface MspFacilityProperties {
  id: string
  payeeName: string
  payeeType: PayeeType
  fiscalYearCount: number
  firstFiscalYear: string
  latestFiscalYear: string
  firstFiscalStartYear: number
  latestFiscalStartYear: number
  totalAmount: number
  maxAnnualAmount: number
  averageAnnualAmount: number
  annualPayments?: Array<{
    fiscalYear: string
    fiscalStartYear: number
    amount: number
  }>
  matchMethod: string
  matchScore: number
  matchedName: string | null
  matchedAddress: string | null
  matchedLocality: string | null
  matchedPostalCode: string | null
  matchedPhone: string | number | null
  matchedWebsite: string | null
  matchedHealthAuthority: string | null
}

export type MspFacility = GeoJSON.Feature<GeoJSON.Point, MspFacilityProperties>

export interface MspFacilityCollection extends GeoJSON.FeatureCollection<GeoJSON.Point, MspFacilityProperties> {
  metadata?: {
    generatedAt?: string
    facilityPayees?: number
    matchedFacilities?: number
    unmatchedFacilities?: number
    totalAmount?: number
    matchedAmount?: number
    matchedAmountShare?: number
    fiscalStartYearRange?: {
      min: number
      max: number
    }
  }
}

export const MSP_TYPES = {
  hospital: { label: 'Hospitals', color: '#ef4444' },
  clinic: { label: 'Clinics', color: '#10b981' },
  diagnostic_facility: { label: 'Diagnostics', color: '#0ea5e9' },
}

export function mspFiscalYears(source: MspFacilityCollection | null | undefined) {
  const range = source?.metadata?.fiscalStartYearRange
  const { min, max } =
    range && Number.isFinite(range.min) && Number.isFinite(range.max)
      ? range
      : (source?.features ?? []).reduce(
          (range, feature) => ({
            min: Math.min(range.min, feature.properties.firstFiscalStartYear),
            max: Math.max(range.max, feature.properties.latestFiscalStartYear),
          }),
          { min: 2014, max: 2024 },
        )
  return Array.from({ length: Math.max(0, max - min + 1) }, (_, i) => min + i)
}

export function filterMsp(facilities: MspFacility[], type: string, query: string) {
  const term = query.trim().toLowerCase()
  return facilities.filter(({ properties: props, geometry }) => {
    if (geometry?.type !== 'Point' || (type !== 'all' && props.payeeType !== type)) return false
    return (
      !term ||
      [
        props.payeeName,
        props.matchedName,
        props.matchedLocality,
        props.matchedHealthAuthority,
        props.matchedAddress,
      ].some((value) => value?.toLowerCase().includes(term))
    )
  })
}

export function periodAmount(feature: MspFacility, years: Set<number>): number {
  return (feature.properties.annualPayments ?? []).reduce(
    (sum, payment) => (years.has(payment.fiscalStartYear) ? sum + payment.amount : sum),
    0,
  )
}

export function mspPeriodLabel(year: number, singleYear: boolean) {
  return `${singleYear ? 'Fiscal year' : 'Cumulative through'} ${year}/${year + 1}`
}
