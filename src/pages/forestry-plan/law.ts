/**
 * What the plan's legal review holds for one block, in counts and names, for the Forestry page. Read
 * from the reviews as they stand every time and never stored. It says what is raised, what still
 * needs an answer and what is not recorded. Whether the block meets each rule is `answers.ts`.
 *
 * DOM- and network-free.
 */
import type { Pack } from '../../../packages/legal-rules/src/contract'
import { DEFAULT_ENTERED_IN } from '@/lib/legal/review/caseEdits'
import { readCase } from '@/lib/legal/review/caseReading'
import { lawAssumptions } from '@/lib/legal/review/questions'
import { DEFAULT_ASSESSMENT_DATE, newReviewCase } from '@/lib/legal/review/scopes'
import { caseOffers, offersLeft, takeEveryOffer } from '@/lib/legal/ground/caseOffers'
import { groundReadServes, type GroundRead } from '@/lib/legal/ground/groundRecord'
import { setRecordIds } from '../block-planning/edits'
import { blockGaps } from '../block-planning/acquire/gaps'
import { gapKindOf } from '../block-planning/acquire/channels'
import { recordIdsOf } from '../block-planning/acquire/record'
import { unreviewedCandidates } from '../block-planning/crossings/candidates'
import { crossingRollup, CROSSING_STANDING_WORDS } from '../block-planning/crossings/standing'
import { groundReadCurrent, groundReadOf } from '../block-planning/ground/record'
import type { Plan, ReviewCase } from '../block-planning/plan'

/** The parts of Review a line opens. */
export type LawSection = 'landscape' | 'block' | 'crossings' | 'fsp' | 'records' | 'ground'
export type LawTone = 'raised' | 'open' | 'settled'
export interface LawLine {
  id: LawSection
  label: string
  /** The standing, in a few words. */
  standing: string
  detail?: string
  tone: LawTone
}

const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** A review's standing in Review's own counts (`caseReading.ts`), so the two never say different numbers. */
function caseLine(
  review: ReviewCase,
  library: Pack[],
  /** The figures the review's own tool measures; absent, every one a rule can take. */
  measures?: readonly string[],
): Pick<LawLine, 'standing' | 'detail' | 'tone'> {
  const instruments = review.selected.map((key) => key.slice(0, key.lastIndexOf('@')))
  const reading = readCase({ library, instruments, review, measurements: [], measures, enteredIn: DEFAULT_ENTERED_IN })
  if (reading.problem) return { standing: 'Could not be evaluated', tone: 'raised' }
  if (!reading.packs.length) return { standing: 'No rule set chosen', tone: 'open' }
  const { raised, questions: asked, answered, notAssessed, openRules } = reading.list.counts
  const parts = [
    raised && count(raised, 'provision') + ' to review',
    asked && count(asked, 'question') + ' open',
    !asked && openRules && count(openRules, 'rule waits', 'rules wait') + ' on a measurement',
    notAssessed && count(notAssessed, 'rule') + ' outside the review date',
  ].filter(Boolean)
  return {
    standing: !answered
      ? 'Not started' + (asked ? ' · ' + count(asked, 'question') : '')
      : (parts.join(' · ') || 'Nothing raised by the answers so far') +
        (lawAssumptions(review.date, reading.packs).length ? ' · law assumed unchanged since its last check' : ''),
    detail: raised ? reading.list.raised.map((r) => r.finding.title).join('; ') : undefined,
    tone: raised ? 'raised' : asked || openRules || notAssessed || !answered ? 'open' : 'settled',
  }
}

/** What is already worked out for the block under the schedule in review, which the review need not ask again. */
export interface WorkedOut {
  ground?: GroundRead
  fsp?: { id: string; amendment?: string; guessed?: true }
}
const reviewOf = (plan: Plan, blockId: string) => plan.reviews[blockId] ?? newReviewCase('block')
function groundFor(plan: Plan, blockId: string, known: WorkedOut) {
  const kept = groundReadOf(plan, blockId, plan.reviewSchedule)
  return kept && groundReadCurrent(plan, kept) ? kept : known.ground
}
/** The questions still open in Review that the maps read for the block can answer. */
function offersFor(plan: Plan, library: Pack[], blockId: string, known: WorkedOut) {
  const review = reviewOf(plan, blockId)
  const ground = groundFor(plan, blockId, known)
  // A review keeps the day the law texts were checked until someone sets its date. No one chose that day, so
  // a later map may answer it, and each answer says when it was read. A date the reviewer set is held to.
  const serves =
    ground && (groundReadServes(ground, review.date) || (!ground.asOf && review.date === DEFAULT_ASSESSMENT_DATE))
  return caseOffers(review, library, serves ? ground : undefined)
}
const MAP_NOTE = 'Read from the map on the Forestry page'
export const mapAnswersLeft = (plan: Plan, library: Pack[], blockId: string, known: WorkedOut = {}) =>
  offersLeft(offersFor(plan, library, blockId, known)).length
/**
 * Carries over what was worked out: every open question the maps answer, each with where it was read,
 * and the stewardship plan. The reviewer asks for it with a press, and an answer they gave stays.
 */
export function fillFromMaps(plan: Plan, library: Pack[], blockId: string, known: WorkedOut, today: string): Plan {
  const review = takeEveryOffer(reviewOf(plan, blockId), library, offersFor(plan, library, blockId, known))
  const next = { ...plan, reviews: { ...plan.reviews, [blockId]: review } }
  const fsp = known.fsp
  // Where several plans are in force, which one applies is the planner's to say.
  return fsp && !fsp.guessed && !recordIdsOf(plan, blockId).fsp
    ? setRecordIds(next, blockId, {
        fsp: { id: fsp.id, amendment: fsp.amendment, basis: 'fdu-layer', note: MAP_NOTE, statedOn: today },
      })
    : next
}

export function lawLines(plan: Plan, library: Pack[], blockId: string, known: WorkedOut = {}): LawLine[] {
  const schedule = plan.reviewSchedule
  const block = plan.blocks.find((b) => b.id === blockId)
  if (!block) return []
  const lines: LawLine[] = [{ id: 'block', label: 'Block rules', ...caseLine(reviewOf(plan, blockId), library, []) }]

  const rollup = crossingRollup(plan, blockId, schedule, library)
  const waiting = unreviewedCandidates(plan, blockId, schedule).length
  lines.push({
    id: 'crossings',
    label: 'Stream crossings',
    standing:
      (rollup.standing
        ? `${rollup.crossings.length} listed · ${CROSSING_STANDING_WORDS[rollup.standing]}`
        : 'None listed') + (waiting ? ` · ${waiting} found, not added` : ''),
    detail: rollup.standing === 'raised' ? rollup.worst.map((c) => c.record.label).join('; ') : undefined,
    tone:
      rollup.standing === 'raised' || rollup.standing === 'error'
        ? 'raised'
        : rollup.standing === 'clear' && !waiting
          ? 'settled'
          : 'open',
  })

  const fsp = recordIdsOf(plan, blockId).fsp
  const named = fsp ?? known.fsp
  lines.push({
    id: 'fsp',
    label: 'Forest stewardship plan',
    standing: named
      ? `FSP ${named.id}${named.amendment ? `, amendment ${named.amendment}` : ''} ${!fsp ? 'on the map, not stated yet' : fsp.note === MAP_NOTE ? 'from the map' : 'as you stated'}`
      : 'Not identified',
    detail: fsp
      ? fsp.amendment
        ? 'Check its results and strategies against this block in Review.'
        : 'State the amendment that applied when the permit was issued.'
      : 'Record the one that applies.',
    tone: fsp?.amendment ? 'settled' : 'open',
  })

  const landscape = plan.landscape.review
  if (plan.area.ndu || landscape)
    lines.push({
      id: 'landscape',
      label: 'Prince George landscape order',
      ...(landscape ? caseLine(landscape, library) : { standing: 'Not started', tone: 'open' as const }),
    })

  const ground = groundReadOf(plan, blockId, schedule)
  const current = groundFor(plan, blockId, known)
  lines.push({
    id: 'ground',
    label: 'Orders mapped here',
    standing: current ? 'Read ' + current.readOn : ground ? 'Read for an earlier boundary' : 'Not read',
    detail: ground || current ? undefined : 'Look up which legal orders and reserves are mapped on the block.',
    tone: current ? 'settled' : 'open',
  })

  const gaps = blockGaps(plan, library, blockId, schedule)
  const asked = gaps.filter((g) => g.asked)
  lines.push({
    id: 'records',
    label: 'Records to get',
    standing: gaps.length
      ? `${asked.length || gaps.length} ${asked.length ? 'needed now' : 'may be needed'}`
      : 'None open',
    detail: asked.length ? [...new Set(asked.map((g) => gapKindOf(g.kind).label))].join('; ') : undefined,
    tone: asked.length ? 'open' : 'settled',
  })
  return lines
}
