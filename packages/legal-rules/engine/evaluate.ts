import { z } from 'zod'
import { evaluatePredicateGroups } from '@ahzs645/legalkit/predicates'
import { dateStanding, endedParts, releaseAssumption } from '../src/releaseWindow'
import {
  operand,
  parseFacts,
  parsePack,
  releaseKey,
  type Expression,
  type FactSet,
  type Claim,
  type RuleException,
  type Pack,
  type Rule,
} from '../src/contract'

function test(expression: Expression, p: Pack, facts: FactSet) {
  return evaluatePredicateGroups(
    expression,
    (id) => facts.facts.find((fact) => fact.id === id)?.value,
    (predicate) => operand(p, predicate),
  )
}
// 1.2 distinguishes proposed exceptions, supporting answers and a reviewer's dated evidence check.
// 1.3 assesses a current release past its last check, on the recorded assumption that the law is unchanged.
export const ENGINE_VERSION = '1.3.0'
export const READABLE_ENGINE_VERSIONS = ['1.0.0', '1.1.0', '1.1.1', '1.2.0', ENGINE_VERSION]

export type ExceptionStanding =
  | 'proposed'
  | 'supported'
  | 'relied_on'
  | 'unanswered'
  | 'not_supported'
  | 'pending'
  | 'decided'

/** The pack's evidence headings are a review checklist, never additional legal conditions.
 * A dated reference cannot establish that the reviewer checked it. Supplementary records
 * may come later and never fill a different row or a missing date. */
export function claimEvidence(exception: Pick<RuleException, 'evidence'>, claim: Claim, date: string) {
  const rows = exception.evidence?.length ? exception.evidence : ['Other evidence']
  const missing = rows.filter(
    (label) => !claim.evidence?.some((e) => e.label === label && e.reference?.trim() && e.date && e.date <= date),
  )
  const ready = !!claim.rationale?.trim() && !missing.length
  return { missing, ready, checked: ready && claim.reviewedFor === date }
}

function claimedException(r: Rule, p: Pack, facts: FactSet, date: string) {
  const claim = facts.claims?.find((c) => c.rule === r.id)
  const exception = claim && r.exceptions?.find((x) => x.id === claim.exception)
  if (!claim || !exception) return undefined
  const condition = exception.when ? test(exception.when, p, facts) : undefined
  const decided = !!claim.decision?.by.trim() && !!claim.decision?.date && claim.decision.date <= date
  const standing: ExceptionStanding =
    condition?.result === false
      ? 'not_supported'
      : condition?.result === null
        ? 'unanswered'
        : exception.kind === 'decision'
          ? decided
            ? 'decided'
            : 'pending'
          : claimEvidence(exception, claim, date).checked
            ? 'relied_on'
            : condition
              ? 'supported'
              : 'proposed'
  return { ...exception, source: p.sources.find((s) => s.id === exception.source)!, claim, condition, standing }
}

export function assess(date: string, packs: Pack[], inputs: FactSet[]) {
  z.iso.date().parse(date)
  if (new Set(packs.map((p) => p.id)).size !== packs.length) throw Error('Select one release per instrument.')
  const keys = new Set(packs.map(releaseKey))
  const inputKeys = inputs.map((s) => s.pack + '@' + s.version)
  if (new Set(inputKeys).size !== inputs.length || inputKeys.some((k) => !keys.has(k)))
    throw Error('Unmatched or duplicate fact set.')
  const releases = packs.map((raw) => {
    const p = parsePack(raw)
    const input = inputs.find((s) => s.pack === p.id)
    const facts = parseFacts(
      input ?? {
        format: 'pgmaps-legal-facts/v1',
        pack: p.id,
        version: p.version,
        source: 'No case evidence supplied',
        facts: [],
      },
      p,
    )
    const standing = dateStanding(p, date)
    const ended = new Set(endedParts(p, date).flatMap((part) => part.rules))
    const findings = p.rules.map((r) => {
      const source = p.sources.find((s) => s.id === r.source)!
      const row = { rule: r.id, title: r.title, source, provision: r.provision }
      if (standing === 'before' || standing === 'after' || ended.has(r.id)) return { ...row, status: 'outside_source_window' as const }
      const scope = r.scope ? test(r.scope, p, facts) : { result: true, trace: [] }
      if (scope.result !== true)
        return {
          ...row,
          status: scope.result === false ? ('outside_scope' as const) : ('missing_evidence' as const),
          scope,
        }
      const condition = test(r.when, p, facts)
      if (condition.result !== true)
        return {
          ...row,
          status: condition.result === false ? ('condition_not_triggered' as const) : ('missing_evidence' as const),
          scope,
          condition,
        }
      const exception = claimedException(r, p, facts, date)
      return {
        ...row,
        status: 'review_required' as const,
        scope,
        condition,
        finding: r.finding,
        actions: r.actions,
        ...(exception ? { exception } : {}),
      }
    })
    // Assessed past its last confirmed day: the record carries what that rests on.
    const assumption = standing === 'assumed' ? releaseAssumption(p) : null
    return { pack: p, facts, findings, ...(assumption ? { assumedCurrent: assumption } : {}) }
  })
  return {
    format: 'pgmaps-legal-assessment/v1',
    engineVersion: ENGINE_VERSION,
    assessmentDate: date,
    bindingDecision: false,
    releases,
  }
}
