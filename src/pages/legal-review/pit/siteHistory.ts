import type { PitCheck, PitCheckContext, PitInput } from './types'

const bcLaws = 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/'
const sources = [
  { label: 'Environmental Management Act, ss. 40–40.1', url: bcLaws + '03053_04#section40' },
  { label: 'Contaminated Sites Regulation, ss. 3–4.7', url: bcLaws + '375_96_01#section3' },
  { label: 'Schedule 2 · specified industrial and commercial uses', url: bcLaws + '128_2022_Sch%202' },
  { label: 'BC OnLine Site Registry', url: 'https://www.bconline.gov.bc.ca/site_reg.html' },
  {
    label: 'Site Registry guide · PID, address and area searches',
    url: 'https://www.bconline.gov.bc.ca/pdf/site_reg.pdf',
  },
]
const separateDuties =
  'Check decommissioning, cessation, sale, insolvency and director’s orders separately under s. 40.'

export function siteHistoryCheck({ part, date, answers }: PitCheckContext): PitCheck {
  const use = answers['site-schedule-2-use']
  const approval = answers['site-application']
  const disturbance = answers['site-permit-disturbance']
  const permit = approval === 'permit'
  const application = approval === 'land' || approval === 'prescribed' || (permit && disturbance === 'yes')
  const inputs: PitInput[] = [
    {
      id: 'site-schedule-2-use',
      type: 'choice',
      label: 'Do site records or reasonable inquiries indicate a Schedule 2 use on the affected land?',
      options: [
        { value: 'yes', label: 'Yes, an actual specified use is documented or reasonably indicated' },
        { value: 'no', label: 'No specified use found after reasonable inquiries' },
      ],
    },
    {
      id: 'site-application',
      type: 'choice',
      label: 'Which development approval is sought for this footprint?',
      options: [
        { value: 'land', label: 'Subdivision or zoning, including rezoning, alone or alongside other approvals' },
        { value: 'prescribed', label: 'An activity confirmed as prescribed under s. 40(1)(b)(iii)' },
        { value: 'permit', label: 'Development or building permit only' },
        { value: 'none', label: 'No approval within s. 40(1) is sought' },
      ],
    },
  ]
  if (permit)
    inputs.push({
      id: 'site-permit-disturbance',
      type: 'choice',
      label: 'Is work under any of those development or building permits likely to disturb soil?',
      options: [
        { value: 'yes', label: 'Yes' },
        { value: 'no', label: 'No, based on the permitted work' },
      ],
    })
  const check: PitCheck = {
    id: 'site-history-disclosure',
    title: 'Site history and development application disclosure',
    status: 'unknown',
    inputs,
    sources,
    detail:
      'Check actual site history. Schedule 2 includes metal ore mining or milling at or near the surface (D.6) and mine tailings waste disposal (H.12). A mapped mineral claim leaves past use open. Search the Site Registry by current and former PIDs, address and location alongside historical plans and operating records.',
    record: {
      id: 'site-history-records',
      request: `Site-use history, BC Site Registry search and any site reports for the ${part === 'pit' ? 'pit' : 'access corridor'}, with the proposed applications and soil-disturbance plan as of ${date}`,
    },
  }
  if (date < '2021-02-01')
    return {
      ...check,
      detail: `The current site disclosure statement regime began February 1, 2021. Obtain the site-profile provisions, land-use history and application records in force on ${date}.`,
    }

  if (use === 'no' || approval === 'none' || (permit && disturbance === 'no')) {
    const reason =
      use === 'no'
        ? 'The recorded inquiries found no specified historical use.'
        : approval === 'none'
          ? 'The project records identify no development approval under s. 40(1).'
          : 'The only reported applications are development or building permits for activities unlikely to disturb soil.'
    return {
      ...check,
      status: 'not-triggered',
      record: undefined,
      detail: `${reason} Section 40(1) requires both a specified use and a qualifying development approval. ${separateDuties}`,
    }
  }
  if (use !== 'yes' || !application) return { ...check, detail: `${check.detail} ${separateDuties}` }

  const exempt = answers['site-disclosure-exemption'] === 'claimed'
  inputs.push({
    id: 'site-disclosure-exemption',
    type: 'choice',
    label: 'Is a regulation exemption relied on for this application?',
    options: [
      { value: 'claimed', label: 'Yes, identify and document the provision' },
      { value: 'none', label: 'No exemption claimed' },
    ],
  })
  const exemptScope = permit
    ? 'Section 4.2(2) covers permits sought solely for specified purposes, including paving. Check every activity covered by the permit.'
    : approval === 'land'
      ? 'Check the subdivision and zoning exceptions in ss. 4.1–4.3.'
      : 'Identify the prescribing provision and confirm that the exemption covers this activity.'
  if (exempt)
    return {
      ...check,
      status: 'review',
      detail: `Verify the specific exemption, its conditions and covered land. Section 4 requires additional conditions when relying on an approval in principle or certificate of compliance, including reasonable inquiries about subsequent contamination. ${exemptScope} ${separateDuties}`,
      record: {
        id: 'site-disclosure-exemption',
        request: `Applicable exemption provision, supporting site or compliance records and evidence that every condition held for the application on ${date}`,
      },
    }
  return {
    ...check,
    status: 'review',
    detail: `A specified use and a qualifying application are reported. Subject to an applicable exemption, s. 3 calls for the statement when the written application is presented to the approving officer or municipality. Check the resulting investigation and compliance file under s. 40.1. ${separateDuties}`,
    record: {
      id: 'site-disclosure-statement',
      request: `Filed site disclosure statement, receipt or registry record and any required investigation, release or compliance decision for the relevant land use and application on ${date}`,
    },
  }
}
