import { describe, expect, it } from 'vitest'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { parsePack, type Claim, type Pack, type Scalar } from '../../../../packages/legal-rules/src/contract'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import permitsPack from '../../../../packages/legal-rules/packs/bc-forest-permits.json'
import permitsEarlier from '../../../../packages/legal-rules/packs/bc-forest-permits-v1.1.0.json'
import permitsSaved from '../../../../packages/legal-rules/packs/bc-forest-permits-v1.2.0.json'
import permitsV13 from '../../../../packages/legal-rules/packs/bc-forest-permits-v1.3.0.json'
import permitsV14 from '../../../../packages/legal-rules/packs/bc-forest-permits-v1.4.0.json'
import fpprPack from '../../../../packages/legal-rules/packs/bc-fppr-planning-1.4.0.json'
import operationsPack from '../../../../packages/legal-rules/packs/bc-forest-operations.json'
import { questions } from '@/lib/legal/review/questions'
import { ruleTopic } from '@/lib/legal/review/topics'

const permits = parsePack(permitsPack)
const operations = parsePack(operationsPack)

function run(pack: Pack, answers: Record<string, Scalar>, claim?: Claim) {
  const set = {
    format: 'pgmaps-legal-facts/v1' as const,
    pack: pack.id,
    version: pack.version,
    source: 'test',
    facts: Object.entries(answers).map(([id, value]) => ({ id, value })),
    ...(claim ? { claims: [claim] } : {}),
  }
  const release = assess('2026-11-17', [pack], [set]).releases[0]
  const status = (rule: string) => release.findings.find((f) => f.rule === rule)!.status
  const standing = (rule: string) => {
    const f = release.findings.find((x) => x.rule === rule)!
    return 'exception' in f ? f.exception?.standing : undefined
  }
  const open = questions(pack, release.facts, release.findings, new Set())
    .filter((q) => q.state === 'open')
    .map((q) => q.fact.id)
  return { release, status, standing, open }
}

const RESULTS = [
  'fsp-soils',
  'fsp-timber',
  'fsp-wildlife',
  'fsp-water',
  'fsp-landscape',
  'fsp-stand',
  'fsp-visual',
  'fsp-heritage',
  'fsp-other',
]
const NONE = 'The plan has none that bears on the block'
const MET = 'Yes, and the design achieves it or carries it out'
const SHORT = 'Yes, and the design falls short of it'
const licensee = {
  tenure: 'A forest licence, tree farm licence, community forest agreement, timber licence or major licence to cut',
  'landscape-area': 'No',
  fdu: true,
}

describe('forest operations maps for BC Timber Sales', () => {
  const bcts = { ...licensee, tenure: 'BC Timber Sales, under a timber sale licence' }
  const published = { ...bcts, 'bcts-fom-notice': true }

  it('keeps the earlier release reproducible and removes its FSP timing and report questions from the new BCTS path', () => {
    const olderAnswers = { ...bcts, 'fom-published': true, 'fom-report': false, 'fom-years': 3.08 }
    const earlier = run(parsePack(permitsV14), olderAnswers)
    expect(earlier.status('fom')).toBe('review_required')
    expect(earlier.status('fom-window')).toBe('review_required')

    const next = run(permits, { ...olderAnswers, 'fom-consistent': false })
    expect(next.status('fom')).toBe('outside_scope')
    expect(next.status('fom-window')).toBe('outside_scope')
    expect(next.status('permit-refusal')).toBe('condition_not_triggered')
    expect(next.status('bcts-fom')).toBe('missing_evidence')
    expect(next.open).toContain('bcts-fom-notice')
    expect(next.open.filter((fact) => ['fom-report', 'fom-years', 'fom-consistent'].includes(fact))).toEqual([])
  })

  it('keeps the distinct FSP publication, report and reliance conditions', () => {
    const result = run(permits, { ...licensee, 'fom-published': true, 'fom-report': false, 'fom-years': 3.08 })
    expect(result.status('fom')).toBe('review_required')
    expect(result.status('fom-window')).toBe('review_required')
    expect(result.status('bcts-fom')).toBe('outside_scope')
  })

  it('uses the BCTS notice requirement, 30-day boundary and operating period independently', () => {
    const blocked = run(permits, { ...bcts, 'bcts-fom-notice': false })
    expect(blocked.status('bcts-fom')).toBe('review_required')
    expect(blocked.status('bcts-fom-review')).toBe('outside_scope')
    expect(blocked.status('bcts-fom-window')).toBe('outside_scope')

    const short = run(permits, { ...published, 'bcts-fom-review-days': 29 })
    expect(short.status('bcts-fom-review')).toBe('review_required')
    expect(short.status('bcts-fom-window')).toBe('missing_evidence')
    const within = run(permits, { ...published, 'bcts-fom-review-days': 30, 'bcts-fom-after-expiry': false })
    expect(within.status('bcts-fom-review')).toBe('condition_not_triggered')
    expect(within.status('bcts-fom-window')).toBe('condition_not_triggered')
    expect(within.status('bcts-fom')).toBe('missing_evidence')
    expect(within.open).toContain('bcts-fom-notice-days')
    expect(run(permits, { ...published, 'bcts-fom-notice-days': 30 }).status('bcts-fom')).toBe(
      'condition_not_triggered',
    )
    for (const days of [-1, 29]) {
      const late = run(permits, { ...published, 'bcts-fom-notice-days': days, 'bcts-fom-review-days': 30 })
      expect(late.status('bcts-fom')).toBe('review_required')
      expect(late.status('bcts-fom-review')).toBe('condition_not_triggered')
    }
    const outside = run(permits, { ...published, 'bcts-fom-after-expiry': true })
    expect(outside.status('bcts-fom-window')).toBe('review_required')
    expect(outside.status('permit-refusal')).toBe('condition_not_triggered')
  })

  it('records the minister’s shortened period or written exemption as an exception', () => {
    const shortened = run(
      permits,
      { ...published, 'bcts-fom-review-days': 29 },
      {
        rule: 'bcts-fom-review',
        exception: 'shorter-period',
        decision: { by: 'Minister', date: '2026-11-16' },
      },
    )
    expect(shortened.status('bcts-fom-review')).toBe('review_required')
    expect(shortened.standing('bcts-fom-review')).toBe('decided')
    const exempted = run(
      permits,
      { ...bcts, 'bcts-fom-notice': false },
      {
        rule: 'bcts-fom',
        exception: 'minister-exemption',
      },
    )
    expect(exempted.standing('bcts-fom')).toBe('pending')
  })
})

describe('the permit pack 1.2.0: the FSP’s results for an ordinary block (FRPA §20.22)', () => {
  it('keeps 1.1.0 and 1.2.0 available for saved reviews', () => {
    expect(parsePack(permitsEarlier).version).toBe('1.1.0')
    expect(parsePack(permitsEarlier).rules.some((r) => r.id === 'fsp-results')).toBe(false)
    expect(profile.blockReleases).toContain('bc.forest-permits@1.5.0')
    expect(profile.blockReleases).not.toContain('bc.forest-permits@1.1.0')
    expect(profile.blockReleases).not.toContain('bc.forest-permits@1.2.0')
  })

  it('asks the plan’s standing first, then every kind of result at once', () => {
    expect(run(permits, licensee).open).toContain('fsp-standing')
    const asked = run(permits, { ...licensee, 'fsp-standing': 'It is in its term' }).open
    expect(asked).toEqual(expect.arrayContaining(RESULTS))
    // The replacement is asked only when an exception claimed waits on it.
    expect(asked).not.toContain('fsp-replacement')
  })

  it('raises the rule when the design falls short of one result, and settles when it meets each', () => {
    const inTerm = { ...licensee, 'fsp-standing': 'It is in its term' }
    const all = (value: string) => Object.fromEntries(RESULTS.map((id) => [id, value]))
    expect(run(permits, { ...inTerm, ...all(NONE) }).status('fsp-results')).toBe('condition_not_triggered')
    expect(run(permits, { ...inTerm, ...all(MET) }).status('fsp-results')).toBe('condition_not_triggered')
    expect(run(permits, { ...inTerm, 'fsp-visual': SHORT }).status('fsp-results')).toBe('review_required')
  })

  it('can flag a stand-level plan target even where the default block comparison is untriggered', () => {
    const defaultScreen = run(parsePack(fpprPack), {
      applicable: true,
      holder: true,
      fibre: false,
      completed: true,
      'retention-block': 5,
    })
    const planScreen = run(permits, { ...licensee, 'fsp-standing': 'It is in its term', 'fsp-stand': SHORT })
    expect(defaultScreen.status('retention-block')).toBe('condition_not_triggered')
    expect(planScreen.status('fsp-results')).toBe('review_required')
  })

  it('binds a plan that has expired, and lists §20.22(4)’s replacement as an exception, never a question', () => {
    const expired = { ...licensee, 'fsp-standing': 'It has expired', 'fsp-landscape': SHORT }
    expect(run(permits, expired).status('fsp-results')).toBe('review_required')
    const claim: Claim = { rule: 'fsp-results', exception: 'replaced', rationale: 'Replaced by the new plan' }
    expect(run(permits, expired, claim).standing('fsp-results')).toBe('unanswered')
    expect(run(permits, expired, claim).open).toContain('fsp-replacement')
    expect(run(permits, { ...expired, 'fsp-replacement': true }, claim).standing('fsp-results')).toBe('relied_on')
    expect(run(permits, { ...expired, 'fsp-replacement': true }, claim).status('fsp-results')).toBe('review_required')
    const inTerm = { ...expired, 'fsp-standing': 'It is in its term', 'fsp-replacement': true }
    expect(run(permits, inTerm, claim).standing('fsp-results')).toBe('not_supported')
  })

  it('leaves a block in a forest landscape area, or one outside a forest development unit, to the other rules', () => {
    expect(run(permits, { ...licensee, 'landscape-area': 'Yes' }).status('fsp-results')).toBe('outside_scope')
    expect(run(permits, { ...licensee, fdu: false }).status('fsp-results')).toBe('outside_scope')
    expect(run(permits, { ...licensee, tenure: 'A woodlot licence' }).status('fsp-results')).toBe('outside_scope')
  })
})

const AGREEMENT = operations.facts.find((f) => f.id === 'holder')!.choices![0]
const inArea = { 'landscape-area': 'Yes', holder: AGREEMENT, 'fop-held': true, 'fop-listed': true }

describe('the forest operations plan pack (FRPA §§2.35–2.47, FPPR §§4.11–4.36)', () => {
  it('is in the block profile and switches off outside a forest landscape area', () => {
    expect(profile.blockReleases).toContain('bc.forest-operations@1.0.0')
    // An empty case asks only whether the block is in a forest landscape area.
    expect(run(operations, {}).open).toEqual(['landscape-area'])
    const outside = run(operations, { 'landscape-area': 'No' })
    expect(outside.release.findings.every((f) => f.status === 'outside_scope')).toBe(true)
    expect(outside.open).toEqual([])
    const woodlot = run(operations, { 'landscape-area': 'Yes', holder: operations.facts[1].choices![2] })
    expect(woodlot.release.findings.every((f) => f.status === 'outside_scope')).toBe(true)
  })

  it('needs an approved plan for the land, with the law’s exceptions listed on the rule', () => {
    const none = { ...inArea, 'fop-held': false }
    expect(run(operations, none).status('fop-required')).toBe('review_required')
    expect(run(operations, none).status('fop-listed')).toBe('outside_scope')
    const ids = operations.rules.find((r) => r.id === 'fop-required')!.exceptions!.map((x) => x.id)
    expect(ids).toEqual(['earlier-permit', 'fsp-permit', 'purpose', 'new-landscape-area'])
    const claim: Claim = { rule: 'fop-required', exception: 'purpose', rationale: 'Danger trees only' }
    expect(run(operations, none, claim).standing('fop-required')).toBe('relied_on')
    expect(run(operations, none, claim).status('fop-required')).toBe('review_required')
  })

  it('finds a block missing from the plan, and an amendment not yet in effect', () => {
    expect(run(operations, { ...inArea, 'fop-listed': false }).status('fop-listed')).toBe('review_required')
    const pending = run(operations, { ...inArea, 'fop-added': 'By an amendment not yet approved or not yet in effect' })
    expect(pending.status('fop-amendment')).toBe('review_required')
    expect(
      run(operations, { ...inArea, 'fop-added': 'By an amendment the minister approved' }).status('fop-amendment'),
    ).toBe('condition_not_triggered')
  })

  it('compares the start year with the plan and the annual schedule', () => {
    expect(run(operations, { ...inArea, 'year-shown': false }).status('fop-year')).toBe('review_required')
    expect(run(operations, { ...inArea, 'year-shown': false }).status('schedule-year')).toBe('outside_scope')
    expect(run(operations, { ...inArea, 'year-shown': true, 'year-matches': false }).status('schedule-year')).toBe(
      'review_required',
    )
    expect(run(operations, { ...inArea, 'fds-shown': false }).status('schedule')).toBe('review_required')
    expect(run(operations, { ...inArea, 'fds-shown': true }).status('schedule')).toBe('condition_not_triggered')
  })

  it('holds the plan and an approved amendment to 60 days of review, a §4.43 amendment to 30', () => {
    const review = (added: string, days: number) =>
      run(operations, { ...inArea, 'fop-added': added, 'review-days': days }).status('public-review')
    expect(review('In the plan as the minister approved it', 59)).toBe('review_required')
    expect(review('In the plan as the minister approved it', 60)).toBe('condition_not_triggered')
    expect(review('By an amendment the minister approved', 45)).toBe('review_required')
    expect(review('By an amendment that needs no approval (FPPR §4.43), now in effect', 29)).toBe('review_required')
    expect(review('By an amendment that needs no approval (FPPR §4.43), now in effect', 30)).toBe(
      'condition_not_triggered',
    )
  })

  it('takes a shorter period only as the minister’s decision, and never under 10 days', () => {
    const short = { ...inArea, 'fop-added': 'In the plan as the minister approved it' }
    const claim: Claim = { rule: 'public-review', exception: 'shorter-period' }
    expect(run(operations, { ...short, 'review-days': 20 }, claim).standing('public-review')).toBe('pending')
    const decided = { ...claim, decision: { by: 'District manager', date: '2026-03-01' } }
    expect(run(operations, { ...short, 'review-days': 20 }, decided).standing('public-review')).toBe('decided')
    expect(run(operations, { ...short, 'review-days': 9 }, decided).standing('public-review')).toBe('not_supported')
  })

  it('checks notice to rights holders, their extension, the review notice and engagement', () => {
    expect(run(operations, { ...inArea, 'rights-notice': false }).status('rights-notice')).toBe('review_required')
    expect(
      run(operations, { ...inArea, 'rights-extension': 'Yes, and it was not given' }).status('rights-extension'),
    ).toBe('review_required')
    expect(run(operations, { ...inArea, 'rights-extension': 'No' }).status('rights-extension')).toBe(
      'condition_not_triggered',
    )
    expect(run(operations, { ...inArea, 'review-notice': false }).status('review-notice')).toBe('review_required')
    expect(run(operations, { ...inArea, engagement: false }).status('engagement')).toBe('review_required')
  })

  it('needs a site level plan unless FPPR §4.59 waives it, and the plan’s requirements met', () => {
    expect(run(operations, { ...inArea, 'site-level-plan': false }).status('site-level-plan')).toBe('review_required')
    const claim: Claim = { rule: 'site-level-plan', exception: 'no-plan-needed' }
    expect(run(operations, { ...inArea, 'site-level-plan': false }, claim).standing('site-level-plan')).toBe(
      'relied_on',
    )
    expect(run(operations, { ...inArea, 'fop-requirements': false }).status('fop-requirements')).toBe('review_required')
  })

  it('puts every rule of both packs under a named topic', () => {
    for (const pack of [permits, operations])
      expect(pack.rules.filter((r) => ruleTopic(pack, r).id.startsWith('section-')).map((r) => r.id)).toEqual([])
  })
})

describe('the permit pack 1.3.0: when a site plan is not required (FPPR §33)', () => {
  it('keeps 1.2.0 for saved reviews, with the site plan rule as it was', () => {
    const earlier = parsePack(permitsSaved)
    expect(earlier.version).toBe('1.2.0')
    expect(earlier.rules.find((r) => r.id === 'site-plan')?.exceptions).toBeUndefined()
    expect(parsePack(permitsV13).version).toBe('1.3.0')
    // Only the exceptions and the action's words changed: the rule's scope and trigger are 1.2.0's.
    const now = parsePack(permitsV13).rules.find((r) => r.id === 'site-plan')!
    const then = earlier.rules.find((r) => r.id === 'site-plan')!
    expect([now.scope, now.when, now.provision]).toEqual([then.scope, then.when, then.provision])
  })

  it('lists FPPR §33(1) and (2) on the site plan rule, and leaves the finding raised when one is claimed', () => {
    const answers = { ...licensee, 'site-plan': false }
    expect(run(permits, answers).status('site-plan')).toBe('review_required')
    const exceptions = permits.rules.find((r) => r.id === 'site-plan')!.exceptions!
    expect(exceptions.map((x) => [x.id, x.source, x.provision, x.kind])).toEqual([
      ['fppr-33-cutblock', 'instrument', '33(1)', 'by-law'],
      ['fppr-33-road', 'instrument', '33(2)', 'by-law'],
    ])
    const claimed = run(permits, answers, {
      rule: 'site-plan',
      exception: 'fppr-33-cutblock',
      rationale: 'Harvest limited to 50 m³',
    })
    expect(claimed.status('site-plan')).toBe('review_required')
    expect(claimed.standing('site-plan')).toBe('relied_on')
  })
})

describe('the permit pack: the areas an FSP identifies, mapped and not (FPPR §14(2)–(3))', () => {
  it('keeps 1.3.0 for saved reviews, with one question for every kind of area', () => {
    const earlier = parsePack(permitsV13)
    expect(earlier.facts.some((f) => f.id === 'fdu-feature-unmapped')).toBe(false)
    expect(profile.blockReleases).not.toContain('bc.forest-permits@1.3.0')
    expect(permits.version).toBe('1.5.0')
  })

  it('asks the areas On this ground maps apart from those no public layer maps', () => {
    const mapped = permits.facts.find((f) => f.id === 'fdu-feature')!.label
    const unmapped = permits.facts.find((f) => f.id === 'fdu-feature-unmapped')!.label
    for (const kind of ['fisheries sensitive watershed', 'ungulate winter range', 'scenic area', 'community watershed'])
      expect(mapped).toContain(kind)
    expect(mapped).not.toMatch(/lakeshore|L1/)
    for (const kind of ['lakeshore management zone', 'L1', 'closed to harvest by another enactment'])
      expect(unmapped).toContain(kind)
    // Both are asked once the plan applies; neither answer is derived from the other.
    const asked = run(permits, licensee).open
    expect(asked).toEqual(expect.arrayContaining(['fdu-feature', 'fdu-feature-unmapped']))
    expect(run(permits, { ...licensee, 'fdu-feature': false }).open).toContain('fdu-feature-unmapped')
  })

  it('raises an area of either kind that the plan does not identify, and nothing when neither is there', () => {
    expect(
      run(permits, { ...licensee, 'fdu-feature': false, 'fdu-feature-unmapped': false }).status('fdu-identifies'),
    ).toBe('condition_not_triggered')
    const unmappedOnly = { ...licensee, 'fdu-feature': false, 'fdu-feature-unmapped': true }
    expect(run(permits, unmappedOnly).open).toContain('fdu-feature-shown')
    expect(run(permits, { ...unmappedOnly, 'fdu-feature-shown': false }).status('fdu-identifies')).toBe(
      'review_required',
    )
    expect(
      run(permits, {
        ...licensee,
        'fdu-feature': true,
        'fdu-feature-unmapped': false,
        'fdu-feature-shown': false,
      }).status('fdu-identifies'),
    ).toBe('review_required')
  })
})
