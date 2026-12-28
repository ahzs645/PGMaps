import { pitQuantity, type PitCheck, type PitCheckContext, type PitInput } from './types'
import { wildlifeCheck } from './wildlife'

const bcLaws = 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/'
const projectKind: PitInput = {
  id: 'ea-pit-kind',
  label: 'Which whole project is being proposed?',
  type: 'choice',
  options: [
    { value: 'new', label: 'New sand and gravel pit' },
    { value: 'modification', label: 'Modification of an existing sand and gravel pit' },
    { value: 'other', label: 'Another project category' },
  ],
}
const capacityFields: PitInput[] = [
  {
    id: 'ea-peak-annual-tonnes',
    label: 'Highest excavated sand and gravel capacity in any operating year',
    type: 'number',
    unit: 't/year',
  },
  {
    id: 'ea-under-four-tonnes',
    label: 'Highest excavated sand and gravel capacity over any period shorter than four years',
    type: 'number',
    unit: 't',
  },
]
const modificationFields: PitInput[] = [
  { id: 'ea-permitted-ha', label: 'Area previously permitted for disturbance', type: 'number', unit: 'ha' },
  {
    id: 'ea-new-disturbance-ha',
    label: 'Formerly unpermitted land the modification would disturb',
    type: 'number',
    unit: 'ha',
  },
]

function capacityCheck({ answers, date }: PitCheckContext): PitCheck {
  const check: PitCheck = {
    id: 'pit-ea-capacity',
    title: 'Environmental assessment of sand and gravel production',
    status: 'unknown',
    detail:
      'Use whole-project capacity to produce excavated sand or gravel for marketing or testing, excluding waste. Obtain the schedule for all phases.',
    sources: [
      { label: 'Reviewable Projects Regulation, s. 10 and Table 6, item 3', url: bcLaws + '243_2019#section10' },
      { label: 'Project notification categories, s. 5', url: bcLaws + '243_2019#section5' },
      { label: 'Reviewable Projects Regulation change history', url: bcLaws + '243_2019_pit' },
      { label: 'Environmental Assessment Act, ss. 9–11', url: bcLaws + '18051#section9' },
      { label: 'BC Environmental Assessment Office project records', url: 'https://projects.eao.gov.bc.ca/' },
    ],
    inputs: [projectKind],
    record: {
      id: 'ea-project-record',
      request: 'Whole-project production schedule and environmental assessment screening or decision record',
    },
  }
  if (date < '2019-12-16')
    return {
      ...check,
      detail:
        'Obtain the assessment legislation and project records in force on the review date. B.C. Reg. 243/2019 came into force on December 16, 2019.',
    }
  const kind = answers[projectKind.id]
  if (kind === 'other')
    return {
      ...check,
      detail:
        'Establish the applicable project category and EAO pathway from the project description. A construction stone quarry, for example, has a separate Table 6 category.',
    }
  if (kind !== 'new' && kind !== 'modification') return check
  const modification = kind === 'modification'
  check.inputs = [projectKind, ...capacityFields, ...(modification ? modificationFields : [])]
  const annual = pitQuantity(answers['ea-peak-annual-tonnes'])
  const shortPeriod = pitQuantity(answers['ea-under-four-tonnes'])
  const base = modification
    ? 'Use the highest capacity across the existing and proposed modified project for each period. '
    : ''
  const scope =
    'Check whole-project clearing, protected-area effects, emissions, other notification or designation criteria, and any existing certificate or amendment pathway separately.'
  const noticeInForce = date >= '2020-04-01'
  if (annual !== undefined && shortPeriod !== undefined && shortPeriod < annual)
    return {
      ...check,
      detail:
        base +
        'Reconcile the schedule. The maximum for any period shorter than four years must include the highest single operating year.',
    }
  const reachesCapacity =
    (annual !== undefined && annual >= 500_000) || (shortPeriod !== undefined && shortPeriod >= 1_000_000)
  const capacityComplete = annual !== undefined && shortPeriod !== undefined
  if (modification) {
    const permitted = pitQuantity(answers['ea-permitted-ha'])
    const newDisturbance = pitQuantity(answers['ea-new-disturbance-ha'])
    const areaKnown = permitted !== undefined && permitted > 0 && newDisturbance !== undefined
    // Include equality when decimal hectare inputs produce a one-ulp rounding difference.
    const reachesArea = areaKnown && newDisturbance * 100 >= permitted * 35 * (1 - Number.EPSILON)
    if ((capacityComplete && !reachesCapacity) || (areaKnown && !reachesArea))
      return {
        ...check,
        status: 'not-triggered',
        detail: base + 'The supplied figures fall below at least one of the two limbs of threshold F. ' + scope,
      }
    if (reachesCapacity && reachesArea)
      return {
        ...check,
        status: 'review',
        detail:
          base +
          'The supplied figures meet both limbs of threshold F, including Table 6 new-pit capacity and new disturbance of at least 35% of the previously permitted area. Obtain the EAO determination and check any certificate amendment pathway.',
      }
    return {
      ...check,
      detail:
        base +
        'Threshold F compares the new-pit capacity criterion with the change in permitted disturbance. Establish both using the production schedules, existing permitted area and proposed expansion plan.',
    }
  }
  if (reachesCapacity)
    return {
      ...check,
      status: 'review',
      detail:
        'The schedule meets the Table 6 production criterion of at least 500,000 tonnes in an operating year or at least 1,000,000 tonnes over a period shorter than four years. Check the project classification, certificate history and EAO decision.',
    }
  if (
    noticeInForce &&
    ((annual !== undefined && annual >= 425_000) || (shortPeriod !== undefined && shortPeriod >= 850_000))
  )
    return {
      ...check,
      status: 'review',
      detail:
        'The entered capacity reaches the s. 5(1)(b)(ii) notification test at 85% of a Table 6 production threshold. Determine reviewability first. If the project is outside reviewability, check the s. 10 notice and timing with the EAO.',
    }
  if (capacityComplete)
    return {
      ...check,
      status: 'not-triggered',
      detail:
        (noticeInForce
          ? 'The entered capacities are below both the Table 6 production thresholds and their 85% notification levels. '
          : 'The entered capacities are below the Table 6 production thresholds. Section 5 project notification took effect on April 1, 2020. ') +
        scope,
    }
  return {
    ...check,
    detail:
      'Use both capacity windows from the whole-pit schedule, including short periods within a project lasting four years or longer. An unanswered quantity leaves the production screen open.',
  }
}

function clearingCheck({ answers, date }: PitCheckContext): PitCheck {
  const check: PitCheck = {
    id: 'ea-project-clearing',
    title: 'Whole-project land and corridor clearing',
    status: 'unknown',
    detail:
      'Establish the whole-project category in the production question and obtain the clearing plan for the pit and its associated works.',
    sources: [
      { label: 'Reviewable Projects Regulation, s. 4(1)(c) and (3)', url: bcLaws + '243_2019#section4' },
      { label: 'Project notifications, s. 5(1)(f) and (2)', url: bcLaws + '243_2019#section5' },
      { label: 'Environmental Assessment Act, s. 10', url: bcLaws + '18051#section10' },
    ],
    record: {
      id: 'ea-clearing-plan',
      request: 'Whole-project clearing plan, lengths, areas, existing corridors and applicable EAO record',
    },
  }
  if (date < '2019-12-16')
    return {
      ...check,
      detail:
        'Obtain the clearing criteria in force on the review date. B.C. Reg. 243/2019 took effect on December 16, 2019.',
    }
  const kind = answers[projectKind.id]
  if (kind !== 'new' && kind !== 'modification') return check
  const corridor = pitQuantity(answers['ea-corridor-km'])
  const area = pitQuantity(answers['ea-clearing-ha'])
  const noticeInForce = kind === 'new' && date >= '2020-04-01'
  const scope =
    ' Count clearing for resource roads, public highways, railways, transmission lines and transmission pipelines where the strip is not alongside and contiguous to land already developed for one of those purposes. Exclude clearance authorized under the Resort Timber Administration Act from the area figure.'
  check.inputs = [
    { id: 'ea-corridor-km', label: 'Qualifying linear clearance across the whole project', type: 'number', unit: 'km' },
    {
      id: 'ea-clearing-ha',
      label: 'Whole-project land clearance covered by the area test',
      type: 'number',
      unit: 'ha',
    },
  ]
  if ((corridor !== undefined && corridor >= 60) || (area !== undefined && area >= 600)) {
    check.status = 'review'
    check.detail =
      'The supplied clearance meets a s. 4 effects threshold of 60 km of qualifying corridor or 600 ha of land. Check the project classification and EAO decision.'
  } else if (noticeInForce && ((corridor !== undefined && corridor >= 40) || (area !== undefined && area >= 450))) {
    check.status = 'review'
    check.detail =
      'The supplied clearance reaches the s. 5(1)(f) new-project notification level of 40 km or 450 ha. Establish reviewability first and check the EAO notice and timing.'
  } else if (corridor !== undefined && area !== undefined) {
    check.status = 'not-triggered'
    check.detail =
      'The supplied figures fall below the applicable clearance thresholds. Other project effects and designation pathways have separate criteria.'
  } else {
    check.detail =
      'Obtain both corridor length and cleared land area for the whole project. Use the clearing plan and existing corridor records to establish the qualifying amounts.'
  }
  check.detail += scope
  return check
}

const yesNo = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No, based on the project and site review' },
] as const
const reportedStatus = (answer: string | undefined): PitCheck['status'] =>
  answer === 'yes' ? 'review' : answer === 'no' ? 'not-triggered' : 'unknown'

function streamCheck({ read, answers }: PitCheckContext): PitCheck {
  const streams = read?.context?.find((r) => r.layer === 'fwa-streams')
  const mappedInside = (streams?.near?.insideM ?? 0) > 0 || streams?.features.some((f) => (f.near?.insideM ?? 0) > 0)
  const mappedNear = (streams?.near?.nearM ?? 0) > 0 || streams?.features.some((f) => (f.near?.nearM ?? 0) > 0)
  const survey = answers['stream-change']
  let mapped = 'The Freshwater Atlas stream search is incomplete.'
  if (streams?.status === 'read') {
    if (mappedInside) mapped = 'A mapped Freshwater Atlas stream intersects the footprint.'
    else if (mappedNear) mapped = 'The Freshwater Atlas shows a stream within the 50 m search margin.'
    else
      mapped =
        'The Freshwater Atlas returned no mapped reach on the footprint or within the 50 m search margin. Field channels may still be present.'
  } else if (streams?.status === 'truncated') {
    mapped =
      'The Freshwater Atlas returned partial results.' +
      (mappedInside ? ' The returned records include a stream intersecting the footprint.' : '')
  }
  // A positive geographic cue calls for reconciliation even if a reviewer has ruled out stream works.
  const status = mappedInside || survey === 'yes' ? 'review' : reportedStatus(survey)
  const next =
    survey === 'no' && mappedInside
      ? 'Record how the surveyed channel and design reconcile this overlap with the reported absence of stream works.'
      : survey === 'no'
        ? 'The reviewer reports that field and design review excluded changes in or about a stream.'
        : 'Check field channels, drainage and crossing design. Establish the applicable s. 11 change approval, authorized-change conditions, authorization or order, including required notice.'
  return {
    id: 'stream-works',
    title: 'Changes in or about a stream',
    status,
    detail: mapped + ' ' + next,
    inputs: [
      {
        id: 'stream-change',
        type: 'choice',
        label: 'Do the proposed works make changes in or about a stream?',
        options: yesNo,
      },
    ],
    sources: [
      { label: 'Water Sustainability Act, s. 11', url: bcLaws + '14015#section11' },
      { label: 'Water Sustainability Regulation, Part 3, including ss. 38–39', url: bcLaws + '36_2016#section38' },
      {
        label: 'BC stream work application and notification guidance',
        url: 'https://www2.gov.bc.ca/gov/content/environment/air-land-water/water/water-licensing-rights/working-around-water',
      },
    ],
    record: {
      id: 'stream-design',
      request:
        'Field channel and habitat assessment, crossing design and applicable approval, notification or prescribed conditions',
    },
  }
}

export function environmentChecks(context: PitCheckContext): PitCheck[] {
  const { answers, part } = context
  const water = answers['divert-water']
  const discharge = answers['proposed-discharge']
  const heritage = answers['heritage-impact']
  const fish = answers['fish-effects']
  return [
    ...(part === 'pit' ? [capacityCheck(context), clearingCheck(context)] : []),
    {
      id: 'surface-groundwater',
      title: 'Stream and groundwater diversion',
      status: reportedStatus(water),
      detail:
        water === 'no'
          ? 'The reviewer reports no diversion from a stream or aquifer for these works. Record the source of construction or wash water.'
          : 'Identify the source and volume of water, including any wash water, dust control and dewatering. Check the licence, use approval, or applicable regulatory basis and its conditions.',
      inputs: [
        {
          id: 'divert-water',
          type: 'choice',
          label: 'Will these works divert water from a stream or aquifer?',
          options: yesNo,
        },
      ],
      sources: [
        { label: 'Water Sustainability Act, ss. 6–7', url: bcLaws + '14015#section6' },
        { label: 'Water Sustainability Regulation, s. 35 (specified wells)', url: bcLaws + '36_2016#section35' },
      ],
      record: {
        id: 'water-source',
        request: 'Water supply and dewatering plan with applicable licence, use approval or regulatory basis',
      },
    },
    streamCheck(context),
    wildlifeCheck(context),
    {
      id: 'fish-effects',
      title: 'Fish and fish habitat',
      status: reportedStatus(fish),
      detail:
        fish === 'no'
          ? 'The reviewer reports that the project effects assessment excluded these fish and fish-habitat effects. Keep the assessment and the mitigation assumptions behind it.'
          : 'Assess direct and downstream effects, including altered flows and sediment pathways. Identify avoidance measures, any Fisheries Act authorization or applicable exception, and the regulatory basis for any deleterious deposit.',
      inputs: [
        {
          id: 'fish-effects',
          type: 'choice',
          label:
            'Could the works cause fish death, harm fish habitat, or deposit a deleterious substance where it could enter water frequented by fish?',
          options: yesNo,
        },
      ],
      sources: [
        {
          label: 'Fisheries Act, ss. 34.4, 35 and 36',
          url: 'https://laws-lois.justice.gc.ca/eng/acts/F-14/FullText.html',
        },
        {
          label: 'Fisheries and Oceans Canada projects near water',
          url: 'https://www.dfo-mpo.gc.ca/pnw-ppe/index-eng.html',
        },
      ],
      record: {
        id: 'fish-assessment',
        request:
          'Fish and habitat effects assessment, mitigation plan and any applicable federal review or authorization',
      },
    },
    {
      id: 'waste-discharge',
      title: 'Waste and discharge',
      status: reportedStatus(discharge),
      detail:
        discharge === 'no'
          ? 'The site and operations review reports no planned waste discharge. Keep the basis, including runoff and dust controls.'
          : 'Identify sediment, wash water, dust and any other emissions or effluent, where they go, and the controls. The scheduled mining-industry definition excludes gravel and sand quarries. Assess the actual activity and the general pollution provision.',
      inputs: [
        {
          id: 'proposed-discharge',
          type: 'choice',
          label: 'Does the operation propose a waste discharge to the environment?',
          options: yesNo,
        },
      ],
      sources: [
        { label: 'Environmental Management Act, s. 6', url: bcLaws + '03053_02#section6' },
        { label: 'Waste Discharge Regulation, Schedule 1', url: bcLaws + '320_2004' },
      ],
      record: {
        id: 'discharge-plan',
        request: 'Discharge and sediment-control assessment, receiving environment and applicable authorization',
      },
    },
    {
      id: 'heritage-sites',
      title: 'Protected heritage sites',
      status: reportedStatus(heritage),
      detail:
        heritage === 'no'
          ? 'The reviewer reports that an archaeological review found no protected site affected by this footprint. Record the assessment reference and its coverage.'
          : 'Obtain an archaeological review for the proposed disturbance. Protected sites can be unrecorded. Where protected property could be altered, check the applicable permit or order and its conditions. Keep sensitive site locations in the authorized source.',
      inputs: [
        {
          id: 'heritage-impact',
          type: 'choice',
          label: 'Has archaeological review identified a protected site that may be affected?',
          options: [
            { value: 'yes', label: 'A protected site may be affected' },
            { value: 'no', label: 'Reviewed, no protected site affected' },
          ],
        },
      ],
      sources: [
        { label: 'Heritage Conservation Act, s. 12.1 (protection)', url: bcLaws + '96187_01#section12.1' },
        { label: 'Heritage Conservation Act, s. 12.4 (permits)', url: bcLaws + '96187_01#section12.4' },
        {
          label: 'Request BC Archaeology Branch information',
          url: 'https://www2.gov.bc.ca/gov/content/industry/natural-resource-use/archaeology/systems/request-arch-info',
        },
      ],
      record: {
        id: 'heritage-assessment',
        request: 'Archaeological assessment reference and any applicable site alteration or investigation permit',
      },
    },
  ]
}
