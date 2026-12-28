import { createRuleFinding, type FindingsReportEntry } from '@ahzs645/legalkit/rules'
import type { GroundRead } from './groundRecord'
import type { WatershedReview } from './watershedReview'
import { worksheetAnswers, type PlanInputs } from './watershedPlans'

/** PGMaps is the source of these screening references. Keep statutory rule releases untouched. */
export function watershedEntries(
  rows: WatershedReview[],
  read: GroundRead,
  date: string,
  subject: string,
  inputs: Record<number, PlanInputs> = {},
): FindingsReportEntry[] {
  return rows.map((row, i) => {
    const evidence = inputs[i]
    const calculated = evidence ? worksheetAnswers(row, evidence) : []
    const details = [
      { label: 'Map read', value: read.readOn },
      { label: 'Review date', value: date },
      { label: 'Use', value: 'Screen only. Verify source, holder, boundary and exceptions.' },
    ]
    const id = JSON.stringify(['watershed', read.block, read.schedule, i])
    return {
      id,
      subject: subject.trim() || 'Watershed screen',
      details,
      finding: createRuleFinding({
        ruleId: row.citation?.sourceId ?? (row.gate ? 'fsp-' + row.gate.plan : 'map-reference') + '-' + i,
        packId: 'pgmaps.watershed-screen',
        packVersion: '1.0.0',
        jurisdiction: 'CA-BC',
        assessmentDate: date,
        title: row.title,
        status: 'reference',
        summary: [...row.limits, ...row.reminders, ...calculated].join(' · '),
        citations: [
          {
            sourceId: row.citation?.sourceId ?? row.url,
            instrument: row.citation?.sourceTitle ?? row.title,
            publisherUrl: row.url,
            provision: row.citation?.provision,
            caveat:
              row.gate?.state === 'check-source'
                ? 'Source version unconfirmed. Do not apply the linked text.'
                : 'Reading reference only.',
          },
          ...(row.links ?? []).map((link) => ({ sourceId: link.url, publisherUrl: link.url, instrument: link.label })),
        ],
        evidence: [
          { factId: 'mapped-overlap', label: 'Mapped record', value: row.title },
          ...(row.gate
            ? [{ factId: 'fsp-unit', label: 'Mapped FDU ID', value: row.gate.mappedUnit || 'Unknown' }]
            : []),
          ...calculated.map((value, j) => ({
            factId: 'worksheet-' + j,
            label: 'Conditional calculation',
            value,
            reference: evidence.reference?.trim(),
          })),
        ],
      }),
    }
  })
}
