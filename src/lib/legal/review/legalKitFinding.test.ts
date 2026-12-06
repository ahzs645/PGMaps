import { describe, expect, it } from 'vitest'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import evidence from '../../../../packages/legal-rules/examples/forestry-block-facts.json'
import packData from '../../../../packages/legal-rules/packs/bc-fppr.json'
import { parseFacts, parsePack } from '../../../../packages/legal-rules/src/contract'
import { legalKitFinding } from './legalKitFinding'

const pack = parsePack(packData)
const date = '2026-11-17'
const facts = parseFacts(evidence, pack)

function cutblockFinding(assessmentDate = date, inputs = [facts]) {
  const release = assess(assessmentDate, [pack], inputs).releases[0]
  const finding = release.findings.find((item) => item.rule === 'limit-60')!
  return legalKitFinding(release.pack, finding, assessmentDate, release.facts)
}

describe('LegalKit forestry findings', () => {
  it('keeps the official citation, assessment date, measured evidence and comparison', () => {
    const finding = cutblockFinding()
    expect(finding).toMatchObject({
      ruleId: 'limit-60',
      packId: 'bc.fppr',
      packVersion: '1.0.0',
      assessmentDate: date,
      jurisdiction: 'CA-BC',
      status: 'review_required',
      citations: [
        { instrument: expect.stringContaining('Forest Planning'), provision: expect.stringContaining('64(1)(b)') },
      ],
    })
    expect(finding.evidence.supplied).toContainEqual(
      expect.objectContaining({
        factId: 'nar',
        value: 63,
        reference: 'Illustrative net reforestation area in hectares',
      }),
    )
    expect(finding.evidence.supplied).toContainEqual(expect.objectContaining({ factId: 'minor', value: false }))
    expect(finding.trace).toContainEqual({
      phase: 'condition',
      result: true,
      groups: [[{ factId: 'nar', actual: 63, expected: 60, operator: 'gt', result: true }]],
    })
  })

  it('keeps missing evidence and out-of-window sources distinct', () => {
    const waiting = cutblockFinding(date, [])
    expect(waiting.status).toBe('missing_evidence')
    expect(waiting.evidence.missing).toContainEqual(expect.objectContaining({ factId: 'applicable', value: null }))
    const historicalGap = cutblockFinding('2025-12-31')
    expect(historicalGap.status).toBe('outside_source_window')
    expect(historicalGap.trace).toEqual([])
    expect(historicalGap.evidence).toEqual({ supplied: [], missing: [] })
  })
})
