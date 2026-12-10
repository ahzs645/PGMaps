import { PIT_SOURCE_REVIEW_DATE, pitQuantity, type PitCheck, type PitCheckContext, type PitInput } from './types'

const regulation = 'https://laws-lois.justice.gc.ca/eng/regulations/SOR-2019-285/FullText.html'
const statute = 'https://laws-lois.justice.gc.ca/eng/acts/I-2.75/FullText.html'
const editionStart = '2026-09-03'
const consolidatedThrough = '2026-11-12'
const annualThreshold = 3_500_000

const kind: PitInput = {
  id: 'federal-pit-kind',
  label: 'Which physical activity is proposed for the federal project list?',
  type: 'choice',
  options: [
    { value: 'new', label: 'New stone quarry or sand or gravel pit' },
    { value: 'expansion', label: 'Expansion of an existing stone quarry or sand or gravel pit' },
    { value: 'other', label: 'Another activity or an unconfirmed category' },
  ],
}
const capacity: PitInput = {
  id: 'federal-pit-capacity',
  label: 'Documented annual production capacity of the whole proposed project, including any expansion',
  type: 'number',
  unit: 't/year',
}
const existingArea: PitInput = {
  id: 'federal-pit-existing-area',
  label: 'Existing area of mining operations under the federal definition',
  type: 'number',
  unit: 'ha',
}
const proposedArea: PitInput = {
  id: 'federal-pit-proposed-area',
  label: 'Total area of mining operations after expansion under the federal definition',
  type: 'number',
  unit: 'ha',
}
const agency =
  'Check designation and transitional records. For a designated project, obtain the initial project description and the Impact Assessment Agency of Canada decision on whether an assessment is required.'
const otherPathways = 'Check other listed activities and any ministerial designation under section 9.'

function federalAssessment({ date, answers }: PitCheckContext): PitCheck {
  const activity = answers[kind.id]
  const expansion = activity === 'expansion'
  const currency =
    date > consolidatedThrough
      ? ` The federal consolidation is current to ${consolidatedThrough}. Verify subsequent amendments and orders for ${date}.`
      : ''
  const check: PitCheck = {
    id: 'federal-designated-pit',
    title: 'Federal impact assessment project list',
    status: 'unknown',
    detail:
      'Identify the whole project and document its annual production capacity for the federal list. Confirm the basis before reusing a provincial production figure.',
    inputs: [kind],
    sources: [
      { label: 'Physical Activities Regulations, s. 1 · area of mining operations', url: regulation + '#1194107' },
      { label: 'Physical Activities Regulations, Schedule item 18(f) · new pit', url: regulation + '#1194201' },
      { label: 'Physical Activities Regulations, Schedule item 19(f) · expansion', url: regulation + '#1194208' },
      { label: 'Impact Assessment Act, s. 9 · designation order', url: statute + '#s-9' },
      { label: 'Impact Assessment Act, s. 10 · initial description', url: statute + '#s-10' },
      { label: 'Impact Assessment Act, s. 16 · Agency decision', url: statute + '#s-16' },
    ],
    record: {
      id: 'federal-designated-pit',
      request:
        'Federal project-list classification, whole-project capacity and basis, mining operations plans for an expansion, and any designation or Agency decision',
    },
  }
  if (date < editionStart) {
    check.detail = `Obtain the federal project list in force on ${date}. The linked regulations were last amended on ${editionStart}.`
    return check
  }
  if (activity !== 'new' && !expansion) return { ...check, detail: check.detail + currency }
  check.inputs = expansion ? [kind, capacity, existingArea, proposedArea] : [kind, capacity]
  const annual = pitQuantity(answers[capacity.id])
  const enoughCapacity = annual === undefined ? undefined : annual >= annualThreshold
  if (expansion) {
    const existing = pitQuantity(answers[existingArea.id])
    const proposed = pitQuantity(answers[proposedArea.id])
    // Include equality for decimal hectare inputs such as 0.1 increasing to 0.15.
    const enoughArea =
      existing !== undefined && existing > 0 && proposed !== undefined && proposed > 0
        ? proposed / existing >= 1.5 * (1 - Number.EPSILON)
        : undefined
    if (enoughCapacity === false || enoughArea === false) {
      check.status = 'not-triggered'
      check.detail =
        'At least one supplied figure falls below Schedule item 19(f). It requires both a 50% or greater increase in the area of mining operations and total post-expansion production capacity of at least 3,500,000 t/year. ' +
        otherPathways
    } else if (enoughCapacity && enoughArea) {
      check.status = 'review'
      check.detail = 'The figures meet both limbs of Schedule item 19(f) on the linked edition. ' + agency
    } else {
      check.detail =
        'Enter the total post-expansion capacity and both mining operations areas from the mine plans. Section 1 counts the ground occupied by workings, the mill complex and storage of overburden, waste rock, tailings or ore. Use the same basis for both areas.'
    }
  } else if (enoughCapacity !== undefined) {
    check.status = enoughCapacity ? 'review' : 'not-triggered'
    check.detail = enoughCapacity
      ? 'The reported capacity reaches the 3,500,000 t/year threshold in Schedule item 18(f) on the linked edition. ' +
        agency
      : 'The reported capacity falls below the 3,500,000 t/year threshold in Schedule item 18(f). ' + otherPathways
  }
  if (currency) {
    // A lack of a trigger under the published text cannot settle a later date.
    if (check.status === 'not-triggered' || date > PIT_SOURCE_REVIEW_DATE) check.status = 'unknown'
    check.detail += currency
  }
  return check
}

export function federalAssessmentChecks(context: PitCheckContext): PitCheck[] {
  return context.part === 'pit' ? [federalAssessment(context)] : []
}
