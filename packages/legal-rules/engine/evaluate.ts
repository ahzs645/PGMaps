import { z } from 'zod'
import { evaluatePredicateGroups } from '@ahzs645/legalkit/predicates'
import { releaseWindow } from '../src/releaseWindow'
import {
  operand,
  parseFacts,
  parsePack,
  releaseKey,
  type Expression,
  type FactSet,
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
/** 1.1.1 dates a recorded decision against the assessment; older inputs still import and recalculate. */
export const ENGINE_VERSION = '1.1.1'
export const READABLE_ENGINE_VERSIONS = ['1.0.0', '1.1.0', '1.1.1']

/**
 * Where a claimed exception stands. `not_supported`: the answers contradict its own conditions;
 * `unanswered`: its conditions wait on an answer; `pending`: it needs a decision not yet on file;
 * `decided`: that decision is recorded on or before the assessment date; `relied_on`: an exception that holds by law, with nothing
 * contradicting it. The reviewer's claim and the evidence decide; the finding is never cleared.
 */
export type ExceptionStanding = 'relied_on' | 'unanswered' | 'not_supported' | 'pending' | 'decided'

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
          : 'relied_on'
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
    const findings = p.rules.map((r) => {
      const source = p.sources.find((s) => s.id === r.source)!
      const row = { rule: r.id, title: r.title, source, provision: r.provision }
      const window = releaseWindow(p)
      if (date < window.from || date > window.through) return { ...row, status: 'outside_source_window' as const }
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
    return { pack: p, facts, findings }
  })
  return {
    format: 'pgmaps-legal-assessment/v1',
    engineVersion: ENGINE_VERSION,
    assessmentDate: date,
    bindingDecision: false,
    releases,
  }
}
