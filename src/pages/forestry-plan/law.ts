/**
 * What the plan's legal review holds for one block, in counts and names, for the Forestry page. Read
 * from the reviews as they stand every time and never stored. It says what is raised, what still
 * needs an answer and what is not recorded. Whether the block meets each rule is `answers.ts`.
 *
 * DOM- and network-free.
 */
import type { Pack } from '../../../packages/legal-rules/src/contract'
import { lawAssumptions, questions } from '@/lib/legal/review/questions'
import { newReviewCase } from '@/lib/legal/review/scopes'
import { blockGaps } from '../block-planning/acquire/gaps'
import { gapKindOf } from '../block-planning/acquire/channels'
import { recordIdsOf } from '../block-planning/acquire/record'
import { unreviewedCandidates } from '../block-planning/crossings/candidates'
import { assessCase, crossingRollup, CROSSING_STANDING_WORDS } from '../block-planning/crossings/standing'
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

function caseLine(review: ReviewCase, library: Pack[]): Pick<LawLine, 'standing' | 'detail' | 'tone'> {
  let evaluated
  try {
    evaluated = assessCase(review, library)
  } catch {
    return { standing: 'Could not be evaluated', tone: 'raised' }
  }
  const { packs, report } = evaluated
  if (!packs.length) return { standing: 'No rule set chosen', tone: 'open' }
  const findings = report.releases.flatMap((r) => r.findings)
  const raised = findings.filter((f) => f.status === 'review_required')
  const undated = findings.filter((f) => f.status === 'outside_source_window').length
  const asked = report.releases.reduce(
    (n, r) =>
      n + questions(r.pack, r.facts, r.findings, new Set()).filter((question) => question.state === 'open').length,
    0,
  )
  const answered = report.releases.some((r) => r.facts.facts.some((f) => f.value !== null))
  const parts = [
    raised.length && count(raised.length, 'provision') + ' to review',
    asked && count(asked, 'question') + ' open',
    undated && count(undated, 'rule') + ' outside the review date',
  ].filter(Boolean)
  return {
    standing: !answered
      ? 'Not started' + (asked ? ' · ' + count(asked, 'question') : '')
      : (parts.join(' · ') || 'Nothing raised by the answers so far') +
        (lawAssumptions(report.assessmentDate, packs).length ? ' · law assumed unchanged since its last check' : ''),
    detail: raised.length ? raised.map((f) => f.title).join('; ') : undefined,
    tone: raised.length ? 'raised' : asked || undated || !answered ? 'open' : 'settled',
  }
}

export function lawLines(plan: Plan, library: Pack[], blockId: string): LawLine[] {
  const schedule = plan.reviewSchedule
  const block = plan.blocks.find((b) => b.id === blockId)
  if (!block) return []
  const lines: LawLine[] = [
    { id: 'block', label: 'Block rules', ...caseLine(plan.reviews[blockId] ?? newReviewCase('block'), library) },
  ]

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
  lines.push({
    id: 'fsp',
    label: 'Forest stewardship plan',
    standing: fsp
      ? `FSP ${fsp.id}${fsp.amendment ? `, amendment ${fsp.amendment}` : ''} as you stated`
      : 'Not identified',
    detail: fsp
      ? fsp.amendment
        ? 'Check its results and strategies against this block in Review.'
        : 'State the amendment that applied when the permit was issued.'
      : 'Read which plans cover this ground, then record the one that applies.',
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
  lines.push({
    id: 'ground',
    label: 'Orders mapped here',
    standing: !ground
      ? 'Not read'
      : groundReadCurrent(plan, ground)
        ? 'Read ' + ground.readOn
        : 'Read for an earlier boundary',
    detail: ground ? undefined : 'Look up which legal orders and reserves are mapped on the block.',
    tone: ground && groundReadCurrent(plan, ground) ? 'settled' : 'open',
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
