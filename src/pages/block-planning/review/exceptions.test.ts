import { describe, expect, it } from 'vitest'
import { assess, ENGINE_VERSION, READABLE_ENGINE_VERSIONS } from '../../../../packages/legal-rules/engine/evaluate'
import { parseFacts, parsePack, type Claim, type Scalar } from '../../../../packages/legal-rules/src/contract'
import fpprPack from '../../../../packages/legal-rules/packs/bc-fppr-planning-1.3.0.json'
import type { ReviewCase } from '../plan'
import { setClaim } from '@/lib/legal/review/caseEdits'
import { questions } from '@/lib/legal/review/questions'

const fppr = parsePack(fpprPack)
const over = { applicable: true, holder: true, minor: false, region: 'Omineca', nar: 70 }

function limit60(answers: Record<string, Scalar>, claim?: Claim, date = '2026-11-17') {
  const set = {
    format: 'pgmaps-legal-facts/v1' as const,
    pack: fppr.id,
    version: fppr.version,
    source: 'test',
    facts: Object.entries(answers).map(([id, value]) => ({ id, value })),
    ...(claim ? { claims: [claim] } : {}),
  }
  const release = assess(date, [fppr], [set]).releases[0]
  return { release, finding: release.findings.find((f) => f.rule === 'limit-60')! }
}
const standing = (f: ReturnType<typeof limit60>['finding']) => ('exception' in f ? f.exception?.standing : undefined)

describe('claimed exceptions', () => {
  it('leave the finding raised and say where the claim stands', () => {
    expect(limit60(over).finding.status).toBe('review_required')
    expect(standing(limit60(over).finding)).toBeUndefined()
    const basal: Claim = { rule: 'limit-60', exception: 'basal-retention', rationale: 'Group retention' }
    expect(standing(limit60(over, basal).finding)).toBe('unanswered')
    expect(standing(limit60({ ...over, 'basal-retained': 45 }, basal).finding)).toBe('supported')
    expect(standing(limit60({ ...over, 'basal-retained': 30 }, basal).finding)).toBe('not_supported')
    for (const value of [45, 30])
      expect(limit60({ ...over, 'basal-retained': value }, basal).finding.status).toBe('review_required')
  })

  it('ask what an exception claimed waits on, and nothing for one not claimed', () => {
    const ask = (claim?: Claim) => {
      const { release } = limit60(over, claim)
      return questions(fppr, release.facts, release.findings, new Set())
        .filter((q) => q.state === 'open')
        .map((q) => q.fact.id)
    }
    expect(ask()).not.toContain('basal-retained')
    expect(ask({ rule: 'limit-60', exception: 'basal-retention' })).toContain('basal-retained')
  })

  it('hold an exception that needs a decision pending until who decided and when are recorded', () => {
    const claim: Claim = { rule: 'limit-60', exception: 'fsp-result' }
    expect(standing(limit60(over, claim).finding)).toBe('pending')
    expect(standing(limit60(over, { ...claim, decision: { by: 'District manager' } }).finding)).toBe('pending')
    expect(
      standing(limit60(over, { ...claim, decision: { by: 'District manager', date: '2025-04-01' } }).finding),
    ).toBe('decided')
  })

  it('keeps a later decision pending on an earlier review date without deleting the record or clearing the finding', () => {
    const claim: Claim = {
      rule: 'limit-60',
      exception: 'fsp-result',
      rationale: 'Approved plan result',
      decision: { by: 'District manager', date: '2026-11-18', reference: 'Synthetic decision record' },
    }
    const before = limit60(over, claim, '2026-11-17').finding
    expect(standing(before)).toBe('pending')
    expect(before).toMatchObject({ status: 'review_required', exception: { claim } })
    for (const date of ['2026-11-18', '2026-11-19']) {
      const after = limit60(over, claim, date).finding
      expect(standing(after)).toBe('decided')
      expect(after).toMatchObject({ status: 'review_required', exception: { claim } })
    }
    expect(standing(limit60(over, claim, '2026-11-17').finding)).toBe('pending')
  })

  it('imports earlier engine assessments and recalculates their recorded decisions on the assessment date', () => {
    const claim: Claim = {
      rule: 'limit-60',
      exception: 'fsp-result',
      decision: { by: 'District manager', date: '2026-11-18', reference: 'Synthetic decision record' },
    }
    const legacy = {
      format: 'pgmaps-legal-assessment/v1',
      engineVersion: '1.1.0',
      assessmentDate: '2026-11-17',
      bindingDecision: false,
      releases: [limit60(over, claim).release],
    }
    // 1.1.0 treated a later recorded decision as already decided; its saved standing is not an input.
    const saved = legacy.releases[0].findings.find((f) => f.rule === 'limit-60')!
    if ('exception' in saved && saved.exception) saved.exception.standing = 'decided'
    const restored = JSON.parse(JSON.stringify(legacy)) as typeof legacy
    expect(READABLE_ENGINE_VERSIONS).toEqual(expect.arrayContaining(['1.0.0', restored.engineVersion, ENGINE_VERSION]))
    // The workbench import reads included packs and facts, then reassesses rather than adopting saved findings.
    const packs = restored.releases.map((r) => parsePack(r.pack))
    const facts = packs.map((p, i) => parseFacts(restored.releases[i].facts, p))
    const replay = assess(restored.assessmentDate, packs, facts)
    expect(replay.engineVersion).toBe(ENGINE_VERSION)
    expect(replay.releases[0].findings.find((f) => f.rule === 'limit-60')).toMatchObject({
      status: 'review_required',
      exception: { standing: 'pending', claim },
    })
    expect(standing(saved)).toBe('decided')
  })

  it('refuse a claim of an exception the rule does not list', () => {
    const set = {
      format: 'pgmaps-legal-facts/v1',
      pack: fppr.id,
      version: fppr.version,
      source: 'test',
      facts: [],
      claims: [{ rule: 'limit-60', exception: 'authorized-burn' }],
    }
    expect(() => parseFacts(set, fppr)).toThrow(/Unknown exception/)
  })

  it('are kept beside the answers, one per rule, and withdrawing the last leaves no claims', () => {
    const review: ReviewCase = { selected: ['bc.fppr@1.3.0'], date: '2026-11-17', sets: {} }
    const one = setClaim(review, fppr, 'limit-60', { rule: 'limit-60', exception: 'tree-lengths' })
    const two = setClaim(one, fppr, 'limit-60', { rule: 'limit-60', exception: 'basal-retention' })
    expect(two.sets['bc.fppr@1.3.0'].claims).toEqual([{ rule: 'limit-60', exception: 'basal-retention' }])
    expect(setClaim(two, fppr, 'limit-60', undefined).sets['bc.fppr@1.3.0']).not.toHaveProperty('claims')
  })
})

describe('reviewer evidence confirmation', () => {
  const route = fppr.rules.find((r) => r.id === 'limit-60')!.exceptions!.find((e) => e.id === 'tree-lengths')!
  const date = '2026-11-17'
  const evidence = route.evidence!.map((label) => ({ label, reference: 'Survey and distance analysis', date }))
  const proposed: Claim = { rule: 'limit-60', exception: route.id }
  const checked: Claim = {
    ...proposed,
    rationale: 'Reviewed full NAR and reserve distances',
    evidence,
    reviewedFor: date,
  }
  it('never accepts a bare, undated, unrelated, future or unconfirmed claim', () => {
    for (const claim of [
      proposed,
      { ...checked, reviewedFor: undefined },
      { ...checked, rationale: ' ' },
      { ...checked, reviewedFor: '2026-11-16' },
      ...[{ date: undefined }, { date: '2026-11-18' }, { reference: ' ' }, { label: 'Other evidence' }].map(
        (patch) => ({ ...checked, evidence: evidence.map((e) => ({ ...e, ...patch })) }),
      ),
    ]) {
      expect(standing(limit60(over, claim).finding)).toBe('proposed')
    }
    expect(limit60(over, checked).finding).toMatchObject({
      status: 'review_required',
      exception: { standing: 'relied_on' },
    })
  })
})
