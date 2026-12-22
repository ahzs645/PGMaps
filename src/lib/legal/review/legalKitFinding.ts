import { createRuleFinding, type FindingsReportEntry, type RuleTraceStage } from '@ahzs645/legalkit/rules'
import type { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { releaseKey, type FactSet, type Pack } from '../../../../packages/legal-rules/src/contract'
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
      ...('exception' in finding && finding.exception
        ? [
            {
              sourceId: finding.exception.source.id,
              instrument: finding.exception.source.title,
              provision: finding.exception.provision,
              publisherUrl: finding.exception.source.url,
              caveat: 'Source for the claimed exception.',
            },
          ]
        : []),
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

export function assessmentFindingEntries(
  assessment: ReturnType<typeof assess>,
  context: { id: string; name: string; scope?: string },
): FindingsReportEntry[] {
  return assessment.releases.flatMap(({ pack, facts, findings, assumedCurrent }) =>
    findings.map((finding) => ({
      id: JSON.stringify([context.id, releaseKey(pack), finding.rule]),
      subject: context.name,
      details: [
        ...(context.scope ? [{ label: 'Review scope', value: context.scope }] : []),
        ...(assumedCurrent ? [{ label: 'Law assumed unchanged since', value: assumedCurrent.since }] : []),
        ...('actions' in finding
          ? finding.actions.map((action) => ({ label: 'Follow-up', value: action.description }))
          : []),
        ...('exception' in finding && finding.exception
          ? [
              {
                label: 'Claimed exception',
                value: `${finding.exception.label} (${finding.exception.standing})`,
              },
            ]
          : []),
      ],
      finding: legalKitFinding(pack, finding, assessment.assessmentDate, facts),
    })),
  )
}
