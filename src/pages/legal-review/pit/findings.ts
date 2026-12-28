import { createRuleFinding, type FindingsReportEntry, type RuleEvidence } from '@ahzs645/legalkit/rules'
import { pitEvidence } from '../gravelPit'
import { caseScopeLabel, type LegalCase } from '../reviewFile'
import { PIT_CHECK_LABELS, pitAnswerLabel, pitSourceNote } from './types'

const findingStatus = {
  unknown: 'missing_evidence',
  review: 'review_required',
  'not-triggered': 'condition_not_triggered',
} as const

/** A portable snapshot of the same dated screens, documents, and mapped features that the footprint review shows. */
export function pitFindingEntries(c: LegalCase): FindingsReportEntry[] {
  if (!c.pitPart) return []
  const evidence = pitEvidence(c)
  const pack = {
    packId: 'bc.pit-access-evidence',
    packVersion: evidence.checkVersion,
    assessmentDate: c.review.date,
  }
  const details = [
    { label: 'Footprint', value: caseScopeLabel(c) },
    { label: 'Checklist sources reviewed', value: evidence.sourceReviewDate },
    ...(evidence.readOn ? [{ label: 'Map records retrieved', value: evidence.readOn }] : []),
  ]
  const recordEvidence = (record: (typeof evidence.records)[number]): RuleEvidence =>
    record.reference.trim()
      ? { factId: record.id, label: record.request, value: 'Reference recorded', reference: record.reference }
      : { factId: record.id, label: record.request, value: null }

  const mapped: FindingsReportEntry = {
    id: JSON.stringify([c.id, pack.packId, 'footprint-records']),
    subject: c.name,
    details: [
      ...details,
      ...evidence.layers.map((layer) => ({
        label: layer.title,
        value: [layer.status, layer.message].filter(Boolean).join('. '),
      })),
    ],
    finding: createRuleFinding({
      ...pack,
      ruleId: 'footprint-records',
      title: 'Mapped features and requested records',
      summary: evidence.ownership,
      status: 'reference',
      citations: evidence.layers.map((layer) => ({
        sourceId: layer.url,
        instrument: layer.title,
        publisherUrl: layer.url,
      })),
      evidence: [
        ...evidence.layers.flatMap((layer) =>
          layer.hits.map((hit) => ({
            factId: JSON.stringify([layer.url, hit.id]),
            label: `${layer.title} · ${hit.id}`,
            value: hit.description,
            reference: layer.url,
          })),
        ),
        ...evidence.records.map(recordEvidence),
        ...evidence.otherReferences.map(({ id, reference }) => ({
          factId: id,
          label: `Previously recorded evidence · ${id}`,
          value: 'Reference retained from an earlier review of this footprint and date',
          reference,
        })),
      ],
    }),
  }

  const sameDate = c.review.date === evidence.sourceReviewDate
  const screens: FindingsReportEntry[] = evidence.checks.map((check) => {
    const inputs: RuleEvidence[] = (check.inputs ?? []).map((input) => {
      const answer = evidence.answers[input.id]
      return {
        factId: input.id,
        label: input.label,
        value: answer?.trim() ? pitAnswerLabel(input, answer) : null,
      }
    })
    const record = evidence.records.find((r) => r.id === check.record?.id)
    return {
      id: JSON.stringify([c.id, pack.packId, check.id]),
      subject: c.name,
      details: [
        ...details,
        { label: 'Evidence screen', value: PIT_CHECK_LABELS[check.status] },
        ...(sameDate ? [] : [{ label: 'Source coverage', value: pitSourceNote(c.review.date) }]),
      ],
      finding: createRuleFinding({
        ...pack,
        ruleId: check.id,
        title: check.title,
        summary: check.detail,
        status: sameDate ? findingStatus[check.status] : 'outside_source_window',
        citations: check.sources.map(({ label, url }) => ({
          sourceId: url,
          instrument: label,
          publisherUrl: url,
          reviewedOnISO: evidence.sourceReviewDate,
        })),
        evidence: record ? [...inputs, recordEvidence(record)] : inputs,
      }),
    }
  })
  return [mapped, ...screens]
}
