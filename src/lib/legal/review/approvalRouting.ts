import delegations from '../../../../packages/legal-rules/catalogue/forestry-delegations.json'
import {
  DISTRICTS,
  MULTIPLE_DISTRICTS,
  PROPONENTS,
  type ApprovalCase,
  type ApprovalContext,
  type ApprovalStepId,
  type SavedApprovalRecord,
} from './approvalCase'

const FOREST_ACT = 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/96157_00_multi'
const FRPA = 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/02069_01'
const FPPR = 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/14_2004'

export interface ApprovalSource {
  label: string
  url: string
}

interface ApprovalStep {
  id: ApprovalStepId
  title: string
  authority: string
  detail: string
  law: ApprovalSource
  matrix?: ApprovalSource
}

export interface ApprovalRoute {
  notice: string
  confirm: boolean
  steps: ApprovalStep[]
}

const forest = delegations.forestAct
const frpa = delegations.frpa
export const MAP_EXEMPTION_AUTHORITY = `${frpa.mapExemption.join(' / ')} (delegated by the Minister of Forests)`
export const dateHasDelegation = (date: string) => date >= delegations.from && date <= delegations.checkedThrough
export const districtName = (code: string | undefined) =>
  code === MULTIPLE_DISTRICTS ? 'Multiple districts' : DISTRICTS.find((district) => district.code === code)?.name

/** An advisory route for one stated activity. Case context does not set a rule answer or grant an exception. */
export function approvalRoute(context: ApprovalContext, date: string): ApprovalRoute {
  const { proponent, activity, land, district, tenure, timberSalesPlan } = context
  const confirm = (notice: string): ApprovalRoute => ({ notice, confirm: true, steps: [] })
  if (!proponent || !activity) return confirm('Choose the responsible party and the activity to review.')
  if (!land || land === 'mixed')
    return confirm('Confirm land status for the affected area. Review Crown and private portions separately.')
  if (land === 'private' || proponent === 'private-landowner')
    return confirm(
      'Confirm the governing land and tenure instruments, including Private Managed Forest Land status where relevant.',
    )
  if (!dateHasDelegation(date))
    return confirm(
      `The stored delegation matrices were checked for ${delegations.from} through ${delegations.checkedThrough}.`,
    )
  const office =
    district && district !== MULTIPLE_DISTRICTS
      ? `Confirm the receiving office for ${districtName(district)}.`
      : 'Check the receiving office for each affected district.'
  const result = (detail: string, ...steps: ApprovalStep[]): ApprovalRoute => ({
    notice: `${detail} ${office}`,
    steps,
    confirm: !district || district === MULTIPLE_DISTRICTS,
  })
  const tsm = proponent === 'timber-sales-manager'
  const tsl = proponent === 'timber-sale-holder'
  if ((tsl && tenure !== 'timber-sale') || (proponent === 'crown-licensee' && tenure === 'timber-sale'))
    return confirm(
      'Confirm the responsible party and tenure. A Timber Sale Licence holder requires a Timber Sale Licence.',
    )

  if (activity === 'construct-road' && tsm) {
    return result('Check the government construction authority and the applicable plan and site constraints.', {
      id: 'government-road',
      title: 'Government road construction',
      authority: forest.governmentRoad.join(' / '),
      detail:
        'Confirm which office exercises the construction power and retain the project authorization and road limits.',
      law: { label: 'Forest Act §121(1)(a) and FRPA §20.27', url: `${FOREST_ACT}#section121` },
      matrix: forest,
    })
  }
  if (activity === 'construct-road' || activity === 'maintain-road' || activity === 'use-fsr') {
    if (tsm)
      return confirm('Confirm the government authority for this activity and the status of the road with the district.')
    if (tenure !== 'timber-sale' && tenure !== 'other-eligible')
      return confirm('Confirm an eligible Forest Act tenure for the timber access application.')
    if (activity === 'use-fsr') {
      return result(
        'Check whether a road use permit or a specific exemption covers the Forest Service Road and use.',
        {
          id: 'road-use-permit',
          title: 'Road use permit',
          authority: forest.roadUse.join(' / '),
          detail: 'Verify the road, proposed use, other authorized users and applicable plans.',
          law: { label: 'Forest Act §119.5', url: `${FOREST_ACT}#section119.5` },
          matrix: forest,
        },
        {
          id: 'road-use-exemption',
          title: 'Road use exemption, if relied on',
          authority: frpa.roadUseExemption.join(' / '),
          detail:
            'Obtain the exemption and conditions. The decision considers forest resources, other users and maintenance.',
          law: { label: 'FRPA §22.1(2)–(3)', url: `${FRPA}#section22.1` },
          matrix: frpa,
        },
      )
    }
    return result('Check the applicable plan, road permit conditions and mandatory refusal grounds.', {
      id: 'road-permit',
      title: 'Road permit',
      authority: tsl
        ? 'Timber Sales Manager (statutory authority for the BCTS road permit pathway)'
        : forest.roadPermit.join(' / '),
      detail:
        'Verify the licence, proposed road or existing non-FSR, and its extent. For construction, review alternative access as well.',
      law: { label: 'Forest Act §§115 and 117', url: `${FOREST_ACT}#section115` },
      ...(tsl ? {} : { matrix: forest }),
    })
  }
  if (activity === 'publish-map' || activity === 'map-exemption') {
    const publication =
      tsm || tsl
        ? 'FRPA §15.2 assigns publication to the Timber Sales Manager under the FSP regime.'
        : 'Check whether the forest stewardship plan holder must publish the map under FRPA §15.1 before applying.'
    if (activity === 'publish-map') return result(publication)
    return result(publication, {
      id: 'map-exemption',
      title: 'Written forest operations map exemption',
      authority: MAP_EXEMPTION_AUTHORITY,
      detail:
        'Obtain the written decision covering the timber and area. Section 15.3 specifies the urgent timber grounds.',
      law: { label: 'FRPA §15.3', url: `${FRPA}#section15.3` },
      matrix: frpa,
    })
  }
  if (tsl && !timberSalesPlan)
    return confirm(
      'Confirm whether the activity is in a forest development unit or forest operations plan prepared by the Timber Sales Manager.',
    )
  const decision: ApprovalStep =
    activity === 'practice-exemption'
      ? {
          id: 'practice-exemption',
          title: 'Practice exemption decision',
          authority: frpa.practiceExemption.join(' / '),
          detail:
            'Identify the exact subsection and practice. Check the provision, tenure and statutory criteria against the decision.',
          law: { label: 'FPPR §91', url: `${FPPR}#section91` },
          matrix: frpa,
        }
      : {
          id: 'wildlife-exemption',
          title: 'Wildlife exemption decision',
          authority: 'Minister responsible for the Wildlife Act',
          detail: 'Confirm the responsible office and any delegation for this wildlife measure with that ministry.',
          law: { label: 'FPPR §92', url: `${FPPR}#section92` },
        }
  if (!tsl || timberSalesPlan === 'no')
    return result('Check the statutory conditions for the requested exemption.', decision)
  return result(
    'Record the consent to apply and the exemption decision as separate steps.',
    {
      id: 'tsm-consent',
      title: 'Consent to apply',
      authority: PROPONENTS['timber-sales-manager'],
      detail: 'Obtain the Timber Sales Manager’s consent before applying for the exemption.',
      law: { label: 'FPPR §106.2(3)', url: `${FPPR}#section106.2` },
    },
    decision,
  )
}

/** Changed inputs do not erase evidence. They identify which records need their coverage checked again. */
export function approvalBasis(
  { proponent, activity, land, tenure, district, timberSalesPlan }: ApprovalContext,
  date: string,
  footprint: string,
) {
  return JSON.stringify([proponent, activity, land, tenure, district, timberSalesPlan, date, footprint])
}

export function approvalRecordStatus(saved: SavedApprovalRecord | undefined, basis: string, date: string) {
  if (!saved) return 'Evidence needed'
  if (saved.basis !== basis || (saved.record.date && saved.record.date > date)) return 'Recheck recorded evidence'
  const { by, reference, area, outcome } = saved.record
  if (!by?.trim() || !reference?.trim() || !area?.trim() || !saved.record.date || !outcome) return 'Record incomplete'
  return outcome === 'refused' ? 'Refusal recorded' : 'Decision recorded'
}

export function approvalReview(approval: ApprovalCase, date: string, footprint: string) {
  const route = approvalRoute(approval.context, date)
  const basis = approvalBasis(approval.context, date, footprint)
  const precedingConsent = route.steps.some((step) => step.id === 'tsm-consent')
    ? approval.records?.['tsm-consent']
    : undefined
  const waitingOnConsent =
    route.steps.some((step) => step.id === 'tsm-consent') &&
    approvalRecordStatus(precedingConsent, basis, date) !== 'Decision recorded'
  const steps = route.steps.map((step) => ({
    ...step,
    status: approvalRecordStatus(approval.records?.[step.id], basis, date),
    waitingOnConsent: waitingOnConsent && (step.id === 'practice-exemption' || step.id === 'wildlife-exemption'),
  }))
  return { ...route, basis, steps }
}
