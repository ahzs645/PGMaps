import type { GroundContextRead, GroundRead } from '@/lib/legal/ground/groundRecord'
import { groundLayer } from '@/lib/legal/groundInstruments'
import { minePermitLayers } from './miningLayers'
import type { PitCheck, PitCheckContext, PitInput } from './types'

const bcLaws = 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/'
const codePdf =
  'https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/mineral-exploration-mining/documents/health-and-safety/code-review/minescode_june_2026.pdf'
const codeEditions = {
  label: 'BC Mines Code editions and effective dates',
  url: 'https://www2.gov.bc.ca/gov/content/industry/mineral-exploration-mining/health-safety/health-safety-and-reclamation-code-for-mines-in-british-columbia',
}
const codeEffective = '2026-06-22'
const permitReg = { label: 'Permit Regulation, s. 8', url: bcLaws + '99_2013#section8' }
const permitRecord = {
  id: 'permission',
  request: 'Mines Act permit and approved pit plan, or the documented basis for an exemption',
}

const minesAct = (section: number, sections: string) => ({
  label: 'Mines Act, ' + sections,
  url: bcLaws + '96293_01#section' + section,
})
const code = (sections: string, page: number) => ({
  label: 'June 2026 Mines Code, ' + sections,
  url: codePdf + '#page=' + page,
})

const aggregateBasis = {
  id: 'aggregate-rights',
  label: 'Basis claimed for taking gravel from this footprint',
  type: 'choice',
  options: [
    { value: 'crown', label: 'Crown aggregate disposition' },
    { value: 'private', label: 'Private grant or agreement' },
    { value: 'public-works', label: 'Crown grant reservation for a public work' },
    { value: 'mixed', label: 'Multiple or unresolved rights' },
  ],
} satisfies PitInput

function footprintReferences(results: readonly (GroundContextRead | undefined)[]) {
  const files = new Set(results.flatMap((r) => r?.features.map((f) => f.id) ?? []))
  const boundaries = new Set(results.flatMap((r) => r?.slivers?.map((f) => f.id) ?? []))
  return [
    ...(files.size ? ['The footprint overlaps ' + [...files].join(', ') + '.'] : []),
    ...(boundaries.size ? ['Small boundary overlaps include ' + [...boundaries].join(', ') + '.'] : []),
  ].join(' ')
}

function aggregateFiles(read?: GroundRead) {
  const result = read?.context?.find((r) => r.layer === 'tantalis')
  if (!result) return 'The TANTALIS Crown land lookup is outstanding.'
  const references = footprintReferences([result])
  const note =
    result.status === 'failed'
      ? 'The TANTALIS lookup failed.'
      : result.status === 'truncated'
        ? 'TANTALIS returned partial results.'
        : ''
  if (references)
    return [
      note,
      references,
      'Check each Crown land file in GATOR for tenure history, application or issued status, purpose and terms. The file may concern a different use.',
    ]
      .filter(Boolean)
      .join(' ')
  if (note) return note + ' Complete the registry search for this footprint.'
  return 'TANTALIS returned no mapped Crown land disposition or application here. Check tenure history in GATOR and the original grant.'
}

function aggregateCheck({ answers, read }: PitCheckContext): PitCheck {
  const basis = answers[aggregateBasis.id]
  const details: Record<string, string> = {
    crown:
      'Obtain the executed Crown aggregate disposition and survey. Check the holder, term, material, removal area and any royalty terms under Land Act s. 28.',
    private:
      'Trace the right to take gravel through the Crown grant, reservations, current title and any transfer or extraction agreement. Check that the rights holder authorized this operator and removal area.',
    'public-works':
      'Check whether the grant carries the s. 50(1)(a)(iv) reservation. Obtain government authority for the person taking material and evidence that the material is required for the named road or other public work.',
    mixed:
      'Match each part of the removal area to its original grant, reservations, disposition or rights-holder agreement. Leave the unaccounted-for portions open.',
  }
  const selected = aggregateBasis.options.find(({ value }) => value === basis)
  return {
    id: 'aggregate-extraction',
    title: 'Right to take sand and gravel',
    status: selected && basis !== 'mixed' ? 'review' : 'unknown',
    detail:
      'The Mineral Tenure Act excludes sand and gravel from its definition of a mineral. ' +
      (selected
        ? details[selected.value]
        : 'Identify who controls the aggregate and obtain the instrument authorizing removal across the pit.') +
      ' ' +
      aggregateFiles(read),
    sources: [
      { label: 'Mineral Tenure Act, s. 1', url: bcLaws + '96292_01#section1' },
      { label: 'Land Act, ss. 11 and 28', url: bcLaws + '96245_01#section28' },
      { label: 'Land Act, s. 50(1)(a)(iv)', url: bcLaws + '96245_01#section50' },
      {
        label: 'BC Crown aggregate and quarry dispositions',
        url: 'https://www2.gov.bc.ca/gov/content/industry/crown-land-water/crown-land/crown-land-uses/aggregates-quarry-materials',
      },
      { label: 'BC Crown land registry (GATOR)', url: 'https://a100.gov.bc.ca/pub/gator/' },
      { label: 'TANTALIS Crown land tenures', url: groundLayer('tantalis')!.catalogue },
    ],
    inputs: [aggregateBasis],
    record: {
      id: 'aggregate-rights',
      request: 'Grant, Crown disposition or rights-holder authority and survey supporting gravel removal',
    },
  }
}

/** Permit boundaries are leads even when only a small overlap or part of an inventory was returned. */
function mappedPermits(read?: GroundRead) {
  const results = minePermitLayers.map((layer) => read?.context?.find((row) => row.layer === layer.id))
  const references = footprintReferences(results)
  const complete = results.every((r) => r?.status === 'read')
  let detail = 'The public mine-area inventories are incomplete.'
  if (references)
    detail +=
      ' ' +
      references +
      ' Quote the permit, mine or Notice of Work number when requesting the signed files from the permitting office.'
  else if (complete) detail += ' Neither inventory returned a boundary here.'
  if (!complete) detail += ' A full lookup of both public inventories is outstanding.'
  if (read?.asOf) detail += ' The published boundaries cannot reconstruct permit coverage on the assessment date.'
  return detail
}

const authorizationBasis = {
  id: 'mine-authorization',
  label: 'Mines Act authorization claimed for the proposed work',
  type: 'choice',
  options: [
    { value: 'permit', label: 'Issued permit or amendment' },
    { value: 'written-exemption', label: 'Written chief permitting officer exemption' },
    { value: 'transportation-exemption', label: 'Transportation ministry exemption under s. 8' },
    { value: 'other', label: 'Other claimed statutory basis' },
  ],
} satisfies PitInput

const yesNo = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
]
const transportationFacts: PitInput[] = [
  {
    id: 'mine-transport-exclusive',
    label: 'Is the mine operated exclusively by or for the Transportation Act ministry?',
    type: 'choice',
    options: yesNo,
  },
  {
    id: 'mine-reviewable-category',
    label: 'Is the mine within a prescribed reviewable-project category?',
    type: 'choice',
    options: yesNo,
  },
]

function permitCheck(context: PitCheckContext): PitCheck {
  const { answers, date, read } = context
  // BC Reg. 6/2021 amended the current transportation exemption on this date.
  const currentExemption = date >= '2021-01-25'
  const choices = currentExemption
    ? authorizationBasis
    : {
        ...authorizationBasis,
        options: authorizationBasis.options.filter((o) => o.value !== 'transportation-exemption'),
      }
  const selected = choices.options.find((o) => o.value === answers[authorizationBasis.id])
  const basis = selected?.value
  let path =
    'Confirm the s. 10 permit, approved mine plan and conditions before work begins, or document the exemption and its conditions.'
  if (basis === 'permit')
    path =
      'Compare the signed permit, approved plan and amendments with the applicant, dates, materials and proposed disturbance boundary.'
  if (basis === 'written-exemption')
    path =
      'Obtain the chief permitting officer’s written s. 10(2) exemption. Match the person, activities, footprint, dates and conditions to this proposal.'
  if (basis === 'transportation-exemption') {
    path =
      'Section 8 requires both exclusive operation by or for the Transportation Act ministry and a mine outside the prescribed reviewable-project categories. Obtain the operating agreement and project classification for the whole mine.'
    if (answers['mine-transport-exclusive'] === 'no' || answers['mine-reviewable-category'] === 'yes')
      path =
        'At least one supplied fact defeats the s. 8 transportation-ministry exemption. Obtain the s. 10 permit or another documented exemption covering the proposed work.'
    else if (answers['mine-transport-exclusive'] === 'yes' && answers['mine-reviewable-category'] === 'no')
      path =
        'The two supplied answers support review under s. 8. Verify exclusive operation by or for the Transportation Act ministry in the operating agreement and the whole-mine classification against the prescribed project categories.'
  }
  if (basis === 'other')
    path =
      'Identify the exact exemption provision in force, the person and activities it covers, and evidence for every condition.'
  if (basis === 'other' && date >= codeEffective)
    path += ' Code 10.2.10(1) concerns the plan submission provisions in 10.2.1–10.2.5.'
  if (date >= codeEffective && (basis === 'permit' || !selected))
    path += ' Code 10.1.2 specifies the Notice of Work mine plan and reclamation program for gravel pits.'
  return {
    id: 'mine-authorization',
    title: 'Gravel pit permit and approved plan',
    status: selected ? 'review' : 'unknown',
    detail: path + ' ' + mappedPermits(read),
    sources: [
      minesAct(1, 's. 1, definition of mine'),
      minesAct(10, 's. 10'),
      ...(currentExemption ? [permitReg] : []),
      ...(date >= codeEffective ? [code('10.1.2', 321)] : [codeEditions]),
      ...(date >= codeEffective && basis === 'other' ? [code('10.2.10(1)', 326)] : []),
      ...(basis === 'transportation-exemption'
        ? [{ label: 'Reviewable Projects Regulation, s. 10 and Table 6', url: bcLaws + '243_2019#section10' }]
        : []),
      { label: 'MineSpace permit files for authorized users', url: 'https://minespace.gov.bc.ca/' },
      { label: 'BC Mine Information public major-mine records', url: 'https://mines.nrs.gov.bc.ca/' },
    ],
    inputs: basis === 'transportation-exemption' ? [choices, ...transportationFacts] : [choices],
    record: permitRecord,
  }
}

function managerCheck({ date }: PitCheckContext): PitCheck {
  const currentCode = date >= codeEffective
  return {
    id: 'mine-manager',
    title: 'Mine manager appointment',
    status: 'review',
    detail:
      'Identify the owner or agent and the mine manager appointed before work starts. Check continuous coverage, the immediate written notice to the inspector and the written designation for absences.' +
      (currentCode
        ? ' If the open pit employs more than six people, workers doing mining activities need supervision by an open pit shiftboss certificate holder. For six or fewer, check the supervisor certificate and any inspector requirement for a shiftboss.'
        : ' Verify manager and supervisor qualifications in force on the assessment date.'),
    sources: [minesAct(21, 'ss. 21–23'), ...(currentCode ? [code('1.12.1', 85)] : [codeEditions])],
    record: {
      id: 'mine-manager',
      request: 'Mine manager appointment, inspector notice, designate and applicable supervisor qualifications',
    },
  }
}

const contractorWork: PitInput = {
  id: 'mine-contractor',
  label: 'Is work in or about this mine let to a contractor?',
  type: 'choice',
  options: [
    { value: 'yes', label: 'Contracted mine work' },
    { value: 'no', label: 'No work let to a contractor' },
  ],
}
function contractorCheck({ answers, date }: PitCheckContext): PitCheck {
  const contracted = answers[contractorWork.id]
  return {
    id: 'mine-contractor',
    title: 'Contractor responsibility for mine work',
    status: contracted === 'no' ? 'not-triggered' : contracted === 'yes' ? 'review' : 'unknown',
    detail:
      contracted === 'no'
        ? 'The supplied operating arrangement records no contracted mine work. Check the owner, agent and mine manager duties separately.'
        : 'Identify who controls each contracted activity. Section 25 assigns duties to the contractor, its manager and the mine owner, agent and manager for the work each controls.',
    sources: [minesAct(25, 's. 25'), ...(date >= codeEffective ? [code('3.0.4', 139)] : [codeEditions])],
    inputs: [contractorWork],
    ...(contracted === 'no'
      ? {}
      : {
          record: {
            id: 'mine-contractor',
            request: 'Operating or contractor agreement defining the work, supervision and responsibilities',
          },
        }),
  }
}

function reclamationCheck({ date }: PitCheckContext): PitCheck {
  const currentCode = date >= codeEffective
  return {
    id: 'mine-reclamation',
    title: 'Reclamation plan, security and changes',
    status: 'review',
    detail:
      'Obtain the approved reclamation program, permit conditions, orders and evidence of any required security. ' +
      (currentCode
        ? 'Check the approved end land use and program throughout mine life. A substantial departure from the authorized plan or program requires written notice and prior written authorization.'
        : 'Check the Mines Code edition and plan-change requirements in force on the assessment date.'),
    sources: [
      minesAct(10, 's. 10(1), (2.01), (4)–(5)'),
      minesAct(24, 's. 24(3)–(4)'),
      ...(currentCode ? [code('10.2.9', 325), code('10.9.1, 10.9.3–10.9.4', 354)] : [codeEditions]),
    ],
    record: {
      id: 'mine-reclamation',
      request: 'Approved reclamation plan, applicable security decision, orders and any authorized plan changes',
    },
  }
}

const setbackInput: PitInput = {
  id: 'mine-survey-setback',
  label: 'Shortest surveyed horizontal distance from soil excavation to a property boundary',
  type: 'number',
  unit: 'm',
}
function distance(value: string | undefined) {
  const text = value?.trim()
  if (!text || !/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return undefined
  const metres = Number(text)
  return Number.isFinite(metres) ? metres : undefined
}

function boundaryCheck({ answers, date }: PitCheckContext): PitCheck {
  const currentCode = date >= codeEffective
  const metres = distance(answers[setbackInput.id])
  let detail =
    'Locate the edge of excavation on a survey. Code 10.7.4 calls for at least 5 m horizontally from the property boundary and a limiting slope of 1.5H:1V from the inside edge.'
  if (metres !== undefined)
    detail =
      metres < 5
        ? 'The supplied distance falls inside the default 5 m soil-excavation setback. Check the survey, the slope and any approved alternative or written waiver.'
        : 'The supplied distance reaches the default 5 m minimum. Check the survey and the 1.5H:1V limiting slope from the inside edge of the setback.'
  if (currentCode)
    detail +=
      ' Obtain any applicable chief permitting officer approval of an engineer’s alternative plan or written agreement between adjoining owners.'
  return {
    id: 'mine-boundary',
    title: 'Excavation near property boundaries',
    status: currentCode && metres !== undefined ? 'review' : 'unknown',
    detail: currentCode
      ? detail
      : 'Obtain the Code edition in force on the assessment date and the surveyed excavation design for a boundary review.',
    sources: currentCode ? [code('10.7.4–10.7.8', 351)] : [codeEditions],
    ...(currentCode ? { inputs: [setbackInput] } : {}),
    record: {
      id: 'mine-boundary',
      request:
        'Surveyed excavation plan and cross-sections, with any applicable approved alternative or written adjoining-owner waiver',
    },
  }
}

const mineRoadWork: PitInput = {
  id: 'mine-road-work',
  label: 'How does the proposed road work relate to the mine?',
  type: 'choice',
  options: [
    { value: 'mine', label: 'Work in, on or about the mine' },
    { value: 'mine-haul', label: 'Mine-site haulage road for aggregate or other mine materials' },
    { value: 'separate', label: 'Work independently of the mine' },
  ],
}
function roadCheck({ answers, read }: PitCheckContext): PitCheck {
  const kind = answers[mineRoadWork.id]
  return {
    id: 'mine-road-scope',
    title: 'Mine permit coverage for the road',
    status: kind === 'mine' || kind === 'mine-haul' ? 'review' : kind === 'separate' ? 'not-triggered' : 'unknown',
    detail:
      (kind === 'separate'
        ? 'The supplied scope places this road work outside work in, on or about the mine. Verify the operating and road plans and obtain corridor access authority.'
        : 'Establish whether this is work in, on or about the mine. Compare its construction and use with the signed permit boundary, activity schedule, amendments or applicable exemption. Obtain corridor access authority separately.') +
      ' ' +
      mappedPermits(read),
    sources: [minesAct(1, 's. 1, definition of mine'), minesAct(10, 's. 10')],
    inputs: [mineRoadWork],
    record: {
      id: 'mine-corridor',
      request:
        'Operating plan and road plan showing the corridor’s relationship to the mine and any mine authorization covering it',
    },
  }
}

const haulageLanes: PitInput = {
  id: 'mine-haul-lanes',
  label: 'When was the mine haulage road constructed and how many lanes are used?',
  type: 'choice',
  options: [
    { value: 'single', label: 'Proposed or built from 1990 onward, single lane' },
    { value: 'dual', label: 'Proposed or built from 1990 onward, dual lane' },
    { value: 'older', label: 'Constructed before 1990' },
  ],
}
const vehicleWidth: PitInput = {
  id: 'mine-haul-vehicle-width',
  label: 'Width of the widest haulage vehicle used',
  type: 'number',
  unit: 'm',
}
const travelWidth: PitInput = {
  id: 'mine-haul-travel-width',
  label: 'Narrowest travel width excluding the shoulder barrier',
  type: 'number',
  unit: 'm',
}

function haulageCheck({ answers, date }: PitCheckContext): PitCheck {
  const lanes = answers[haulageLanes.id]
  const factor = lanes === 'single' ? 2 : lanes === 'dual' ? 3 : undefined
  const vehicle = distance(answers[vehicleWidth.id])
  const travel = distance(answers[travelWidth.id])
  const currentCode = date >= codeEffective
  let detail =
    'Obtain the manager’s haulage-road construction plan and traffic procedures. Check construction date, lane use, travel width, shoulder barriers and runaway protection.'
  if (lanes === 'older')
    detail +=
      ' Code 6.9.1(2) excepts roads constructed before 1990 from its width and shoulder-barrier specifications. Verify the construction history, including any proposed new segment.'
  if (factor) {
    detail +=
      ' Code 6.9.1 requires a travel width of at least ' +
      factor +
      ' times the widest haulage vehicle, excluding the barrier.'
    if (vehicle !== undefined && vehicle > 0 && travel !== undefined && travel > 0) {
      const minimum = Number((vehicle * factor).toPrecision(15))
      if (Number.isFinite(minimum))
        detail +=
          ' The supplied ' +
          travel +
          ' m ' +
          (travel < minimum ? 'falls below' : 'meets') +
          ' the calculated minimum of ' +
          minimum +
          ' m.'
    }
  }
  return {
    id: 'mine-haulage-design',
    title: 'Mine-site haulage road design and traffic',
    status: currentCode ? 'review' : 'unknown',
    detail: currentCode
      ? detail
      : 'Retrieve the Mines Code in force on the assessment date and the mine-site haulage design and traffic plan.',
    sources: currentCode ? [code('6.8.3 and 6.9.1–6.9.2', 227)] : [codeEditions],
    ...(currentCode ? { inputs: factor ? [haulageLanes, vehicleWidth, travelWidth] : [haulageLanes] } : {}),
    record: {
      id: 'mine-haulage-design',
      request: 'Mine haulage-road construction plan, fleet widths, cross-sections and traffic control procedures',
    },
  }
}

/** Evidence questions for a proposed gravel excavation and its separately assessed access corridor. */
function minePlanCheck({ date }: PitCheckContext): PitCheck {
  const currentCode = date >= codeEffective
  return {
    id: 'mine-historical-workings',
    title: 'Mine surface plan and historical workings',
    status: 'unknown',
    detail: currentCode
      ? 'Mines Code 6.8.1 requires the manager to maintain an accurate surface plan and complete a thorough search for abandoned, adjacent or historical workings. The search results go to an inspector and a copy stays at the mine. Compare the plan and search with the proposed disturbance. MINFILE occurrence points can help locate records.'
      : 'Obtain the edition of the Mines Code in force on the assessment date, the mine surface plan and the historical workings search.',
    sources: [
      currentCode ? code('6.8.1(1)–(2)', 227) : codeEditions,
      { label: 'BC Geological Survey MINFILE', url: 'https://minfile.gov.bc.ca/' },
    ],
    record: {
      id: 'mine-historical-workings',
      request:
        'Manager’s current mine surface plan and search for abandoned, adjacent or historical workings, with the results supplied to the inspector',
    },
  }
}

export function miningChecks(context: PitCheckContext): PitCheck[] {
  if (context.part === 'access') {
    const scope = roadCheck(context)
    if (context.answers[mineRoadWork.id] === 'mine-haul')
      return [scope, haulageCheck(context), minePlanCheck(context), contractorCheck(context)]
    return context.answers[mineRoadWork.id] === 'mine'
      ? [scope, minePlanCheck(context), contractorCheck(context)]
      : [scope]
  }
  return [
    permitCheck(context),
    aggregateCheck(context),
    managerCheck(context),
    minePlanCheck(context),
    contractorCheck(context),
    reclamationCheck(context),
    boundaryCheck(context),
  ]
}
