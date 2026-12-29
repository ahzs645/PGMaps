import {
  createRuleFinding,
  FINDINGS_REPORT_FORMAT,
  type FindingsReport,
  type FindingsReportEntry,
} from '@ahzs645/legalkit/rules'
import type { Pack } from '../../../packages/legal-rules/src/contract'
import {
  thresholdTreatment,
  type ClassTableReading,
  findingKey,
  parseKey,
  type Comparison,
  type ThresholdReadingsFile,
  type ThresholdVerdict,
} from './thresholds'

const holds: Record<Comparison, (a: number, b: number) => boolean> = {
  lt: (a, b) => a < b,
  lte: (a, b) => a <= b,
  gt: (a, b) => a > b,
  gte: (a, b) => a >= b,
}

/**
 * The threshold check's findings as a LegalKit findings report: each threshold whose printed words
 * do not settle the side its boundary value falls on, evaluated at exactly that value. The trace
 * shows every comparison the rule makes there, so a reader sees at once that, say, an OGMA of exactly
 * 50 ha meets neither "less than 50" nor "more than 50". A threshold the cited text does not print
 * with comparator words, and every size-class gap or overlap, goes in `issues`.
 */
export function thresholdFindingsReport(
  verdicts: ThresholdVerdict[],
  packs: Pack[],
  readings: ThresholdReadingsFile,
  classProblems: ClassTableReading[],
): FindingsReport {
  const raised = new Map<string, ThresholdVerdict>()
  for (const v of verdicts) if (!v.agrees && !raised.has(findingKey(v))) raised.set(findingKey(v), v)
  const reading = (key: string) =>
    readings.thresholds.find((r) => findingKey({ ...parseKey(r.key), placement: r.rule, printed: r.words }) === key)
  const entries: FindingsReportEntry[] = []
  const issues: { subject: string; message: string }[] = []
  for (const [key, v] of raised) {
    const r = reading(key)
    const guidance = r ? thresholdTreatment(r) : { level: 'unresolved', detail: 'No interpretation recorded.' }
    if (v.printed === null) {
      issues.push({
        subject: key,
        message: guidance.level + ' · ' + guidance.detail + (r?.note && r.note !== guidance.detail ? ' ' + r.note : ''),
      })
      continue
    }
    const pack = packs.find((p) => p.id === v.pack && p.version === v.version)
    const rule = pack?.rules.find((x) => x.id === v.rule)
    if (!pack || !rule) continue
    const exceptionId = v.where.startsWith('exception:') ? v.where.slice('exception:'.length) : undefined
    const exception = exceptionId ? rule.exceptions?.find((e) => e.id === exceptionId) : undefined
    const cited = exception ?? rule
    const source = pack.sources.find((s) => s.id === cited.source)
    const checks = v.comparisons.map((op) => ({
      factId: v.fact,
      operator: op,
      expected: v.value,
      actual: v.value,
      result: holds[op](v.value, v.value),
    }))
    entries.push({
      id: key,
      subject: `${v.fact} at exactly ${v.value}${v.unit ? ` ${v.unit}` : ''}`,
      details: [
        { label: 'Evidence level', value: guidance.level },
        { label: 'Treatment', value: guidance.detail },
        { label: 'Check', value: v.reason ?? '' },
        { label: 'Rule places the value', value: v.placement },
        { label: 'Printed words place the value', value: v.printed },
        ...v.phrases.slice(0, 4).map((p) => ({ label: 'Printed', value: p })),
        {
          label: 'Reading',
          value: r ? (r.status === 'read' ? (r.reading ?? '') : `Open. ${r.note}`) : 'Not recorded.',
        },
        ...(r?.readBy ? [{ label: 'Read by', value: `${r.readBy}, ${r.readOn ?? ''}` }] : []),
      ],
      finding: createRuleFinding({
        ruleId: v.rule,
        packId: pack.id,
        packVersion: pack.version,
        jurisdiction: pack.id.startsWith('bc.') ? 'CA-BC' : undefined,
        title: exception ? `${rule.title}: ${exception.label}` : rule.title,
        summary: v.reason,
        status: 'review_required',
        citations: source
          ? [{ sourceId: source.id, instrument: source.title, provision: cited.provision, publisherUrl: source.url }]
          : [],
        evidence: [{ factId: v.fact, label: pack.facts.find((f) => f.id === v.fact)?.label, value: v.value }],
        trace: [
          {
            phase: v.where === 'scope' ? 'scope' : exceptionId ? 'exception' : 'condition',
            result: checks.some((c) => c.result),
            groups: checks.map((c) => [c]),
          },
        ],
      }),
    })
  }
  for (const p of classProblems) {
    const guidance = thresholdTreatment(p)
    issues.push({ subject: p.key, message: guidance.level + ' · ' + guidance.detail })
  }
  return {
    format: FINDINGS_REPORT_FORMAT,
    producer: 'pgmaps',
    title: 'Rule thresholds checked against the printed law',
    entries,
    issues,
  }
}
