import { CITY_PROPERTY_RECORDS } from './parcelRecords'
import { areaCutoffsDiffer, PARCEL_MAP } from './parcelMap'
import { alignmentTolerance } from './measure'
import { reviewHousing } from './housing'
import type { ParcelScreen } from './screen'
import { historicalParcelLink, HOUSING_SOURCES, OVERLAYS, type BylawLink } from './sources'
import { zoningExhibitSource } from './zoningExhibits'
import { NONCONFORMING, parcelHistoryEvidence } from './zoningHistory'
import { parcelLineage } from './parcelLineage'

export interface ParcelReviewItem {
  id: string
  title: string
  details: string[]
  nextEvidence: string
  sources: BylawLink[]
}

const titlePlan: BylawLink = {
  label: 'LTSA plans and title records',
  url: 'https://ltsa.ca/property-owners/how-can-i/search-for-a-title/',
}

function nextLayerEvidence(id: string, unavailable: boolean) {
  if (unavailable) return 'Retrieve the dated publisher layer and rerun the footprint check.'
  if (id === 'zoning' || id.startsWith('zoning-exhibit-'))
    return 'Retrieve the signed amendment and adopted map, any later amendments, and the applicable registered survey plan.'
  if (id.startsWith('bia'))
    return 'Confirm the adopted boundary exhibit and request the City’s parcel taxation or assessment determination.'
  if (id.includes('flood') || id.includes('hazard') || id.includes('slope'))
    return 'Retrieve the adopted development permit area schedule and any applicable site-specific hazard report.'
  if (id.includes('utility') || id.includes('servicing'))
    return 'Request the City’s servicing confirmation and the parcel’s connection or as-built records.'
  return 'Confirm the dated official schedule and any site-specific permit, exemption, or approval for this parcel.'
}

export function parcelReviewItems(pid: string | null, result: ParcelScreen | undefined): ParcelReviewItem[] {
  const lineage = parcelLineage(pid)
  const items: ParcelReviewItem[] = parcelHistoryEvidence(pid).flatMap((e): ParcelReviewItem[] => {
    if (e.type === 'Legal description discrepancy · review required')
      return [
        {
          id: `signed-${e.amendment}`,
          title: `Bylaw ${e.amendment} wording`,
          details: [e.detail],
          nextEvidence:
            'Request the signed bylaw with its sealed appendix and any Council correction or amending bylaw.',
          sources: [...e.sources, CITY_PROPERTY_RECORDS],
        },
      ]
    if (e.type !== 'Historical lawful non-conforming use') return []
    return [
      {
        id: `use-${e.amendment}`,
        title: 'Lawful non-conforming use',
        details: [e.detail],
        nextEvidence:
          'Obtain permits or occupancy records and dated evidence of lawful use before adoption and continuity afterward, including any interval of discontinuance.',
        sources: [...e.sources, NONCONFORMING.use, CITY_PROPERTY_RECORDS],
      },
    ]
  })
  if (lineage?.amendment === '9446')
    items.push({
      id: 'lineage-9446',
      title: 'Vista Ridge parcel succession',
      details: [lineage.finding],
      nextEvidence:
        'Obtain the registered subdivision plan and title history connecting old Lot 1 and the current PIDs, then verify the adopted exhibit against those surveyed boundaries.',
      sources: [...lineage.sources, titlePlan],
    })
  if (pid === '005235847')
    items.push({
      id: 'application-9591',
      title: 'Old Summit Lake Road application file',
      details: ['The recorded Council adoption and the planning file status are separate milestones.'],
      nextEvidence:
        'Check the City application file RZ100860 for its administrative closure and confirm the effective date and conditions in the signed bylaw.',
      sources: [CITY_PROPERTY_RECORDS],
    })
  const historical = historicalParcelLink(pid)
  if (historical)
    items.push({
      id: 'road-closure',
      title: 'Historical road closure',
      details: [historical.note],
      nextEvidence:
        'Obtain the registered road-closure plan and later subdivision plans linking the closed highway to this PID.',
      sources: [historical.bylaw, titlePlan],
    })
  if (result?.notes.length)
    items.push({
      id: 'parcel-boundary',
      title: 'Parcel or jurisdiction discrepancy',
      details: result.notes,
      nextEvidence:
        'Verify the surveyed parcel outline, PID and jurisdiction using the registered plan and the official municipal boundary.',
      sources: [titlePlan],
    })
  for (const overlay of result?.overlays ?? []) {
    if (overlay.status !== 'review' && overlay.status !== 'unavailable') continue
    const source = zoningExhibitSource(overlay.id) ?? OVERLAYS.find(({ id }) => id === overlay.id)
    items.push({
      id: overlay.id,
      title: source?.label ?? overlay.id,
      details: overlay.notes,
      nextEvidence: nextLayerEvidence(overlay.id, overlay.status === 'unavailable'),
      sources: [...(source ? [source.bylaw, ...(source.also ?? [])] : []), ...(overlay.links ?? [])],
    })
  }
  if (result?.utilityEvidence && (!result.utilityEvidence.water || !result.utilityEvidence.sanitary))
    items.push({
      id: 'connections',
      title: 'Water or sewer connection',
      details: ['The mapped utility evidence has an unresolved connection.'],
      nextEvidence: 'Request the City’s service connection or as-built records for the parcel.',
      sources: [CITY_PROPERTY_RECORDS],
    })
  if (result && !result.outsideCity) {
    const provincial = result.parcelMapArea
    const areaMismatch =
      provincial?.status === 'found' &&
      (Math.abs(provincial.squareMetres - result.parcelArea) > alignmentTolerance(result.parcelArea) ||
        areaCutoffsDiffer(result.parcelArea, provincial.squareMetres))
    if (areaMismatch || (provincial && provincial.status !== 'found'))
      items.push({
        id: 'legal-area',
        title: 'Legal parcel area',
        details: [
          areaMismatch
            ? 'The assessment and provincial parcel areas need reconciliation.'
            : 'A unique active provincial parcel area was unavailable.',
        ],
        nextEvidence: 'Confirm the legal lot and survey area, then apply the housing thresholds to that area.',
        sources: [PARCEL_MAP, titlePlan, HOUSING_SOURCES.regulation],
      })
    const schedule = result.scheduleK
    const differs =
      schedule?.city &&
      (schedule.city.coverage !== schedule.assessment.coverage ||
        schedule.city.overlap !== schedule.assessment.overlap ||
        Math.abs(schedule.city.squareMetres - schedule.assessment.squareMetres) > alignmentTolerance(result.parcelArea))
    if (!schedule || differs || reviewHousing(result)?.scheduleKOutsideUrban)
      items.push({
        id: 'eligibility-map',
        title: 'Schedule K eligibility map',
        details: [
          'Check the eligibility figure against the legal parcel and the applicable urban containment boundary.',
        ],
        nextEvidence:
          'Obtain the adopted Schedule K sheet and OCP boundary, and verify the surveyed lot overlay for the provision that uses each map.',
        sources: [HOUSING_SOURCES.citySchedule, HOUSING_SOURCES.cityConditions, titlePlan],
      })
  }
  return items
}
