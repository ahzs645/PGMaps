import type { ParcelScreen } from './screen'
import { housingSubdivision, housingZoneProvision, URBAN_CONTAINMENT_ID, type BylawLink } from './sources'

export interface HousingReview {
  zoneLinks: BylawLink[]
  subdivision: NonNullable<ReturnType<typeof housingSubdivision>>[]
  zoneSummary: string
  urbanSummary: string
  scheduleKOutsideUrban: boolean
  areaBand: 3 | 4 | null
  areaNote?: string
  transitOrientedCue: boolean
  permitAreas: string[]
  transitSizeMet: boolean
}

const PERMIT_AREAS = [
  ['flood', 'flood hazard'],
  ['wildfire', 'wildfire hazard'],
  ['slopes', 'significant slopes'],
  ['groundwater', 'groundwater protection'],
  ['riparian', 'riparian protection'],
] as const

/** Summarize mapped evidence while retaining the statutory and municipal eligibility questions. */
export function reviewHousing(parcel: ParcelScreen): HousingReview | null {
  if (parcel.outsideCity) return null
  const layer = (id: string) => parcel.overlays.find((item) => item.id === id)
  const zoning = layer('zoning')
  const urban = layer(URBAN_CONTAINMENT_ID)
  const zoneLinks =
    zoning?.labels.flatMap(({ name }) => {
      const link = housingZoneProvision(name)
      return link ? [link] : []
    }) ?? []
  const subdivision = zoning?.labels.flatMap(({ name }) => housingSubdivision(name) ?? []) ?? []

  let zoneSummary: string
  if (!zoning?.labels.length) {
    zoneSummary = 'Mapped zoning needs confirmation before checking the City density provisions.'
  } else if (!zoneLinks.length) {
    zoneSummary =
      'The mapped codes have no identified local small-scale housing density clause in this screen. Check the permitted uses if a restricted zone is in question.'
  } else {
    zoneSummary = 'The mapped zoning includes a City density clause tied to § 5.18.'
    if (zoning.labels.length > 1) zoneSummary += ' Confirm which zone governs the proposed footprint.'
  }

  let urbanSummary = 'The OCP urban containment layer is unavailable.'
  if (urban?.status === 'no-overlap') {
    urbanSummary =
      'The assessment footprint has no mapped overlap with the OCP urban containment boundary. Confirm the applicable statutory boundary.'
  } else if (urban?.squareMetres && urban.geometry) {
    urbanSummary = 'The assessment footprint intersects the current OCP urban containment area.'
  } else if (urban?.status === 'review') {
    urbanSummary =
      'The OCP urban containment boundary touches the assessment footprint. Verify the legal parcel boundary.'
  }

  const size = parcel.parcelArea
  const areaBand = zoneLinks.length && size <= 4050 ? (size <= 280 ? 3 : 4) : null
  let areaNote: string | undefined
  if (zoneLinks.length && size >= 4000 && size < 4050) {
    areaNote =
      'City § 5.18.1(b) pairs 0.4 ha (4,000 m²) with 4,050 m². The mapped area falls between the two strict cutoffs. Confirm legal area and the local interpretation before applying a unit limit.'
  } else if (zoneLinks.length && size === 4050) {
    areaNote =
      'The measured area is 4,050 m². The City clause uses less than 4,050 m², while the statutory parcel-size exemption begins above 4,050 m². Confirm the legal area and City interpretation.'
  } else if (zoneLinks.length && size > 4050) {
    areaNote =
      'The mapped area exceeds 4,050 m², the statutory parcel-size exemption threshold. Verify the legal parcel area.'
  }
  return {
    zoneLinks,
    subdivision,
    zoneSummary,
    urbanSummary,
    scheduleKOutsideUrban: parcel.scheduleK?.assessment.overlap === 'mapped' && urban?.status === 'no-overlap',
    areaBand,
    areaNote,
    transitOrientedCue: !!layer('ocp-land-use')?.labels.some(({ name }) => name === 'Transit Oriented Area'),
    permitAreas: PERMIT_AREAS.flatMap(([id, label]) => ((layer(id)?.squareMetres ?? 0) > 0.01 ? [label] : [])),
    transitSizeMet: size >= 281,
  }
}
