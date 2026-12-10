import { decodeFindingsReport, encodeFindingsReport, FINDINGS_REPORT_FORMAT } from '@ahzs645/legalkit/rules'
import { describe, expect, it } from 'vitest'
import { addPitProject, pitEvidencePrefix } from '../gravelPit'
import { CASE_SCHEDULE, caseGroundKey, emptyReviewFile, type LegalCase } from '../reviewFile'
import { pitFindingEntries } from './findings'
import { PIT_SOURCE_REVIEW_DATE } from './types'

describe('the Wells evidence exchange', () => {
  it('round-trips linked sources, boundary overlaps, document references and gaps by footprint', () => {
    const [pit, road] = addPitProject(emptyReviewFile(), [], PIT_SOURCE_REVIEW_DATE).file.cases
    const key = caseGroundKey(pit)!
    const prefix = pitEvidencePrefix(pit)
    const entered: LegalCase = {
      ...pit,
      pitAnswers: { [prefix + 'surface-ownership']: 'private' },
      recordReferences: {
        [prefix + 'surface-status']: 'LTSA search A-1',
        [prefix + 'tenure/Tenure 404']: 'MTO search B-2',
      },
      groundRead: {
        block: pit.id,
        shape: key.shape,
        schedule: CASE_SCHEDULE,
        footprint: key.signature,
        footprintHa: 1,
        readOn: PIT_SOURCE_REVIEW_DATE,
        catalogue: '1.0.0',
        context: [
          {
            layer: 'private',
            status: 'read',
            coveredHa: 0,
            features: [],
            slivers: [{ id: 'Parcel 12', name: 'Plan ABC', overlapM2: 5 }],
          },
        ],
        instruments: [
          {
            instrument: 'mineral-placer-tenure',
            status: 'failed',
            features: [],
            coveredHa: 0,
            message: 'Service unavailable',
          },
        ],
      },
    }
    const entries = [entered, road].flatMap(pitFindingEntries)
    const decoded = decodeFindingsReport(
      encodeFindingsReport({ format: FINDINGS_REPORT_FORMAT, producer: 'pgmaps', title: 'Wells', entries }),
    )
    expect(decoded.entries).toEqual(JSON.parse(JSON.stringify(entries)))

    const scope = decoded.entries.filter((entry) => entry.subject === pit.name)
    const records = scope.find((entry) => entry.finding.ruleId === 'footprint-records')!
    expect(records.finding.evidence.supplied).toContainEqual(
      expect.objectContaining({
        factId: 'tenure/Tenure 404',
        label: expect.stringContaining('Previously recorded evidence'),
        reference: 'MTO search B-2',
      }),
    )
    expect(records.finding.evidence.supplied).toContainEqual(
      expect.objectContaining({ value: expect.stringContaining('boundary overlap 5 m²') }),
    )
    expect(records.finding.evidence.missing.map((row) => row.factId)).toEqual(
      expect.arrayContaining(['permission', 'claim-search', 'title/Parcel 12']),
    )
    expect(records.details).toContainEqual(
      expect.objectContaining({ value: expect.stringContaining('Service unavailable') }),
    )
    const ownership = scope.find((entry) => entry.finding.ruleId === 'surface-status')!
    expect(ownership.finding).toMatchObject({
      status: 'review_required',
      evidence: {
        supplied: expect.arrayContaining([
          expect.objectContaining({ factId: 'surface-ownership', value: 'Private land' }),
          expect.objectContaining({
            factId: 'surface-status',
            value: 'Reference recorded',
            reference: 'LTSA search A-1',
          }),
        ]),
      },
    })
    const roadOwnership = decoded.entries.find(
      (entry) => entry.subject === road.name && entry.finding.ruleId === 'surface-status',
    )!
    expect(roadOwnership.finding.status).toBe('missing_evidence')
    expect(roadOwnership.finding.evidence.supplied).toEqual([])
    expect(entries.every((entry) => entry.finding.citations.length > 0)).toBe(true)
  })

  it.each(['2013-06-24', '2030-01-01'])(
    'preserves screen observations but qualifies the unchecked law edition on %s',
    (date) => {
      const [pit] = addPitProject(emptyReviewFile(), [], date).file.cases
      const prefix = pitEvidencePrefix(pit)
      const entries = pitFindingEntries({
        ...pit,
        pitAnswers: { [prefix + 'surface-ownership']: 'mixed' },
        recordReferences: { [prefix + 'surface-status']: 'Plan B' },
      })
      expect(
        entries
          .filter((entry) => entry.finding.ruleId !== 'footprint-records')
          .every((entry) => entry.finding.status === 'outside_source_window'),
      ).toBe(true)
      const ownership = entries.find((entry) => entry.finding.ruleId === 'surface-status')!
      expect(ownership.details).toContainEqual({ label: 'Evidence screen', value: 'Review indicated' })
      expect(ownership.details).toContainEqual({ label: 'Source coverage', value: expect.stringContaining(date) })
      expect(ownership.finding.summary).toContain('Multiple land statuses')
    },
  )
})
