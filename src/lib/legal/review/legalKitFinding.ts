import { createRuleFinding, type RuleTraceStage } from '@ahzs645/legalkit/rules'
import type { FactSet, Pack } from '../../../../packages/legal-rules/src/contract'
import type { Finding } from './questions'

type Stage = Extract<Finding, { scope: unknown }>['scope']

/** Adapt a dated forestry assessment for shared citation and finding views. */
export function legalKitFinding(pack: Pack, finding: Finding, assessmentDate: string, facts?: FactSet) {
  const stages: [RuleTraceStage['phase'], Stage | undefined][] = [
    ['scope', 'scope' in finding ? finding.scope : undefined],
    ['condition', 'condition' in finding ? finding.condition : undefined],
    ['exception', 'exception' in finding ? finding.exception?.condition : undefined],
  ]
  const trace: RuleTraceStage[] = stages.flatMap(([phase, stage]) =>
    stage?.trace.length
      ? [
          {
            phase,
            result: stage.result,
            groups: stage.trace.map((group) => group.map(({ fact, ...check }) => ({ factId: fact, ...check }))),
          },
        ]
      : [],
  )
  const values = new Map(
    trace.flatMap((stage) => stage.groups.flat().map(({ factId, actual }) => [factId, actual] as const)),
  )
  return createRuleFinding({
    ruleId: finding.rule,
    packId: pack.id,
    packVersion: pack.version,
    assessmentDate,
    jurisdiction: pack.id.startsWith('bc.') ? 'CA-BC' : undefined,
    title: finding.title,
    summary: 'finding' in finding ? finding.finding : undefined,
    status: finding.status,
    citations: [
      {
        sourceId: finding.source.id,
        instrument: finding.source.title,
        provision: finding.provision,
        publisherUrl: finding.source.url,
      },
    ],
    evidence: [...values].map(([factId, value]) => ({
      factId,
      label: pack.facts.find((fact) => fact.id === factId)?.label,
      value,
      reference: facts?.facts.find((fact) => fact.id === factId)?.evidence,
    })),
    trace,
  })
}
